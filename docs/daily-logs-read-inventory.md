# daily_logs read API 利用箇所棚卸し

> Issue: #164（設計整理）、#165（Dashboard read 実装）、#166（Macro / TDEE read 整理）、#167（front / full read 経路分離）
> 作成日: 2026-03-21 / #165 追記: 2026-03-21 / #166 追記: 2026-03-21 / #167 追記: 2026-03-21
> 目的: 後続 Issue (#165 #166 #167) が迷わず着手できる粒度での設計整理

> #765 更新: Dashboard は月別の所属表示用に `season_id` を追加取得（当時17列）。月別は `seasons` を正本として表示し、現在シーズンへ補完しない。以下の #165 実装サマリーは当時の記録。

> #928 ではホームで食事の状態と版を取得する。現行の取得列は19列で、旧DBでは未導入の列を除いて取得する。

> #778 更新: 食事記録は `calories > 0` を記録済み、`calories / protein / fat / carbs` の全 `NULL` を未記録とする。`0 kcal` は絶食日として扱わず、保存・集計・表示・ML処理から除外する。

---

## 0a. #165 実装サマリー（Dashboard read 整理）

#165 で以下を実施した:

- `fetchDashboardDailyLogs()` を新設（`src/lib/queries/dailyLogs.ts`）
  - SELECT: 16列（`note` と `leg_flag` を除く全列）
  - 全期間・log_date ASC・QueryResult 返却
- `src/app/page.tsx` を `fetchDashboardDailyLogs()` に切り替え
- `fetchDailyLogs()` は Macro / TDEE の暫定共用として残存（`@deprecated` 付与）
  - #166 完了後に削除予定

### なぜ専用 query を作ったか

Dashboard は 18列中 16列を使用しており全列に近い。ただし:
- `note` は Dashboard のいかなる関数・コンポーネントでも参照されない
- `leg_flag` は `training_type` の派生値で、Dashboard では使われない
- 専用 query として命名することで「Dashboard が daily_logs に依存する全列集合」が
  コードから一目でわかる状態になる（完了条件の主眼）
- #166 完了後 `fetchDailyLogs()` が削除されると、
  `fetchDashboardDailyLogs()` が daily_logs の唯一の「全期間」front read となり責務が明確になる

### なぜ全期間取得を維持したか（#164 の結論を踏襲）

- `calcReadiness` のトレンド計算: 14日・30日平均で過去データが必要
- `monthlyGoalVisualization`: 大会月まで全月の実績データが必要
- `ForecastChart`: 全期間の体重プロットが必要
- `stale 判定`: `fetchLatestUpdatedAt()` が担当（#166 で新設）

---

## 0b. #166 実装サマリー（Macro / TDEE read 整理）

#166 で以下を実施した:

- `MacroDailyLog` 型を `src/lib/supabase/types.ts` に追加
  - `Pick<DailyLog, "log_date" | "weight" | "calories" | "protein" | "fat" | "carbs">`
- `TdeeDailyLog` 型を `src/lib/supabase/types.ts` に追加
  - `Pick<DailyLog, "log_date" | "weight" | "calories">`
- `fetchMacroDailyLogs(days=60)` を新設（`src/lib/queries/dailyLogs.ts`）
  - SELECT: 6列、DESC LIMIT 60、クライアント側で昇順 reverse、QueryResult 返却
- `fetchTdeeDailyLogs(limit=180)` を新設（`src/lib/queries/dailyLogs.ts`）
  - SELECT: 3列、DESC LIMIT 180、クライアント側で昇順 reverse、QueryResult 返却
  - デフォルト 180 の根拠: enriched が unavailable の fallback グラフで約 6 か月の体重推移を維持するため
  - KPI / テーブル用の直近 14 日は page.tsx 側で `slice(-14)` により切り出す
- `fetchLatestUpdatedAt()` を新設（`src/lib/queries/dailyLogs.ts`）
  - `updated_at DESC LIMIT 1` で MAX(updated_at) を取得、ベストエフォート（null fallback）
  - Macro / TDEE の analytics_cache stale 判定に使用
- `fetchDailyLogs()` を削除（全列取得の暫定共用クエリ、#165 で @deprecated 付与済み）
- `src/app/macro/page.tsx` を `fetchMacroDailyLogs` + `fetchLatestUpdatedAt` に切り替え
- `src/app/tdee/page.tsx` を `fetchTdeeDailyLogs` + `fetchLatestUpdatedAt` に切り替え
- `src/lib/utils/calcMacro.ts` の関数シグネチャを `DailyLog[]` → `MacroDailyLog[]` に変更

### stale 判定の設計変更

#165 まで: `logs.reduce()` で全取得行から MAX(updated_at) を計算
#166 から: `fetchLatestUpdatedAt()` で専用クエリとして取得

理由:
- Macro / TDEE が LIMIT 付きの窓取得になったため、取得行の中に最新 updated_at が含まれない場合がある
- `updated_at DESC LIMIT 1` の専用クエリにより、全件走査なしで正しく MAX を取得できる

---

## 1. 現行 read API 一覧

| 関数名 | 取得テーブル | SELECT 列 | 絞り込み | sort | 戻り値型 | fallback 方針 |
|---|---|---|---|---|---|---|
| `fetchDashboardDailyLogs()` | `daily_logs` | 19列（season_id, nutrition_status, nutrition_revision 含む） | なし | log_date ASC・全期間 | `QueryResult<DashboardDailyLog[]>` | error banner 表示、空配列フォールバック |
| `fetchMacroDailyLogs(days, end)` | `daily_logs` | 8列（log_date/weight/calories/protein/fat/carbs/season_id/nutrition_status） | `end − days + 1` から `end` まで（JST） | log_date DESC LIMIT days | `QueryResult<MacroDailyLog[]>` | error banner 表示・早期 return |
| `fetchTdeeDailyLogs(limit=180)` | `daily_logs` | 3列（log_date/weight/calories） | なし | log_date DESC LIMIT 180 | `QueryResult<TdeeDailyLog[]>` | error banner 表示、空配列フォールバック |
| `fetchLatestUpdatedAt()` | `daily_logs` | updated_at | なし | updated_at DESC LIMIT 1 | `string \| null \| undefined` | 0件は null、取得失敗は undefined（鮮度不明） |
| `fetchSeasonHistoryDailyLogs()` | `daily_logs` | log_date, weight, season_id | なし | log_date ASC | `QueryResult<SeasonHistoryDailyLog[]>` | error banner + career_logs fallback |
| `fetchDailyLogsForSettings()` | `daily_logs` | log_date, weight, calories, had_bowel_movement, work_mode, training_type, nutrition_status | なし | log_date ASC | `QueryResult<DataQualityLog[]>` | error banner 表示、空配列フォールバック |
| `fetchCareerLogs()` | `career_logs` | `*` (全列) | なし | log_date ASC | `QueryResult<CareerLog[]>` | error banner 表示、空配列フォールバック |
| `fetchCareerLogsForDashboard()` | `career_logs` | log_date, season, target_date | なし | log_date ASC | `Pick<CareerLog, ...>[]` | 空配列（ベストエフォート） |
| `fetchPredictions()` | `predictions` | `*` (全列) | なし | ds ASC | `Prediction[]` | 空配列（ベストエフォート） |

---

## 0c. #167 実装サマリー（front / full read 経路分離）

#167 で以下を実施した:

- `src/lib/queries/dailyLogs.ts` のファイルヘッダーを刷新
  - 「front SSR 専用 projection query モジュール」であることを明記
  - full read の所在（useDailyLogs hook / export route / ML batch）を一覧化
  - 新画面追加時の指針（専用 query をここに追加すること）を明記
- `src/lib/hooks/useDailyLogs.ts` に docstring を追加
  - client-side full read であること・MealLogger 専用であることを明記
  - Server Component は `src/lib/queries/dailyLogs.ts` を使うことを注記
- `src/app/api/export/route.ts` の full read 箇所にコメントを追加
  - CSV export のため全列必要であること・projection query 経路と別物であることを明記
- `src/lib/queries/queryResult.ts` の `fetchTdeeDailyLogs` コメントを修正（LIMIT 30 → 180）

**新設関数なし**: front SSR 側はすでに projection query 完全分離済みであり、
全読み取り用関数を追加しても呼び出し元がない。責務境界はコメント・docstring・docs で明文化した。

---

## 1a. front / full read 経路境界

### front SSR projection query（`src/lib/queries/dailyLogs.ts`）

- Server Components が Next.js SSR 時に呼ぶ read query のみを提供
- すべての関数が「画面必要列のみ」の projection query
- full read（`select("*")`）は含まない
- **ここを起点に新画面の query を追加すること**

### full read が必要な経路（front SSR query 外）

| 経路 | ファイル | 用途 | クライアント種別 |
|---|---|---|---|
| Client SWR hook | `src/lib/hooks/useDailyLogs.ts` | MealLogger フォーム hydration | Browser → `/api/client-data` → Server Route Handler（httpOnly Auth cookie + RLS） |
| CSV export route | `src/app/api/export/route.ts` | CSV ダウンロード（全列必要） | Server Route Handler（httpOnly Auth cookie + RLS） |
| ML batch enrich | `ml-pipeline/enrich.py` | TDEE 推定バッチ（log_date, weight, calories, nutrition_status） | Python supabase-py (service_role key) |
| ML batch predict | `ml-pipeline/predict.py` | 体重予測バッチ（log_date, weight のみ） | Python supabase-py (service_role key) |

### 各 full read が許容される理由

**`useDailyLogs.ts`**: MealLogger は編集フォームのため、どの列が操作されるか事前に絞れない。
Client Component の SWR だが、DB へ直接アクセスせず `/api/client-data?resource=daily_logs` を経由する。
Route Handler 側の server-side Supabase client が httpOnly cookie の access token を渡し、RLS で owner scoped に絞る。
Server Component SSR の projection 最適化とは別レイヤー。

**`api/export/route.ts`**: CSV エクスポートはユーザーがバックアップ目的で全データを取得するもの。
表示最適化の対象外であり、全列取得が機能要件。未ログイン時は 401 を返し、ログイン済み session の RLS 権限で自分の行だけを返す。

**`ml-pipeline/*.py`**: GitHub Actions cron で実行される Python バッチ。
anon key ではなく service_role key を使用し、JS の query layer と完全に独立した経路。
バッチごとに必要な列・期間が異なるため、front SSR の projection 最適化とは別に扱う。

### 将来の拡張指針

- **新しい画面（Server Component ページ）を追加する場合**: 必要列を絞った専用 query を `dailyLogs.ts` に追加する
- **`useDailyLogs.ts` の全列取得を変更する場合**: MealLogger の全フィールド参照を確認してから projection を検討する
- **full read を Server Component から呼ぶことは避ける**: `dailyLogs.ts` に `fetchDailyLogsFull()` 相当の関数を追加したくなった場合、その画面が本当に全列必要か再検討すること

---

## 2. 画面別 daily_logs read 要件

ホーム・栄養分析・設定は `nutrition_status` を取得し、記録画面は一覧と日付指定の全列取得を利用する。未適用DBの列未定義時だけ旧投影に戻す。通信・権限エラーや読み込み中を未記録とみなさない。取得後は `getNutritionState` でJST基準日に照らし、正の摂取量があれば入力中も当日の合計に含める。週平均には確定と状態のない旧記録を使い、本人の確定数は分ける。未来の予定は当日から入力中となる。CSV出力列は従来どおり。

### 2-1. Dashboard (`src/app/page.tsx`)

**使用クエリ:** `fetchDashboardDailyLogs()` (19列・全期間 — #165 実装、#765 所属列追加)

**実際に参照する列:**

| 列 | 参照箇所 | 備考 |
|---|---|---|
| `log_date` | calcReadiness, calcWeeklyReview, calcDataQuality, ForecastChart, RecentLogsTable, MonthlyCalendar, monthlyGoalVisualization, buildMonthStats | 日付インデックスとして全処理で使用 |
| `weight` | calcReadiness (7d/14d 平均・トレンド), calcWeeklyReview, buildMonthStats, monthlyGoalVisualization, ForecastChart, MonthlyCalendar | null 許容 |
| `nutrition_status` / `nutrition_revision` | 今日の食事・週次レビュー | 日合計の状態と追記可能な環境を区別する。版がない環境では追記を案内しない。 |
| `calories` | calcWeeklyReview (栄養収支), buildMonthStats, calcDataQuality, RecentLogsTable | null 許容 |
| `protein` | calcWeeklyReview (PFC 比率), buildMonthStats | null 許容 |
| `fat` | buildMonthStats (月間平均算出用・将来拡張) | 現状 MonthStats に avgFat なし、ただし calcWeeklyReview経由間接参照 |
| `carbs` | calcWeeklyReview (PFC 計算) | null 許容 |
| `training_type` | RecentLogsTable, calendarUtils (タグ表示) | null 許容 |
| `work_mode` | RecentLogsTable, calendarUtils (タグ表示) | null 許容 |
| `had_bowel_movement` | RecentLogsTable, calendarUtils (タグ表示) | null 許容 |
| nutrition_status | 食事の確定状態 | 旧形式では省略 |
| season_id | 所属シーズン | 未所属は null |
| updated_at | 更新判定用に別取得 | 末日以前の最新更新 |
| `season_id` | buildMonthlySeasonSummary | `seasons.id` と照合。null は未所属、未取得・参照先不明は所属不明。未入力日は数えない |

睡眠・歩数・HRV・安静時心拍数は `daily_logs` ではなく `google_health_daily_metrics` から別 query で取得し、日付でマージする。
旧 `daily_logs.sleep_hours` / `daily_logs.step_count` / `daily_logs.last_meal_end_time` は #710 で削除済み。

**必要期間:** 全期間（理由: calcReadiness のトレンド計算・monthlyGoalVisualization の月次実績・ForecastChart の全体俯瞰）

**sort:** log_date ASC（現状のまま）

**error fallback:** QueryResult → error banner + 空配列で graceful degradation。ページはブロックしない。

---

### 2-2. Macro (`src/app/macro/page.tsx`)

**使用クエリ:** `fetchMacroDailyLogs(60, end)`（8列）と `fetchActiveSeason()`

ページで日本時間の基準日を一度決め、当日以前の表示末日を `end` としてDBで `end − 59日 <= log_date <= end` を指定してから日付降順で最大60件を取得する。未来の予定を実績に含めず、当日以前の記録を昇順で週次集計・グラフ・日次表に渡す。

**実際に参照する列:**

| 列 | 参照箇所 | 備考 |
|---|---|---|
| `log_date` | calcMacroKpi (暦日基準), calcDailyMacro (日付ラベル) | |
| `season_id` | 増量中の週次集計の所属判定 | 未所属は null |
| `weight` | 今週と前週の平均体重の変化率 | 食事未記録日も対象、null 許容 |
| `calories` | calcMacroKpi, calcDailyMacro | null 許容 |
| `protein` | calcMacroKpi, calcDailyMacro | null 許容 |
| `fat` | calcMacroKpi, calcDailyMacro | null 許容 |
| `carbs` | calcMacroKpi, calcDailyMacro | null 許容 |

週平均・日数は正の記録カロリーがある確定・旧記録に限定する。入力中は日別のみ。PFC熱量比は3項目が同日に揃い換算合計が正の日を抽出してから、各項目の合計を4・9・4 kcal/gで換算する。体重の日数・平均は食事と独立に計算する。未記録日は日次表で「未記録」と表示し、差分バーを出さない。PFC構成比グラフは未記録日を空白として扱う。
**必要期間（表示 window）:**
- 日本時間の基準日Dに対し、今週はD−6日〜D、前週はD−13日〜D−7日。両端を含む。未入力の日を以前のログで補わず、各期間の食事記録日数を表示する。PFCの欠損は項目ごとに除外し、0 gは含める。
- 増量中は進行中シーズンに所属し、シーズン開始日と増量計画開始日の両方を迎えたログに限る。計画開始日がなければシーズン開始日を使う。減量中・シーズン未設定時は所属を問わない。
- 週次の目標差・前週比・PFC熱量比・平均体重の変化率に同じ期間を使う。シーズンの確認に失敗した場合は週次集計を保留する。
- 月間の集計は取得した実ログの最新30件。推移と日別は表示末日を共有し、初期7暦日、14・30・60暦日に切替可能。日別は新しい日から7日ずつ。記録なし・体重のみ・0 kcal は表示用の空欄とし、空欄を集計へ渡さない。いずれも週次のシーズン絞り込みを適用しない。

**sort:** log_date ASC

**取得失敗時**はエラーを表示する。正常に取得できた実績が0件の場合だけ未記録の案内を表示する。

> #1013 で #164 の最大60日を暦日で固定。表示のために古い記録で欠測日を補わない。

---

### 2-3. TDEE (`src/app/tdee/page.tsx`)

**使用クエリ:** fetchTdeeDailyLogs(days, today) は日本時間の末日までの指定暦日を5列で取得する。fetchLatestUpdatedAt(today) も未来日を除外し、過去の訂正を拾う（#1046）。

**実際に参照する列:**

| 列 | 参照箇所 | 備考 |
|---|---|---|
| `log_date` | chartData (fallback 時の軸), rawCaloriesMap, tableData, last7/prev7 | |
| `weight` | latestWeight (最新値取得), last7/prev7 平均 (KPI 計算) | null 許容 |
| `calories` | rawCaloriesMap (enriched fallback), last7 平均 (KPI 計算), tableData | null 許容 |
| `updated_at` | stale 判定 (`MAX(updated_at)` → fetchEnrichedLogs に渡す) | **全ログ分が必要** |

raw fallback と記録日数は `calories > 0` の行だけを対象にする。MLバッチは次回の通常計算から日本時間の当日までを対象とし、正の有限な確定・旧記録だけを TDEE 候補と摂取7日平均に使う。入力中でも体重の観測は残す（#1045）。

**必要期間（表示 window）:**
- **グラフ: enriched_logs を主軸とする「約 6 か月以上の全履歴」** — rawLogs はグラフ fallback 専用
- **KPI 計算: 直近 14 行** (last7 + prev7, `sortedRaw.slice(-14)`)
- **テーブル: 直近 14 行** (`sortedRaw.slice(-14)`)
- **stale 判定: 全ログの MAX(updated_at)**
- **グラフ fallback: 全ログ**（enriched 未計算時のみ）

**sort:** log_date ASC（page 内で `.sort()` で再ソートしているが fetchDailyLogs 自体は ASC 取得）

**error fallback:** QueryResult → error banner 表示。ページはブロックしない。enriched が使えれば主要グラフは表示継続。

> **UI 表示期間固定要件（#164 確定）**
> TDEE グラフの表示 window は enriched_logs の日付範囲に依存する（約 6 か月以上）。
> rawLogs の期間を短縮してもグラフ影響は小さいが、
> enriched 未計算時の fallback グラフが短期表示になるというトレードオフが生じる。
> KPI 計算と表示 window は分離可能（後述）。

---

### 2-4. History (`src/app/history/page.tsx`)

**使用クエリ:** `fetchSeasonHistoryDailyLogs()` (log_date + weight + season_id)

**実際に参照する列:** log_date, weight, season_id

**必要期間:** 全期間（大会日からの days-out グラフ・シーズン比較で全履歴が必要）

**sort:** log_date ASC

**error fallback:** QueryResult → error banner を表示し、利用可能な終了済み `career_logs` へフォールバック

**備考:** `seasons` を期間・phase・名称の正本とする。同一 season に `daily_logs` と `career_logs` がある場合は `daily_logs.season_id` を優先し、二重計上しない。`daily_logs` がない終了済み season だけ `career_logs` をフォールバックとして使う。seasonへ安全に対応付けできない legacy 行は phase を推測せず比較対象外として案内する。

---

### 2-5. Settings (`src/app/settings/page.tsx`)

**使用クエリ:** `fetchDailyLogsForSettings()` （食事状態・必須項目を含む7列）

**実際に参照する列:** log_date, weight, calories

**必要期間:** 全期間（DataQuality の28日・7日窓計算、currentWeight 取得 = 最新ログ）

**sort:** log_date ASC

**error fallback:** QueryResult → error banner 表示。DataQualityPanel が空データで表示される。

---

## 3. 表示 window と計算 window の分離可能性

| 画面 | 表示 window | 計算に必要な実質行数 | 分離可能か |
|---|---|---|---|
| Dashboard | 全期間（月次計画・ForecastChart） | 全期間必須 | 不可（計算も全期間必要） |
| Macro | 直近 60 日 | 直近 30 日（KPI）+ updated_at 全走査 | **条件付き可能** ※1 |
| TDEE | enriched 全期間（グラフ）| 直近 14 行（KPI/テーブル）+ updated_at 全走査 | **分離可能** ※2 |
| History | 全期間 | 全期間必須 | 不可 |
| Settings | 全期間 | 全期間必須（DataQuality 28日窓） | 不可 |

**※1 Macro の分離余地:**
クエリを `ORDER BY log_date DESC LIMIT 60` にすれば表示・KPI を両立できる。
ただし `updated_at` の stale 判定には全ログ走査が必要なため、
stale 判定用に `MAX(updated_at)` を別クエリ（集計クエリ）として分離するか、
Macro ページの stale 判定を廃止・簡略化する必要がある。

**※2 TDEE の分離余地:**
`rawLogs` は以下の目的にしか使われていない:
- KPI/テーブル計算: 直近 14 行で十分
- グラフ fallback: enriched 計算済みなら不要、未計算時のみ全件必要
- stale 判定: MAX(updated_at) = 集計クエリ化で代替可能
- latestWeight: DESC LIMIT 1 で十分

よって TDEE 向けに `fetchRecentDailyLogs(limit: 14)` + 集計クエリ分離が最も効果的。

---

## 4. front 用 read と full read の責務境界

```
【front 用 read（現行の fetchDailyLogs 系）】
  - 目的: UI 表示・フロント計算のためのデータ取得
  - 認証: Supabase Auth session + RLS（Server Components / Route Handlers は httpOnly cookie の access token を server client に渡す）
  - 量: 画面に必要な行数に限定すべき（最適化余地あり）
  - 現行の重さ: fetchDailyLogs() は全件・全列 = 個人利用規模では許容範囲

【full read（ML バッチ / enrich.py / predict.py）】
  - 目的: 統計計算・モデル学習・TDEE 推定に必要な全履歴
  - 認証: SUPABASE_SERVICE_ROLE_KEY（GitHub Actions Secrets）
  - 量: 全件必須（移動平均・rolling window 計算に全履歴が必要）
  - フロントは触らない（batch 側のみ）
```

**責務境界の原則:**
- フロント向けの DB read は authenticated session + RLS を前提にする。anon key だけでは `daily_logs` は読めない
- フロントが全件 full read をするのは Dashboard のみ正当（月次計画・全期間グラフが必要）
- Macro・TDEE は表示期間に合わせた軽量 read に移行できる設計余地がある
- ML バッチの full read はフロントとは完全に分離されており変更不要

---

## 5. 既存軽量クエリの位置づけ整理

### `fetchSeasonHistoryDailyLogs()`
- **現在の用途:** History ページ専用（season_idによる不変な所属系列と未所属件数）
- **取得列:** log_date, weight, season_id
- **フォールバック:** QueryResult（エラー時は利用可能なcareer_logsを表示）
- **位置づけ:** History 向けseason-aware query。他画面に流用しない。

### `fetchDailyLogsForSettings()`
- **現在の用途:** Settings ページ専用（DataQuality 計算 + currentWeight 取得）
- **取得列:** log_date, weight, calories（必要最小限）
- **フォールバック:** QueryResult（DataQuality は主要表示のため error banner あり）
- **位置づけ:** Settings 向け軽量クエリとして正当。他画面に流用しない。

### `fetchDailyLogs()`
- **現在の用途:** Dashboard / Macro / TDEE の共用全件クエリ
- **課題:** Macro / TDEE は全件不要な部分がある（前述）
- **後続方針:** 後続 Issue で画面別軽量クエリへの分離を検討する

---

## 6. 推奨 query 分割方針

後続 Issue での実装方針を以下の通り提案する。

### 優先度 High — Macro / TDEE 軽量化（主担当: #166、関連: #167）

**Macro 向け（主担当: #166）:**

```typescript
// 新規追加候補
fetchMacroDailyLogs(days: number): Promise<QueryResult<Pick<DailyLog, "log_date" | "weight" | "calories" | "protein" | "fat" | "carbs">[]>>
// SELECT log_date, weight, calories, protein, fat, carbs ORDER BY log_date DESC LIMIT {days}
```

Macro ページでは:
- グラフ/テーブル: `fetchMacroDailyLogs(60, end)` — 最大60暦日を読み、表示期間は共通で選択
- stale 判定: `fetchLatestUpdatedAt()` を共用

**TDEE 向け（主担当: #166、責務分離クエリは #167 で調整）:**

```typescript
// 新規追加候補
fetchRecentDailyLogs(limit: number): Promise<QueryResult<Pick<DailyLog, "log_date" | "weight" | "calories">[]>>
// SELECT log_date, weight, calories ORDER BY log_date DESC LIMIT {limit}

fetchLatestUpdatedAt(): Promise<string | null | undefined>
// SELECT MAX(updated_at) FROM daily_logs  ← Macro / TDEE 共用の stale 判定クエリ
// 主担当: #166（Macro で先行実装）、#167 で TDEE に流用
```

TDEE ページでは:
- KPI/テーブル: `fetchRecentDailyLogs(14)`
- stale 判定: `fetchLatestUpdatedAt()`（#166 で追加したものを共用）
- グラフ: enriched_logs 主軸（rawLogs fallback は表示品質トレードオフを受け入れ）

### 優先度 Low — Dashboard は現状維持（#165 確認後）

Dashboard は全期間・全列が正当な要件のため `fetchDailyLogs()` を継続利用。
個人利用規模で問題が出るまで最適化しない（CLAUDE.md 方針に沿う）。

---

## 7. QueryResult vs ベストエフォートの現状評価

| クエリ | 現状 | 評価 |
|---|---|---|
| `fetchDailyLogs()` | QueryResult | 適切（主データ、エラー時に空描画になると判断困難） |
| `fetchSeasonHistoryDailyLogs()` | QueryResult | 適切（所属ログと未所属件数を区別する主データ） |
| `fetchDailyLogsForSettings()` | QueryResult | 適切（DataQuality は主表示、エラー表示が必要） |
| `fetchCareerLogs()` | QueryResult | 適切（History の主データ） |
| `fetchCareerLogsForDashboard()` | ベストエフォート | 適切（シーズンバッジは補助表示） |
| `fetchPredictions()` | ベストエフォート | 適切（ML 未実行時も正常状態として扱う） |

新規追加予定クエリの方針:
- `fetchRecentDailyLogs()` → QueryResult（TDEE/Macro の主データとなるため）
- `fetchLatestUpdatedAt()` → ベストエフォート（null 返却でも stale 判定をスキップするだけ）

---

## 8. UI 表示期間の固定要件（#164 確定事項）

以下は後続 Issue で変更してはならない UI 仕様として確定する:

| 画面 | 表示 window | 根拠 |
|---|---|---|
| Macro グラフ・テーブル | **7・14・30・60 暦日** | `calcDailyMacro(logs, 60, end)` の末尾から選択 (#1022) |
| TDEE グラフ | **enriched_logs の全期間（約 6 か月以上）** | 長期代謝変化の可視化が主目的 |
| TDEE テーブル | **直近 14 日** | `sortedRaw.slice(-14)` の既存仕様 |
| Dashboard ForecastChart | 全期間 | 予測との比較に全履歴が必要 |

**TDEE 固定の理由:**
TDEE は「長期の代謝変化を見る」画面。表示 window を短縮すると代謝トレンドが見えなくなる。
クエリの取得最適化と表示 window 短縮を混同しないこと。

---

## 9. 後続 Issue への引き継ぎメモ

### #165 — Dashboard 対応

- `fetchDailyLogs()` の継続利用を確認（全期間・全列が必要）
- `updated_at` を使った stale 判定パターンは現状のまま維持
- `fetchLatestUpdatedAt()` は #166 で先行実装されるため、Dashboard への適用は #165 で判断

### #166 — Macro / TDEE read 整理（主担当）

**Macro:**
- `fetchMacroDailyLogs(60)` を新規追加（SELECT 6列・DESC LIMIT 60）
- `calcMacroKpi` に渡す logs が `slice(-60)` で KPI 計算（最大 30 日）に足りることを確認済み
- 60 日の固定要件を崩さないこと

**共通（#166 で先行実装、#167 で流用）:**
- `fetchLatestUpdatedAt()` を新規追加（`SELECT MAX(updated_at) FROM daily_logs`）
- Macro の stale 判定を `fetchLatestUpdatedAt()` に分離
- TDEE の stale 判定も同クエリを流用（#167 で実装）

### #167 — TDEE 軽量化（#166 の fetchLatestUpdatedAt を流用）

- `fetchRecentDailyLogs(14)` を新規追加（SELECT log_date, weight, calories・DESC LIMIT 14）
- stale 判定は #166 で実装済みの `fetchLatestUpdatedAt()` を共用
- グラフ fallback（enriched 未計算時）の取り扱いを決める：
  - Option A: fallback グラフを廃止（enriched のみでグラフ表示）
  - Option B: fallback 用に別途 `fetchDailyLogs()` を維持
  - **推奨: Option A**（enriched が unavailable 時は「バッチ未実行」バナーで代替）
- latestWeight は `fetchRecentDailyLogs(1)` + weight NOT NULL filter で代替可能

---

## 10. スコープ外として残した論点

- `updated_at` カラムが `daily_logs` スキーマに存在するかの `supabase gen types` 確認
  → types.ts の再生成が必要（CLAUDE.md の残課題として既記載）
- Macro / TDEE のクエリ分割"実装"（#166 #167 で扱う）
- `fetchDailyLogs()` のページネーション・cursor-based pagination（個人利用規模で不要）
- revalidate 設定と query 責務の整合確認（Dashboard は revalidate なし、Macro/TDEE は 3600 秒）
  → 後続 Issue の実装時に各ページで確認する
- Settings の `revalidate = 0` が適切かの再評価（現状維持で問題なし）
