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
  r public.forecast_week_scores;
BEGIN
  r := ROW(public.get_ml_owner_id(),'11540000-0000-0000-0000-000000000003','2026-01-05',
    '2026-01-11',1,'a','2026-01-11T22:00+09',7,'{}',70.5,'{}','{}','scored');
  BEGIN
    INSERT INTO public.forecast_week_scores SELECT r.*;
    RAISE EXCEPTION 'not finished';
  EXCEPTION WHEN check_violation THEN NULL; END;
  r.scored_at := '2026-01-12T00:00+09';
  INSERT INTO public.forecast_week_scores SELECT r.*;
  INSERT INTO public.forecast_week_scores SELECT r.*;
  r.revision := 2;
  r.actual_version := 'b';
  r.actual := 70.3;
  INSERT INTO public.forecast_week_scores SELECT r.*;
  r.revision := 3;
  r.actual_version := 'c';
  r.missing := '{2026-01-07}';
  r.valid_days := 6;
  BEGIN
    INSERT INTO public.forecast_week_scores SELECT r.*;
    RAISE EXCEPTION 'incomplete';
  EXCEPTION WHEN check_violation THEN NULL; END;
  r.actual := NULL;
  r.status := 'insufficient';
  INSERT INTO public.forecast_week_scores SELECT r.*;
  r.revision := 4;
  r.actual_version := 'a';
  r.missing := '{}';
  r.valid_days := 7;
  r.actual := 70.5;
  r.status := 'scored';
  INSERT INTO public.forecast_week_scores SELECT r.*;
  IF (SELECT actual FROM public.forecast_week_scores ORDER BY revision DESC LIMIT 1) <> 70.5
    THEN RAISE EXCEPTION 'incorrect latest revision'; END IF;
  r.user_id := '11540000-0000-0000-0000-000000000002';
  BEGIN
    INSERT INTO public.forecast_week_scores SELECT r.*;
    RAISE EXCEPTION 'owner mismatch';
  EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL; END;
END $$;
RESET ROLE;
CREATE FUNCTION pg_temp.check_access(n integer) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT count(*) FROM public.forecast_week_scores) <> n
    OR has_table_privilege('public.forecast_week_scores', 'INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'incorrect access';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '11540000-0000-0000-0000-000000000001';
SELECT pg_temp.check_access(4);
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
  IF has_table_privilege('anon','public.forecast_week_scores','SELECT,INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'anon';
  END IF;
END $$;
ROLLBACK;
