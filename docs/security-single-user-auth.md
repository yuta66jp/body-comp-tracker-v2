# Single-user Auth / RLS 運用メモ

このアプリは個人利用を前提とするが、Vercel などにデプロイするとインターネットから到達可能になる。
そのため Supabase Auth と RLS で、anon key だけでは個人データを読めない状態にする。

## 対象

以下のユーザー入力データは `user_id` owner scoped にする。

- `daily_logs`
- `google_health_daily_metrics`
- `settings`
- `food_master`
- `menu_master`

以下の Google Health OAuth token 保存テーブルは private schema に置き、service role 専用で扱う。

- `private.google_health_connections`

以下の派生データは単一の所有者に属する一組として扱い、登録した本人の session にだけ読み取りを許可する。

- `predictions`
- `analytics_cache`
- `forecast_backtest_runs` / `forecast_backtest_metrics` / `forecast_backtest_predictions`

`career_logs` は従来どおり authenticated session の読み取りに限定する。

## Supabase Auth 設定

1. Supabase Dashboard で自分用ユーザーを作成する。
2. 公開 signup は無効化するか、invite / 手動作成のみにする。
3. アプリの環境変数に許可メールを設定する。

```bash
ALLOWED_AUTH_EMAIL=you@example.com
```

この値は `/api/auth/session` の server-side 検証だけで使う。所有者メールを browser bundle に含めないため、`NEXT_PUBLIC_` では定義しない。
本番 / preview ではこの値が未設定の場合、Auth gate は fail-closed になり、ログイン済み Supabase Auth ユーザーも許可しない。
ローカル開発では未設定でも server-side allowlist 判定を通すが、デプロイ環境では必ず設定する。

## Auth cookie

ブラウザで Supabase Auth にログインした後、`/api/auth/session` が access token を検証し、server-side access 用の `bc_auth_access_token` を httpOnly cookie として保存する。
クライアントコードはこの cookie を `document.cookie` で直接書き込まない。

この cookie は Server Components / Route Handlers / Server Actions が RLS 適用済み Supabase client を作るための server-side access 用である。
Client Components のデータ取得は `/api/client-data` 経由で server-side Supabase client に寄せ、browser Supabase client は `persistSession: false` で session を永続化しない。
既存ブラウザに残っている Supabase Auth storage key は auth cookie 同期時に削除する。

ログアウト時はサーバーで現在のセッションのみを終了し、結果にかかわらず access / refresh の両 Cookie を破棄する。
同じブラウザの他タブにも通知し、再ログインまでログアウト済みの印を保持して、遅れて届いた自動更新の応答は利用しない。
認証サービス側で終了を確認できなかった場合はログイン画面で通知する。アプリに通信できなかった場合はログアウトを再試行する。
他の端末のセッションは維持する。更新セッションの終了後も、発行済みの access token は有効期限まで有効な場合がある。

## 既存データ backfill

`20260425000000_single_user_auth_rls.sql` 適用後、既存行の `user_id` は `NULL` のまま残る。
Supabase Dashboard の `auth.users` で owner user id を確認し、SQL Editor で一度だけ以下を実行する。

```sql
-- owner user id に置き換える
DO $$
DECLARE
  owner_id UUID := '00000000-0000-0000-0000-000000000000';
BEGIN
  UPDATE daily_logs     SET user_id = owner_id WHERE user_id IS NULL;
  UPDATE settings       SET user_id = owner_id WHERE user_id IS NULL;
  UPDATE food_master    SET user_id = owner_id WHERE user_id IS NULL;
  UPDATE menu_master    SET user_id = owner_id WHERE user_id IS NULL;
END $$;
```

backfill 前は、RLS により既存行がアプリから見えない。これは意図した移行状態。

backfill 後は、以下の確認用 SQL で owner scoped 対象テーブルに `user_id IS NULL` の既存行が残っていないことを確認する。
この SQL は確認専用で、データは変更しない。

```sql
SELECT 'daily_logs' AS table_name, COUNT(*) AS null_user_id_count FROM daily_logs WHERE user_id IS NULL
UNION ALL
SELECT 'settings', COUNT(*) FROM settings WHERE user_id IS NULL
UNION ALL
SELECT 'food_master', COUNT(*) FROM food_master WHERE user_id IS NULL
UNION ALL
SELECT 'menu_master', COUNT(*) FROM menu_master WHERE user_id IS NULL;
```

全行の `null_user_id_count` が `0` であれば、既存データの owner backfill は完了している。
いずれかが `0` 以外の場合、そのテーブルの既存行は RLS によりアプリから見えない可能性がある。

## 予測・分析結果の所有者

`20261229000001_restrict_derived_data_to_owner.sql` は空の `private.ml_owner` を作る。
登録するまで上記 5 テーブルの既存行は保持され、アプリからは見えない。予測 CSV もデータ行を返さない。
メールアドレスや登録順、入力行数から所有者を自動で決める処理はない。

1. 対象環境への適用と登録は別途承認を得て行う。切り替え中は旧バッチを含め書き込みを止める。
2. 管理者が `ALLOWED_AUTH_EMAIL` で許可した本人の `auth.users.id` と、既存の全結果がその本人だけに属することを確認する。
   帰属が不明な結果や混在があれば登録せず、データの扱いを別途決める。
3. 確認済みの UUID を管理者が `private.ml_owner(user_id)` に 1 件だけ INSERT する。
   実際の UUID はリポジトリやログに残さない。登録後は下記の動作確認を行う。

設定は 1 行に制限され、アプリとバッチからは変更できない。バッチ用の `get_ml_owner_id()` は
`service_role` だけが実行でき、未登録時は NULL を返す。
Auth ユーザーを削除すると登録も解除される。アカウントの再作成や変更時は既存の結果を別の UUID に引き継がず、帰属を再確認する。

### ML バッチの入力と保存

- 日次集計、体重予測、バックテストは `get_ml_owner_id()` で取得した ID で `daily_logs.user_id` を絞り込む。
  別ユーザーと未確定の行は取得しない。所有者の入力がなければ保存をスキップする。
- マイグレーション未適用、未登録、設定取得失敗、不正な応答の場合は処理をエラー終了し、既存結果を更新しない。
- 保存開始前に同じ所有者であることを再確認する。照合と書き込みは別リクエストのため、所有者設定を変更する場合は実行中のバッチがないことを確認し、完了まで新規実行を止める。

## 動作確認

- 未ログイン状態でアプリを開くとログイン画面だけが表示される。
- ログイン後、通常画面が表示される。
- `daily_logs` などの主要テーブルは、Supabase anon key だけでは読み書きできない。
- `google_health_daily_metrics` はログイン済み session の自分の `user_id` 行だけを読み書きできる。
- `private.google_health_connections` は service role 専用で、ブラウザや anon / authenticated role から直接読ませない。
- 予測・分析結果は所有者だけがダッシュボード、TDEE、予測精度、予測 CSV で確認でき、別の session と未ログインでは取得できない。
- 空のローカル DB で `supabase/tests/derived_data_owner.test.sql` を実行し、5 テーブルの読み取りとバッチの保存を確認する。
- 自分の session で作成した行には `user_id` が入る。
- CSV export / Google Health 同期はログイン済み session の行だけを対象にする。

## 注意

- `SUPABASE_SERVICE_ROLE_KEY` は server 専用。`NEXT_PUBLIC_` にしない。
- ML バッチは RLS をバイパスするため、入力取得には `ml-pipeline/ml_owner.py` を使う。ID や検索条件を含む URL はログに出さない。
- この実装は single-user hardening であり、チーム共有や複数ユーザーの権限 UI は対象外。
