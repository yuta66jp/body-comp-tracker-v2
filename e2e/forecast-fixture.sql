-- 既存の write / TDEE 検証後、一時DBの架空ユーザーに限って使用する。
BEGIN;
SET LOCAL TIME ZONE 'Asia/Tokyo';
CREATE TEMP TABLE forecast_user ON COMMIT DROP AS
  SELECT id FROM auth.users WHERE id = :'smoke_id'::uuid AND email = 'smoke@example.invalid';
DO $$
BEGIN
  IF (SELECT count(*) FROM forecast_user) <> 1 THEN
    RAISE EXCEPTION 'Missing isolated test account';
  END IF;
END $$;
INSERT INTO private.ml_owner(user_id) SELECT id FROM forecast_user ON CONFLICT DO NOTHING;

-- 12週のうち直近4週が例B。日曜以外の直近起点は未確定のままにする。
WITH days AS (
  SELECT n, date_trunc('week', current_date)::date - 36 - 7*n AS d
  FROM generate_series(0,11) n
  UNION ALL SELECT -1, current_date - (extract(isodow FROM current_date) = 7)::integer
), inputs AS (
  SELECT d, n, h, (ARRAY[-0.30,0.60,0.20,-0.10])[mod(greatest(n,0),4)+1] AS delta,
    '{"role":"candidate","status":"ready","version":"weekly-v1","config":{},"value":70.55}'::jsonb AS candidate
  FROM days CROSS JOIN (VALUES (7),(14),(30)) horizon(h)
)
INSERT INTO public.forecast_weeks(user_id, origin, horizon, cutoff, input_version, definition, observed_until,
  trained_until, week_start, week_end, representative, context, mode, models)
SELECT id,d,h,d+time '03:00','fixture','weekly-v1',d,d,d+h-6,d+h, n>=0,
  jsonb_build_object('season',jsonb_build_object('id', CASE WHEN n < 4 THEN 1 ELSE 2 END,
    'name', CASE WHEN n < 4 THEN '検証シーズン' ELSE repeat('長いシーズン名',8) END,
    'phase','Cut','start_date', d-60, 'target_date', d+100, 'target_weight',69,
    'monthly_plan_start_date',d-60,'monthly_plan_start_month',to_char(d-60,'YYYY-MM'),
    'monthly_plan_start_weight',70.1,'monthly_plan_overrides',
    jsonb_build_array(jsonb_build_object('month',to_char(d+35,'YYYY-MM'),'targetWeight',70.1)))),
  'served',jsonb_build_object(
    CASE WHEN h=7 THEN 'theta_k' ELSE 'k_mean' END,
    candidate || jsonb_build_object('role','primary','value',70.5+delta,'config',
      jsonb_build_object('weights',CASE WHEN h=7 THEN '{"theta":0.5,"kalman":0.5}'::jsonb
        ELSE '{"kalman":0.5,"mean":0.5}'::jsonb END)),
    'mean',candidate || '{"role":"baseline","value":71.0}'::jsonb,
    'np',CASE WHEN n=1 THEN (candidate-'value') || '{"status":"failed","reason":"missing"}'::jsonb
      ELSE candidate || '{"value":70.51}'::jsonb END,
    CASE WHEN h=7 THEN 'hybrid' ELSE 'k_holt' END,candidate)
    || CASE WHEN h=30 THEN jsonb_build_object('k_local',candidate) ELSE '{}'::jsonb END
FROM forecast_user CROSS JOIN inputs;

-- 各日1回ずつ進捗を保存し、8版で初回確定。翌週予測の直近から2件目だけ9版で実測を訂正する。
WITH targets AS (
  SELECT *, horizon = 7 AND origin = date_trunc('week', current_date)::date-43 AS corrected
  FROM public.forecast_weeks WHERE user_id = (SELECT id FROM forecast_user)
    AND input_version = 'fixture' AND representative
)
INSERT INTO public.forecast_week_scores(user_id,forecast_id,week_start,week_end,revision,actual_version,
  scored_at,valid_days,missing,actual,events,phase,status)
SELECT user_id,id,week_start,week_end,n,'fixture-'||n,week_start+n-1,least(n,7),
  ARRAY(SELECT week_start+i FROM generate_series(n,6) i),
  CASE WHEN n <= 7 THEN NULL WHEN n = 8 AND corrected THEN 70.4 ELSE 70.5 END,
  CASE WHEN origin = date_trunc('week', current_date)::date-36 THEN ARRAY['travel'] ELSE '{}' END,
  jsonb_build_object('season_id',context#>'{season,id}','name',context#>'{season,name}',
    'transition',origin = date_trunc('week', current_date)::date-36),
  CASE WHEN n <= 7 THEN 'pending' ELSE 'scored' END
FROM targets CROSS JOIN generate_series(1,9) n
WHERE n <= 8 OR corrected
ORDER BY id,n;

-- 既存の日別系列と、比較可能な対象日を持つ2種類の過去検証。
INSERT INTO public.predictions(ds,yhat,model_version)
SELECT current_date + i, 70.2, 'test' FROM generate_series(1,180) i;

CREATE TEMP TABLE past_ids ON COMMIT DROP AS
SELECT gen_random_uuid() AS id, series FROM (VALUES ('daily'), ('sma7')) v(series);
INSERT INTO public.forecast_backtest_runs(id,model_name,horizons,train_min_date,train_max_date,config)
SELECT id,'all','{7}',current_date-90,current_date-1,
  jsonb_build_object('series_type',series,'sma7_min_periods',7,'manual_event_periods','[]'::jsonb,
    'recovery_days',2,'long_event_threshold',3,'long_event_recovery_days',2)
FROM past_ids;
INSERT INTO public.forecast_backtest_metrics(run_id,model_name,horizon_days,mae,rmse,bias,n_predictions,n_total)
SELECT id,model,7,0.5,0.5,0.5,1,1 FROM past_ids CROSS JOIN (VALUES ('Naive'),('MovingAverage7d')) v(model);
INSERT INTO public.forecast_backtest_predictions(run_id,model_name,forecast_origin_date,target_date,horizon_days,
  predicted_weight,actual_weight,error,abs_error,squared_error)
SELECT id,model,current_date-9,current_date-2,7,70.5,70,0.5,0.5,0.25
FROM past_ids CROSS JOIN (VALUES ('Naive'),('MovingAverage7d')) v(model);
COMMIT;
