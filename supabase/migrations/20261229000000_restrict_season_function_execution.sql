-- #796: 初期権限の違いに依存しないよう、PUBLIC と各ロールへの直接付与を整理する。
REVOKE EXECUTE ON FUNCTION
  -- SECURITY DEFINER の RPC から呼ぶ内部処理
  public.sync_current_season_settings(UUID, TEXT, TEXT, DATE, NUMERIC, TEXT, NUMERIC, JSONB),
  public.normalize_season_plan_overrides(JSONB, TEXT, DATE),
  public.validate_season_plan_snapshot(JSONB),
  -- トリガー専用
  public.set_seasons_updated_at(),
  public.assign_daily_log_season_id(),
  public.enforce_season_lifecycle_immutability(),
  public.initialize_season_plan_start_date(),
  public.sync_active_season_plan_start_weight(),
  -- アプリの RPC と日次ログの所属判定
  public.start_or_switch_season(BIGINT, TIMESTAMPTZ, TEXT, TEXT, DATE, DATE, NUMERIC, JSONB),
  public.end_active_season(BIGINT, TIMESTAMPTZ, DATE, JSONB),
  public.update_active_season_goal(BIGINT, TIMESTAMPTZ, DATE, NUMERIC),
  public.update_active_season_plan_overrides(BIGINT, TIMESTAMPTZ, JSONB, BOOLEAN),
  public.update_active_season_plan_start(BIGINT, TIMESTAMPTZ, DATE),
  public.update_completed_season(BIGINT, TIMESTAMPTZ, TEXT, TEXT, DATE),
  public.resolve_season_id(UUID, DATE)
FROM PUBLIC, anon, authenticated, service_role;

-- auth.uid() に紐づくシーズン操作はログイン済みの利用者に限定する。
GRANT EXECUTE ON FUNCTION
  public.start_or_switch_season(BIGINT, TIMESTAMPTZ, TEXT, TEXT, DATE, DATE, NUMERIC, JSONB),
  public.end_active_season(BIGINT, TIMESTAMPTZ, DATE, JSONB),
  public.update_active_season_goal(BIGINT, TIMESTAMPTZ, DATE, NUMERIC),
  public.update_active_season_plan_overrides(BIGINT, TIMESTAMPTZ, JSONB, BOOLEAN),
  public.update_active_season_plan_start(BIGINT, TIMESTAMPTZ, DATE),
  public.update_completed_season(BIGINT, TIMESTAMPTZ, TEXT, TEXT, DATE)
TO authenticated;

-- daily_logs のトリガーは SECURITY INVOKER のため、書き込み元の権限で所属を判定する。
GRANT EXECUTE ON FUNCTION public.resolve_season_id(UUID, DATE) TO authenticated, service_role;
