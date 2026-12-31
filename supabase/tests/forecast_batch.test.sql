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
  first jsonb;
  later jsonb;
  batch jsonb;
BEGIN
  SELECT to_jsonb(w) INTO STRICT first FROM public.forecast_weeks w;
  first := first || '{"input_version":"retry"}'::jsonb;
  later := first || jsonb_build_object('horizon',14,'week_start','2026-01-12','week_end','2026-01-18',
    'models',jsonb_build_object('k_mean',first#>'{models,theta_k}','np',first#>'{models,np}',
       'mean',first#>'{models,mean}','k_holt',first#>'{models,np}'));
  batch := jsonb_build_array(first,later,later || '{"horizon":30,"week_start":"2026-01-28",
    "week_end":"2026-02-03"}'::jsonb);
  BEGIN
    PERFORM public.append_forecast_weeks(batch);
    RAISE EXCEPTION 'missing model allowed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF (SELECT count(*) FROM public.forecast_weeks) <> 1 THEN RAISE EXCEPTION 'partial write'; END IF;
  batch := jsonb_set(batch,'{2,models,k_local}',first#>'{models,np}');
  BEGIN
    PERFORM public.append_forecast_weeks(jsonb_set(batch,'{1,user_id}','"11540000-0000-0000-0000-000000000002"'));
    RAISE EXCEPTION 'owner mismatch';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM public.append_forecast_weeks(batch);
  PERFORM public.append_forecast_weeks(batch);
  IF (SELECT count(*) FROM public.forecast_weeks) <> 4 OR
     (SELECT count(*) FROM public.forecast_weeks WHERE mode = 'served') <> 3 OR
     has_function_privilege('authenticated','public.append_forecast_weeks(jsonb)','execute')
  THEN RAISE EXCEPTION 'incorrect publication'; END IF;
END $$;
ROLLBACK;
