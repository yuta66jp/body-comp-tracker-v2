-- #742 season lifecycle RPC integration test
-- 実行例: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/season_lifecycle.test.sql

BEGIN;

-- settings.key はsingle-user global PKのため、transaction内だけ対象mirrorを空にする。
DELETE FROM settings
WHERE key IN (
  'current_season',
  'current_phase',
  'contest_date',
  'goal_weight',
  'monthly_plan_start_month',
  'monthly_plan_start_weight',
  'monthly_plan_overrides'
);

INSERT INTO auth.users(id)
VALUES ('74200000-0000-0000-0000-000000000001');

INSERT INTO daily_logs(user_id, log_date, weight)
VALUES
  ('74200000-0000-0000-0000-000000000001', '1900-01-01', 75),
  ('74200000-0000-0000-0000-000000000001', '1900-03-01', 76),
  ('74200000-0000-0000-0000-000000000001', '1900-04-01', 77);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '74200000-0000-0000-0000-000000000001';

DO $$
DECLARE
  v_bulk_id BIGINT;
  v_bulk_updated_at TIMESTAMPTZ;
  v_cut_id BIGINT;
  v_cut_updated_at TIMESTAMPTZ;
  v_no_end_weight_id BIGINT;
  v_no_end_weight_updated_at TIMESTAMPTZ;
