-- 初期の定義が integer / numeric(5,1) の環境でも、今回分の小数と追記結果を保持する。
-- 桁指定のない numeric の環境ではテーブルの書き換えやトリガーの再定義を行わない。
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.daily_logs'::regclass
      AND attname IN ('calories', 'protein', 'fat', 'carbs') AND NOT attisdropped
      AND (atttypid <> 'numeric'::regtype OR atttypmod <> -1)
  ) THEN
    -- UPDATE OF の列依存を同一トランザクションのロック中だけ外す。
    LOCK TABLE public.daily_logs IN ACCESS EXCLUSIVE MODE;
    CREATE OR REPLACE TRIGGER daily_logs_guard_nutrition_status
      BEFORE INSERT OR UPDATE ON public.daily_logs
      FOR EACH ROW EXECUTE FUNCTION public.guard_daily_nutrition_status();

    ALTER TABLE public.daily_logs
      ALTER COLUMN calories TYPE numeric,
      ALTER COLUMN protein TYPE numeric,
      ALTER COLUMN fat TYPE numeric,
      ALTER COLUMN carbs TYPE numeric;

    CREATE OR REPLACE TRIGGER daily_logs_guard_nutrition_status
      BEFORE INSERT OR UPDATE OF log_date, calories, protein, fat, carbs, nutrition_status ON public.daily_logs
      FOR EACH ROW EXECUTE FUNCTION public.guard_daily_nutrition_status();
    -- 旧列型のセッションに残ったトリガー関数の実行計画も無効化する。
    EXECUTE pg_catalog.pg_get_functiondef('public.guard_daily_nutrition_status()'::regprocedure);
  END IF;
END
$$;
