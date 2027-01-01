-- 旧環境の整数・小数1桁制約を解除し、表示量からの換算結果を保持する。
ALTER TABLE public.food_master
  ALTER COLUMN calories TYPE numeric,
  ALTER COLUMN protein TYPE numeric,
  ALTER COLUMN fat TYPE numeric,
  ALTER COLUMN carbs TYPE numeric,
  ADD COLUMN unit text NOT NULL DEFAULT 'g' CHECK (unit IN ('g', 'mL')),
  ADD COLUMN nutrition_source jsonb;

ALTER TABLE public.food_master ADD CONSTRAINT food_source_valid CHECK (
  nutrition_source IS NULL OR (
    jsonb_typeof(nutrition_source) = 'object'
    AND nutrition_source ? 'kind'
    AND (nutrition_source->>'kind' IN ('mext', 'manufacturer', 'package', 'calculated', 'estimate', 'unset')) IS TRUE
    AND (NOT nutrition_source ? 'foodNumber' OR (
      jsonb_typeof(nutrition_source->'foodNumber') = 'string'
      AND nutrition_source->>'foodNumber' ~ '^[0-9]{5}$'
    ))
    AND (NOT nutrition_source ? 'label' OR (
      jsonb_typeof(nutrition_source->'label') = 'object'
      AND nutrition_source->'label' ?& ARRAY['amount','unit','calories','protein','fat','carbs']
      AND (nutrition_source#>>'{label,unit}' = unit) IS TRUE
      AND jsonb_typeof(nutrition_source#>'{label,amount}') = 'number'
      AND (nutrition_source#>>'{label,amount}')::numeric > 0
      AND jsonb_typeof(nutrition_source#>'{label,calories}') = 'number'
      AND (nutrition_source#>>'{label,calories}')::numeric >= 0
      AND jsonb_typeof(nutrition_source#>'{label,protein}') = 'number'
      AND (nutrition_source#>>'{label,protein}')::numeric >= 0
      AND jsonb_typeof(nutrition_source#>'{label,fat}') = 'number'
      AND (nutrition_source#>>'{label,fat}')::numeric >= 0
      AND jsonb_typeof(nutrition_source#>'{label,carbs}') = 'number'
      AND (nutrition_source#>>'{label,carbs}')::numeric >= 0
    ))
  )
);

COMMENT ON COLUMN public.food_master.unit IS '栄養値の基準単位。従来はg。';
COMMENT ON COLUMN public.food_master.calories IS '100gまたは100mLあたりの熱量 (kcal)';
COMMENT ON COLUMN public.food_master.protein IS '100gまたは100mLあたりのたんぱく質 (g)';
COMMENT ON COLUMN public.food_master.fat IS '100gまたは100mLあたりの脂質 (g)';
COMMENT ON COLUMN public.food_master.carbs IS '100gまたは100mLあたりの炭水化物 (g)';
COMMENT ON COLUMN public.food_master.nutrition_source IS '出典と換算前の栄養表示。未設定はNULL。';
