-- CSV 検証専用。予測テスト後の一時 DB でのみ使用する。
BEGIN;
CREATE TEMP TABLE export_owner ON COMMIT DROP AS
  SELECT u.id FROM auth.users u JOIN private.ml_owner m ON m.user_id = u.id
  WHERE u.id = :'smoke_id'::uuid AND u.email = 'smoke@example.invalid';
DO $$
BEGIN
  IF (SELECT count(*) FROM export_owner) <> 1 OR NOT EXISTS (SELECT FROM public.predictions) THEN
    RAISE EXCEPTION 'Missing isolated forecast fixture';
  END IF;
END $$;

INSERT INTO auth.users(id) VALUES ('13230000-0000-0000-0000-000000000002');
-- 日付が主キーの日次記録は別々の日に置き、同じ抽出期間で両利用者を確認する。
INSERT INTO public.daily_logs(user_id, log_date, weight, note) VALUES
  (:'smoke_id', '2020-01-01', 70, '期間外'),
  (:'smoke_id', '2020-01-02', 71, '本人の記録'),
  ('13230000-0000-0000-0000-000000000002', '2020-01-03', 72, '別の記録');
INSERT INTO public.google_health_daily_metrics(user_id, metric_date, step_count) VALUES
  (:'smoke_id', '2020-01-02', 3100),
  ('13230000-0000-0000-0000-000000000002', '2020-01-03', 4200);
INSERT INTO public.food_master(user_id, name, calories, protein, fat, carbs) VALUES
  (:'smoke_id', 'CSV用食品A', 100, 10, 0, 15),
  ('13230000-0000-0000-0000-000000000002', 'CSV用食品B', 120, 10, 0, 20);

-- アプリの許可条件は変えず、もう一人の閲覧範囲を DB 側で照合する。
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '13230000-0000-0000-0000-000000000002';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.daily_logs) <> 1
     OR NOT EXISTS (SELECT FROM public.daily_logs WHERE note = '別の記録')
     OR (SELECT count(*) FROM public.google_health_daily_metrics) <> 1
     OR NOT EXISTS (SELECT FROM public.google_health_daily_metrics WHERE step_count = 4200)
     OR (SELECT count(*) FROM public.food_master) <> 1
     OR NOT EXISTS (SELECT FROM public.food_master WHERE name = 'CSV用食品B')
     OR EXISTS (SELECT FROM public.predictions) THEN
    RAISE EXCEPTION 'Unexpected fixture visibility';
  END IF;
END $$;
COMMIT;
