# body-comp-tracker-v2

個人利用のボディメイク / 体重管理アプリ。
減量・大会準備の進捗判断と振り返りを目的として使用する。
単なる記録ではなく、「何を調整すべきか」が読み取れることを重視している。

## 主要機能

### 日次ログ記録

- 体重
- Macro（カロリー・タンパク質・脂質・炭水化物）
- コンディション：便通・トレーニング種別・勤務モード
- Google Health：歩数・睡眠・深睡眠・HRV・安静時心拍数
- メモ
- ※ leg_flag は training_type から自動導出（直接入力なし）

**便通の記録について**
`had_bowel_movement` は三状態（`null` = 未記録 / `false` = 便通なし / `true` = 便通あり）で管理している。
DB は `BOOLEAN DEFAULT NULL` に移行済み。
「未記録」と「便通なし」を区別した集計・分析が可能。

### ダッシュボード

今日の食事、上部 3 パネル（KpiCards / GoalNavigator / WeeklyReview）と、下部タブ切替セクションで構成される。

**上部 3 パネル**

- **今日の食事** は日本時間の当日分と設定中の目標から残量を表示する。追記は保存済みの合計に今回分を加算し、置換は今回分のみを残す。記録画面の見込みは保存してからホームに反映する。
- **KPI カード**: 現在体重・残り日数（週数）・目標到達予定日
- **GoalNavigator**: 「このままで間に合うか」の判断パネル
  - 体重進捗（現在 / 目標 / 残り kg）
  - ペース分析（必要ペース vs 実績ペース、単位: kg/2週）
  - 減量中の調整提案は設定中の目標と、週平均摂取量にペース補正を加えた試算を別々に表示する。試算は設定や今日の残量に自動反映しない。
  - 月次計画進捗: `buildMonthlyGoalPlan` が算出した当月末目標に対し、現在の 7 日平均体重がどの位置にあるかをゲージ＋差分で表示
- **直近7日サマリー（WeeklyReview）**: 「今日を含む直近7暦日」のローリング集計。固定週ではなく常に今日起点で動く
  - 体重（14暦日トレンド含む）・カロリー・タンパク質比・エネルギーバランス差・停滞検知を表示
  - 栄養 PFC の詳細は Macro ページ、TDEE 詳細は TDEE ページに委譲。ダッシュボードでは要約に寄せている
- 3 パネルの役割は分離しており、同じ意味の数値が重複して表示されない

**体重トレンド `kg/週` の意味統一**
KPI カードの `kg/週` 表示と直近7日サマリーの「14日トレンド」は、14暦日ベースの線形回帰（傾き × 7）に統一されている。
前週比（直近7暦日平均 vs 前7暦日平均の差）は別指標として残る。

**下部タブ: 直近ログ / カレンダー / 月別サマリー**

- **直近ログ**: 日次ログの一覧表示
- **カレンダー**: 月間カレンダー形式で当月のログを俯瞰（後述）
- **月別サマリー**: 月単位の集計サマリー＋月次計画 vs 実績比較表（`MonthlyGoalTable`）
  - `buildMonthlyGoalPlan` の plan entries と daily_logs を結合し、月ごとに以下の列を表示
    - 月初体重 / 月末目標 / 実績月末 / 差分 / 状態 / 翌月必要変化量
  - **状態** (`progressState`): Cut/Bulk フェーズを考慮した月ごとの進捗判定（先行 / 計画内 / 遅れ / 未確定）
    - Cut: diffKg < −0.2 kg → 先行、> +0.2 kg → 遅れ
    - Bulk: diffKg > +0.2 kg → 先行、< −0.2 kg → 遅れ
    - 当月 partial / 未来月 / データなしは「未確定（—）」
  - **翌月必要変化量** (`nextRequiredDeltaKg`): 次月の月末目標から実績月末体重を引いた値。実績なし・最終月は空欄
  - 当月は直近実測値を表示（`*` 注記付き）、未来月は空欄
  - モバイル表示: 月初体重・翌月必要変化量は sm 以上でのみ表示（`hidden sm:table-cell`）

