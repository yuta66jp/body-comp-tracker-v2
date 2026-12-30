-- 日合計を確認した時点を識別する。同一トランザクションの複数回更新も別の版にする。
ALTER TABLE public.daily_logs ADD COLUMN nutrition_revision uuid NOT NULL DEFAULT gen_random_uuid();
CREATE FUNCTION public.refresh_daily_revision() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.nutrition_revision := gen_random_uuid();
  RETURN NEW;
END
$$;
CREATE TRIGGER daily_logs_revision BEFORE INSERT OR UPDATE ON public.daily_logs
FOR EACH ROW EXECUTE FUNCTION public.refresh_daily_revision();
REVOKE EXECUTE ON FUNCTION public.refresh_daily_revision() FROM PUBLIC, anon, authenticated;

-- 遅延した再送も識別するため、利用者の削除までIDと要求の指紋だけを保持する。
CREATE TABLE public.daily_nutrition_requests (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  fingerprint bytea NOT NULL,
  PRIMARY KEY (user_id, request_id)
);
ALTER TABLE public.daily_nutrition_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.daily_nutrition_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.daily_nutrition_requests TO authenticated;
CREATE POLICY nutrition_requests_read ON public.daily_nutrition_requests
  FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY nutrition_requests_write ON public.daily_nutrition_requests
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

-- 追記と置換を同じ版で保護する。体重・メモ等のみの保存は従来の部分更新を利用する。
CREATE FUNCTION public.save_daily_nutrition_once(
  p_log_date date, p_fields jsonb, p_mode text, p_request_id uuid, p_expected_revision uuid
) RETURNS text LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  owner_id uuid := auth.uid();
  digest_value bytea;
  prior bytea;
  r public.daily_logs%ROWTYPE;
  changes jsonb := p_fields;
  k text;
  amount numeric;
BEGIN
  IF owner_id IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF p_request_id IS NULL OR p_log_date IS NULL OR p_mode IS NULL
      OR p_mode NOT IN ('append', 'replace', 'status', 'clear')
      OR jsonb_typeof(p_fields) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'invalid_nutrition_request';
  END IF;
  digest_value := sha256(convert_to(jsonb_build_array(p_log_date, p_fields, p_mode, p_expected_revision)::text, 'UTF8'));

  -- 同じ操作を直列化。行の版を確認する前に応答を失った再送を判定する。
  PERFORM pg_advisory_xact_lock(hashtextextended(owner_id::text || p_request_id::text, 0));
  SELECT fingerprint INTO prior FROM public.daily_nutrition_requests
    WHERE user_id = owner_id AND request_id = p_request_id;
  IF FOUND THEN
    IF prior <> digest_value THEN RAISE EXCEPTION 'request_reused'; END IF;
    RETURN 'already_applied';
  END IF;

  IF p_mode IN ('append', 'replace') THEN
    FOREACH k IN ARRAY ARRAY['calories', 'protein', 'fat', 'carbs'] LOOP
      IF jsonb_typeof(p_fields->k) IS DISTINCT FROM 'number'
        OR (p_fields->>k)::numeric NOT BETWEEN 0 AND 99999 THEN
        RAISE EXCEPTION 'invalid_nutrition_request';
      END IF;
    END LOOP;
    IF (p_fields->>'calories')::numeric <= 0 THEN RAISE EXCEPTION 'invalid_nutrition_request'; END IF;
    IF NOT (changes ? 'nutrition_status') THEN changes := changes || '{"nutrition_status":"draft"}'; END IF;
  ELSIF p_mode = 'status' AND p_fields ?| ARRAY['calories','protein','fat','carbs'] THEN
    RAISE EXCEPTION 'invalid_nutrition_request';
  ELSIF p_mode = 'clear' AND (p_fields ? 'nutrition_status'
    OR NOT (p_fields @> '{"calories":null,"protein":null,"fat":null,"carbs":null}')) THEN
    RAISE EXCEPTION 'invalid_nutrition_request';
  END IF;

  SELECT * INTO r FROM public.daily_logs WHERE user_id = owner_id AND log_date = p_log_date FOR UPDATE;
  IF r.nutrition_revision IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'nutrition_conflict';
  END IF;
  IF r.nutrition_revision IS NULL THEN
    IF p_mode NOT IN ('append', 'replace') THEN RAISE EXCEPTION 'nutrition_required'; END IF;
    IF p_fields->>'weight' IS NULL THEN RAISE EXCEPTION 'new_log_requires_weight'; END IF;
    -- 行がなかった間に別の登録が先行した場合も、既存値の上書きに切り替えない。
    INSERT INTO public.daily_logs(user_id, log_date, weight)
      VALUES (owner_id, p_log_date, (p_fields->>'weight')::numeric) ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN RAISE EXCEPTION 'nutrition_conflict'; END IF;
  END IF;

  IF p_mode = 'append' AND r.calories > 0 THEN
    FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs'] LOOP
      -- 既存の不明値 + 今回分は不明。0 g は通常どおり加算する。
      amount := (to_jsonb(r)->>k)::numeric + (p_fields->>k)::numeric;
      IF amount > 99999 THEN RAISE EXCEPTION 'nutrition_overflow'; END IF;
      changes := changes || jsonb_build_object(k, amount);
    END LOOP;
  END IF;

  IF p_mode = 'clear' THEN
    PERFORM public.save_daily_log_partial(p_log_date, changes);
  ELSE
    PERFORM public.save_daily_log_with_status(p_log_date, changes);
  END IF;
  INSERT INTO public.daily_nutrition_requests(user_id, request_id, fingerprint)
    VALUES (owner_id, p_request_id, digest_value);
  RETURN 'applied';
END
$$;
REVOKE EXECUTE ON FUNCTION public.save_daily_nutrition_once(date,jsonb,text,uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_daily_nutrition_once(date,jsonb,text,uuid,uuid) TO authenticated;