BEGIN
  v_bulk_id := start_or_switch_season(
    NULL,
    NULL,
    '1900_Bulk',
    'Bulk',
    '1900-01-01',
    '1900-06-30',
    80,
    NULL
  );
  SELECT updated_at INTO v_bulk_updated_at FROM seasons WHERE id = v_bulk_id;

  IF NOT EXISTS (
    SELECT 1 FROM seasons
    WHERE id = v_bulk_id
      AND status = 'active'
      AND start_weight = 75
      AND monthly_plan_start_month = '1900-01'
      AND monthly_plan_start_weight = 75
      AND monthly_plan_overrides = '[]'::JSONB
  ) THEN
    RAISE EXCEPTION 'initial season was not created with its plan baseline';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM settings
    WHERE key = 'current_phase'
      AND value_str = 'Bulk'
      AND user_id = '74200000-0000-0000-0000-000000000001'
  ) THEN
    RAISE EXCEPTION 'settings mirror was not initialized';
  END IF;

  v_cut_id := start_or_switch_season(
    v_bulk_id,
    v_bulk_updated_at,
    '1900_Cut',
    'Cut',
    '1900-04-01',
    '1900-09-30',
    68,
    '[{"month":"1900-01","targetWeight":76,"source":"auto_redistributed","requiredDeltaKg":1,"actualWeight":75},{"month":"1900-06","targetWeight":80,"source":"auto_redistributed","requiredDeltaKg":0.8,"actualWeight":null}]'::JSONB
  );
  SELECT updated_at INTO v_cut_updated_at FROM seasons WHERE id = v_cut_id;

  IF NOT EXISTS (
    SELECT 1 FROM seasons
    WHERE id = v_bulk_id
      AND status = 'completed'
      AND end_date = '1900-03-31'
      AND end_weight = 76
      AND monthly_plan_snapshot IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'previous season was not completed on the transition eve';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM seasons
    WHERE id = v_cut_id
      AND status = 'active'
      AND start_date = '1900-04-01'
      AND start_weight = 77
  ) THEN
    RAISE EXCEPTION 'next season was not created on the transition day';
  END IF;

  IF (
    SELECT COUNT(*) FROM settings
    WHERE (key, value_str) IN (
      ('current_season', '1900_Cut'),
      ('current_phase', 'Cut'),
      ('contest_date', '1900-09-30'),
      ('monthly_plan_start_month', '1900-04'),
      ('monthly_plan_overrides', '[]')
    ) OR (key, value_num) IN (
      ('goal_weight', 68),
      ('monthly_plan_start_weight', 77)
    )
  ) <> 7 THEN
    RAISE EXCEPTION 'settings mirror was not updated on season switch';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM daily_logs
    WHERE log_date = '1900-04-01'
      AND season_id = v_cut_id
  ) THEN
    RAISE EXCEPTION 'transition-day log was not reassigned to the next season';
  END IF;

  UPDATE seasons SET target_weight = 67 WHERE id = v_cut_id;
  IF EXISTS (SELECT 1 FROM seasons WHERE id = v_cut_id AND target_weight = 67) THEN
    RAISE EXCEPTION 'lifecycle column was directly overwritten';
  END IF;

  BEGIN
    PERFORM update_active_season_plan_overrides(
      v_cut_id,
      v_cut_updated_at,
      '[{"month":"1900-04","targetWeight":201}]'::JSONB,
      FALSE
    );
    RAISE EXCEPTION 'invalid plan override unexpectedly succeeded';
  EXCEPTION
    WHEN raise_exception THEN
      IF SQLERRM NOT LIKE '%season_plan_overrides_invalid%' THEN
        RAISE;
      END IF;
  END;

  PERFORM update_active_season_plan_overrides(
    v_cut_id,
    v_cut_updated_at,
    '[]'::JSONB,
    FALSE
  );
  SELECT updated_at INTO v_cut_updated_at FROM seasons WHERE id = v_cut_id;

  BEGIN
    PERFORM update_active_season_goal(
      v_cut_id,
      v_cut_updated_at - INTERVAL '1 second',
      '1900-10-31',
      67.5
    );
    RAISE EXCEPTION 'stale updated_at unexpectedly changed the active season';
  EXCEPTION
    WHEN raise_exception THEN
      IF SQLERRM NOT LIKE '%active_season_changed%' THEN
        RAISE;
      END IF;
  END;

  -- 同じrequestの二重送信は期待したactive idが変わり、transaction全体がno-opになる。
  BEGIN
    PERFORM start_or_switch_season(
      v_bulk_id,
      v_bulk_updated_at,
      '1900_Cut',
      'Cut',
      '1900-04-01',
      '1900-09-30',
      68,
      '[{"month":"1900-01","targetWeight":76,"source":"auto_redistributed","requiredDeltaKg":1,"actualWeight":75},{"month":"1900-06","targetWeight":80,"source":"auto_redistributed","requiredDeltaKg":0.8,"actualWeight":null}]'::JSONB
    );
    RAISE EXCEPTION 'duplicate transition unexpectedly succeeded';
  EXCEPTION
    WHEN raise_exception THEN
      IF SQLERRM NOT LIKE '%active_season_changed%' THEN
        RAISE;
      END IF;
  END;

  IF (SELECT COUNT(*) FROM seasons WHERE status = 'active') <> 1
     OR (SELECT COUNT(*) FROM seasons) <> 2 THEN
    RAISE EXCEPTION 'duplicate request left a partial season state';
  END IF;

  BEGIN
    PERFORM update_active_season_goal(v_bulk_id, v_bulk_updated_at, '1900-12-31', 66);
    RAISE EXCEPTION 'stale goal update unexpectedly changed the next season';
  EXCEPTION
    WHEN raise_exception THEN
      IF SQLERRM NOT LIKE '%active_season_changed%' THEN
        RAISE;
      END IF;
  END;

  PERFORM update_active_season_goal(v_cut_id, v_cut_updated_at, '1900-10-31', 67.5);
  SELECT updated_at INTO v_cut_updated_at FROM seasons WHERE id = v_cut_id;
  IF NOT EXISTS (
    SELECT 1 FROM seasons
    WHERE id = v_cut_id
      AND target_date = '1900-10-31'
      AND target_weight = 67.5
  ) OR NOT EXISTS (
    SELECT 1 FROM settings
    WHERE key = 'goal_weight'
      AND value_num = 67.5
  ) THEN
    RAISE EXCEPTION 'goal update did not update season and settings atomically';
  END IF;

  PERFORM end_active_season(
    v_cut_id,
    v_cut_updated_at,
    '1900-05-01',
    '[{"month":"1900-04","targetWeight":70,"source":"auto_redistributed","requiredDeltaKg":-7,"actualWeight":77},{"month":"1900-10","targetWeight":67.5,"source":"auto_redistributed","requiredDeltaKg":-0.5,"actualWeight":null}]'::JSONB
  );
  IF EXISTS (SELECT 1 FROM seasons WHERE status = 'active') THEN
    RAISE EXCEPTION 'season remained active after explicit end';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM seasons
    WHERE id = v_cut_id
      AND status = 'completed'
      AND end_date = '1900-05-01'
      AND end_weight = 77
      AND JSONB_ARRAY_LENGTH(monthly_plan_snapshot) = 2
  ) THEN
    RAISE EXCEPTION 'season end did not preserve the latest end weight';
  END IF;
  IF (
    SELECT COUNT(*) FROM settings
    WHERE key IN (
      'current_season', 'current_phase', 'contest_date', 'goal_weight',
      'monthly_plan_start_month', 'monthly_plan_start_weight', 'monthly_plan_overrides'
    )
      AND value_str IS NULL
      AND value_num IS NULL
  ) <> 7 THEN
    RAISE EXCEPTION 'current settings were not cleared after season end';
  END IF;

  DELETE FROM seasons WHERE id = v_cut_id;
  IF NOT EXISTS (
    SELECT 1 FROM seasons
    WHERE id = v_cut_id
      AND status = 'completed'
      AND monthly_plan_snapshot IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'completed season snapshot was directly deleted';
  END IF;

  -- #843: Bulkは起点の実測が必須。終了体重なしの検証には直近値で開始できるCutを使う。
  v_no_end_weight_id := start_or_switch_season(
    NULL,
    NULL,
    '1901_Cut',
    'Cut',
    '1901-01-01',
    '1901-06-30',
    80,
    NULL
  );
  SELECT updated_at INTO v_no_end_weight_updated_at FROM seasons WHERE id = v_no_end_weight_id;
  -- 前季の実測は残したまま。開始値は引き継げても終了体重には含めない。
  IF (SELECT start_weight FROM seasons WHERE id = v_no_end_weight_id) IS DISTINCT FROM 77 THEN
    RAISE EXCEPTION 'Cut should retain the previous starting measurement';
  END IF;
  PERFORM end_active_season(
    v_no_end_weight_id,
    v_no_end_weight_updated_at,
    '1901-02-01',
    '[{"month":"1901-01","targetWeight":78,"source":"auto_redistributed","requiredDeltaKg":1,"actualWeight":null},{"month":"1901-06","targetWeight":80,"source":"auto_redistributed","requiredDeltaKg":0.4,"actualWeight":null}]'::JSONB
  );
  IF NOT EXISTS (
    SELECT 1 FROM seasons
    WHERE id = v_no_end_weight_id
      AND status = 'completed'
      AND end_weight IS NULL
  ) THEN
    RAISE EXCEPTION 'season end must allow a missing end weight';
  END IF;

  v_no_end_weight_id := start_or_switch_season(
    NULL, NULL, '1901_Empty', 'Cut', '1901-03-01', '1901-03-31', 73, NULL
  );
  SELECT updated_at INTO v_no_end_weight_updated_at FROM seasons WHERE id = v_no_end_weight_id;
  v_cut_id := start_or_switch_season(
    v_no_end_weight_id, v_no_end_weight_updated_at, '1901_Next', 'Cut', '1901-03-02', '1901-03-31', 72,
    '[{"month":"1901-03","targetWeight":73,"source":"auto_redistributed","requiredDeltaKg":-4,"actualWeight":null}]'::JSONB
  );
  IF NOT EXISTS (
    SELECT 1 FROM seasons WHERE id = v_no_end_weight_id AND end_date = '1901-03-01' AND end_weight IS NULL
  ) THEN
    RAISE EXCEPTION 'switch must exclude measurements before the previous season';
  END IF;
  SELECT updated_at INTO v_cut_updated_at FROM seasons WHERE id = v_cut_id;
  PERFORM end_active_season(v_cut_id, v_cut_updated_at, '1901-03-02',
    '[{"month":"1901-03","targetWeight":72,"source":"auto_redistributed","requiredDeltaKg":-5,"actualWeight":null}]'::JSONB
  );

  BEGIN
    PERFORM start_or_switch_season(
      NULL,
      NULL,
      '1899_Cut',
      'Cut',
      '1899-01-01',
      '1899-12-31',
      68,
      NULL
    );
    RAISE EXCEPTION 'season without start weight unexpectedly succeeded';
  EXCEPTION
    WHEN raise_exception THEN
      IF SQLERRM NOT LIKE '%season_start_weight_missing%' THEN
        RAISE;
      END IF;
  END;
END
$$;

RESET ROLE;

-- RPC ownerや管理経路からでも、識別情報と完了済み履歴は直接変更できない。
INSERT INTO seasons (
  user_id,
  name,
  phase,
  start_date,
  start_weight,
  target_date,
  target_weight,
  status,
  monthly_plan_start_month,
  monthly_plan_start_weight,
  monthly_plan_overrides
) VALUES (
  '74200000-0000-0000-0000-000000000001',
  '1902_Immutable',
  'Cut',
  '1902-01-01',
  70,
  '1902-06-30',
  65,
  'active',
  '1902-01',
  70,
  '[]'::JSONB
);

DO $$
BEGIN
  BEGIN
    UPDATE seasons SET phase = 'Bulk' WHERE name = '1902_Immutable';
    RAISE EXCEPTION 'active season phase was directly overwritten';
  EXCEPTION
    WHEN raise_exception THEN
      IF SQLERRM NOT LIKE '%season_identity_immutable%' THEN
        RAISE;
      END IF;
  END;

  UPDATE seasons
     SET status = 'completed', end_date = '1902-06-30'
   WHERE name = '1902_Immutable';

  BEGIN
    UPDATE seasons SET target_weight = 64 WHERE name = '1902_Immutable';
    RAISE EXCEPTION 'completed season was directly overwritten';
  EXCEPTION
    WHEN raise_exception THEN
      IF SQLERRM NOT LIKE '%completed_season_read_only%' THEN
        RAISE;
      END IF;
  END;
END
$$;

ROLLBACK;