### 月間カレンダー

react-day-picker v9 ベースの月間カレンダー。当月をデフォルト表示し、前月 / 翌月への切替が可能。

各日セルに表示される情報（縦方向優先順）:

1. 日付（左上）/ 祝日名（右端、補助テキスト）
2. 体重（太字）
3. 体重前日差分（色付き）
4. 摂取カロリー
5. カロリー差分（補助行）
6. 特殊日タグ（チートデイ・リフィード等）
7. コンディションタグ（便通・トレーニング種別・勤務モード、sm 以上）

土日祝の表示:

- 土曜: 日付テキスト `text-sky-600` / セル `bg-sky-50`
- 日曜・祝日: 日付テキスト `text-rose-600` / セル `bg-rose-50`
- 今日: `ring-2 ring-inset ring-blue-400` でリング表示
- 祝日判定: `japanese-holidays` パッケージ。祝日名を日付行右端に補助表示
- 開始曜日: 日曜始まり

差分計算は `buildCalendarDayMap`（`lib/utils/calendarUtils.ts`）に委譲。欠損日を跨いだ直前ログとの差分を表示する。

### 体重推移・予測チャート

ForecastChart（`src/components/charts/ForecastChart.tsx`）は 3 タブ（7日 / 31日 / 全体）で切替表示する。

- **月次目標ステップライン**: plan entries がある場合のみ表示。`buildMonthlyGoalPlan` の entries を `stepAfter` 折れ線で描画（月内フラット・月境界で段差）
- **縦軸ラベル**: 整数表示（`Math.floor`）に統一
  - 7日タブ: 1 kg 刻み
  - 31日タブ: 2 kg 刻み
  - 全体タブ: Recharts 自動（刻み幅指定なし）
- **目標体重ライン・大会日縦線**: 全体タブのみ表示
- **予測ライン（NeuralProphet）**: 全体タブのみ表示。7日 / 31日タブでは実績ログのみを描画

### Macro 画面

- 週平均カロリー・PFC の目標差分
- 前週比
- PFC kcal 比率
- ホームと同じ日本時間の直近7暦日と、その前の7暦日を比較。期間と集計日数の内訳を表示し、記録がない日を過去の値や0で補わない。
- 週平均・前週比・目標差・週のPFC比率とホームの週次所見は、正のkcalがある確定日と旧記録だけを対象とする。PFCは項目ごとに欠損を除き、0gを含めて平均する。入力中も日次表・グラフに残し、体重変化率は食事の状態を問わない。
- 増量中の週次集計は今シーズンの計画開始日以降に限定。グラフ・日次表はシーズンをまたいで当日までの実績を表示する。

### TDEE 画面

- 最初に推定TDEEの14日平均、摂取の7日平均、平均収支（摂取 − 推定TDEE）を表示する。食事は確定済みと対象の旧記録を集計し、入力中・未来日の食事を除外する。
- 「集計の詳細」から推定日数、同じ日に体重と食事が揃った日数、信頼度の根拠、推定TDEEの7日平均と設定値による参考値を確認できる。
- 初期のグラフは30日間の消費と摂取。TDEE推移・エネルギー収支に切り替えられ、期間は全期間や今・前シーズンも選べる。グラフと日別の内訳で選択日を共有する。
- 「期間比較・体重変化」では14日前との平均値の差、収支から予測した1週間の変化、実際の平均体重の変化を分けて示す。
- 「表示を更新」は保存済みの推定結果を読み直す。`ml-daily` による再計算は起動しない。

### 短期体重要因分析の扱い

- XGBoost による AI 因子分析は #720 で削除済み
- `analytics_cache` の `xgboost_importance` は今後 read / write しない
- SHAP ベース説明は将来課題ではなく、実装しない方針とする
- 今後の分析軸は TDEE、予測精度、データ品質に寄せる

