-- 初期テーブルが既に存在した環境でも、未来の食事予定に未測定の体重を保存できるようにする。
-- 当日・過去日の新規登録時の体重チェックは保存RPCで維持する。
ALTER TABLE public.daily_logs ALTER COLUMN weight DROP NOT NULL;
