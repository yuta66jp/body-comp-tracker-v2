BEGIN;
SET LOCAL ROLE service_role;
DO $$
BEGIN
  IF public.weekly_forecast_mode() IS DISTINCT FROM 'preview' OR
    has_function_privilege('authenticated','public.weekly_forecast_mode()','execute') OR
    has_table_privilege('service_role','private.weekly_rollout','UPDATE') THEN
    RAISE EXCEPTION 'unexpected release state';
  END IF;
END $$;
ROLLBACK;