### 予測精度ページ（`/forecast-accuracy`）

- walk-forward backtest（NeuralProphet）の結果を表示
- 単日体重ベース / 7日平均体重ベース（sma7）の 2 系列を比較表示
- **手動更新ボタン**: ISR キャッシュが残っていても、保存済み backtest 結果をすぐ反映できる
  - backtest の再実行ではなく、保存済み結果の再表示（キャッシュ再検証）である
  - 通常の 1 時間キャッシュ戦略は維持されており、backtest 実行直後の確認時のみ使う

### 履歴（History）

- `seasons` を正本として、進行中・終了済み、Cut・Bulkが分かる一覧を表示
- 選択したシーズンと同じフェーズだけを、各シーズンの目標日基準で比較
- 日次系列は `daily_logs.season_id` を優先し、存在しない終了済み履歴だけ `career_logs` を使用して二重計上を防止
- 終了済み月次計画は保存済み `monthly_plan_snapshot` を表示し、現在設定から再計算しない
- シーズン未所属ログとphase不明のlegacy履歴は件数・扱いを案内し、比較から除外

### 設定（Settings）

- [個人データの保存・削除・復旧](docs/personal-data-retention.md) に、Google Health の連携解除後に残る記録、CSV から戻せる項目、削除済み記録の扱いをまとめています。
- 目標体重・大会日付・TDEE 設定などを管理
- 保存は Server Action + shared schema（settingsSchema.ts）で一元処理
- 読み取りは typed domain model（AppSettings）に変換して利用
- UI integration test（jsdom）で保存導線・fallback 導線を自動検証
- **シーズン設定（SeasonLifecycleSection）**: 最終目標を中心に、シーズン開始情報・計画開始情報をまとめて表示
  - 「シーズン設定を編集」で最終目標またはBulkの増量計画開始日を選び、再計算後の月別目標と手動設定への影響を確認して保存する
  - シーズン開始日・開始時体重は読み取り専用。増量計画開始日は同日の体重記録から基準体重を設定する
  - 月別目標に未保存変更がある間はシーズンの操作を無効化し、シーズン操作中は月別目標の編集を無効化する
- **月別目標（MonthlyGoalPlanSection）**: `buildMonthlyGoalPlan` を使い、大会日・目標体重から月末目標を自動配分してプレビュー表示
  - 進行中 `season` の計画開始日・開始月・開始体重・目標を計画入力として使用する
  - Bulkはシーズン開始日以降の体重記録日を増量計画開始日に選べる。開始体重は同日の記録から自動設定し、それ以前を体重調整期間として評価から除外する
  - 各月を手動 override すると、その月の目標体重が固定され、残余 kg が後続月に線形再配分される
  - override 済み月には「解除」ボタンを表示。解除すると override 配列から削除され `buildMonthlyGoalPlan` が再計算する
  - override は upsert 方式で管理: 既存 override を上書きし、他月の override を消さない
  - `monthly_plan_overrides`（JSON 配列）として進行中 `season` に保存し、終了時は `monthly_plan_snapshot` に固定する
  - 「変更を保存」で確定、「未保存の変更を元に戻す」で保存済みの計画へ戻せる。「すべて自動に戻す」は確認後に進行中シーズンの手動 override を全件解除する

### fallback 表示

- データ未取得・未計算の項目はページ全体を止めず、該当項目のみ unavailable 表示にする
- DB フェッチエラー（`kind: "error"`）と「まだデータがない」（`kind: "ok"` で空）は別扱い。
  エラー時はページ上部にエラーバナーを表示しつつコンテンツを graceful degradation させる。

### スマホ対応

主要画面についてスマホ表示を前提としたUI最適化を実施している。

