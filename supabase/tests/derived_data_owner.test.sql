-- #797: 空のローカルテスト DB にだけ実行する。実在の利用者・結果は参照しない。
BEGIN;

INSERT INTO auth.users(id) VALUES
  ('79700000-0000-0000-0000-000000000001'),
  ('79700000-0000-0000-0000-000000000002');

-- 所有者を登録する前からある結果。保存形式、キー、関連は従来どおり。
SET LOCAL ROLE service_role;
INSERT INTO public.predictions(ds, yhat, model_version) VALUES ('2026-01-08', 70, 'test');
INSERT INTO public.analytics_cache(metric_type, payload) VALUES ('enriched_logs', '[]');
INSERT INTO public.forecast_backtest_runs(id, model_name, horizons)
VALUES ('79700000-0000-0000-0000-000000000003', 'all', '{7}');
INSERT INTO public.forecast_backtest_metrics(run_id, model_name, horizon_days, mae, rmse)
VALUES ('79700000-0000-0000-0000-000000000003', 'Naive', 7, 0.5, 0.5);
INSERT INTO public.forecast_backtest_predictions(
  run_id, model_name, forecast_origin_date, target_date, horizon_days,
  predicted_weight, actual_weight, error, abs_error, squared_error
) VALUES (
  '79700000-0000-0000-0000-000000000003', 'Naive', '2026-01-01', '2026-01-08', 7,
  70.5, 70, 0.5, 0.5, 0.25
);
DO $$
BEGIN
  IF public.get_ml_owner_id() IS NOT NULL THEN
    RAISE EXCEPTION 'no owner should be inferred';
  END IF;
END
$$;
RESET ROLE;

CREATE FUNCTION pg_temp.assert_derived_rows(expected INTEGER) RETURNS VOID
LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE
  t REGCLASS;
  n INTEGER;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'public.predictions'::regclass, 'public.analytics_cache'::regclass,
    'public.forecast_backtest_runs'::regclass, 'public.forecast_backtest_metrics'::regclass,
    'public.forecast_backtest_predictions'::regclass
  ] LOOP
    IF has_table_privilege(t, 'INSERT, UPDATE, DELETE, TRUNCATE') THEN
      RAISE EXCEPTION 'unexpected write access to % for %', t, current_user;
    END IF;
    BEGIN
      EXECUTE format('SELECT count(*) FROM %s', t) INTO n;
      IF current_user = 'anon' OR n <> expected THEN
        RAISE EXCEPTION 'unexpected read access to % for %: % rows', t, current_user, n;
      END IF;
    EXCEPTION WHEN insufficient_privilege THEN
      IF current_user <> 'anon' THEN RAISE; END IF;
    END;
  END LOOP;
END
$$;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '79700000-0000-0000-0000-000000000001';
SELECT pg_temp.assert_derived_rows(0);
RESET ROLE;

INSERT INTO private.ml_owner(user_id) VALUES ('79700000-0000-0000-0000-000000000001');
DO $$
DECLARE
  r TEXT;
BEGIN
  BEGIN
    INSERT INTO private.ml_owner(user_id) VALUES ('79700000-0000-0000-0000-000000000002');
    RAISE EXCEPTION 'second owner accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF has_table_privilege(r, 'private.ml_owner', 'INSERT, UPDATE, DELETE, TRUNCATE')
       OR has_table_privilege(r, 'private.ml_owner', 'SELECT') <> (r = 'service_role')
       OR has_function_privilege(r, 'public.get_ml_owner_id()', 'EXECUTE') <> (r = 'service_role')
       OR has_function_privilege(r, 'private.is_ml_owner()', 'EXECUTE') <> (r = 'authenticated') THEN
      RAISE EXCEPTION 'unexpected owner privileges for %', r;
    END IF;
  END LOOP;
END
$$;

SET LOCAL ROLE service_role;
DO $$
BEGIN
  IF public.get_ml_owner_id() IS DISTINCT FROM '79700000-0000-0000-0000-000000000001'::uuid THEN
    RAISE EXCEPTION 'batch did not resolve the configured owner';
  END IF;
END
$$;
INSERT INTO public.predictions(ds, yhat, model_version) VALUES ('2026-01-08', 70.5, 'test')
ON CONFLICT (ds) DO UPDATE SET yhat = excluded.yhat;
INSERT INTO public.analytics_cache(metric_type, payload)
VALUES ('enriched_logs', '[{"log_date":"2026-01-01","tdee_estimated":2300}]')
ON CONFLICT (metric_type) DO UPDATE SET payload = excluded.payload;

SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_derived_rows(1);
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM public.predictions WHERE ds = '2026-01-08' AND yhat = 70.5)
     OR NOT EXISTS (SELECT FROM public.analytics_cache WHERE payload #>> '{0,tdee_estimated}' = '2300')
     OR NOT EXISTS (
       SELECT FROM public.forecast_backtest_runs r
       JOIN public.forecast_backtest_metrics m ON m.run_id = r.id
       JOIN public.forecast_backtest_predictions p ON p.run_id = r.id
       WHERE m.mae = 0.5 AND p.predicted_weight = 70.5 AND p.actual_weight = 70
     ) THEN
    RAISE EXCEPTION 'owner results changed';
  END IF;
END
$$;

SET LOCAL request.jwt.claim.sub = '79700000-0000-0000-0000-000000000002';
SELECT pg_temp.assert_derived_rows(0);
SET LOCAL request.jwt.claim.sub = '';
SELECT pg_temp.assert_derived_rows(0);
SET LOCAL ROLE anon;
SELECT pg_temp.assert_derived_rows(0);

ROLLBACK;
