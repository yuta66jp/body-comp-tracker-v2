-- #1322: 空の隔離 DB 専用。daily_logs は日付が主キーなので利用者ごとに日を分ける。
BEGIN;

INSERT INTO auth.users(id) VALUES
  ('13220000-0000-0000-0000-000000000001'),
  ('13220000-0000-0000-0000-000000000002');
INSERT INTO public.daily_logs(user_id, log_date, weight) VALUES
  ('13220000-0000-0000-0000-000000000001', '2026-01-03', 70),
  ('13220000-0000-0000-0000-000000000002', '2026-01-01', 71),
  ('13220000-0000-0000-0000-000000000002', '2026-01-02', 71);

-- 連携情報の確認にトークンは使用しない。
DO $$
DECLARE
  r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF has_any_column_privilege(r, 'private.google_health_connections', 'SELECT, INSERT, UPDATE')
       OR has_table_privilege(r, 'private.google_health_connections', 'DELETE, TRUNCATE') THEN
      RAISE EXCEPTION 'unexpected connection privileges for %', r;
    END IF;
  END LOOP;
END
$$;

SET LOCAL ROLE service_role;
INSERT INTO private.google_health_connections(user_id)
VALUES ('13220000-0000-0000-0000-000000000001');
DO $$
BEGIN
  UPDATE private.google_health_connections SET last_checked_at = now()
  WHERE user_id = '13220000-0000-0000-0000-000000000001';
  IF (SELECT count(*) FROM private.google_health_connections WHERE last_checked_at IS NOT NULL) <> 1 THEN
    RAISE EXCEPTION 'expected one updated connection';
  END IF;
  DELETE FROM private.google_health_connections WHERE user_id = '13220000-0000-0000-0000-000000000001';
  IF NOT FOUND THEN RAISE EXCEPTION 'expected connection removal'; END IF;
END
$$;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '13220000-0000-0000-0000-000000000002';
INSERT INTO public.google_health_daily_metrics(user_id, metric_date, step_count)
VALUES (auth.uid(), '2026-01-01', 200);

SET LOCAL ROLE anon;
SET LOCAL request.jwt.claim.sub = '';
DO $$
BEGIN
  BEGIN
    IF EXISTS (SELECT FROM public.google_health_daily_metrics) THEN
      RAISE EXCEPTION 'unexpected anonymous read';
    END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE public.google_health_daily_metrics SET step_count = 0;
    IF FOUND THEN RAISE EXCEPTION 'unexpected anonymous update'; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    DELETE FROM public.google_health_daily_metrics;
    IF FOUND THEN RAISE EXCEPTION 'unexpected anonymous delete'; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.google_health_daily_metrics(user_id, metric_date)
    VALUES ('13220000-0000-0000-0000-000000000002', '2026-01-02');
    RAISE EXCEPTION 'unexpected anonymous insert';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$$;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '13220000-0000-0000-0000-000000000001';
INSERT INTO public.google_health_daily_metrics(user_id, metric_date, step_count)
VALUES (auth.uid(), '2026-01-03', 100);
DO $$
DECLARE
  other_id CONSTANT UUID := '13220000-0000-0000-0000-000000000002';
  n INTEGER;
BEGIN
  IF (SELECT count(*) FROM public.google_health_daily_metrics) <> 1
     OR NOT EXISTS (SELECT FROM public.google_health_daily_metrics WHERE user_id = auth.uid() AND step_count = 100) THEN
    RAISE EXCEPTION 'expected only the current user metric';
  END IF;
  -- 別の利用者にも親行があり、日次値はまだ存在しない日を使う。
  BEGIN
    INSERT INTO public.google_health_daily_metrics(user_id, metric_date) VALUES (other_id, '2026-01-02');
    RAISE EXCEPTION 'unexpected insert for another user';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE public.google_health_daily_metrics SET user_id = other_id, metric_date = '2026-01-02';
    RAISE EXCEPTION 'unexpected ownership change';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  UPDATE public.google_health_daily_metrics SET step_count = 101;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 OR NOT EXISTS (SELECT FROM public.google_health_daily_metrics WHERE user_id = auth.uid() AND step_count = 101) THEN
    RAISE EXCEPTION 'expected one updated metric';
  END IF;
  DELETE FROM public.google_health_daily_metrics;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'expected one deleted metric'; END IF;
END
$$;

SET LOCAL request.jwt.claim.sub = '13220000-0000-0000-0000-000000000002';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.google_health_daily_metrics) <> 1
     OR NOT EXISTS (SELECT FROM public.google_health_daily_metrics
                    WHERE user_id = auth.uid() AND metric_date = '2026-01-01' AND step_count = 200) THEN
    RAISE EXCEPTION 'second user metric must be unchanged';
  END IF;
END
$$;

ROLLBACK;