- **モバイル下部タブバー**: 主要ページへの移動を片手で行いやすくする固定タブバーを追加
- **ダッシュボード**: 入力フォームを常時展開せず、KPI・ゴールガイド・週次レビューを先に確認できる導線に整理
- **History**: 重要なシーズン比較を先に表示し、詳細比較は後段で確認できる構成に再設計
- **TDEE / Macro**: 日次テーブルをモバイル向けカード表示でも読めるようにし、横スクロール依存を解消
- **Foods**: 検索バーを最上位に配置し、食品・セットメニューともにスマホ向けカード表示を導入
- **Settings**: セクション分割・アコーディオン化・固定保存バーにより、長い設定画面でも操作しやすく整理
- **Forecast Accuracy**: ベストモデルと主要差分をモバイルで把握しやすい要約カードを追加

共通レイアウト基盤（`PageShell` / `BottomSpacer` / `TableScroll`）を整備し、ページ間で余白・固定UI・横スクロール処理の一貫性を確保している。

---

## 実装済み基盤

### 保存・入力基盤

| 項目 | 内容 |
|---|---|
| 保存安全性 | daily_logs の部分更新安全化（未操作フィールドを上書きしない） |
| 食事の確定状態 | `daily_logs.nutrition_status` は入力中を `draft`、本人の確定を `confirmed` とする。NULL は正の kcal なら旧記録、食事なしなら未記録。日合計と状態は `save_daily_log_with_status` で一括保存する。未来日は入力中で保持し、当日以降も自動確定しない。 |
| atomic 保存 | `saveDailyLog` が `save_daily_log_partial` RPC を呼ぶ atomic upsert に移行。fetch-then-upsert の競合を排除 |
| log_date 検証 | `parseLocalDateStr` による厳密バリデーション。不正フォーマットを保存前に拒否 |
| had_bowel_movement 三状態 | DB を `BOOLEAN DEFAULT NULL` に移行。null=未記録 / false=便通なし / true=便通あり の意味論を保存から分析まで貫通 |
| nullable UX | three-state（未操作 / 明示値 / 明示クリア）の整合性を確認・整備 |
| 日付基準統一 | 残り日数・週次比較の計算を JST 基準で統一（`calcDaysLeft` / `toJstDateStr`） |

### 分析・ML 基盤

| 項目 | 内容 |
|---|---|
| backtest 実験基盤 | `backtest.py` が CLI オプション（`--series-type` / `--max-origins` / `--origin-step-days` / `--horizons` / `--feature-set`）で実験条件を制御可能。デフォルト設定を変えずに条件比較できる |
| TDEE batch canonical | フロント再計算を廃止。`enrich.py` が算出した値を canonical として表示 |
| 読み取りエラー区別 | `QueryResult<T>` discriminated union（`kind: "ok"` / `kind: "error"`）で、DB エラーと正常な空状態を型レベルで分離。主要クエリ（daily_logs / career_logs / settings 系）に適用し、各ページで error banner を表示しつつ graceful degradation を維持する |

### settings / query layer

| 項目 | 内容 |
|---|---|
| settings 統一 | Server Action + shared schema（settingsSchema.ts）で保存。typed AppSettings で読み取り |
| query layer | Supabase read 系ロジックを `src/lib/queries/` に集約。主要クエリは `QueryResult<T>` で状態を明示し、補助的なクエリ（career_logs-for-dashboard / predictions 等）はベストエフォートで空配列フォールバック。意図を JSDoc に明記 |
| UI integration tests | 保存導線・fallback 導線を jsdom ベースで自動検証 |

### CI

| 項目 | 内容 |
|---|---|
| TypeScript | lint / tsc / jest / build を CI で自動検証 |
| Python | 予測・分析・バックテスト・ワークフローと履歴取り込みの単体テストを実行 |
| SQL | 一時DBで `supabase/tests/*.test.sql` を実行。SQL エラーがあれば失敗 |
| E2E | 画面・保存・料理・TDEE・食品DB・設定・予測・単位・CSVを隔離環境で確認 |

#### SQL・E2E の隔離実行

