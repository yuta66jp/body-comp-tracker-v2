-- #797: 既存の派生データは単一の利用者に属する一組として扱う。
-- 管理者が帰属を確認するまで空のままにし、入力行や登録順からは推定しない。
CREATE TABLE private.ml_owner (
  singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE
);

ALTER TABLE private.ml_owner ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.ml_owner FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON private.ml_owner TO service_role;

-- API から所有者の ID や設定テーブルを参照させず、RLS には一致の有無だけを返す。
CREATE FUNCTION private.is_ml_owner()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM private.ml_owner WHERE user_id = auth.uid());
$$;

REVOKE ALL ON FUNCTION private.is_ml_owner() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_ml_owner() TO authenticated;

-- ML バッチも同じ設定を参照する。未設定なら NULL。呼び出し側の権限で実行する。
CREATE FUNCTION public.get_ml_owner_id()
RETURNS UUID
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT user_id FROM private.ml_owner;
$$;

REVOKE ALL ON FUNCTION public.get_ml_owner_id() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_ml_owner_id() TO service_role;

REVOKE ALL ON public.predictions, public.analytics_cache, public.forecast_backtest_runs,
  public.forecast_backtest_metrics, public.forecast_backtest_predictions
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.predictions, public.analytics_cache, public.forecast_backtest_runs,
  public.forecast_backtest_metrics, public.forecast_backtest_predictions TO authenticated;
REVOKE ALL ON SEQUENCE public.predictions_id_seq FROM PUBLIC, anon, authenticated;

ALTER POLICY "authenticated can read predictions" ON public.predictions
  USING ((SELECT private.is_ml_owner()));
ALTER POLICY "authenticated can read analytics_cache" ON public.analytics_cache
  USING ((SELECT private.is_ml_owner()));
ALTER POLICY "authenticated can read forecast_backtest_runs" ON public.forecast_backtest_runs
  USING ((SELECT private.is_ml_owner()));
ALTER POLICY "authenticated can read forecast_backtest_metrics" ON public.forecast_backtest_metrics
  USING ((SELECT private.is_ml_owner()));
ALTER POLICY "authenticated can read forecast_backtest_predictions" ON public.forecast_backtest_predictions
  USING ((SELECT private.is_ml_owner()));
