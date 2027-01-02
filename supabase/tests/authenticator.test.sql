-- Fictional records only. Never capture a real JWT, QR or code in a fixture.
BEGIN;
INSERT INTO auth.users(id) VALUES ('13200000-0000-0000-0000-000000000001');
INSERT INTO public.settings(user_id, key, value_num)
VALUES ('13200000-0000-0000-0000-000000000001', 'age', 35);
UPDATE private.mfa_policy SET mode = 'required', owner_id = '13200000-0000-0000-0000-000000000001';
DO $$
BEGIN
  IF has_table_privilege('authenticated', 'private.mfa_policy', 'SELECT,UPDATE')
    OR has_function_privilege('anon', 'public.app_auth_state()', 'EXECUTE') THEN
    RAISE EXCEPTION 'unexpected rollout permissions';
  END IF;
  IF EXISTS (
    SELECT FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
      AND c.relkind IN ('r','p') AND has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE')
      AND (NOT c.relrowsecurity OR NOT EXISTS (
        SELECT FROM pg_policy p WHERE p.polrelid = c.oid AND p.polname = 'authenticated_session'
          AND NOT p.polpermissive AND p.polcmd = '*' AND p.polwithcheck IS NOT NULL
      ))
  ) THEN RAISE EXCEPTION 'missing restricted policy'; END IF;
  IF EXISTS (
    SELECT FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
      AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND p.proname <> 'app_auth_state' AND p.prosrc NOT LIKE '%public.app_auth_state()%'
  ) THEN RAISE EXCEPTION 'missing rpc check'; END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '13200000-0000-0000-0000-000000000001';
SET LOCAL request.jwt.claims = '{"aal":"aal1"}';
DO $$ BEGIN
  IF public.app_auth_state() <> 'blocked' OR EXISTS (SELECT FROM public.settings) THEN
    RAISE EXCEPTION 'required mode must stay closed without a registered device';
  END IF;
  BEGIN
    INSERT INTO public.settings(user_id, key, value_num) VALUES (auth.uid(), 'height_cm', 170);
    RAISE EXCEPTION 'unexpected write';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.end_active_season(1, now(), current_date, '{}');
    RAISE EXCEPTION 'unexpected rpc';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'auth_required' THEN RAISE; END IF;
  END;
END $$;
SET LOCAL request.jwt.claims = '{"aal":"aal2"}';
DO $$ BEGIN
  IF EXISTS (SELECT FROM public.settings) THEN RAISE EXCEPTION 'unbound claim'; END IF;
END $$;
RESET ROLE;
UPDATE private.mfa_policy SET mode = 'recovery', recovery_until = now() + interval '10 minutes';
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF public.app_auth_state() <> 'recovery' OR EXISTS (SELECT FROM public.settings)
    THEN RAISE EXCEPTION 'recovery must not grant data access'; END IF;
END $$;
RESET ROLE;
UPDATE private.mfa_policy SET recovery_until = now() - interval '1 second';
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF public.app_auth_state() <> 'blocked' THEN RAISE EXCEPTION 'expired recovery'; END IF;
END $$;
ROLLBACK;