`.github/workflows/e2e.yml` は、ジョブごとに Supabase の Auth・API・DB を起動し、
`supabase/migrations` を適用する。架空の利用者と食品を作り、同じローカル API を使って
Next.js をビルド・起動する。E2E 用の GitHub Secrets や常設のクラウド環境は不要。

| コマンド | 用途 | 成功の確認 |
|---|---|---|
| `npm run e2e:smoke` | 通常のローカル開発で未認証のログイン画面を確認する | 1件成功、認証済み10件はスキップ |
| `node e2e/run-smoke.mjs` | CI と同じ隔離環境でログインから食品の表示まで確認する | `11 passed, 0 skipped`、終了コード0 |
| `E2E_WRITE_TESTS=true E2E_RECIPE_TESTS=true node e2e/run-smoke.mjs` | PR と同じ SQL・画面・保存・料理・TDEE・食品DB・設定・予測・単位・CSVのテストを実行する | SQL 全件と E2E 39件が成功し、`Isolated DB cleanup verified.` が表示される |

全件実行には Node.js 24、Docker、Supabase CLI 2.75.0、Google Chrome が必要。
通常の環境設定を持ち込まない新規チェックアウトで `npm ci` を実行し、依存関係の導入が成功してから開始する。
ポート 3000 と 55320〜55322 を空けておく。Docker の実装によっては公開ポートが全インターフェースに
バインドされるため、外部から接続できない隔離された実行環境を使う。

実行ごとに使い捨てのパスワードを生成する。管理用の鍵は初期化に限定し、トレースや認証情報を
含み得るレポートは保存しない。終了時には失敗時も今回のプロジェクトだけを停止してボリュームを破棄する。
設定不足や接続先の不一致で失敗した場合は、通常利用の認証情報を指定せず、実行環境を確認する。

