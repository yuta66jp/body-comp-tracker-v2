-- Serialize jobs with changes to the singleton owner and publish all horizons together.
CREATE FUNCTION public.append_forecast_weeks(batch jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  owner_id uuid;
  attempt public.forecast_weeks;
  initial public.forecast_weeks;
BEGIN
  SELECT user_id INTO STRICT owner_id FROM private.ml_owner FOR UPDATE;
  IF jsonb_array_length(batch) IS DISTINCT FROM 3 OR
     (SELECT count(DISTINCT horizon) FROM jsonb_populate_recordset(NULL::public.forecast_weeks, batch)) <> 3
  THEN RAISE check_violation; END IF;
  FOR attempt IN SELECT * FROM jsonb_populate_recordset(NULL::public.forecast_weeks, batch) LOOP
    IF initial.origin IS NULL THEN initial := attempt; END IF;
    IF attempt.user_id IS DISTINCT FROM owner_id OR
       (attempt.origin,attempt.cutoff,attempt.input_version,attempt.definition,attempt.context,
        attempt.observed_until,attempt.trained_until,attempt.mode = 'preview') IS DISTINCT FROM
       (initial.origin,initial.cutoff,initial.input_version,initial.definition,initial.context,
        initial.observed_until,initial.trained_until,initial.mode = 'preview')
    THEN RAISE check_violation; END IF;
    IF attempt.mode = 'served' AND EXISTS (
      SELECT FROM public.forecast_weeks
      WHERE user_id = owner_id AND origin = attempt.origin AND horizon = attempt.horizon AND mode = 'served'
    ) THEN attempt.mode := 'attempt'; END IF;
    attempt.id := gen_random_uuid();
    attempt.created_at := now();
    INSERT INTO public.forecast_weeks SELECT attempt.*
      ON CONFLICT (user_id, origin, horizon, cutoff, input_version, definition) DO NOTHING;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.append_forecast_weeks FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.append_forecast_weeks TO service_role;
