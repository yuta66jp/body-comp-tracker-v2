BEGIN;
INSERT INTO auth.users(id) VALUES ('12930000-0000-0000-0000-000000000001');
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '12930000-0000-0000-0000-000000000001';

DO $$
DECLARE
  d date := (now() AT TIME ZONE 'Asia/Tokyo')::date;
  req uuid := gen_random_uuid();
  rev uuid;
  r public.daily_logs%ROWTYPE;
  meal jsonb := '{"calories":10.4,"protein":0.4,"fat":0,"carbs":0.123456}';
BEGIN
  IF (SELECT count(*) FROM pg_catalog.pg_attribute
      WHERE attrelid = 'public.daily_logs'::regclass AND NOT attisdropped
        AND attname IN ('calories','protein','fat','carbs')
        AND atttypid = 'numeric'::regtype AND atttypmod = -1) <> 4 THEN
    RAISE EXCEPTION 'daily nutrition columns still restrict decimal precision';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger
      WHERE tgrelid = 'public.daily_logs'::regclass AND tgname = 'daily_logs_guard_nutrition_status'
        AND tgenabled = 'O' AND cardinality(tgattr) = 6) THEN
    RAISE EXCEPTION 'missing UPDATE OF nutrition status guard';
  END IF;

  PERFORM public.save_daily_nutrition_once(d, meal || '{"weight":70}', 'replace', gen_random_uuid(), null);
  SELECT * INTO STRICT r FROM daily_logs WHERE log_date = d;
  IF (r.calories,r.protein,r.fat,r.carbs,r.nutrition_status)
    IS DISTINCT FROM (10.4,0.4,0,0.123456,'draft'::text) THEN RAISE EXCEPTION 'new meal rounded'; END IF;
  rev := r.nutrition_revision;
  PERFORM public.save_daily_nutrition_once(d, meal, 'append', req, rev);
  IF public.save_daily_nutrition_once(d, meal, 'append', req, rev) <> 'already_applied'
    THEN RAISE EXCEPTION 'duplicate append'; END IF;
  BEGIN
    PERFORM public.save_daily_nutrition_once(d, meal, 'append', gen_random_uuid(), rev);
    RAISE EXCEPTION 'stale revision accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'nutrition_conflict' THEN RAISE; END IF; END;
  SELECT * INTO STRICT r FROM daily_logs WHERE log_date = d;
  IF (r.calories,r.protein,r.fat,r.carbs) IS DISTINCT FROM (20.8,0.8,0,0.246912)
    THEN RAISE EXCEPTION 'append not exact'; END IF;
  PERFORM public.save_daily_nutrition_once(d,
    '{"calories":20.8,"protein":0.8,"fat":0,"carbs":0.246912,"nutrition_status":"confirmed"}',
    'replace', gen_random_uuid(), r.nutrition_revision);
  SELECT * INTO STRICT r FROM daily_logs WHERE log_date = d;
  IF (r.calories,r.protein,r.fat,r.carbs,r.nutrition_status)
    IS DISTINCT FROM (20.8,0.8,0,0.246912,'confirmed'::text) THEN RAISE EXCEPTION 'replace differed'; END IF;

  PERFORM public.save_daily_log_partial(d, '{"calories":99998.9998,"protein":null,"fat":0,"carbs":1.0000001}');
  SELECT * INTO STRICT r FROM daily_logs WHERE log_date = d;
  IF r.nutrition_status IS DISTINCT FROM 'draft' THEN RAISE EXCEPTION 'status guard not restored'; END IF;
  BEGIN
    PERFORM public.save_daily_nutrition_once(d, meal || '{"calories":0.0003}', 'append', gen_random_uuid(), r.nutrition_revision);
    RAISE EXCEPTION 'overflow accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'nutrition_overflow' THEN RAISE; END IF; END;
  PERFORM public.save_daily_nutrition_once(d, meal || '{"calories":0.0002,"fat":0.000001}', 'append', gen_random_uuid(), r.nutrition_revision);
  SELECT * INTO STRICT r FROM daily_logs WHERE log_date = d;
  IF (r.calories,r.protein,r.fat,r.carbs) IS DISTINCT FROM (99999,null::numeric,0.000001,1.1234561)
    THEN RAISE EXCEPTION 'append boundary, null or zero changed'; END IF;

  PERFORM public.save_daily_nutrition_once(d+1, meal, 'replace', gen_random_uuid(), null);
  SELECT * INTO STRICT r FROM daily_logs WHERE log_date = d+1;
  IF r.weight IS NOT NULL OR (r.calories,r.protein,r.nutrition_status)
    IS DISTINCT FROM (10.4,0.4,'draft'::text) THEN RAISE EXCEPTION 'plan changed'; END IF;
  PERFORM public.save_daily_nutrition_once(d+1, '{"calories":null,"protein":null,"fat":null,"carbs":null}',
    'clear', gen_random_uuid(), r.nutrition_revision);
  SELECT * INTO STRICT r FROM daily_logs WHERE log_date = d+1;
  IF num_nonnulls(r.calories,r.protein,r.fat,r.carbs,r.nutrition_status) <> 0 THEN RAISE EXCEPTION 'plan clear failed'; END IF;
END
$$;
ROLLBACK;
