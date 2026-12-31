-- The error of each model is its frozen prediction minus the same revision's actual.
CREATE TABLE public.forecast_week_scores (
  user_id uuid NOT NULL,
  forecast_id uuid NOT NULL,
  week_start date NOT NULL,
  week_end date NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  actual_version text NOT NULL CHECK (length(actual_version) > 0),
  scored_at timestamptz NOT NULL,
  valid_days smallint NOT NULL CHECK (valid_days BETWEEN 0 AND 7),
  missing date[] NOT NULL CHECK (cardinality(missing) = 7 - valid_days),
  actual numeric CHECK (actual BETWEEN 0.001 AND 10000),
  events text[] NOT NULL,
  phase jsonb NOT NULL CHECK (jsonb_typeof(phase) = 'object'),
  status text NOT NULL CHECK (status = CASE
    WHEN (scored_at AT TIME ZONE 'Asia/Tokyo')::date <= week_end THEN 'pending'
    WHEN valid_days < 7 THEN 'insufficient' ELSE 'scored' END),
  CHECK ((status = 'scored') = (actual IS NOT NULL)),
  PRIMARY KEY (user_id, forecast_id, revision),
  CONSTRAINT forecast_score_week_fk FOREIGN KEY (user_id, forecast_id, week_start, week_end)
    REFERENCES public.forecast_weeks(user_id, id, week_start, week_end) ON DELETE CASCADE
);
ALTER TABLE public.forecast_week_scores ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.forecast_week_scores FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.forecast_week_scores TO authenticated;
GRANT SELECT, INSERT ON public.forecast_week_scores TO service_role;
CREATE POLICY "read own forecast_week_scores" ON public.forecast_week_scores
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (SELECT private.is_ml_owner()));

-- Replays of the current input do nothing. A correction can restore an older value.
CREATE FUNCTION private.check_week_revision() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  latest public.forecast_week_scores;
BEGIN
  IF NEW.user_id IS DISTINCT FROM public.get_ml_owner_id() OR
    cardinality(NEW.missing) <> (SELECT count(DISTINCT d) FROM unnest(NEW.missing) d
      WHERE d BETWEEN NEW.week_start AND NEW.week_end) THEN
    RAISE check_violation;
  END IF;
  SELECT * INTO latest FROM public.forecast_week_scores
    WHERE user_id = NEW.user_id AND forecast_id = NEW.forecast_id
    ORDER BY revision DESC LIMIT 1;
  IF latest.actual_version = NEW.actual_version THEN RETURN NULL; END IF;
  IF NEW.revision <> coalesce(latest.revision,0) + 1 OR NEW.scored_at < latest.scored_at THEN
    RAISE check_violation;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.check_week_revision FROM PUBLIC, anon, authenticated;
CREATE TRIGGER check_week_revision BEFORE INSERT ON public.forecast_week_scores
  FOR EACH ROW EXECUTE FUNCTION private.check_week_revision();
