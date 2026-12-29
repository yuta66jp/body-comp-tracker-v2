# Google Health API 取得 PoC

Issue #681 の PoC。Google Health API から Fitbit / Google Health の主要ヘルスメトリクスを取得できることを確認するための最小実装。

## 目的

- DB 保存や分析反映の前に、Google Health API から対象データが取得できることを確認する。
- アクセストークン、必要スコープ、dataType、レスポンス構造を確認する。
- 本番向け OAuth フロー、refresh token 保存、定期同期はこの PoC の対象外。

本番向けの Google Cloud OAuth、server-only env、quota / billing、OAuth verification の確認項目は [Google Health 本番設定 / セキュリティ運用チェックリスト](google-health-production-readiness.md) を参照する。

## 取得対象

| 項目 | dataType | scope |
|---|---|---|
| 体重 | `weight` | `googlehealth.health_metrics_and_measurements.readonly` |
| 安静時心拍数 | `daily-resting-heart-rate` | `googlehealth.health_metrics_and_measurements.readonly` |
| HRV | `daily-heart-rate-variability` | `googlehealth.health_metrics_and_measurements.readonly` |
| SpO2 | `daily-oxygen-saturation` | `googlehealth.health_metrics_and_measurements.readonly` |
| 呼吸数 | `daily-respiratory-rate` | `googlehealth.health_metrics_and_measurements.readonly` |
| 睡眠セッション / 睡眠ステージ | `sleep` | `googlehealth.sleep.readonly` |

睡眠スコア専用の dataType は公式 data types 一覧では確認できないため、この PoC では取得対象に含めない。睡眠時間や睡眠ステージは `sleep.summary` / `sleep.stages` から確認する。

## 取得したい日次項目の仕様

以下は、今後 DB 保存・分析反映する場合に使う日次項目の取得仕様。Google Health API の data type 一覧では、`dataType` はエンドポイントで kebab case、`filter` では snake case を使う。

| 日次項目 | 推奨API | dataType | 必要scope | 日次値として使うフィールド | 備考 |
|---|---|---|---|---|---|
| 体重 | `list` | `weight` | `googlehealth.health_metrics_and_measurements.readonly` | `dataPoints[].weight.weightGrams` | kg に変換して `daily_logs.weight` に保存する。同日に複数ログがある場合は自動選択せずスキップする |
| ステップ数 | `reconcile` / `dailyRollUp` / `list` | `steps` | `googlehealth.activity_and_fitness.readonly` | `dataPoints[].steps.count` または `rollupDataPoints[].steps.countSum` | 複数ソースの重複を避けるため `reconcile` を優先する。失敗時は `dailyRollUp`、必要に応じて `list` で補完する |
| 睡眠時間 | `reconcile` | `sleep` | `googlehealth.sleep.readonly` | `dataPoints[].sleep.summary.minutesAsleep` | 睡眠セッション単位。日次保存時は `sleep.interval.civil_end_time` の日付を起床日として扱う |
| 深い睡眠時間 | `reconcile` | `sleep` | `googlehealth.sleep.readonly` | `sleep.summary.stagesSummary[]` の `type = "DEEP"` の `minutes` | `stagesSummary` がない場合は `sleep.stages[]` の `type = "DEEP"` 区間から算出する |
| HRV | `list` | `daily-heart-rate-variability` | `googlehealth.health_metrics_and_measurements.readonly` | `dailyHeartRateVariability.averageHeartRateVariabilityMilliseconds` | Google Health API では日次HRVとして取得できる。必要に応じて `deepSleepRootMeanSquareOfSuccessiveDifferencesMilliseconds` も保持候補 |
| RHR | `list` | `daily-resting-heart-rate` | `googlehealth.health_metrics_and_measurements.readonly` | `dailyRestingHeartRate.beatsPerMinute` | `dailyRestingHeartRateMetadata.calculationMethod` も保存候補。睡眠込み算出か覚醒時データのみかを区別できる |

### 体重

