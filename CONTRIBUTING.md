# Contributing

Guidelines for development and day-to-day operations on this project.

## Development Workflow

- Work on `feature/*` branches and merge to `main` via pull request.
- Keep commits small and use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `refactor:`, `chore:`, `docs:`, `test:`, etc.).

## Checks Before Merging

All of the following must pass before merging:

- `npm run lint` — ESLint
- `npx tsc --noEmit` — TypeScript type check
- `npm test -- --runInBand` — Jest tests (unit tests + UI integration tests)
- `npm run build` — Next.js production build

Jest は `node` 環境（unit tests）と `jsdom` 環境（UI integration tests）の 2 プロジェクト構成。
保存導線・fallback 導線の自動検証が含まれる。

CI runs these checks on pushes to `main` or `dev` and on pull requests targeting `main`.

### マージ条件の確認と復旧（#1329）

`main` 向け PR は最新の `main` を取り込み、GitHub Actions が報告する次の 4 件を確認する。

| 必須チェック | 確認すること |
|---|---|
| `lint-typecheck-build` | Lint、型、Jest、ビルドの成功 |
| `python-test` | Python テストとマージ判定のテストの成功 |
| `dependency-audit-required` | 依存監査の成功、または対象外の理由 |
| `isolated-tests-required` | 隔離環境の SQL と E2E の成功 |

1. 適用前に設定を非公開で控え、変更する判定が PR の最新コミットで完了することを確認する。承認後、対象ブランチの必須チェックだけを変更し、発行元・最新化の要件・他の保護設定を照合する。
2. 対象 PR のブランチで `gh pr checks --required` を実行し、最新コミットの結果を確認する。処理中はマージを保留し、完了後に上記 4 件が揃って成功したことを確認する。依存定義や CI の変更では監査の内訳、文書のみの変更では対象外の理由も確認する。
3. 失敗・中断・結果の欠落時はマージせず、該当する実行の原因を確認する。一時障害は復旧後に失敗した処理と最終判定を再実行し、コードに原因がある場合は修正後の最新コミットで再確認する。
4. 必須チェックの名前や発行元などの設定に誤りがあり、正しい判定を受け取れず、修正や再実行でも復旧できない場合に限り、承認を得て変更した必須チェックだけを元に戻す。既存の必須チェックを維持し、復旧中も必要な検証が完了したことを手動で確認する。原因を解消し、代表的な PR で再検証してから再適用する。

### Running the full check locally

```bash
npm ci
npm run lint
npx tsc --noEmit
npm test -- --runInBand
npm run build
```

`npm run build` requires the Supabase public env vars to be present.
Ensure `.env.local` contains `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` before running the build locally.

### Codex / sandbox notes

Codex 作業では、まず以下を標準の切り分けコマンドとして使う。

```bash
npm run lint
npx tsc --noEmit
npm test -- --runInBand
npm run build
npm run e2e:smoke
```

- `lint` / `tsc` / `jest` は sandbox 内でも通ることを期待する。
- `npm run build` は Turbopack が worker process や port bind を使うため、sandbox 制約により失敗する場合がある。sandbox 起因が疑わしい場合は、同じ commit で sandbox 外または CI 上の再実行結果を確認して切り分ける。
- `npm run e2e:smoke` は Playwright が開発サーバーを起動し、ブラウザを起動する。sandbox 内で server bind や browser 起動に失敗した場合は、アプリの不具合と判断する前に sandbox 外または CI の手動 workflow で再確認する。
- Codex が PR を作成する場合、PR 本文に実行できたコマンドと、sandbox 制約で未実行または再実行が必要だったコマンドを明記する。

### Node.js version

Use Node.js 24.x for dependency updates and checks, matching `package.json` and CI.
With nvm, run `nvm use 24` and check that `node --version` starts with `v24.`.

### Test and lint dependencies

Keep the Jest environments on the same release as Jest. ESLint stays on 9.x while
the import, React and JSX accessibility plugins used by Next.js declare peer support through 9.x.

| Override | Reason to keep it |
|---|---|
| `glob` 14.0.9 | Jest 30 requests 13.x and `test-exclude` requests 10.x. Both need a maintained version that supports their file matching APIs. |
| `test-exclude` 7.0.2 → `minimatch` 11.0.30 | Coverage filtering also imports `minimatch` directly and requests 10.x. |
| `parse5` 8.1.1 | Both jsdom and its types request 7.x. Verify the newer parser with Node.js 24 and the jsdom integration suite. |
| `eslint-config-next` 16.5.3 → `eslint-plugin-react-hooks` 7.0.1 | 7.1.x reports three existing `set-state-in-effect` errors in MealLogger and MonthlyGoalPlanSection. Keep the rule enabled and revisit this exception when those components change. |
| `postcss` 8.5.23 | Keep the build tools aligned with the version used by Next.js. |

