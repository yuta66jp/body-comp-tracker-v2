-- #826: 終了済みシーズンの専用編集を復旧し、#775 の計画開始日も保護する。
-- 既存のトリガーと #796 の実行権限はそのまま維持する。
CREATE OR REPLACE FUNCTION public.enforce_season_lifecycle_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD.status = 'completed' THEN
    -- update_completed_season が所有者・更新日時を確認して指定した行だけを許可する。
    IF CURRENT_USER <> 'postgres'
       OR CURRENT_SETTING('app.completed_season_edit_id', TRUE) IS DISTINCT FROM OLD.id::TEXT
       OR auth.uid() IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'completed_season_read_only';
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.start_date IS DISTINCT FROM OLD.start_date
       OR NEW.start_weight IS DISTINCT FROM OLD.start_weight
       OR NEW.target_date IS DISTINCT FROM OLD.target_date
       OR NEW.target_weight IS DISTINCT FROM OLD.target_weight
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.monthly_plan_start_date IS DISTINCT FROM OLD.monthly_plan_start_date
       OR NEW.monthly_plan_start_month IS DISTINCT FROM OLD.monthly_plan_start_month
       OR NEW.monthly_plan_start_weight IS DISTINCT FROM OLD.monthly_plan_start_weight
       OR NEW.monthly_plan_overrides IS DISTINCT FROM OLD.monthly_plan_overrides
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'completed_season_edit_scope_invalid';
    END IF;

    RETURN NEW;
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.name IS DISTINCT FROM OLD.name
     OR NEW.phase IS DISTINCT FROM OLD.phase
     OR NEW.start_date IS DISTINCT FROM OLD.start_date
     OR NEW.start_weight IS DISTINCT FROM OLD.start_weight THEN
    RAISE EXCEPTION 'season_identity_immutable';
  END IF;

  IF CURRENT_USER <> 'postgres'
     AND (
       NEW.target_date IS DISTINCT FROM OLD.target_date
       OR NEW.target_weight IS DISTINCT FROM OLD.target_weight
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.end_date IS DISTINCT FROM OLD.end_date
       OR NEW.end_weight IS DISTINCT FROM OLD.end_weight
       OR NEW.monthly_plan_start_date IS DISTINCT FROM OLD.monthly_plan_start_date
       OR NEW.monthly_plan_start_month IS DISTINCT FROM OLD.monthly_plan_start_month
       OR NEW.monthly_plan_start_weight IS DISTINCT FROM OLD.monthly_plan_start_weight
       OR NEW.monthly_plan_overrides IS DISTINCT FROM OLD.monthly_plan_overrides
       OR NEW.monthly_plan_snapshot IS DISTINCT FROM OLD.monthly_plan_snapshot
     ) THEN
    RAISE EXCEPTION 'season_lifecycle_rpc_required';
  END IF;

  RETURN NEW;
END;
$$;
