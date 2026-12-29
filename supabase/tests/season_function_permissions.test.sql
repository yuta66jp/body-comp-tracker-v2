-- #796: シーズン関数の実効権限と日次ログ登録時の呼び出しを確認する。
-- ローカルのテスト DB でのみ実行する。

BEGIN;

DO $$
DECLARE
  v_function REGPROCEDURE;
  v_allowed_roles TEXT[];
  v_role TEXT;
BEGIN
  -- 引数型も固定し、対象関数の欠落や意図しない権限の継承も検出する。
  FOR v_function, v_allowed_roles IN
    VALUES
      ('public.sync_current_season_settings(uuid,text,text,date,numeric,text,numeric,jsonb)', '{}'),
      ('public.normalize_season_plan_overrides(jsonb,text,date)', '{}'),
      ('public.validate_season_plan_snapshot(jsonb)', '{}'),
      ('public.set_seasons_updated_at()', '{}'),
      ('public.assign_daily_log_season_id()', '{}'),
      ('public.enforce_season_lifecycle_immutability()', '{}'),
      ('public.initialize_season_plan_start_date()', '{}'),
      ('public.sync_active_season_plan_start_weight()', '{}'),
      ('public.start_or_switch_season(bigint,timestamptz,text,text,date,date,numeric,jsonb)', '{authenticated}'),
      ('public.end_active_season(bigint,timestamptz,date,jsonb)', '{authenticated}'),
      ('public.update_active_season_goal(bigint,timestamptz,date,numeric)', '{authenticated}'),
      ('public.update_active_season_plan_overrides(bigint,timestamptz,jsonb,boolean)', '{authenticated}'),
      ('public.update_active_season_plan_start(bigint,timestamptz,date)', '{authenticated}'),
      ('public.update_completed_season(bigint,timestamptz,text,text,date)', '{authenticated}'),
      ('public.resolve_season_id(uuid,date)', '{authenticated,service_role}')
  LOOP
    FOREACH v_role IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role'] LOOP
      IF has_function_privilege(v_role, v_function, 'EXECUTE')
         IS DISTINCT FROM (v_role = ANY(v_allowed_roles)) THEN
        RAISE EXCEPTION 'unexpected EXECUTE privilege for % on %', v_role, v_function;
      END IF;
    END LOOP;
  END LOOP;
END
$$;

-- トリガー関数の直接実行権限がなくても、両方の登録経路で所属が決まる。
INSERT INTO auth.users(id) VALUES ('79600000-0000-0000-0000-000000000001');
INSERT INTO seasons (
  user_id, name, phase, start_date, start_weight, target_date, target_weight, status
) VALUES (
  '79600000-0000-0000-0000-000000000001', 'test_bulk', 'Bulk',
  '1900-01-01', 70, '1900-06-30', 75, 'active'
);

SET LOCAL ROLE service_role;
INSERT INTO daily_logs(user_id, log_date, weight)
VALUES ('79600000-0000-0000-0000-000000000001', '1900-01-01', 70);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '79600000-0000-0000-0000-000000000001';
INSERT INTO daily_logs(user_id, log_date, weight)
VALUES ('79600000-0000-0000-0000-000000000001', '1900-01-02', 71);

RESET ROLE;

DO $$
BEGIN
  IF (
    SELECT COUNT(*) FROM daily_logs
    WHERE user_id = '79600000-0000-0000-0000-000000000001'
      AND season_id IS NOT NULL
  ) <> 2 THEN
    RAISE EXCEPTION 'daily log trigger did not assign both logs to the season';
  END IF;
END
$$;

ROLLBACK;
