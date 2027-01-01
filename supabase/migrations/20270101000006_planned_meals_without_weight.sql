-- 未来日の体重の追加・変更を防ぐ。すでにある値は食事やメモを編集しても変更しない。
CREATE FUNCTION public.guard_future_weight() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.log_date > (now() AT TIME ZONE 'Asia/Tokyo')::date AND NEW.weight IS NOT NULL AND
    (TG_OP = 'INSERT' OR NEW.weight IS DISTINCT FROM OLD.weight OR NEW.log_date IS DISTINCT FROM OLD.log_date) THEN
    RAISE EXCEPTION 'future_weight';
  END IF;
  RETURN NEW;
END
$$;
REVOKE EXECUTE ON FUNCTION public.guard_future_weight() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER daily_logs_guard_future_weight
BEFORE INSERT OR UPDATE OF log_date, weight ON public.daily_logs
FOR EACH ROW EXECUTE FUNCTION public.guard_future_weight();

-- CSV等の部分更新も食事予定であれば体重なしで作成できる。予定の状態は既存トリガーで draft に固定する。
CREATE OR REPLACE FUNCTION public.save_daily_log_partial(
  p_log_date DATE,
  p_fields   JSONB
) RETURNS VOID
LANGUAGE plpgsql SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'auth_required';
  END IF;

  UPDATE daily_logs SET
    weight             = CASE WHEN p_fields ? 'weight'
                              THEN (p_fields->>'weight')::NUMERIC
                              ELSE weight             END,
    calories           = CASE WHEN p_fields ? 'calories'
                              THEN (p_fields->>'calories')::NUMERIC
                              ELSE calories           END,
    protein            = CASE WHEN p_fields ? 'protein'
                              THEN (p_fields->>'protein')::NUMERIC
                              ELSE protein            END,
    fat                = CASE WHEN p_fields ? 'fat'
                              THEN (p_fields->>'fat')::NUMERIC
                              ELSE fat                END,
    carbs              = CASE WHEN p_fields ? 'carbs'
                              THEN (p_fields->>'carbs')::NUMERIC
                              ELSE carbs              END,
    note               = CASE WHEN p_fields ? 'note'
                              THEN p_fields->>'note'
                              ELSE note               END,
    is_cheat_day       = CASE WHEN p_fields ? 'is_cheat_day'
                              THEN (p_fields->>'is_cheat_day')::BOOLEAN
                              ELSE is_cheat_day       END,
    is_refeed_day      = CASE WHEN p_fields ? 'is_refeed_day'
                              THEN (p_fields->>'is_refeed_day')::BOOLEAN
                              ELSE is_refeed_day      END,
    is_eating_out      = CASE WHEN p_fields ? 'is_eating_out'
                              THEN (p_fields->>'is_eating_out')::BOOLEAN
                              ELSE is_eating_out      END,
    is_travel_day      = CASE WHEN p_fields ? 'is_travel_day'
                              THEN (p_fields->>'is_travel_day')::BOOLEAN
                              ELSE is_travel_day      END,
    is_tanning_day     = CASE WHEN p_fields ? 'is_tanning_day'
                              THEN (p_fields->>'is_tanning_day')::BOOLEAN
                              ELSE is_tanning_day     END,
    is_posing_day      = CASE WHEN p_fields ? 'is_posing_day'
                              THEN (p_fields->>'is_posing_day')::BOOLEAN
                              ELSE is_posing_day      END,
    had_bowel_movement = CASE WHEN p_fields ? 'had_bowel_movement'
                              THEN (p_fields->>'had_bowel_movement')::BOOLEAN
                              ELSE had_bowel_movement END,
    training_type      = CASE WHEN p_fields ? 'training_type'
                              THEN p_fields->>'training_type'
                              ELSE training_type      END,
    work_mode          = CASE WHEN p_fields ? 'work_mode'
                              THEN p_fields->>'work_mode'
                              ELSE work_mode          END,
    leg_flag           = CASE WHEN p_fields ? 'leg_flag'
                              THEN (p_fields->>'leg_flag')::BOOLEAN
                              ELSE leg_flag           END
  WHERE log_date = p_log_date
    AND user_id = auth.uid();

  IF FOUND THEN
    RETURN;
  END IF;

  IF p_fields->>'weight' IS NULL AND (
    p_log_date <= (now() AT TIME ZONE 'Asia/Tokyo')::date OR COALESCE((p_fields->>'calories')::numeric, 0) <= 0
  ) THEN
    RAISE EXCEPTION 'new_log_requires_weight';
  END IF;

  INSERT INTO daily_logs (
    user_id,
    log_date,
    weight, calories, protein, fat, carbs, note,
    is_cheat_day, is_refeed_day, is_eating_out, is_travel_day,
    is_tanning_day, is_posing_day,
    had_bowel_movement,
    training_type, work_mode, leg_flag
  ) VALUES (
    auth.uid(),
    p_log_date,
    (p_fields->>'weight')::NUMERIC,
    (p_fields->>'calories')::NUMERIC,
    (p_fields->>'protein')::NUMERIC,
    (p_fields->>'fat')::NUMERIC,
    (p_fields->>'carbs')::NUMERIC,
    p_fields->>'note',
    COALESCE((p_fields->>'is_cheat_day')::BOOLEAN,   FALSE),
    COALESCE((p_fields->>'is_refeed_day')::BOOLEAN,  FALSE),
    COALESCE((p_fields->>'is_eating_out')::BOOLEAN,  FALSE),
    COALESCE((p_fields->>'is_travel_day')::BOOLEAN,  FALSE),
    COALESCE((p_fields->>'is_tanning_day')::BOOLEAN, FALSE),
    COALESCE((p_fields->>'is_posing_day')::BOOLEAN,  FALSE),
    (p_fields->>'had_bowel_movement')::BOOLEAN,
    p_fields->>'training_type',
    p_fields->>'work_mode',
    (p_fields->>'leg_flag')::BOOLEAN
  );
END;
$$;

-- 追記と置換を同じ版で保護する。体重・メモ等のみの保存は従来の部分更新を利用する。
CREATE OR REPLACE FUNCTION public.save_daily_nutrition_once(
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
    -- append / replace は上で正のカロリーを検証済み。予定日が到来しても状態は draft を維持する。
    IF p_fields->>'weight' IS NULL AND p_log_date <= (now() AT TIME ZONE 'Asia/Tokyo')::date THEN
      RAISE EXCEPTION 'new_log_requires_weight';
    END IF;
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
