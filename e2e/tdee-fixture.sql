-- run-smoke.mjs が生成した一時DB・架空ユーザーだけを対象にする。既存の画面テストが終わった後に実行。
BEGIN;
SET LOCAL TIME ZONE 'Asia/Tokyo';
CREATE TEMP TABLE tdee_user ON COMMIT DROP AS
  SELECT id FROM auth.users WHERE id = :'smoke_id'::uuid AND email = 'smoke@example.invalid';
DO $$
BEGIN
  IF (SELECT count(*) FROM tdee_user) <> 1 THEN
    RAISE EXCEPTION 'Missing isolated test account';
  END IF;
END $$;

INSERT INTO private.ml_owner(user_id) SELECT id FROM tdee_user;
INSERT INTO public.settings(user_id, key, value_num, value_str)
SELECT id, key, num, str FROM tdee_user CROSS JOIN (VALUES
  ('height_cm', 172, NULL), ('age', 31, NULL), ('activity_factor', 1.55, NULL), ('sex', NULL, 'male')
) AS v(key, num, str)
ON CONFLICT (key) DO UPDATE SET value_num = EXCLUDED.value_num, value_str = EXCLUDED.value_str
WHERE settings.user_id = EXCLUDED.user_id;

INSERT INTO public.seasons(user_id, name, phase, start_date, start_weight, target_date, status, end_date, end_weight)
SELECT id, 'テスト増量期', 'Bulk', current_date - 75, 68, current_date - 20, 'completed', current_date - 31, 72
FROM tdee_user;

-- #904 の表示例B。今日の620 kcalは入力中。保存結果はUI検証専用の架空値。
CREATE TEMP TABLE tdee_days ON COMMIT DROP AS
SELECT current_date - i AS log_date, i,
  CASE WHEN i < 7 THEN 72 ELSE 72.37 END AS weight,
  COALESCE((ARRAY[620,2180,2240,2150,2100,2380,2150,1980,2050,2070,2160,2240,2250,2430,
    2350,2320,2250,2160,2190,2490,2340,2070,2140,2040,2110,2100,2010,2250,2300,2420,
    2410,2270,2290,2380,2240,2180,2240,2090,2160,2430,2510])[i+1],
    CASE WHEN i BETWEEN 31 AND 75 THEN 2890 ELSE 2200 END) AS calories,
  CASE WHEN i > 43 THEN 2650 ELSE (ARRAY[NULL,2558,2515,2560,2590,2540,2597,2703,2738,NULL,2789,2750,2810,NULL,
    2760,2810,2920,2910,2840,2790,2690,2610,2650,2750,2820,2860,2820,2690,
    2640,2550,2520,2570,2610,2690,2750,2845,2910,2940,2935,2930,2860,2790,2750,2700])[i+1] END AS burn
FROM generate_series(0, 239) AS i;

INSERT INTO public.daily_logs(user_id, log_date, weight, calories)
SELECT id, log_date, weight, calories FROM tdee_user CROSS JOIN tdee_days
ON CONFLICT (user_id, log_date) DO UPDATE
  SET log_date = EXCLUDED.log_date, weight = EXCLUDED.weight, calories = EXCLUDED.calories;

-- 既存の入力内容を変更するトリガーが動いた後に状態を確定する。
UPDATE public.daily_logs AS l
SET nutrition_status = CASE WHEN d.i = 0 THEN 'draft' WHEN d.i = 6 THEN NULL ELSE 'confirmed' END
FROM tdee_days AS d, tdee_user AS u
WHERE l.user_id = u.id AND l.log_date = d.log_date;

INSERT INTO public.analytics_cache(metric_type, payload, updated_at)
SELECT 'enriched_logs', jsonb_agg(to_jsonb(r) ORDER BY log_date), clock_timestamp()
FROM (
  SELECT log_date, weight AS weight_sma7, burn AS tdee_estimated,
    CASE WHEN count(burn) OVER w7 >= 3 THEN round(avg(burn) OVER w7) END AS avg_tdee_7d,
    CASE WHEN count(burn) OVER w14 >= 7 THEN round(avg(burn) OVER w14) END AS avg_tdee_14d,
    avg(calories) FILTER (WHERE i > 0) OVER w7 AS avg_calories_7d
  FROM tdee_days
  WINDOW w7 AS (ORDER BY log_date ROWS BETWEEN 6 PRECEDING AND CURRENT ROW),
         w14 AS (ORDER BY log_date ROWS BETWEEN 13 PRECEDING AND CURRENT ROW)
) AS r;
COMMIT;
