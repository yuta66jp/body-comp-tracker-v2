-- #843: 新規のBulkは開始日の実測を必須とする。Cutの開始体重と既存の実行権限は維持する。
CREATE OR REPLACE FUNCTION public.start_or_switch_season(
  p_expected_active_season_id BIGINT,
  p_expected_active_season_updated_at TIMESTAMPTZ,
  p_name TEXT,
  p_phase TEXT,
  p_start_date DATE,
  p_target_date DATE,
  p_target_weight NUMERIC,
  p_previous_plan_snapshot JSONB
) RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_today DATE := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Tokyo')::DATE;
  v_active public.seasons%ROWTYPE;
  v_start_weight NUMERIC;
  v_end_weight NUMERIC;
  v_new_season_id BIGINT;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF p_name IS NULL OR BTRIM(p_name) = '' THEN RAISE EXCEPTION 'season_name_required'; END IF;
  IF p_phase NOT IN ('Cut', 'Bulk') THEN RAISE EXCEPTION 'season_phase_invalid'; END IF;
  IF p_start_date IS NULL OR p_start_date > v_today THEN RAISE EXCEPTION 'season_start_date_invalid'; END IF;
  IF p_target_date IS NULL OR p_target_date < p_start_date THEN RAISE EXCEPTION 'season_target_date_invalid'; END IF;
  IF p_target_weight IS NULL OR p_target_weight < 20 OR p_target_weight > 200 THEN
    RAISE EXCEPTION 'season_target_weight_invalid';
  END IF;

  PERFORM PG_ADVISORY_XACT_LOCK(hashtextextended(v_user_id::TEXT, 742));
  SELECT * INTO v_active
  FROM public.seasons
  WHERE user_id = v_user_id AND status = 'active'
  FOR UPDATE;

  IF v_active.id IS DISTINCT FROM p_expected_active_season_id
     OR v_active.updated_at IS DISTINCT FROM p_expected_active_season_updated_at THEN
    RAISE EXCEPTION 'active_season_changed';
  END IF;
  IF v_active.id IS NOT NULL AND p_start_date <= v_active.start_date THEN
    RAISE EXCEPTION 'season_switch_date_invalid';
  END IF;

  IF p_phase = 'Bulk' THEN
    SELECT weight INTO v_start_weight
    FROM public.daily_logs
    WHERE user_id = v_user_id AND log_date = p_start_date
    FOR UPDATE;
    IF v_start_weight IS NULL THEN RAISE EXCEPTION 'season_plan_start_weight_missing'; END IF;
  ELSE
    SELECT weight INTO v_start_weight
    FROM public.daily_logs
    WHERE user_id = v_user_id AND log_date <= p_start_date AND weight IS NOT NULL
    ORDER BY log_date DESC LIMIT 1;
    IF v_start_weight IS NULL THEN RAISE EXCEPTION 'season_start_weight_missing'; END IF;
  END IF;

  IF v_active.id IS NULL THEN
    IF p_previous_plan_snapshot IS NOT NULL THEN RAISE EXCEPTION 'season_plan_snapshot_invalid'; END IF;
  ELSE
    PERFORM public.validate_season_plan_snapshot(p_previous_plan_snapshot);
    IF p_previous_plan_snapshot->0->>'month' <> v_active.monthly_plan_start_month
       OR p_previous_plan_snapshot->-1->>'month' <> TO_CHAR(v_active.target_date, 'YYYY-MM')
       OR ABS((p_previous_plan_snapshot->-1->>'targetWeight')::NUMERIC - v_active.target_weight) > 0.05 THEN
      RAISE EXCEPTION 'season_plan_snapshot_invalid';
    END IF;
    SELECT weight INTO v_end_weight
    FROM public.daily_logs
    WHERE user_id = v_user_id AND log_date <= p_start_date - 1 AND weight IS NOT NULL
    ORDER BY log_date DESC LIMIT 1;

    UPDATE public.seasons
    SET status = 'completed',
        end_date = p_start_date - 1,
        end_weight = v_end_weight,
        monthly_plan_snapshot = p_previous_plan_snapshot
    WHERE id = v_active.id AND user_id = v_user_id;
  END IF;

  INSERT INTO public.seasons (
    user_id, name, phase, start_date, start_weight, target_date, target_weight,
    status, monthly_plan_start_month, monthly_plan_start_weight,
    monthly_plan_overrides, monthly_plan_snapshot
  ) VALUES (
    v_user_id, BTRIM(p_name), p_phase, p_start_date, v_start_weight,
    p_target_date, p_target_weight, 'active', TO_CHAR(p_start_date, 'YYYY-MM'),
    v_start_weight, '[]'::JSONB, NULL
  ) RETURNING id INTO v_new_season_id;

  UPDATE public.daily_logs AS d
  SET season_id = public.resolve_season_id(d.user_id, d.log_date)
  WHERE d.user_id = v_user_id
    AND d.season_id IS DISTINCT FROM public.resolve_season_id(d.user_id, d.log_date);

  PERFORM public.sync_current_season_settings(
    v_user_id, BTRIM(p_name), p_phase, p_target_date, p_target_weight,
    TO_CHAR(p_start_date, 'YYYY-MM'), v_start_weight, '[]'::JSONB
  );
  RETURN v_new_season_id;
END;
$$;

-- シーズン開始時の記録は固定し、進行中の増量計画の起点と対応する設定だけを同期する。
CREATE OR REPLACE FUNCTION public.sync_active_season_plan_start_weight()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_season_id BIGINT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (
      SELECT 1 FROM public.seasons
      WHERE user_id = OLD.user_id
        AND status = 'active'
        AND phase = 'Bulk'
        AND monthly_plan_start_date = OLD.log_date
    ) THEN
      RAISE EXCEPTION 'season_plan_start_log_required';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.weight IS NOT DISTINCT FROM OLD.weight THEN
    RETURN NEW;
  END IF;

  SELECT id INTO v_season_id
  FROM public.seasons
  WHERE user_id = NEW.user_id
    AND status = 'active'
    AND phase = 'Bulk'
    AND monthly_plan_start_date = NEW.log_date
    AND (NEW.season_id IS NULL OR id = NEW.season_id)
  FOR UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF NEW.weight IS NULL THEN RAISE EXCEPTION 'season_plan_start_log_required'; END IF;

  UPDATE public.seasons
  SET monthly_plan_start_weight = NEW.weight
  WHERE id = v_season_id AND user_id = NEW.user_id;

  -- settings.key は全体で一意。既存のシーズン同期と同じ所有者チェックを行う。
  INSERT INTO public.settings AS current_settings (key, value_num, value_str, user_id)
  VALUES ('monthly_plan_start_weight', NEW.weight, NULL, NEW.user_id)
  ON CONFLICT (key) DO UPDATE
    SET value_num = EXCLUDED.value_num, value_str = NULL, user_id = EXCLUDED.user_id
    WHERE current_settings.user_id IS NULL OR current_settings.user_id = EXCLUDED.user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'season_settings_owner_conflict'; END IF;

  RETURN NEW;
END;
$$;

-- 旧仕様で当日未記録のまま開始した計画も、実際に初回登録が成功した時点で同期する。
-- UPDATE・DELETE の既存トリガーは維持し、競合して挿入されなかった行は拾わない。
CREATE TRIGGER daily_logs_insert_active_season_plan_start_weight
AFTER INSERT ON public.daily_logs
FOR EACH ROW WHEN (NEW.weight IS NOT NULL)
EXECUTE FUNCTION public.sync_active_season_plan_start_weight();
