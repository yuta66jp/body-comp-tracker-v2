-- #878: 月次計画の手動設定の正規化と変動性を検証する。
BEGIN;

DO $$
DECLARE
  v_invalid JSONB;
BEGIN
  IF public.normalize_season_plan_overrides('[]', '2026-12', '2027-02-01') IS DISTINCT FROM '[]'::JSONB
     OR public.normalize_season_plan_overrides(NULL, '2026-12', '2027-02-01') IS DISTINCT FROM '[]'::JSONB THEN
    RAISE EXCEPTION 'empty overrides must normalize to an empty array';
  END IF;

  -- 開始月は含め、目標月は除外する。年をまたいでも月順に並べ、体重の上下限を保持する。
  IF public.normalize_season_plan_overrides(
    '[
      {"month":"2027-02","targetWeight":73},
      {"month":"2027-01","targetWeight":200},
      {"month":"2026-11","targetWeight":71},
      {"month":"2026-12","targetWeight":20},
      {"month":"2027-03","targetWeight":74}
    ]',
    '2026-12', '2027-02-28'
  ) IS DISTINCT FROM '[{"month":"2026-12","targetWeight":20},{"month":"2027-01","targetWeight":200}]'::JSONB THEN
    RAISE EXCEPTION 'unexpected override range, order or weight';
  END IF;

  FOR v_invalid IN VALUES
    ('[{"month":"2026-12","targetWeight":70},{"month":"2026-12","targetWeight":71}]'::JSONB),
    ('[{"month":"2026-13","targetWeight":70}]'::JSONB),
    ('[{"month":"2026-12","targetWeight":"70"}]'::JSONB),
    ('[{"month":"2026-12","targetWeight":19.9}]'::JSONB),
    ('[{"month":"2026-12","targetWeight":200.1}]'::JSONB),
    ('{}'::JSONB)
  LOOP
    BEGIN
      PERFORM public.normalize_season_plan_overrides(v_invalid, '2026-12', '2027-02-28');
      RAISE EXCEPTION 'invalid overrides accepted: %', v_invalid;
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM <> 'season_plan_overrides_invalid' THEN RAISE; END IF;
    END;
  END LOOP;

  IF (SELECT provolatile FROM pg_proc
      WHERE oid = 'public.normalize_season_plan_overrides(jsonb,text,date)'::REGPROCEDURE)
     IS DISTINCT FROM 's' THEN
    RAISE EXCEPTION 'normalize_season_plan_overrides must be STABLE';
  END IF;
END
$$;

ROLLBACK;
