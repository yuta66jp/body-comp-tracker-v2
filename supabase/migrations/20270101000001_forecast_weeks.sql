-- One immutable attempt per horizon. The JSON object keys identify unique models.
CREATE FUNCTION private.valid_week_models(h integer, models jsonb, served boolean)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  WITH entries AS (SELECT key, value AS m FROM jsonb_each(models))
  SELECT count(*) = CASE h WHEN 30 THEN 5 ELSE 4 END AND
    count(*) FILTER (WHERE (
      CASE key
        WHEN 'theta_k' THEN h = 7 AND m->>'role' = 'primary'
        WHEN 'k_mean' THEN h <> 7 AND m->>'role' = 'primary'
        WHEN 'mean' THEN m->>'role' = 'baseline'
        WHEN 'np' THEN m->>'role' = 'candidate'
        WHEN 'hybrid' THEN h = 7 AND m->>'role' = 'candidate'
        WHEN 'k_holt' THEN h <> 7 AND m->>'role' = 'candidate'
        WHEN 'k_local' THEN h = 30 AND m->>'role' = 'candidate'
        ELSE false
      END AND length(m->>'version') > 0 AND jsonb_typeof(m->'config') = 'object'
      AND CASE m->>'status'
        WHEN 'ready' THEN jsonb_typeof(m->'value') = 'number' AND
          (m->>'value')::numeric BETWEEN 0.001 AND 10000 AND m->>'reason' IS NULL
        ELSE m->>'status' IN ('failed','held','ineligible') AND
          length(m->>'reason') > 0 AND m->>'value' IS NULL AND
          (NOT served OR m->>'role' <> 'primary')
      END
    ) IS TRUE) = count(*) FROM entries;
$$;
REVOKE ALL ON FUNCTION private.valid_week_models FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.valid_week_models TO service_role;

CREATE TABLE public.forecast_weeks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  origin date NOT NULL,
  horizon smallint NOT NULL CHECK (horizon IN (7,14,30)),
  cutoff timestamptz NOT NULL CHECK ((cutoff AT TIME ZONE 'Asia/Tokyo')::date = origin),
  input_version text NOT NULL CHECK (length(input_version) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  observed_until date CHECK (observed_until <= origin),
  trained_until date CHECK (trained_until <= origin),
  week_start date NOT NULL CHECK (week_start = origin + horizon - 6),
  week_end date NOT NULL CHECK (week_end = origin + horizon),
  representative boolean NOT NULL CHECK (representative = (extract(isodow FROM origin) = 7)),
  definition text NOT NULL,
  context jsonb NOT NULL CHECK (jsonb_typeof(context) = 'object'),
  mode text NOT NULL CHECK (mode IN ('served','attempt','preview')),
  models jsonb NOT NULL CHECK (private.valid_week_models(horizon, models, mode = 'served')),
  UNIQUE (user_id, origin, horizon, cutoff, input_version, definition),
  UNIQUE (user_id, id, week_start, week_end)
);
CREATE UNIQUE INDEX forecast_first_served ON public.forecast_weeks(user_id, horizon, origin)
  WHERE mode = 'served';
CREATE INDEX forecast_week_history ON public.forecast_weeks(user_id, horizon, origin DESC, cutoff DESC);
ALTER TABLE public.forecast_weeks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.forecast_weeks FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.forecast_weeks TO authenticated;
GRANT SELECT, INSERT ON public.forecast_weeks TO service_role;
CREATE POLICY "read own forecast_weeks" ON public.forecast_weeks
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (SELECT private.is_ml_owner()));