体重は `weight` の `list` を使う。保存先は Google Health 日次メトリクステーブルではなく、既存の体重 source である `daily_logs.weight` とする。

- Endpoint: `GET https://health.googleapis.com/v4/users/me/dataTypes/weight/dataPoints`
- Filter: `weight.sample_time.civil_time >= "<startDate>" AND weight.sample_time.civil_time < "<endExclusiveDate>"`
- Response:
  - `weight.sampleTime.physicalTime`
  - `weight.sampleTime.civilTime`
  - `weight.weightGrams`

同期ルール:

- `weightGrams / 1000` を kg として保存する。
- 日付は `weight.sampleTime.civilTime.date` を優先し、取れない場合は `physicalTime` と `utcOffset` から補完する。
- 1 日 1 件だけ体重ログがある場合は、`daily_logs.weight` を作成または更新する。
- 日次ログが存在しない日でも、体重ログが 1 件なら `daily_logs` を作成する。
- 同日に複数の体重ログがある場合は、平均化・最新値採用をせず、その日をスキップする。スキップ理由は同期 API response とダッシュボードの同期結果に表示する。

### ステップ数

日次歩数は `steps` の `reconcile` を優先して使う。`reconcile` は複数データソースを単一ストリームへ統合するため、Fitbit Air とスマホ由来の歩数を単純合算しない。

- Endpoint: `GET https://health.googleapis.com/v4/users/me/dataTypes/steps/dataPoints:reconcile`
- Query:
  - `filter`: `steps.interval.civil_start_time >= "<startDate>" AND steps.interval.civil_start_time < "<endExclusiveDate>"`
  - `pageSize`: `10000`
  - `dataSourceFamily`: `users/me/dataSourceFamilies/all-sources`
- Response:
  - `dataPoints[].steps.interval`
  - `dataPoints[].steps.count`

`reconcile` が失敗した場合は `steps` の `dailyRollUp` を使う。

- Endpoint: `POST https://health.googleapis.com/v4/users/me/dataTypes/steps/dataPoints:dailyRollUp`
- Request body:
  - `range.start` / `range.end`: `CivilDateTime` の closed-open range。日付は `{ "date": { "year": ..., "month": ..., "day": ... } }` 形式で指定する。
  - `windowSizeDays`: `1`
  - `pageSize`: 取得日数。`windowSizeDays * pageSize` は `steps` の制約上 90 日以内にする。
  - `dataSourceFamily`: `users/me/dataSourceFamilies/google-wearables`。tracker devices 由来の歩数に絞り、スマホ由来との重複を避ける。
- Response:
  - `rollupDataPoints[].civilStartTime`
  - `rollupDataPoints[].civilEndTime`
  - `rollupDataPoints[].steps.countSum`

`countSum` は対象interval内の合計歩数。値がない場合は該当intervalに on-wrist / manual data point がない。`steps.count_sum = 0` 相当の値が返る場合は、着用されていたが歩数が記録されていない状態として扱う。

`dailyRollUp` が `400 Invalid argument in request.` を返す場合は、`steps` の `list` を最後のフォールバックとして使う。

- Endpoint: `GET https://health.googleapis.com/v4/users/me/dataTypes/steps/dataPoints`
- Filter: `steps.interval.civil_start_time >= "<startDate>" AND steps.interval.civil_start_time < "<endExclusiveDate>"`
- Response:
  - `dataPoints[].steps.interval`
  - `dataPoints[].steps.count`

`list` フォールバック時は `stepsResult.source` が `listFallback` になり、`stepsResult.fallbackFrom` に `dailyRollUp` のエラー情報が入る。`stepsResult.dataPoints` には raw response として Fitbit とスマホ由来のデータが混在する場合があるが、`dailyMetrics[].stepCount` は `dataSource.platform = "FITBIT"` の `steps.count` だけを日付ごとに合算した値を返す。

### 睡眠時間 / 深い睡眠時間

