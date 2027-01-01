-- #1291: 量は従来のgrams、または単位を明示するamountのどちらか一方だけを受け付ける。
CREATE OR REPLACE FUNCTION public.valid_recipe_ingredients(items JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql IMMUTABLE
SET search_path = public
AS $$
DECLARE
  item JSONB;
  nutrient TEXT;
  quantity DOUBLE PRECISION;
  food_names TEXT[] := ARRAY[]::TEXT[];
  totals DOUBLE PRECISION[] := ARRAY[0, 0, 0, 0];
  i INTEGER;
BEGIN
  IF items IS NULL OR jsonb_typeof(items) <> 'array' THEN RETURN FALSE; END IF;
  IF jsonb_array_length(items) = 0 THEN RETURN FALSE; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(items) LOOP
    IF jsonb_typeof(item) <> 'object'
       OR jsonb_typeof(item->'name') IS DISTINCT FROM 'string'
       OR btrim(COALESCE(item->>'name', '')) = '' THEN RETURN FALSE; END IF;
    IF item ? 'grams' THEN
      IF item ? 'amount' OR item ? 'unit'
         OR jsonb_typeof(item->'grams') IS DISTINCT FROM 'number' THEN RETURN FALSE; END IF;
      quantity := (item->>'grams')::DOUBLE PRECISION;
    ELSE
      IF jsonb_typeof(item->'amount') IS DISTINCT FROM 'number'
         OR jsonb_typeof(item->'unit') IS DISTINCT FROM 'string'
         OR item->>'unit' NOT IN ('g', 'mL') THEN RETURN FALSE; END IF;
      quantity := (item->>'amount')::DOUBLE PRECISION;
    END IF;
    IF quantity <= 0 THEN RETURN FALSE; END IF;
    IF (item->>'name') = ANY(food_names) THEN RETURN FALSE; END IF;
    food_names := array_append(food_names, item->>'name');
    i := 1;
    FOREACH nutrient IN ARRAY ARRAY['calories', 'protein', 'fat', 'carbs'] LOOP
      IF jsonb_typeof(item->nutrient) IS DISTINCT FROM 'number' THEN RETURN FALSE; END IF;
      IF (item->>nutrient)::DOUBLE PRECISION < 0 THEN RETURN FALSE; END IF;
      totals[i] := totals[i] + (item->>nutrient)::DOUBLE PRECISION * quantity / 100;
      i := i + 1;
    END LOOP;
  END LOOP;
  RETURN TRUE;
EXCEPTION WHEN numeric_value_out_of_range OR invalid_text_representation THEN
  RETURN FALSE;
END;
$$;

COMMENT ON COLUMN public.recipe_master.ingredients IS
  '1食分の材料名・使用量（旧gramsまたはamountとunit）・100gまたは100mLあたりの栄養値を保持する。';
