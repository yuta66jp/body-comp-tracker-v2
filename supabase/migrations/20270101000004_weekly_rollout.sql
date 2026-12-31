-- Start in preview. Publication is a separate operational decision.
CREATE TABLE private.weekly_rollout (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  mode text NOT NULL CHECK (mode IN ('off','preview','served'))
);
INSERT INTO private.weekly_rollout(mode) VALUES ('preview');
ALTER TABLE private.weekly_rollout ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.weekly_rollout FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON private.weekly_rollout TO service_role;

CREATE FUNCTION public.weekly_forecast_mode() RETURNS text
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT mode FROM private.weekly_rollout WHERE singleton;
$$;
REVOKE ALL ON FUNCTION public.weekly_forecast_mode FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.weekly_forecast_mode TO service_role;
