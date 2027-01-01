/** @jest-environment jsdom */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { Accuracy } from "./Accuracy";
import { History } from "./History";
import type { Week } from "@/lib/queries/weeklyForecasts";

jest.mock("@/components/charts/ForecastAccuracyRefreshButton", () => ({ ForecastAccuracyRefreshButton: () => <button>再読み込み</button> }));

const past = { daily: null, sma7: null, failures: [] };

it("採点日時の日本時間で未到来と欠測を分け、初回確定に再採点を表示しない", () => {
  const week = {
    id: "a", origin: "2027-01-03", week_start: "2027-01-04", week_end: "2027-01-10",
    primary: { config: {}, value: 70, status: "ready" }, primaryId: "theta_k", mode: "served", context: {},
  };
  const missing = Array.from({ length: 6 }, (_, i) => "2027-01-" + String(i + 5).padStart(2, "0"));
  const base = { missing, events: [], valid_days: 1, revision: 4, status: "pending", scored_at: "2027-01-03T20:00:00Z" };
  const history = (score: object) => <History weeks={[{ ...week, score } as Week]} choose={jest.fn()} focusId="a" />;
  const view = render(history(base));
  expect(screen.getByText(/実測 1\/7日.*集計中.*2027-01-04/)).toBeVisible();
  expect(screen.getByText(/未到来.*2027-01-05.*2027-01-10/)).toBeVisible();
  expect(screen.queryByText(/未記録/)).toBeNull();
  view.rerender(history({ ...base, scored_at: "2027-01-06T03:00:00Z" }));
  expect(screen.getByText(/未記録.*2027-01-05/)).not.toHaveTextContent("2027-01-06");
  expect(screen.getByText(/当日未入力.*2027-01-06/)).toBeVisible();
  expect(screen.getByText(/未到来.*2027-01-07/)).toBeVisible();
  const scored = { ...base, status: "scored", scored_at: "2027-01-11", revision: 8, missing: [], valid_days: 7, actual: 70 };
  view.rerender(history(scored));
  expect(screen.getByText(/初回採点/)).toBeVisible();
  expect(screen.queryByText(/再採点/)).toBeNull();
  view.rerender(history({ ...scored, revision: 9, rescored: true }));
  expect(screen.getByText(/再採点あり/)).toBeVisible();
});

it("通常期・シーズンで絞っても保留を含む提供率と未確定の週数が分かる", () => {
  const primary = { role: "primary", version: "weekly-v1", status: "ready", value: 70,
    config: { branch: "normal", weights: { theta: 0.5, kalman: 0.5 } } };
  const held = { ...primary, status: "held", reason: "too_few",
    config: { branch: "gap", weights: { kalman: 0.5, mean: 0.5 } } };
  const phase = { season_id: 2, name: "対象の減量期" };
  const base = { context: {}, horizon: 7, primaryId: "theta_k", representative: true };
  const weeks = [
    { ...base, id: "c", origin: "2030-01-20", week_start: "2030-01-21", week_end: "2030-01-27",
      mode: "attempt", primary: held, models: { theta_k: held }, score: null },
    { ...base, id: "b", origin: "2030-01-13", week_start: "2030-01-14", week_end: "2030-01-20",
      mode: "attempt", primary: held, models: { theta_k: held }, targetPhase: phase, score: null },
    { ...base, id: "a", origin: "2030-01-06", week_start: "2030-01-07", week_end: "2030-01-13",
      mode: "served", primary, models: { theta_k: primary },
      score: { phase, status: "scored", actual: 70.5, valid_days: 7, events: [], missing: [] } },
  ] as unknown as Week[];
  render(<Accuracy past={past} weekly={{ kind: "ok", data: { weeks, scoreError: false } }} />);
  const history = document.getElementById("forecast-b")!;
  fireEvent.click(history.querySelector("summary")!);
  expect(history).toHaveTextContent("未提供の候補 例外配合");
  expect(history).toHaveTextContent("カルマン 50% ＋ 直近7日平均 50%（測定の間隔のため変更）");
  fireEvent.click(screen.getByRole("tab", { name: "モデル比較" }));
  expect(screen.getByText(/所属・時期が未確定の週が1週/)).toBeVisible();
  fireEvent.change(screen.getByLabelText("シーズン"), { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "通常期" }));
  expect(screen.getByText("50%")).toBeVisible();
  fireEvent.click(screen.getByText("使用中"));
  expect(screen.getByText(/標準配合.*Theta 50% ＋ カルマン 50%/)).toBeVisible();
  expect(screen.getByText(/例外配合（測定の間隔）.*提供0週・未提供1週/)).toBeVisible();
  expect(screen.getByText(/提供率.*50%（1\/2回）/)).toBeVisible();
  expect(screen.getByText(/個別の平均のずれ.*0.50 kg（1週）/)).toBeVisible();
});
it("実績と比較で期間を共有し、過去検証の選択と分離する", () => {
  render(<Accuracy past={past} weekly={{ kind: "ok", data: { weeks: [], scoreError: false } }} />);
  expect(screen.getByRole("tab", { name: "予測の実績" })).toHaveAttribute("aria-selected", "true");
  fireEvent.click(screen.getByText("30日先"));
  fireEvent.click(screen.getByRole("tab", { name: "モデル比較" }));
  expect(screen.getByText("24〜30日後の平均体重（参考）")).toBeVisible();
  fireEvent.keyDown(screen.getByRole("tab", { name: "モデル比較" }), { key: "ArrowRight" });
  expect(screen.getByText("保存された検証結果はまだありません。")).toBeVisible();
  fireEvent.keyDown(screen.getAllByRole("tab")[2]!, { key: "Home" });
  expect(screen.getByText("30日先")).toHaveAttribute("aria-pressed", "true");
});

