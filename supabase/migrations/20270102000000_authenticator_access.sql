-- The operator controls rollout. No API role can change this setting.
CREATE TABLE private.mfa_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  mode text NOT NULL CHECK (mode IN ('prepare', 'required', 'locked', 'recovery')),
  owner_id uuid REFERENCES auth.users(id),
  valid_after timestamptz NOT NULL DEFAULT '-infinity',
  recovery_until timestamptz,
  CHECK (mode = 'prepare' OR owner_id IS NOT NULL),
  CHECK ((mode = 'recovery') = (recovery_until IS NOT NULL))
);
ALTER TABLE private.mfa_policy ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.mfa_policy FROM PUBLIC, anon, authenticated, service_role;
INSERT INTO private.mfa_policy(mode, owner_id)
VALUES ('prepare', (SELECT user_id FROM private.ml_owner WHERE singleton));

-- A signed claim alone may outlive logout or removal of an authenticator.
-- Only expose the next step, never a factor, user ID or session identifier.
CREATE FUNCTION public.app_auth_state() RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  policy private.mfa_policy%ROWTYPE;
  uid uuid := auth.uid();
  claims jsonb := auth.jwt();
  enrolled boolean;
  verified boolean;
BEGIN
  SELECT * INTO policy FROM private.mfa_policy WHERE singleton;
  IF NOT FOUND OR uid IS NULL OR policy.mode = 'locked'
    OR (policy.owner_id IS NOT NULL AND policy.owner_id <> uid)
  THEN RETURN 'blocked'; END IF;

  SELECT EXISTS (
    SELECT 1 FROM auth.mfa_factors f
    WHERE f.user_id = uid AND f.factor_type = 'totp' AND f.status = 'verified'
  ) INTO enrolled;

  -- Retain existing access only during the initial, operator-controlled rollout.
  IF policy.mode = 'prepare' AND NOT enrolled THEN RETURN 'prepare'; END IF;

  SELECT claims->>'aal' = 'aal2' AND EXISTS (
    SELECT 1 FROM auth.sessions s
    JOIN auth.mfa_factors f ON f.id = s.factor_id AND f.user_id = s.user_id
    WHERE s.id = (claims->>'session_id')::uuid AND s.user_id = uid
      AND s.aal = 'aal2' AND s.created_at >= policy.valid_after
      AND (s.not_after IS NULL OR s.not_after > now())
      AND f.factor_type = 'totp' AND f.status = 'verified'
  ) INTO verified;

  IF policy.mode = 'recovery' THEN
    IF policy.recovery_until <= now() THEN RETURN 'blocked'; END IF;
    IF NOT enrolled OR verified THEN RETURN 'recovery'; END IF;
    RETURN 'verify';
  END IF;
  IF NOT enrolled THEN RETURN 'blocked'; END IF;
  IF verified THEN RETURN 'ready'; END IF;
  RETURN 'verify';
END;
$$;
REVOKE ALL ON FUNCTION public.app_auth_state() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.app_auth_state() TO authenticated;

-- A restrictive policy composes with each existing owner policy (including writes).
DO $$
DECLARE
  target regclass;
BEGIN
  FOR target IN
    SELECT c.oid::regclass FROM pg_catalog.pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p')
      AND c.relrowsecurity
  LOOP
    EXECUTE format(
      'CREATE POLICY authenticated_session ON %s AS RESTRICTIVE FOR ALL TO authenticated
       USING ((SELECT public.app_auth_state()) IN (''prepare'', ''ready''))
       WITH CHECK ((SELECT public.app_auth_state()) IN (''prepare'', ''ready''))', target);
  END LOOP;
END $$;

-- The six season mutations execute as their owner. Keep the existing bodies,
-- signatures and grants. Abort the migration if any expected guard has changed.
DO $$
DECLARE
  target regprocedure;
  definition text;
  original constant text := 'IF v_user_id IS NULL THEN RAISE EXCEPTION ''auth_required''; END IF;';
  guarded constant text := 'IF v_user_id IS NULL OR public.app_auth_state() NOT IN (''prepare'', ''ready'') THEN RAISE EXCEPTION ''auth_required''; END IF;';
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'public.start_or_switch_season(bigint,timestamptz,text,text,date,date,numeric,jsonb)'::regprocedure,
    'public.end_active_season(bigint,timestamptz,date,jsonb)'::regprocedure,
    'public.update_active_season_goal(bigint,timestamptz,date,numeric)'::regprocedure,
    'public.update_active_season_plan_overrides(bigint,timestamptz,jsonb,boolean)'::regprocedure,
    'public.update_active_season_plan_start(bigint,timestamptz,date)'::regprocedure,
    'public.update_completed_season(bigint,timestamptz,text,text,date)'::regprocedure
  ] LOOP
    definition := pg_catalog.pg_get_functiondef(target);
    IF strpos(definition, original) = 0 THEN RAISE EXCEPTION 'unexpected season definition'; END IF;
    EXECUTE replace(definition, original, guarded);
  END LOOP;
END $$;
