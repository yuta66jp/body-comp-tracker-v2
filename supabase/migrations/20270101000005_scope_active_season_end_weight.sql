-- #1223 終了時体重は旧シーズンに所属する期間内の実測に限定。開始体重の参照範囲は維持する。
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
    WHERE user_id = v_user_id AND season_id = v_active.id
      AND log_date BETWEEN v_active.start_date AND p_start_date - 1 AND weight IS NOT NULL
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

CREATE OR REPLACE FUNCTION public.end_active_season(
  p_expected_active_season_id BIGINT,
  p_expected_active_season_updated_at TIMESTAMPTZ,
  p_end_date DATE,
  p_plan_snapshot JSONB
) RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_today DATE := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Tokyo')::DATE;
  v_active public.seasons%ROWTYPE;
  v_end_weight NUMERIC;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF p_end_date IS NULL OR p_end_date > v_today THEN RAISE EXCEPTION 'season_end_date_invalid'; END IF;
  PERFORM PG_ADVISORY_XACT_LOCK(hashtextextended(v_user_id::TEXT, 742));
  SELECT * INTO v_active
  FROM public.seasons
  WHERE user_id = v_user_id AND status = 'active'
  FOR UPDATE;

  IF v_active.id IS DISTINCT FROM p_expected_active_season_id
     OR v_active.updated_at IS DISTINCT FROM p_expected_active_season_updated_at THEN
    RAISE EXCEPTION 'active_season_changed';
  END IF;
  IF v_active.id IS NULL THEN RAISE EXCEPTION 'active_season_not_found'; END IF;
  IF p_end_date < v_active.start_date THEN RAISE EXCEPTION 'season_end_date_invalid'; END IF;
  PERFORM public.validate_season_plan_snapshot(p_plan_snapshot);
  IF p_plan_snapshot->0->>'month' <> v_active.monthly_plan_start_month
     OR p_plan_snapshot->-1->>'month' <> TO_CHAR(v_active.target_date, 'YYYY-MM')
     OR ABS((p_plan_snapshot->-1->>'targetWeight')::NUMERIC - v_active.target_weight) > 0.05 THEN
    RAISE EXCEPTION 'season_plan_snapshot_invalid';
  END IF;

  SELECT weight INTO v_end_weight
  FROM public.daily_logs
  WHERE user_id = v_user_id AND season_id = v_active.id
    AND log_date BETWEEN v_active.start_date AND p_end_date AND weight IS NOT NULL
  ORDER BY log_date DESC LIMIT 1;

  UPDATE public.seasons
  SET status = 'completed', end_date = p_end_date, end_weight = v_end_weight,
      monthly_plan_snapshot = p_plan_snapshot
  WHERE id = v_active.id AND user_id = v_user_id;

  UPDATE public.daily_logs AS d
  SET season_id = public.resolve_season_id(d.user_id, d.log_date)
  WHERE d.user_id = v_user_id
    AND d.season_id IS DISTINCT FROM public.resolve_season_id(d.user_id, d.log_date);

  PERFORM public.sync_current_season_settings(
    v_user_id, NULL, NULL, NULL, NULL, NULL, NULL, NULL
  );
  RETURN v_active.id;
END;
$$;
