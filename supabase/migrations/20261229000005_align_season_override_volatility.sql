-- #878: TO_CHAR と JSONB の生成・集計関数に合わせ、正規化処理の変動性を修正する。
ALTER FUNCTION public.normalize_season_plan_overrides(JSONB, TEXT, DATE) STABLE;
