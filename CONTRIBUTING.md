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

CI runs these automatically on every push and pull request (`lint-typecheck-build` job and `python-test` job).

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

### 依存関係の点検（#807）

GitHub Actions の **Dependency Audit** は、依存定義・CI / ML ワークフロー・監査処理を変更する `main` 向け PR、毎週月曜 07:17 JST、手動実行で動く。マージ時の二重実行は避ける。Dependabot の通知や CodeQL とは別に、ロックファイルとその時点で解決される Python の間接依存も確認する。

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

E2E テストは Playwright (Chromium) で実装している。

### テスト種別

| ファイル | 内容 | CI |
|---|---|---|
| `e2e/smoke.spec.ts` | 主要ページ表示確認 (読み取り専用) | 手動トリガー (`e2e.yml`) |
| `e2e/write-flows.spec.ts` | 保存系フロー (日次ログ / 設定) | スキップ (要テスト環境) |

### ローカル実行手順

1. 初回のみ: Playwright ブラウザをインストール

   ```bash
   npx playwright install chromium
   ```

2. 開発サーバーが起動していることを確認 (未起動なら Playwright config が自動起動する)

3. Smoke tests を実行

   ```bash
   npm run e2e:smoke
   # または全テスト
   npm run e2e
   ```

4. UI モードで実行 (デバッグ向け)

   ```bash
   npm run e2e:ui
   ```

### Write tests の実行

Write tests は本番 DB への書き込みを防ぐため**デフォルトでスキップ**する。

実行するには、**テスト専用の Supabase プロジェクト**を用意し、そこを指す環境変数をセットした上で実行すること:

```bash
NEXT_PUBLIC_SUPABASE_URL=<test-project-url> \
NEXT_PUBLIC_SUPABASE_ANON_KEY=<test-project-anon-key> \
npm run e2e:write
```

テスト用の日付 (`2099-12-31`) を使ってレコードを作成し、テスト後に自動削除する。

### CI での実行

Smoke tests は `.github/workflows/e2e.yml` (`workflow_dispatch`) で手動実行できる。PR ゲートには含めない (ブラウザ起動コストのため)。

Smoke tests は主要ページの表示と最低限のナビゲーションを確認する読み取り専用テスト。保存や削除など DB 書き込みを伴うフローは `e2e/write-flows.spec.ts` に分離し、テスト専用 Supabase プロジェクトを指す環境変数がある場合だけ実行する。

---

The `python-test` job checks the ML scripts and workflow configuration without
connecting to a database. Install the test dependencies (including PyYAML)
with `python -m pip install -r ml-pipeline/requirements-ci.txt` from the repository root.
Run `cd ml-pipeline && python -m pytest test_predict.py test_enrich.py test_backtest.py test_ml_workflows.py -v`.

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
