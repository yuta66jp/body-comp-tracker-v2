BEGIN;
INSERT INTO auth.users(id) VALUES
 ('11540000-0000-0000-0000-000000000001'), ('11540000-0000-0000-0000-000000000002');
INSERT INTO private.ml_owner(user_id) VALUES ('11540000-0000-0000-0000-000000000001');
SET LOCAL ROLE service_role;
INSERT INTO public.forecast_weeks(id,user_id,origin,horizon,cutoff,input_version,observed_until,
 trained_until,week_start,week_end,representative,definition,context,mode,models)
VALUES ('11540000-0000-0000-0000-000000000003',public.get_ml_owner_id(),'2026-01-04',7,
 '2026-01-04T03:00+09','a','2026-01-03','2026-01-03','2026-01-05','2026-01-11',true,'weekly-v1','{}','served',
 '{"theta_k":{"role":"primary","version":"v1","config":{},"value":70.2,"status":"ready"},
   "np":{"role":"candidate","version":"v1","config":{},"reason":"missing","status":"failed"},
   "hybrid":{"role":"candidate","version":"v1","config":{},"reason":"missing","status":"held"},
   "mean":{"role":"baseline","version":"v1","config":{},"value":70.3,"status":"ready"}}');
DO $$
DECLARE
  r public.forecast_weeks;
  models jsonb;
  bad jsonb;
BEGIN
  SELECT * INTO STRICT r FROM public.forecast_weeks;
  r.id := gen_random_uuid();
  r.input_version := 'retry';
  BEGIN
    INSERT INTO public.forecast_weeks SELECT r.*;
    RAISE EXCEPTION 'second served forecast';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  r.mode := 'preview';
  models := r.models;
  FOREACH bad IN ARRAY ARRAY[models - 'np', models || jsonb_build_object('np2',models->'np'),
    jsonb_set(models,'{np,status}','"ready"'),jsonb_set(models,'{mean,value}','"NaN"'),
    jsonb_set(models,'{mean,value}','-10'),jsonb_set(models,'{hybrid,role}','"primary"')] LOOP
    r.models := bad;
    BEGIN
      INSERT INTO public.forecast_weeks SELECT r.*;
      RAISE EXCEPTION 'invalid forecast';
    EXCEPTION WHEN check_violation THEN NULL; END;
  END LOOP;
  r.models := models;
  r.week_start := r.week_start + 1;
  BEGIN
    INSERT INTO public.forecast_weeks SELECT r.*;
    RAISE EXCEPTION 'short week';
  EXCEPTION WHEN check_violation THEN NULL; END;
  r.week_start := r.week_start - 1;
  INSERT INTO public.forecast_weeks SELECT r.*;
END $$;
RESET ROLE;
CREATE FUNCTION pg_temp.check_access(n integer) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT count(*) FROM public.forecast_weeks) <> n
    OR has_table_privilege('public.forecast_weeks', 'INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'incorrect access';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '11540000-0000-0000-0000-000000000001';
SELECT pg_temp.check_access(2);
SET LOCAL request.jwt.claim.sub = '11540000-0000-0000-0000-000000000002';
SELECT pg_temp.check_access(0);
RESET ROLE;
UPDATE private.ml_owner SET user_id = '11540000-0000-0000-0000-000000000002';
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_access(0);
SET LOCAL request.jwt.claim.sub = '11540000-0000-0000-0000-000000000001';
SELECT pg_temp.check_access(0);
DO $$
BEGIN
  IF has_table_privilege('anon','public.forecast_weeks','SELECT,INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'anon';
  END IF;
END $$;
ROLLBACK;
