BEGIN;
INSERT INTO auth.users(id) VALUES ('12810000-0000-0000-0000-000000000001');
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '12810000-0000-0000-0000-000000000001';
INSERT INTO public.food_master(user_id, name, calories, protein, fat, carbs)
VALUES (auth.uid(), 'legacy-1281', 30, 3.9, 0.4, 5.2);

DO $$
DECLARE
  label jsonb := '{"amount":200,"unit":"mL","calories":95,"protein":7.2,"fat":2.9,"carbs":9.9}';
  bad jsonb;
BEGIN
  IF NOT EXISTS (SELECT FROM food_master WHERE name = 'legacy-1281' AND unit = 'g' AND nutrition_source IS NULL) THEN
    RAISE EXCEPTION 'old writer not supported';
  END IF;
  UPDATE food_master SET nutrition_source = '{"kind":"mext","foodNumber":"06264"}' WHERE name = 'legacy-1281';
  IF NOT EXISTS (SELECT FROM food_master WHERE nutrition_source->>'foodNumber' = '06264') THEN
    RAISE EXCEPTION 'lost leading zero';
  END IF;
  INSERT INTO food_master(user_id, name, calories, protein, fat, carbs, unit, nutrition_source)
  VALUES (auth.uid(), 'drink-1281', 47.5, 3.6, 1.45, 4.95, 'mL', jsonb_build_object('kind','package','label',label));
  IF NOT EXISTS (SELECT FROM food_master WHERE name = 'drink-1281' AND calories = 47.5 AND fat = 1.45 AND carbs = 4.95) THEN
    RAISE EXCEPTION 'lost precision';
  END IF;
  FOREACH bad IN ARRAY ARRAY['{"amount":0}'::jsonb, '{"unit":"g"}', '{"protein":-1}', '{"fat":null}'] LOOP
    BEGIN
      UPDATE food_master SET nutrition_source = jsonb_build_object('kind','package','label',label || bad)
      WHERE name = 'drink-1281';
      RAISE EXCEPTION 'invalid label accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
  END LOOP;
  BEGIN
    UPDATE food_master SET unit = 'oz' WHERE name = 'legacy-1281';
    RAISE EXCEPTION 'invalid unit accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;

SET LOCAL request.jwt.claim.sub = '12810000-0000-0000-0000-000000000002';
DO $$ BEGIN
  IF EXISTS (SELECT FROM food_master WHERE name = 'drink-1281') THEN RAISE EXCEPTION 'invalid owner'; END IF;
END $$;
ROLLBACK;