PR と main 更新時に自動実行し、手動実行にも対応する。保存・SQL・TDEE・設定・予測・CSV は `E2E_WRITE_TESTS=true`、
料理・食品DB・単位の操作テストは `E2E_RECIPE_TESTS=true` のときだけ追加される。通常の開発環境での書き込みは行わない。
手動の確認範囲と再実行方法は [CONTRIBUTING.md](CONTRIBUTING.md#e2e-tests-playwright) を参照する。

---

## 開発状況 / 今後の方針

本プロジェクトは主要な実装フェーズを一旦完了し、現在は運用期間に入っています。

運用期間の目的、想定期間、短期体重要因分析を扱わない方針、予測モデル改善、read projection / window 最適化の扱いについては `docs/project-status.md` を参照してください。

### 短期体重要因分析・SHAP の非採用

短期体重の要因分析は実運用で確認しないため、XGBoost による AI 因子分析は #720 で削除済み。
SHAP ベース説明も将来課題ではなく、実装しない方針とする。

今後は TDEE、予測精度、データ品質、記録継続性を主な分析・改善対象にする。

### read projection / window 最適化（現時点では保留）

画面別 projection query への分離は完了済み（`fetchDashboardDailyLogs` / `fetchMacroDailyLogs` / `fetchTdeeDailyLogs` 等）。
詳細は `docs/daily-logs-read-inventory.md` を参照。
ページネーション・cursor-based pagination は個人利用規模で不要のため保留中。

---

## アクセス制御の前提

このアプリは **個人利用** を前提としつつ、デプロイ時に外部から到達できる可能性に備えて Supabase Auth と RLS を導入している。
アプリ画面はログイン必須で、主要なユーザー入力データは `user_id = auth.uid()` で owner scoped にする。

### Supabase client と key の使い分け

| 用途 | key | 場所 |
|---|---|---|
| フロントエンド（ブラウザ） | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `src/lib/supabase/client.ts` |
| Server Components / Server Actions / Route Handlers | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `src/lib/supabase/server.ts` |
| ML バッチ（GitHub Actions） | `SUPABASE_SERVICE_ROLE_KEY` | ml-pipeline（GitHub Secrets 経由） |

Server 側では anon key に加えて httpOnly cookie から取得した Supabase Auth の access token を渡すため、**RLS ポリシーが主要なアクセス制御層** となる。
Client Components のデータ取得も `/api/client-data` 経由で server-side Supabase client に寄せ、browser Supabase client は session を永続化しない。

### RLS ポリシーの方針

`supabase/migrations/` で定義された RLS ポリシーは以下の方針に基づく:

| テーブル群 | anon | authenticated | service_role |
|---|---|---|---|
| `daily_logs` / `google_health_daily_metrics` / `food_master` / `menu_master` / `settings` | なし | 自分の `user_id` 行のみ SELECT / INSERT / UPDATE / DELETE | RLS バイパス |
| `predictions` / `analytics_cache` / `forecast_backtest_*` | なし | 登録した所有者のみ SELECT | RLS バイパス（ML バッチが書き込み） |
| `career_logs` | なし | SELECT のみ | ALL |

### 個人利用デプロイ時の成立条件

- Supabase Auth で自分用ユーザーを作成している
- 公開 signup を無効化するか、invite / 手動作成のみにしている
- 本番 / preview では server-only `ALLOWED_AUTH_EMAIL` に許可メールを設定している
- 既存データの `user_id` backfill を完了している
- [予測・分析結果の所有者](docs/security-single-user-auth.md#予測分析結果の所有者)を確認し、`private.ml_owner` に登録している。未登録時は派生データを表示しない
- `SUPABASE_SERVICE_ROLE_KEY` はサーバー専用（GitHub Secrets / `.env.local`）に限定し、クライアントバンドルに含めない

本番 / preview で `ALLOWED_AUTH_EMAIL` が未設定の場合、Auth gate は fail-closed になり、Supabase Auth ユーザーが存在してもログインを許可しない。
ローカル開発では未設定でも server-side allowlist 判定を通すが、デプロイ環境では必ず設定する。

### /api/export エンドポイントについて

`/api/export` はログイン済み session を要求し、`daily_logs` / `food_master` / `predictions` を CSV で返す。
`daily_logs` export では `google_health_daily_metrics` を日付でマージし、Google Health 由来の歩数・睡眠・HRV・安静時心拍数も含める。
ユーザー入力データは RLS により自分の `user_id` 行だけが返る。

- `daily_logs` には体重・腸の記録など個人データが含まれる
- Google Health 同期・export はログイン済み session の権限で実行する

### 将来 multi-user 対応を行う場合

1. `daily_logs.log_date` や `settings.key` などのグローバル UNIQUE / PRIMARY KEY を `user_id` 複合キーへ移行
2. ユーザー招待・削除・権限管理 UI を追加
3. ML バッチの入力選択と結果の保存先を利用者ごとに分離

---

## Tech Stack

| Layer | Stack |
|---|---|
| Frontend | Next.js (App Router) + TypeScript + Tailwind CSS 4 |
| Database | Supabase (PostgreSQL + RLS) |
| Charts | Recharts |
| ML batch | Python — NeuralProphet / TDEE enrich (GitHub Actions, 日次 cron) |

## ローカル開発

### 1. 環境変数を設定する

`.env.local` を作成し、Supabase の接続情報を設定する。

```
NEXT_PUBLIC_SUPABASE_URL=https://<project>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
```

### 2. DB スキーマを初期化する（新規環境の場合）

クリーンな Supabase project に対してスキーマを初期構築するには、Supabase CLI でマイグレーションを適用する。
リモート DB に接続する前に、[DB 接続の確認手順](docs/database-tls.md) に従って対象プロジェクトと TLS 設定を確認する。`PROJECT_REF` には対象の参照 ID、`DB_CA_FILE` には対応する CA 証明書の絶対パスを指定する。

```bash
# Supabase project にリンク（初回のみ）
PGSSLMODE=verify-full PGSSLROOTCERT="${DB_CA_FILE:?}" npx supabase link --project-ref "${PROJECT_REF:?}"

# supabase/migrations/ を本番 DB に適用
PGSSLMODE=verify-full PGSSLROOTCERT="${DB_CA_FILE:?}" npx supabase db push
```

`supabase/migrations/` だけで以下のテーブル・関数・RLS policy・トリガーが再現される:

| テーブル | migration ファイル |
|---|---|
| `daily_logs` | `20260101000000_create_daily_logs.sql` + 後続 ALTER 群 |
| `food_master` | `20260101000001_create_food_master.sql` |
| `menu_master` | `20260101000002_create_menu_master.sql` |
| `settings` | `20260101000003_create_settings.sql` |
| `predictions` | `20260308000000_create_predictions_and_analytics_cache.sql` |
| `analytics_cache` | `20260308000000_create_predictions_and_analytics_cache.sql` |
| `career_logs` | `20260308000001_create_career_logs.sql` |
| `seasons` | `20260829000000_create_seasons.sql` + `20260829000001_backfill_seasons.sql` + `20260829000002_create_season_lifecycle_rpcs.sql` + `20260829000003_add_season_monthly_plan_lifecycle.sql` |
| `forecast_backtest_*` | `20260311000000_create_backtest_tables.sql` |

RPC 関数 `save_daily_log_partial` は `20260315000003_fix_save_daily_log_partial_update_first.sql` で確定版が定義される。

#### 既存 DB にマイグレーションを追加した場合

`supabase/migrations/` にファイルを追加したら、必ず続けて以下を実行する:

```bash
PGSSLMODE=verify-full PGSSLROOTCERT="${DB_CA_FILE:?}" npx supabase db push
```

> **備考**: 既に本番 DB に後続の migration が適用済みの状態で、より古いタイムスタンプの migration を追加した場合（例: 初期 create migration の遡及追加）は `--include-all` フラグが必要になる。
> ```bash
> PGSSLMODE=verify-full PGSSLROOTCERT="${DB_CA_FILE:?}" npx supabase db push --include-all
> ```
> 遡及追加 migration は `CREATE TABLE IF NOT EXISTS` / `DO $$ EXCEPTION WHEN duplicate_object` などで冪等に書くこと。

### 3. 依存インストールと開発サーバー起動

```bash
npm install
npm run dev
```

### 4. コミット前の確認

```bash
npm run lint
npx tsc --noEmit
npm run build
```

### 4.1 個人利用デプロイ時のアクセス制御

Vercel などにデプロイする場合は、個人利用でも Supabase Auth + RLS を前提にする。
主要なユーザー入力テーブルは `user_id = auth.uid()` で所有者を判定し、予測・分析・バックテスト結果は登録した所有者のみに読み取りを許可する。
そのため anon key だけでは、ユーザー入力データもバッチ生成・分析データも読めない。

初回移行時は Supabase Auth の自分用ユーザーを作成し、server-only `ALLOWED_AUTH_EMAIL` を設定した上で、
既存行の `user_id` を owner user id で backfill する。手順は [docs/security-single-user-auth.md](docs/security-single-user-auth.md) を参照。

Google Health 連携を本番環境で使う場合は、Google Cloud OAuth、Vercel の server-only env、Supabase service role、quota / billing、OAuth verification を事前に確認する。
手順は [docs/google-health-production-readiness.md](docs/google-health-production-readiness.md) を参照。

### 5. テスト実行（unit tests + UI integration tests）

```bash
node_modules/.bin/jest --no-coverage
```

ML バッチ (`ml-pipeline/`) は `SUPABASE_URL` と `SUPABASE_SERVICE_ROLE_KEY` が必要。
日次集計・体重予測・バックテストは[予測・分析結果の所有者](docs/security-single-user-auth.md#予測分析結果の所有者)の入力だけを取得する。
DB 側の設定を確認できない場合や処理中に所有者が変わった場合は、保存前にエラー終了する。
GitHub Actions で実行することを前提としており、ローカル実行は原則行わない。