it("取得失敗は空の成績として扱わず、検証タブは開ける", () => {
  render(<Accuracy past={past} weekly={{ kind: "error", message: "private" }} />);
  expect(screen.getByRole("alert")).toBeVisible();
  expect(document.body).not.toHaveTextContent("private");
  fireEvent.click(screen.getAllByRole("tab")[2]!);
  expect(screen.getByText("保存された検証結果はまだありません。")).toBeVisible();
});

it("収集中から過去検証へ進める", () => {
  render(<Accuracy past={past} weekly={{ kind: "ok", data: { weeks: [], scoreError: false } }} />);
  fireEvent.click(screen.getByText(/過去の検証を見る/));
  expect(screen.getAllByRole("tab")[2]).toHaveFocus();
});

it("比較できる週がなくても第一候補を示し、最小を出さない", () => {
  render(<Accuracy past={past} weekly={{ kind: "ok", data: { weeks: [], scoreError: false } }} />);
  fireEvent.click(screen.getByRole("tab", { name: "モデル比較" }));
  expect(screen.getByText(/使用中.*Theta/)).toBeVisible();
  fireEvent.click(screen.getByText("移行期"));
  fireEvent.click(screen.getByText("30日先"));
  expect(screen.getByText(/^使用中\s+カルマン.*直近7日平均/)).toBeVisible();
  expect(screen.queryByText("最小")).toBeNull();
});

it("予測時のシーズンと期間で、表示件数より古い個別の結果待ちも開く", () => {
  const weeks = Array.from({ length: 7 }, (_, i) => ({
    id: String(i), horizon: 14, origin: "2030-01-07", week_start: "2030-01-15", week_end: "2030-01-21",
    mode: "served", representative: false, score: i === 6 ? null : {
      phase: { season_id: 1 }, missing: [], events: [], valid_days: 0, status: "pending", revision: 1,
    }, primaryId: "k_mean",
    primary: { config: {}, value: 70.2, version: "v1" }, context: { season: { id: 1, name: "架空" } },
  })) as unknown as import("@/lib/queries/weeklyForecasts").Week[];
  render(<Accuracy target="6" past={past} weekly={{ kind: "ok", data: { weeks, scoreError: false } }} />);
  expect(screen.getByText("翌々週")).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByLabelText("シーズン")).toHaveValue("1");
  const row = document.getElementById("forecast-6")!;
  expect(row).toHaveAttribute("open");
  expect(row.querySelector("summary")).toHaveFocus();
  expect(row).toHaveTextContent("個別の予測");
  expect(row).toHaveTextContent("結果待ち");
  expect(within(screen.getByRole("tabpanel")).queryByText("平均のずれ")).toBeNull();
});

it("該当しない指定はエラー理由や識別子を表示しない", () => {
  render(<Accuracy target="unknown-value" past={past} weekly={{ kind: "ok", data: { weeks: [], scoreError: false } }} />);
  expect(screen.getByRole("status")).toHaveTextContent("指定された予測を確認できません");
  expect(document.body).not.toHaveTextContent("unknown-value");
});
