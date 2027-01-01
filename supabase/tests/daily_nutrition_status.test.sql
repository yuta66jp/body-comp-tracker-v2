BEGIN;
INSERT INTO auth.users(id) VALUES ('91700000-0000-0000-0000-000000000001');
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '91700000-0000-0000-0000-000000000001';

DO $$
DECLARE
  d date := (now() AT TIME ZONE 'Asia/Tokyo')::date;
  r public.daily_logs%rowtype;
BEGIN
  PERFORM public.save_daily_log_partial(d, '{"weight":70,"calories":420,"fat":0}');
  IF (SELECT nutrition_status FROM daily_logs WHERE log_date=d) IS NOT NULL THEN
    RAISE EXCEPTION 'legacy total changed';
  END IF;

  PERFORM public.save_daily_log_with_status(d, '{"nutrition_status":"draft"}');
  PERFORM public.save_daily_log_with_status(d, '{"nutrition_status":"confirmed"}');
  PERFORM public.save_daily_log_partial(d, '{"calories":420,"fat":0,"note":"same"}');
  SELECT * INTO STRICT r FROM daily_logs WHERE log_date=d;
  IF r.nutrition_status IS DISTINCT FROM 'confirmed' OR r.fat IS DISTINCT FROM 0 OR r.protein IS NOT NULL THEN
    RAISE EXCEPTION 'identical re-import changed confirmed data';
  END IF;

  PERFORM public.save_daily_log_partial(d, '{"calories":350}');
  IF (SELECT nutrition_status FROM daily_logs WHERE log_date=d) IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'changed meal still confirmed';
  END IF;
  PERFORM public.save_daily_log_with_status(d, '{"calories":420,"nutrition_status":"confirmed"}');
  PERFORM public.save_daily_log_with_status(d, '{"nutrition_status":"draft"}');
  PERFORM public.save_daily_log_with_status(d, '{"nutrition_status":"confirmed"}');
  PERFORM public.save_daily_log_partial(d, '{"calories":null,"fat":null}');
  BEGIN
    PERFORM public.save_daily_log_with_status(d, '{"weight":65,"nutrition_status":"confirmed"}');
    RAISE EXCEPTION 'confirmed missing meal';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'nutrition_required' THEN RAISE; END IF;
  END;
  SELECT * INTO STRICT r FROM daily_logs WHERE log_date=d;
  IF r.nutrition_status IS NOT NULL OR r.calories IS NOT NULL OR r.weight IS DISTINCT FROM 70 THEN
    RAISE EXCEPTION 'clear or rollback failed';
  END IF;

  BEGIN
    PERFORM public.save_daily_log_partial(d+1, '{"weight":70,"calories":420}');
    RAISE EXCEPTION 'future weight accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'future_weight' THEN RAISE; END IF;
  END;
  PERFORM public.save_daily_log_partial(d+1, '{"calories":420}');
  BEGIN
    UPDATE daily_logs SET weight=71 WHERE log_date=d+1;
    RAISE EXCEPTION 'future weight update accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'future_weight' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.save_daily_log_partial(d+2, '{"note":"test"}');
    RAISE EXCEPTION 'future empty log accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'new_log_requires_weight' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.save_daily_log_with_status(d+1, '{"nutrition_status":"confirmed"}');
    RAISE EXCEPTION 'confirmed future meal';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'future_nutrition' THEN RAISE; END IF;
  END;
  IF (SELECT nutrition_status FROM daily_logs WHERE log_date=d+1) IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'plan must remain a draft';
  END IF;
END $$;
ROLLBACK;