複数の取得元で同じ睡眠が記録されるため、[Google Health の睡眠ガイド](https://developers.google.com/health/data-types/sleep)に従い `sleep` の `reconcile` を使う。既存の `googlehealth.sleep.readonly` 権限で、取得元を限定せず全取得元を対象にする（[v4 の仕様](https://developers.google.com/health/reference/rest/v4/users.dataTypes.dataPoints/reconcile)）。

- Endpoint: `GET https://health.googleapis.com/v4/users/me/dataTypes/sleep/dataPoints:reconcile`
- 1ページ25件。次のページがある間は同じ期間と取得方法で `pageToken` を渡す。5ページで完了しない場合や取得失敗時は保存を開始しない。重複を含む可能性がある `list` への切り替えは行わない。
- Filter: `sleep.interval.civil_end_time >= "<startDate>" AND sleep.interval.civil_end_time < "<endExclusiveDate>"`
- Response:
  - `sleep.interval.startTime`
  - `sleep.interval.endTime`
  - `sleep.interval.endUtcOffset`
  - `sleep.interval.civilEndTime.date`
  - `sleep.summary.minutesInSleepPeriod`
  - `sleep.summary.minutesAsleep`
  - `sleep.summary.minutesAwake`
  - `sleep.summary.stagesSummary[]`
  - `sleep.stages[]`
  - `sleep.metadata.stagesStatus`

日次の睡眠時間は `sleep.summary.minutesAsleep` を優先する。Google Health API の説明では、stages sleep の `minutesAsleep` は `LIGHT`、`REM`、`DEEP` の合計で、`AWAKE` は除外される。

深い睡眠時間は `sleep.summary.stagesSummary[]` から `type = "DEEP"` の `minutes` を取得する。`stagesSummary` が欠損している場合だけ、`sleep.stages[]` の `type = "DEEP"` の各区間差分を合計する。

#### 複数の取得元に重なる睡眠（#902）

[Google の重複処理](https://developers.google.com/health/data-management)では重なる記録から代表の1件が返る。睡眠時間や深睡眠を、両方の区間をつなげた長さから推定しない。

- アプリ側でも全ページを合わせ、開始・終了を UTC で比較する。重複が残る場合の優先順は、主睡眠（`metadata.mainSleep`）、睡眠分数が長い、深睡眠の情報がある、開始が早い、終了が早い、の順とする。これはアプリ側の補助ルールであり、Google 内部の選定条件とは独立している。
- 優先順に確認し、採用済みの睡眠と時間が重なれば除外する。採用した1件の睡眠・深睡眠・就寝・起床を一緒に使う。同じ起床日の昼寝や、終了と次の開始が接するだけの睡眠は別に集計し、最も早い就寝と最も遅い起床を残す。
- 同順位で起床日や深睡眠が矛盾する場合、区間が不正な場合、処理中（`metadata.processed = false`）やページ形式が不正な場合は保存前に止める。保存済みデータの一括補正は行わない。

| 合成例 | 睡眠 | 深睡眠 |
|---|---:|---:|
| 同じ460分・深睡眠75分が別のページに再登場 | 460分 | 75分 |
| 主睡眠460分と一部重なる470分、別の昼寝30分（深睡眠5分） | 490分 | 80分 |
| 460分の終了時刻に始まる別の30分 | 490分 | 80分 |

#### 起床日と取得期間（#865）

起床日は睡眠終了時の現地日付とする。2026年12月29日に確認した [Google Health API v4 の SessionTimeInterval](https://developers.google.com/health/reference/rest/v4/users.dataTypes.dataPoints#sessiontimeinterval) では、`endTime`（UTC に正規化される時刻）と `endUtcOffset`（終了時の時差を秒で示す文字列）が必須。`civilEndTime` は出力専用で、[CivilDateTime](https://developers.google.com/health/reference/rest/v4/users.dataTypes.dataPoints#civildatetime) の日付は `date` に入る。[睡眠の取得ガイド](https://developers.google.com/health/data-types/sleep)に従い、現地終了時刻で初日以上、末日の翌日未満を指定する。

既存テストは時差ありの合成応答を使っていた。現地日付だけがあり時差が欠ける応答は必須条件に合わず、実際に返るかは未確認。修正前の実装では、この合成応答を UTC 扱いし、指定範囲外でも同日のログがあれば保存候補に含めることを確認した。フィルタと保存日の食い違いを防ぐため、以下を[日次集計](../src/lib/googleHealth/dailyMetrics.ts)で検証する。

1. 実在する `civilEndTime.date` を優先する。検索と同じ日付を使うため、時差から求めた日と食い違う場合もこの日を使う。就寝・起床の時刻自体は従来どおり UTC で扱う。
2. 現地日付がないか不正な場合は、`endTime` に終了時の `endUtcOffset` を加えた日を使う。明示的な `0s` は有効。開始時の時差や端末のタイムゾーンは使わない。
3. どちらでも起床日を特定できない場合は、未記録として上書きしないよう、必須データの取得失敗として体重・日次指標の保存前に同期を止める。日付を特定できても期間外の睡眠は集計せず、隣の日に振り替えない。

以下は2026年1月2〜5日を指定した合成テスト。既存の記録の補正や権限追加は行わない。

| UTC 終了時刻 | 現地終了日 | 終了時の時差 | 期待結果 |
|---|---|---|---|
| 1月1日 22:00 | 1月2日 | なし | 1月2日に460分。1月1日の行を作らない |
| 1月1日 22:00 | なし | +9時間 | 日付をまたぎ1月2日に460分 |
| 1月2日 00:00 | なし | 0秒 | 初日に含める |
| 1月1日 14:59:59 | なし | +9時間 | 初日の直前なので除外 |
| 1月5日 14:59:59 | なし | +9時間 | 末日に含める |
| 1月5日 15:00 | なし | +9時間 | 翌日午前0時なので除外 |
| 1月6日 01:00 | なし | −5時間 | 現地では末日なので1月5日に含める |
| 1月1日 22:00 | なし | なし・形式不正 | 取得失敗。途中の結果も保存しない |

### HRV

HRV は `daily-heart-rate-variability` の `list` を使う。

- Endpoint: `GET https://health.googleapis.com/v4/users/me/dataTypes/daily-heart-rate-variability/dataPoints`
- Filter: `daily_heart_rate_variability.date >= "<startDate>" AND daily_heart_rate_variability.date < "<endExclusiveDate>"`
- Response:
  - `dailyHeartRateVariability.date`
  - `dailyHeartRateVariability.averageHeartRateVariabilityMilliseconds`
  - `dailyHeartRateVariability.nonRemHeartRateBeatsPerMinute`
  - `dailyHeartRateVariability.entropy`
  - `dailyHeartRateVariability.deepSleepRootMeanSquareOfSuccessiveDifferencesMilliseconds`

分析でまず使う値は `averageHeartRateVariabilityMilliseconds`。必要に応じて、深い睡眠中RMSSDである `deepSleepRootMeanSquareOfSuccessiveDifferencesMilliseconds` も補助指標として保存する。

### RHR

RHR は `daily-resting-heart-rate` の `list` を使う。

- Endpoint: `GET https://health.googleapis.com/v4/users/me/dataTypes/daily-resting-heart-rate/dataPoints`
- Filter: `daily_resting_heart_rate.date >= "<startDate>" AND daily_resting_heart_rate.date < "<endExclusiveDate>"`
- Response:
  - `dailyRestingHeartRate.date`
  - `dailyRestingHeartRate.beatsPerMinute`
  - `dailyRestingHeartRate.dailyRestingHeartRateMetadata.calculationMethod`

分析でまず使う値は `beatsPerMinute`。`calculationMethod` は `WITH_SLEEP` / `ONLY_WITH_AWAKE_DATA` などの算出方法差を持つため、保存候補に含める。

## 開発時の確認手順

まず以下のテストを実行する。認証と外部通信をモックするため、アカウントや実データは不要。環境別の許可・拒否と、通常同期が保存済みの認証情報だけを使うことを確認できる。

```bash
npm test -- --runInBand --runTestsByPath src/app/api/google-health/poc/route.test.ts src/app/api/google-health/daily-metrics/route.test.ts
```

両スイートの全テストが成功すれば確認完了。手動で開発サーバーを使う場合は、以下の条件を満たすこと。

1. ローカルのテスト用 Supabase を使い、サーバー専用の `ALLOWED_AUTH_EMAIL` にテスト用ユーザーを指定する。未設定や空白の場合は開発中も拒否する。
2. 下記のコマンドでループバックに限定して起動する。Vercel の環境を示す `VERCEL`、`VERCEL_ENV`、`VERCEL_TARGET_ENV` が設定されている場合は利用できない。
3. 同じローカルのアプリで許可済みユーザーとしてログインする。PoC の GET にはアプリのセッション Cookie と、Google Health 用の `Authorization: Bearer <access_token>` の両方が必要。トークンや Cookie を URL、コマンド履歴、ログに残さない。

```bash
GOOGLE_HEALTH_POC_ENABLED=true npm run dev -- --hostname 127.0.0.1
```

起動ログでローカルの接続先を確認する。フラグはこの起動時だけ指定し、検証後はサーバーを停止する。認証後の取得処理は Google Health API に通信するため、実データを使わない動作確認には上記のモックテストを使う。

### Google Health の読み取りスコープ

```text
https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly
https://www.googleapis.com/auth/googlehealth.sleep.readonly
```

ステップ数まで取得する場合は、以下も追加する。

```text
https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly
```

### 取得結果の確認

- HTTP 200 が返る。
- `results[].ok` が対象 dataType ごとに `true` になる。
- `results[].dataPoints` に Google Health API のレスポンスが入る。
- `weightMetrics.metrics[]` に同期可能な体重ログ、`weightMetrics.skipped[]` にスキップ理由が入る。
- `dailyMetrics[]` に `stepCount`、`sleepMinutes`、`deepSleepMinutes`、`hrvMs`、`rhrBpm` の日次正規化結果が入る。
- `stepsResult.source` は、`reconcile` 成功時は `reconcile`、`dailyRollUp` 成功時は `dailyRollUp`、フォールバック成功時は `listFallback` になる。

一部 scope が不足している場合、その dataType だけ `ok: false` と Google Health API のエラーメッセージが返る。
ステップ数の scope が不足している場合は `stepsResult.ok: false` になるが、他の取得結果と `dailyMetrics` は取得できた項目だけで返る。

## API 仕様

`GET /api/google-health/poc`

Query:

| name | 必須 | 説明 |
|---|---:|---|
| `start` | 任意 | `YYYY-MM-DD`。未指定時は `end` から直近30日 |
| `end` | 任意 | `YYYY-MM-DD`。未指定時はJSTの今日 |

制限:

- 最大取得範囲は90日。
- `end` は利用者向けには含む日付として扱い、Google Health API には翌日未満の closed-open range として渡す。
- Google Health API の dataType はエンドポイントでは kebab case、filter では snake case で指定する。
- ローカル開発での明示的な有効化、ループバックのホスト、許可メールの設定が揃わない場合は 403 を返す。本番・プレビューではフラグにかかわらず、Supabase や Google への通信前に拒否する。
- 未ログイン、許可対象外、または Bearer トークンの欠落・形式不正の場合は 401 を返す。PoC は環境変数や通常同期の保存済みトークンを代用しない。
- 通常同期の `POST /api/google-health/daily-metrics` は、ログイン中のユーザーに紐づく保存済み OAuth 連携を使う。PoC の有効化や検証用の認証情報は不要。

## 参考

- https://developers.google.com/health
- https://developers.google.com/health/setup
- https://developers.google.com/health/data-types
- https://developers.google.com/health/reference/rest/v4/users.dataTypes.dataPoints/list
- https://developers.google.com/health/reference/rest/v4/users.dataTypes.dataPoints/reconcile
- https://developers.google.com/health/reference/rest/v4/users.dataTypes.dataPoints/dailyRollUp
- https://developers.google.com/health/reference/rest/v4/StepsRollupValue
