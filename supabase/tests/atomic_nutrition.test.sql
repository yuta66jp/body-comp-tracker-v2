BEGIN;
INSERT INTO auth.users(id) VALUES ('92400000-0000-0000-0000-000000000001');
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '92400000-0000-0000-0000-000000000001';

DO $$
DECLARE
  d date := (now() AT TIME ZONE 'Asia/Tokyo')::date;
  meal jsonb;
  req uuid;
  rev uuid;
  r public.daily_logs%ROWTYPE;
BEGIN
  req := gen_random_uuid();
  meal := '{"weight":70.5,"calories":342,"protein":12,"fat":6,"carbs":60,"nutrition_status":"draft"}';
  PERFORM public.save_daily_nutrition_once(d-2,meal,'replace',req,null);
  IF public.save_daily_nutrition_once(d-2,meal,'replace',req,null) <> 'already_applied'
    THEN RAISE EXCEPTION 'initial replay was not deduplicated'; END IF;
  PERFORM public.save_daily_log_partial(d-2,'{"note":"追記"}');
  SELECT * INTO STRICT r FROM daily_logs WHERE log_date=d-2;
  IF (r.calories,r.note) IS DISTINCT FROM (342,'追記'::text) THEN RAISE EXCEPTION 'initial replay changed data'; END IF;
  PERFORM public.save_daily_log_with_status(d-3,
    '{"weight":71,"calories":510,"protein":22,"fat":8,"carbs":65,"nutrition_status":"confirmed"}');
  BEGIN
    PERFORM public.save_daily_nutrition_once(d-3,meal,'replace',gen_random_uuid(),null);
    RAISE EXCEPTION 'accepted concurrent registration';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'nutrition_conflict' THEN RAISE; END IF; END;
  SELECT * INTO STRICT r FROM daily_logs WHERE log_date=d-3;
  IF (r.weight,r.calories,r.nutrition_status) IS DISTINCT FROM (71,510,'confirmed'::text)
    THEN RAISE EXCEPTION 'overwrote prior registration'; END IF;

  req := gen_random_uuid();
  meal := '{"calories":350,"protein":20,"fat":6,"carbs":54,"note":"昼"}';
  -- 体重欄が NULL 可でも、今日の新規行を食事だけで作成することはできない。
  BEGIN
    PERFORM public.save_daily_nutrition_once(d,meal,'replace',gen_random_uuid(),null);
    RAISE EXCEPTION 'accepted new meal today without weight';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'new_log_requires_weight' THEN RAISE; END IF; END;
  BEGIN
    PERFORM public.save_daily_log_partial(d,meal);
    RAISE EXCEPTION 'accepted new partial log today without weight';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'new_log_requires_weight' THEN RAISE; END IF; END;
  PERFORM public.save_daily_nutrition_once(d+1,meal,'replace',req,null);
  IF public.save_daily_nutrition_once(d+1,meal,'replace',req,null) <> 'already_applied'
    THEN RAISE EXCEPTION 'plan replay not deduplicated'; END IF;
  SELECT nutrition_revision INTO STRICT rev FROM daily_logs WHERE log_date=d+1;
  PERFORM public.save_daily_nutrition_once(d+1,meal,'append',gen_random_uuid(),rev);
  SELECT * INTO STRICT r FROM daily_logs WHERE log_date=d+1;
  IF r.weight IS NOT NULL OR r.calories IS DISTINCT FROM 700 OR r.nutrition_status IS DISTINCT FROM 'draft'
    THEN RAISE EXCEPTION 'plan became actual'; END IF;
  -- 日付到来後も入力中のまま。体重測定と食事確定を別々に行える。
  UPDATE daily_logs SET log_date=d-4 WHERE log_date=d+1;
  PERFORM public.save_daily_log_partial(d-4,'{"weight":71}');
  SELECT * INTO STRICT r FROM daily_logs WHERE log_date=d-4;
  IF r.nutrition_status IS DISTINCT FROM 'draft' THEN RAISE EXCEPTION 'unexpected confirmation'; END IF;
  PERFORM public.save_daily_nutrition_once(d-4,'{"nutrition_status":"confirmed"}','status',gen_random_uuid(),r.nutrition_revision);
  SELECT * INTO STRICT r FROM daily_logs WHERE log_date=d-4;
  IF (r.weight,r.calories,r.nutrition_status) IS DISTINCT FROM (71,700,'confirmed'::text)
    THEN RAISE EXCEPTION 'confirmation failed'; END IF;

  req := gen_random_uuid();
  PERFORM public.save_daily_log_with_status(d,
    '{"weight":70,"calories":420,"protein":22,"fat":8,"carbs":65,"nutrition_status":"confirmed"}');
  SELECT nutrition_revision INTO STRICT rev FROM daily_logs WHERE log_date=d;
  IF public.save_daily_nutrition_once(d,meal,'append',req,rev) <> 'applied'
    THEN RAISE EXCEPTION 'not applied'; END IF;
  IF public.save_daily_nutrition_once(d,meal,'append',req,rev) <> 'already_applied'
    THEN RAISE EXCEPTION 'not deduplicated'; END IF;
  SELECT * INTO STRICT r FROM daily_logs WHERE log_date=d;
  IF (r.calories,r.protein,r.fat,r.carbs,r.weight,r.note,r.nutrition_status)
    IS DISTINCT FROM (770,42,14,119,70,'昼'::text,'draft'::text) THEN RAISE EXCEPTION 'incorrect sum'; END IF;
  BEGIN
    PERFORM public.save_daily_nutrition_once(d,meal || '{"fat":0}','append',req,rev);
    RAISE EXCEPTION 'accepted changed request';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'request_reused' THEN RAISE; END IF; END;
  BEGIN
    PERFORM public.save_daily_nutrition_once(d,meal,'append',gen_random_uuid(),rev);
    RAISE EXCEPTION 'accepted stale revision';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'nutrition_conflict' THEN RAISE; END IF; END;

  PERFORM public.save_daily_nutrition_once(d,meal || '{"weight":69,"note":"夕","nutrition_status":"confirmed"}',
    'append',gen_random_uuid(),r.nutrition_revision);
  PERFORM public.save_daily_nutrition_once(d,meal,'append',req,rev);
  SELECT * INTO STRICT r FROM daily_logs WHERE log_date=d;
  IF (r.calories,r.weight,r.note,r.nutrition_status) IS DISTINCT FROM (1120,69,'夕'::text,'confirmed'::text)
    THEN RAISE EXCEPTION 'late replay changed data'; END IF;

  BEGIN
    PERFORM public.save_daily_nutrition_once(d,meal || '{"calories":99999,"weight":65}',
      'append',gen_random_uuid(),r.nutrition_revision);
    RAISE EXCEPTION 'accepted overflow';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'nutrition_overflow' THEN RAISE; END IF; END;
  IF (SELECT weight FROM daily_logs WHERE log_date=d) IS DISTINCT FROM 69 THEN RAISE EXCEPTION 'partial update'; END IF;
  PERFORM public.save_daily_nutrition_once(d,meal,'replace',gen_random_uuid(),r.nutrition_revision);
  BEGIN
    PERFORM public.save_daily_nutrition_once(d,meal,'append',gen_random_uuid(),r.nutrition_revision);
    RAISE EXCEPTION 'stale append after replacement';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'nutrition_conflict' THEN RAISE; END IF; END;

  PERFORM public.save_daily_log_partial(d,'{"protein":null,"fat":0}');
  SELECT nutrition_revision INTO STRICT rev FROM daily_logs WHERE log_date=d;
  PERFORM public.save_daily_nutrition_once(d,meal,'append',gen_random_uuid(),rev);
  SELECT * INTO STRICT r FROM daily_logs WHERE log_date=d;
  IF r.protein IS NOT NULL OR r.fat IS DISTINCT FROM 6 THEN RAISE EXCEPTION 'lost unknown or zero'; END IF;
  PERFORM public.save_daily_nutrition_once(d,'{"calories":null,"protein":null,"fat":null,"carbs":null}',
    'clear',gen_random_uuid(),r.nutrition_revision);
  SELECT nutrition_revision INTO STRICT rev FROM daily_logs WHERE log_date=d;
  PERFORM public.save_daily_nutrition_once(d,meal,'append',gen_random_uuid(),rev);
  SELECT * INTO STRICT r FROM daily_logs WHERE log_date=d;
  IF r.calories IS DISTINCT FROM 350 OR r.protein IS DISTINCT FROM 20 THEN RAISE EXCEPTION 'missing meal'; END IF;

  BEGIN
    PERFORM public.save_daily_nutrition_once(d-1,meal,'append',gen_random_uuid(),null);
    RAISE EXCEPTION 'accepted missing weight';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'new_log_requires_weight' THEN RAISE; END IF; END;
  PERFORM public.save_daily_nutrition_once(d-1,meal || '{"weight":70}','append',gen_random_uuid(),null);
  BEGIN
    PERFORM public.save_daily_nutrition_once(d,meal || '{"fat":-1}','append',gen_random_uuid(),r.nutrition_revision);
    RAISE EXCEPTION 'accepted negative delta';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'invalid_nutrition_request' THEN RAISE; END IF; END;
END
$$;
ROLLBACK;
