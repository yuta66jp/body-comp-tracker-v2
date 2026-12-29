-- #842: 終了日を変えない訂正は確定済みの体重・実績を維持する。
-- 期間変更時は所属する日次体重を優先し、ない場合のみ同じシーズンの履歴を使う。
-- CREATE OR REPLACE で既存の実行権限を維持する。
CREATE OR REPLACE FUNCTION public.update_completed_season(
  p_expected_completed_season_id BIGINT,
  p_expected_completed_season_updated_at TIMESTAMPTZ,
  p_name TEXT,
  p_phase TEXT,
  p_end_date DATE
) RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_today DATE := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Tokyo')::DATE;
  v_season public.seasons%ROWTYPE;
  v_next_start_date DATE;
  v_end_weight NUMERIC;
  v_snapshot JSONB;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF p_name IS NULL OR BTRIM(p_name) = '' OR CHAR_LENGTH(BTRIM(p_name)) > 100 THEN
    RAISE EXCEPTION 'season_name_invalid';
  END IF;
  IF p_phase NOT IN ('Cut', 'Bulk') THEN RAISE EXCEPTION 'season_phase_invalid'; END IF;
  IF p_end_date IS NULL OR p_end_date > v_today THEN
    RAISE EXCEPTION 'completed_season_end_date_invalid';
  END IF;

  PERFORM PG_ADVISORY_XACT_LOCK(hashtextextended(v_user_id::TEXT, 753));

  SELECT * INTO v_season
  FROM public.seasons
  WHERE id = p_expected_completed_season_id
    AND user_id = v_user_id
    AND status = 'completed'
  FOR UPDATE;

  IF v_season.id IS NULL THEN RAISE EXCEPTION 'completed_season_not_found'; END IF;
  IF v_season.updated_at IS DISTINCT FROM p_expected_completed_season_updated_at THEN
    RAISE EXCEPTION 'completed_season_changed';
  END IF;
  IF p_end_date < v_season.start_date THEN
    RAISE EXCEPTION 'completed_season_end_date_invalid';
  END IF;

  SELECT start_date INTO v_next_start_date
  FROM public.seasons
  WHERE user_id = v_user_id
    AND start_date > v_season.start_date
  ORDER BY start_date, id
  LIMIT 1;

  IF v_next_start_date IS NOT NULL AND p_end_date >= v_next_start_date THEN
    RAISE EXCEPTION 'completed_season_period_overlap';
  END IF;

  IF p_end_date < v_season.end_date
     AND EXISTS (
       SELECT 1
       FROM public.career_logs
       WHERE user_id = v_user_id
         AND season_id = v_season.id
         AND log_date > p_end_date
         AND log_date <= v_season.end_date
     ) THEN
    RAISE EXCEPTION 'completed_season_career_log_out_of_range';
  END IF;

  IF p_end_date = v_season.end_date THEN
    v_end_weight := v_season.end_weight;
  ELSE
    -- 延長で新たに所属する未割当の日次ログも候補に含める。
    SELECT weight INTO v_end_weight
    FROM public.daily_logs
    WHERE user_id = v_user_id
      AND log_date BETWEEN v_season.start_date AND p_end_date
      AND (season_id = v_season.id OR (season_id IS NULL AND log_date > v_season.end_date))
      AND weight IS NOT NULL
    ORDER BY log_date DESC
    LIMIT 1;

    IF v_end_weight IS NULL THEN
      -- 履歴にも対象の体重がなければ、期間外から補わず未記録とする。
      SELECT weight INTO v_end_weight
      FROM public.career_logs
      WHERE user_id = v_user_id
        AND season_id = v_season.id
        AND log_date BETWEEN v_season.start_date AND p_end_date
        AND weight IS NOT NULL
      ORDER BY log_date DESC, id DESC
      LIMIT 1;
    END IF;
  END IF;

  IF p_end_date = v_season.end_date OR v_season.monthly_plan_snapshot IS NULL THEN
    v_snapshot := v_season.monthly_plan_snapshot;
  ELSE
    SELECT JSONB_AGG(
      JSONB_SET(
        entry.value,
        '{actualWeight}',
        COALESCE(
          (
            SELECT TO_JSONB(d.weight)
            FROM public.daily_logs AS d
            WHERE d.user_id = v_user_id
              AND (d.season_id = v_season.id OR (d.season_id IS NULL AND d.log_date > v_season.end_date))
              AND d.weight IS NOT NULL
              AND d.log_date >= v_season.start_date
              AND d.log_date <= p_end_date
              AND d.log_date >= TO_DATE(entry.value->>'month' || '-01', 'YYYY-MM-DD')
              AND d.log_date < (TO_DATE(entry.value->>'month' || '-01', 'YYYY-MM-DD') + INTERVAL '1 month')::DATE
            ORDER BY d.log_date DESC
            LIMIT 1
          ),
          'null'::JSONB
        ),
        TRUE
      )
      ORDER BY entry.ordinality
    ) INTO v_snapshot
    FROM JSONB_ARRAY_ELEMENTS(v_season.monthly_plan_snapshot)
      WITH ORDINALITY AS entry(value, ordinality);
  END IF;

  PERFORM SET_CONFIG('app.completed_season_edit_id', v_season.id::TEXT, TRUE);
  UPDATE public.seasons
  SET name = BTRIM(p_name),
      phase = p_phase,
      end_date = p_end_date,
      end_weight = v_end_weight,
      monthly_plan_snapshot = v_snapshot
  WHERE id = v_season.id
    AND user_id = v_user_id;
  PERFORM SET_CONFIG('app.completed_season_edit_id', '', TRUE);

  UPDATE public.daily_logs AS d
  SET season_id = public.resolve_season_id(d.user_id, d.log_date)
  WHERE d.user_id = v_user_id
    AND d.log_date > LEAST(v_season.end_date, p_end_date)
    AND d.log_date <= GREATEST(v_season.end_date, p_end_date)
    AND (d.season_id = v_season.id OR d.season_id IS NULL)
    AND d.season_id IS DISTINCT FROM public.resolve_season_id(d.user_id, d.log_date);

  RETURN v_season.id;
END;
$$;
