-- #843: 増量計画の開始日と体重、設定の同期を確認する。
BEGIN;

INSERT INTO auth.users(id) VALUES ('84300000-0000-0000-0000-000000000001');
INSERT INTO daily_logs(user_id, log_date, weight)
VALUES ('84300000-0000-0000-0000-000000000001', '1906-01-31', 75.2);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '84300000-0000-0000-0000-000000000001';

DO $$
DECLARE
  v_id BIGINT;
  v_updated_at TIMESTAMPTZ;
BEGIN
  BEGIN
    PERFORM start_or_switch_season(NULL, NULL, 'Bulk', 'Bulk', '1906-02-01', '1906-06-30', 76, NULL);
    RAISE EXCEPTION 'Bulk started with the previous day weight';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'season_plan_start_weight_missing' THEN RAISE; END IF;
  END;

  PERFORM save_daily_log_partial('1906-02-01', '{"weight":74}'::JSONB);
  v_id := start_or_switch_season(NULL, NULL, 'Bulk', 'Bulk', '1906-02-01', '1906-06-30', 76, NULL);
  IF NOT EXISTS (SELECT 1 FROM seasons WHERE id = v_id AND start_weight = 74
                 AND monthly_plan_start_date = '1906-02-01' AND monthly_plan_start_weight = 74)
     OR NOT EXISTS (SELECT 1 FROM settings WHERE key = 'monthly_plan_start_weight' AND value_num = 74) THEN
    RAISE EXCEPTION 'incorrect starting weight';
  END IF;

  PERFORM save_daily_log_partial('1906-02-01', '{"weight":73}'::JSONB);
  IF NOT EXISTS (SELECT 1 FROM seasons WHERE id = v_id AND start_weight = 74 AND monthly_plan_start_weight = 73)
     OR NOT EXISTS (SELECT 1 FROM settings WHERE key = 'monthly_plan_start_weight' AND value_num = 73) THEN
    RAISE EXCEPTION 'correction did not synchronize or changed the immutable season start';
  END IF;
  SELECT updated_at INTO v_updated_at FROM seasons WHERE id = v_id;
  PERFORM update_active_season_plan_start(v_id, v_updated_at, '1906-02-01');

  PERFORM save_daily_log_partial('1906-02-02', '{"weight":73.5}'::JSONB);
  SELECT updated_at INTO v_updated_at FROM seasons WHERE id = v_id;
  PERFORM update_active_season_plan_start(v_id, v_updated_at, '1906-02-02');
  PERFORM save_daily_log_partial('1906-02-01', '{"weight":72}'::JSONB);
  IF NOT EXISTS (SELECT 1 FROM seasons WHERE id = v_id AND monthly_plan_start_date = '1906-02-02'
                 AND monthly_plan_start_weight = 73.5)
     OR NOT EXISTS (SELECT 1 FROM settings WHERE key = 'monthly_plan_start_weight' AND value_num = 73.5) THEN
    RAISE EXCEPTION 'an older day changed the new baseline';
  END IF;
  BEGIN
    PERFORM save_daily_log_partial('1906-02-02', '{"weight":null}'::JSONB);
    RAISE EXCEPTION 'cleared active plan weight';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'season_plan_start_log_required' THEN RAISE; END IF;
  END;
END
$$;
ROLLBACK;

-- 変更前に当日未記録で開始していた増量計画。初回INSERTも同期対象。
BEGIN;
INSERT INTO auth.users(id) VALUES ('84300000-0000-0000-0000-000000000002');
INSERT INTO seasons(user_id, name, phase, start_date, start_weight, target_date, target_weight, status,
                    monthly_plan_start_month, monthly_plan_start_weight)
VALUES ('84300000-0000-0000-0000-000000000002', 'legacy', 'Bulk', '1907-02-01', 75.2,
        '1907-06-30', 76, 'active', '1907-02', 75.2);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '84300000-0000-0000-0000-000000000002';
DO $$
DECLARE
  v_season seasons%ROWTYPE;
BEGIN
  PERFORM save_daily_log_partial('1907-02-01', '{"weight":74}'::JSONB);
  SELECT * INTO STRICT v_season FROM seasons WHERE status = 'active';
  IF v_season.monthly_plan_start_weight IS DISTINCT FROM 74
     OR NOT EXISTS (SELECT 1 FROM settings WHERE key = 'monthly_plan_start_weight' AND value_num = 74) THEN
    RAISE EXCEPTION 'first insert did not synchronize both weights';
  END IF;

  -- Cutの開始時は従来どおり直近の体重を使用。新旧どちらの記録も増量計画の同期対象外。
  PERFORM start_or_switch_season(v_season.id, v_season.updated_at, 'Cut', 'Cut', '1907-03-01', '1907-05-31', 68,
    '[{"month":"1907-02","targetWeight":74,"source":"auto_redistributed","requiredDeltaKg":0,"actualWeight":74},
      {"month":"1907-06","targetWeight":76,"source":"auto_redistributed","requiredDeltaKg":0.5,"actualWeight":null}]'::JSONB);
  PERFORM save_daily_log_partial('1907-03-01', '{"weight":72}'::JSONB);
  PERFORM save_daily_log_partial('1907-03-01', '{"weight":71}'::JSONB);
  PERFORM save_daily_log_partial('1907-02-01', '{"weight":73}'::JSONB);
  IF NOT EXISTS (SELECT 1 FROM seasons WHERE id = v_season.id AND status = 'completed' AND monthly_plan_start_weight = 74)
     OR NOT EXISTS (SELECT 1 FROM seasons WHERE phase = 'Cut' AND monthly_plan_start_weight = 74)
     OR NOT EXISTS (SELECT 1 FROM settings WHERE key = 'monthly_plan_start_weight' AND value_num = 74) THEN
    RAISE EXCEPTION 'a daily edit affected a different season or Cut';
  END IF;
END
$$;
ROLLBACK;