Recheck overrides when their parent packages change. Run `npm ci` followed by
`npm ls --all`, `npm audit` and `npm audit --omit=dev`. Both audits should report
zero findings. Run `npm test -- --runInBand --coverage --coverageReporters=text-summary`
to verify both Jest projects and the existing coverage thresholds.

### push 時の通知とセキュリティ更新 PR（#1321）

- 管理者は対象リポジトリの Settings で Secret scanning と Push protection、Dependabot alerts と Dependabot security updates を確認する。変更は機能ごとに承認を得る。確認日時・対象・結果は非公開で記録し、動作確認に実際の認証情報を使わない。
- [Push protection](https://docs.github.com/en/code-security/concepts/secret-security/push-protection) で push が止まったら、送信を中断する。値を貼り付けずに対象の変更を確認し、検出されたすべてのコミットから該当箇所を取り除いてから再送する。実際の認証情報なら管理者に非公開で連絡し、失効・再発行と影響確認を優先する。誤検知の判断と根拠も非公開で記録する。
- 通知を受けたら GitHub の対象リポジトリでアラートと関連 PR を照合する。[Dependabot security updates](https://docs.github.com/en/code-security/concepts/supply-chain-security/dependabot-security-updates) が PR を作成できない場合も、管理者が対象と対応期限を非公開で追跡する。
- 更新 PR は対象ブランチ、配布元、リリースノート、直接・間接依存、ロックファイルの差分を確認する。通常のレビューと CI（Lint・型・テスト・ビルド・隔離 E2E）を通し、対象なら下記の依存監査も確認する。ML に関わる場合は架空データで互換性を確認する。
- [Dependabot 起点のワークフロー](https://docs.github.com/en/code-security/dependabot/troubleshooting-dependabot/troubleshooting-dependabot-on-github-actions) には通常の Actions secrets が渡らない。検証できない場合はマージを保留し、権限を広げたり、本番の認証情報を渡したりしない。設定変更とは別に PR ごとにマージを判断し、反映後にアラートの解消を確認する。

### GitHub Actions の参照更新（#1327）

外部アクションは[公式の固定方法](https://docs.github.com/en/actions/reference/security/secure-use)に従い、`uses` に配布元の完全なコミット SHA を書き、行末のコメントに対応するリリース名を残す。実行するアクションと、それが導入するツールの版は別々に確認する。

1. 月に一度と更新通知を受けたときに、担当者が `.github/workflows/` の参照と公式リポジトリのリリースを照合する。更新が必要なら対象と理由を Issue にまとめる。
2. 配布元、リリース名、タグが指すコミット、前回からの差分を確認する。注釈付きタグはタグ自体の SHA ではなく参照先のコミットを使う。リリース名とタグ名が異なる場合は両方を確認する。
3. 同じアクションの全参照とコメントを同じ PR で更新する。レビューでは実行条件・権限・認証情報の渡し方と、アクションの入力・実行環境の互換性を確認する。
4. CI、隔離 E2E、対象の依存監査と ML ワークフローのテスト結果を確認する。動作確認のために実データを扱う定期処理を手動起動しない。

### 依存関係の点検（#807）

GitHub Actions の **Dependency Audit** は、すべての `main` 向け PR で監査の要否を判定する。毎週月曜 07:17 JST と手動実行では毎回監査し、マージ時の二重実行は避ける。ロックファイルとその時点で解決される Python の間接依存も確認する。

| 変更内容 | 依存監査 | 隔離 SQL・E2E |
|---|---|---|
| ルートの `package.json`・`package-lock.json`、`ml-pipeline/requirements*.txt`、`.github/workflows/`・`.github/scripts/` 配下のいずれか | 判定テストと下記の全 4 区分 | 全件 |
| その他のみ（アプリ、SQL、文書など） | 対象外の理由を最終判定に表示 | 全件 |

PR の分岐点からの差分を使い、削除や移動元も含める。差分が取得できない場合はマージを保留する。`dependency-audit-required` は必要な監査がすべて成功した場合、または対象外と確定して監査と判定テストの両方が省略された場合に成功する。`isolated-tests-required` は隔離テストの成功を確認する。

Python テスト環境で `python -m pytest .github/scripts/test_required_checks.py` を実行すると、一時リポジトリと架空のジョブ結果で両方の判定を確認できる。対象・対象外、失敗、中断、結果の欠落を含む全ケースの成功を確認する。

再現には Ubuntu、Node.js 24、Python 3.11 を使う。リポジトリのルートで、監査専用の仮想環境にのみ `python -m pip install pip-audit==2.10.1` を実行し、`python -m pip_audit --version` で版を確認する。アプリの環境変数・本番の認証情報は不要。

| 実行コマンド | 確認対象 |
|---|---|
| `python .github/scripts/dependency_audit.py npm-production` | `package-lock.json` の本番用依存（`--omit=dev`） |
| `python .github/scripts/dependency_audit.py npm-all` | 開発用を含む同じロックファイル（`--include=dev`）。本番用と重複するため件数を合算しない |
| `python .github/scripts/dependency_audit.py python-test` | `ml-pipeline/requirements-ci.txt` の解決結果 |
| `python .github/scripts/dependency_audit.py python-ml` | 日次・バックテストと同じ順で `requirements-torch.txt`、`requirements-actions.txt` を導入した結果 |
| `python -m unittest discover -s .github/scripts -p test_dependency_audit.py` | 合成データの判定テスト。すべて成功すれば `OK` |

Python は対象ごとに空の仮想環境を作り、`pip check` 後の全パッケージを版指定して PyPI に照会する。Linux では PyTorch の CPU 版を確認し、照会時のみ `+cpu` を外す。再解決や自動修正は行わない。

| 表示 | 終了コード | 対応 |
|---|---|---|
| `OK` | 0 | 指摘なし |
| `warning` | 0 | 下記の期限付き例外を再確認 |
| `action required` | 1 | 重要度を問わず指摘あり。マージを保留し、非公開で対応を判断 |
| `audit failed` / `Audit setup failed` | 2 | 通信・導入・監査結果の欠落や不整合を確認し再実行。未完了のままマージしない |

詳細は非公開の環境でのみ確認する。npm は対象のオプションで `npm audit --package-lock-only` を実行する。Python は同じ順で導入した環境の解決済み一覧（`名前==版`、上記の CPU 版表記を調整）を使い、監査環境で `python -m pip_audit --strict --no-deps --disable-pip -r resolved.txt` を実行する。共有は [SECURITY.md](SECURITY.md) に従い、公開ログ・Issue・成果物に詳細を残さない。

例外は #802 で非公開記録した ML の1件に限る。正規化した名前・版・指摘 ID がすべて一致し、修正版の報告がない場合のみ **2027-01-12 UTC 末まで** 警告とする。各回で修正版と影響を見直し、修正版の公開・期限切れ・別の指摘があれば失敗させる。修正後は例外を外して再検査する。延長は自動化せず、必要性・期限を非公開で再評価し、承認と PR レビューを経る。

## E2E Tests (Playwright)

`main` 向けの PR と `main` への push で GitHub Actions の `e2e.yml` が自動実行される。
手動実行（`workflow_dispatch`）でも同じく、保存と料理の両フラグを有効にして次の全件を実行する。

| 対象 | 確認内容 |
|---|---|
| `supabase/tests/*.test.sql` | マイグレーション適用後の一時DBで全ファイルを実行し、SQL エラーで停止 |
| `e2e/smoke.spec.ts` | ログイン画面と認証後の主要画面を確認する11件 |
| `e2e/write-flows.spec.ts` | 体重や設定の保存、ホーム・栄養の閲覧操作など5件を確認 |
| `e2e/recipes.spec.ts` | PC・スマートフォンの2画面幅で料理の登録・編集・日次合計を検証 |
| `e2e/foods.spec.ts` | 食品DBの一覧・表示件数・入力・再読込後の栄養値・食事入力への反映を確認する6件 |
| `e2e/tdee.spec.ts` | 一時DBに `e2e/tdee-fixture.sql` の架空の推定結果を投入し、TDEEの閲覧操作と3画面の集計を確認する2件 |
| `e2e/export.spec.ts` | 予測の確認後に一時DBへ架空データを追加し、ログイン前後の日次・食品・予測CSVを確認する1件 |

### 手元での確認

[隔離実行の前提](README.md#sqle2e-の隔離実行) に従い、通常環境の設定ファイルや認証情報を持たない新しいチェックアウトを使う。
一時DB・専用ユーザー・合成データはランナーが用意する。スモーク11件は常に実行する。
`E2E_WRITE_TESTS=true` で SQL 全件と保存・閲覧5件、TDEE 2件、設定4件、予測6件、CSV 1件を追加できる。
`E2E_RECIPE_TESTS=true` で料理2件、食品DB 6件、単位2件を追加できる。
フラグ未設定時や小文字の `true` 以外の値では、該当する追加テストを実行しない。

| コマンド | 目的 | 成功の確認 |
|---|---|---|
| `node e2e/run-smoke.mjs` | 画面確認のみ | 11件成功、スキップなし |
| `E2E_WRITE_TESTS=true E2E_RECIPE_TESTS=true node e2e/run-smoke.mjs` | CSV を含む全件 | SQL 全件と E2E 39件成功、スキップや再試行での成功なし、終了コード0 |
| `cd ml-pipeline && python -m pytest test_import_history.py -q` | CI の履歴取り込み単体テストを再現 | 全件成功 |

終了時は失敗時もジョブ専用のプロジェクトを停止する。コンテナ・ボリュームが残るとテストは失敗する。
再現性の確認では全件のコマンドをもう一度実行し、毎回 `Isolated DB cleanup verified.` を確認する。
Playwright を直接実行しても通常環境で書き込みはできない。

### 手動で確認する範囲

実データの取り込みや本番DBへの書き込みは CI の対象外。履歴CSVの形式を変更する場合は、合成CSVで
`load_csv` と `build_season_summaries` を呼び、日付・所属・開始体重と終了体重を元データと照合する。
保存画面の見た目は隔離した開発環境でスマホ幅にし、日付変更後の体重と設定画面の保存メッセージを確認する。

---

The `python-test` job checks the ML scripts and workflow configuration without
connecting to a database. Install the test dependencies (including PyYAML)
with `python -m pip install -r ml-pipeline/requirements-ci.txt` from the repository root.
Run `cd ml-pipeline && python -m pytest test_predict.py test_enrich.py test_backtest.py test_ml_workflows.py test_import_history.py -v`.

## GitHub Actions

- Every workflow file must include an explicit `permissions` block.
- Start with the minimum permission set. `contents: read` is sufficient for most workflows that only checkout code and run scripts.
- Do not rely on default (implicit) token permissions.

Example:

```yaml
permissions:
  contents: read
```

Only add broader permissions when the workflow actually needs them. If you do, leave a short comment explaining why:

```yaml
permissions:
  contents: read
  security-events: write  # required to upload SARIF results to Code Scanning
```

## Security Notes

- Do not include secrets, credentials, or sensitive data in public issues, PR descriptions, or commit messages.
- For vulnerability reports, follow the process in [SECURITY.md](SECURITY.md). Do not open a public issue with vulnerability details.

### 画面の Content Security Policy（#806）

- 通常の開発と配信では、同一オリジンに加え、`NEXT_PUBLIC_SUPABASE_URL` に設定した単一プロジェクトの HTTPS オリジンを認証とデータ取得に使う。README の形式で設定する。未設定・形式不一致のときは同一オリジンのみを許可する。
- 隔離 E2E では専用のローカル接続先だけを追加する。Realtime は使っていないため、WebSocket の接続先は追加しない。
- Next.js の描画処理と初期テーマのスクリプトには、リクエストごとに Proxy で発行する同じ nonce を使う。React のデバッグ用の動的評価は開発時のみ許可する。
- グラフのサイズや色の指定に使うインラインスタイルは維持する。スタイルの制限を見直す際はグラフとツールチップの表示を確認する。
- CSP や配信方式を変更するときは `next.config.test.ts` で環境別の許可範囲を確認する。本番相当のビルドで画面が動的描画（`ƒ`）のままか、再読み込みで HTML と CSP の nonce が一致したまま毎回変わるか、テーマ・認証・画面遷移・グラフで CSP 違反がないかを確認する。

### Code Scanning

| Severity | Expected action |
|---|---|
| **Critical / High** | Address as a rule. If a fix is not immediately possible, leave a comment explaining the blocker. |
| **Medium** | Evaluate based on exploitability and actual project impact. Fix or dismiss with a recorded reason. |
| **Low** | Address opportunistically; dismissal is acceptable with a brief note. |

When dismissing any alert, always leave a reason in the dismissal comment. If the alert is a false positive, record it explicitly as such (e.g. "False positive — this code path is never reached with untrusted input").
