-- NULL + 正の摂取量は既存の日合計。本人が確定した日と区別する。
ALTER TABLE public.daily_logs ADD COLUMN nutrition_status text
  CHECK (nutrition_status IS NULL OR (nutrition_status IN ('draft', 'confirmed') AND calories IS NOT NULL));

UPDATE public.daily_logs SET nutrition_status = 'draft'
WHERE calories IS NOT NULL AND log_date > (now() AT TIME ZONE 'Asia/Tokyo')::date;

-- 旧クライアント・CSV・直接の部分更新にも適用する。日付が変わっても自動確定しない。
CREATE FUNCTION public.guard_daily_nutrition_status() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.calories IS NULL THEN
    IF TG_OP = 'UPDATE' AND OLD.calories IS NOT NULL THEN
      NEW.nutrition_status := NULL;
    END IF;
  ELSIF NEW.log_date > (now() AT TIME ZONE 'Asia/Tokyo')::date THEN
    IF NEW.nutrition_status = 'confirmed' THEN
      RAISE EXCEPTION 'future_nutrition';
    END IF;
    NEW.nutrition_status := 'draft';
  ELSIF TG_OP = 'UPDATE' AND OLD.nutrition_status IS NOT NULL AND
    (NEW.calories, NEW.protein, NEW.fat, NEW.carbs)
      IS DISTINCT FROM (OLD.calories, OLD.protein, OLD.fat, OLD.carbs) THEN
    NEW.nutrition_status := 'draft';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER daily_logs_guard_nutrition_status
BEFORE INSERT OR UPDATE OF log_date, calories, protein, fat, carbs, nutrition_status ON public.daily_logs
FOR EACH ROW EXECUTE FUNCTION public.guard_daily_nutrition_status();

-- 旧RPCが認識しない状態指定を黙って捨てないよう、明示的な入力には別の入口を使う。
CREATE FUNCTION public.save_daily_log_with_status(p_log_date date, p_fields jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  requested text := p_fields->>'nutrition_status';
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;
  IF requested IS NULL OR requested NOT IN ('draft', 'confirmed') THEN
    RAISE EXCEPTION 'invalid_nutrition_status';
  END IF;
  IF requested = 'confirmed' AND p_log_date > (now() AT TIME ZONE 'Asia/Tokyo')::date THEN
    RAISE EXCEPTION 'future_nutrition';
  END IF;

  -- 部分保存と同じトランザクション内で、変更後の合計にだけ明示的な確定を反映する。
  PERFORM public.save_daily_log_partial(p_log_date, p_fields - 'nutrition_status');
  UPDATE public.daily_logs SET nutrition_status = requested
    WHERE user_id = auth.uid() AND log_date = p_log_date AND calories > 0;
  IF NOT FOUND THEN RAISE EXCEPTION 'nutrition_required'; END IF;
END
$$;

REVOKE EXECUTE ON FUNCTION public.guard_daily_nutrition_status() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.save_daily_log_with_status(date, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_daily_log_with_status(date, jsonb) TO authenticated;
