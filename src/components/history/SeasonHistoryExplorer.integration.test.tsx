// @jest-environment jest-environment-jsdom

import React from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { updateCompletedSeason } from "@/app/history/actions";
import type { Season } from "@/lib/domain/season";
import type { SeasonHistoryRecord } from "@/lib/utils/seasonHistory";

jest.mock("./DaysOutChart", () => ({
  DaysOutChart: ({ series, phase }: { series: { name: string }[]; phase: string }) => (
    <div data-testid="days-chart">{phase}:{series.map((s) => s.name).join(",")}</div>
  ),
}));
jest.mock("./SeasonComparisonTable", () => ({
  SeasonComparisonTable: ({ seasons }: { seasons: string[] }) => (
    <div data-testid="comparison-table">{seasons.join(",")}</div>
  ),
}));
jest.mock("./SeasonComparisonAccordion", () => ({
  SeasonComparisonAccordion: ({ seasons }: { seasons: string[] }) => (
    <div data-testid="comparison-accordion">{seasons.join(",")}</div>
  ),
}));
jest.mock("./SeasonLowChart", () => ({
  SeasonLowChart: ({ phase }: { phase: string }) => <div data-testid="low-chart">{phase}</div>,
}));

import { SeasonHistoryExplorer } from "./SeasonHistoryExplorer";

const mockRefresh = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));
jest.mock("@/app/history/actions", () => ({
  updateCompletedSeason: jest.fn(async () => ({ ok: true })),
}));

function season(id: number, name: string, phase: "Cut" | "Bulk", status: "active" | "completed"): Season {
  return {
    id,
    userId: "11111111-1111-1111-1111-111111111111",
    name,
    phase,
    startDate: `202${id}-01-01`,
    startWeight: phase === "Cut" ? 75 : 70,
    targetDate: `202${id}-06-30`,
    targetWeight: phase === "Cut" ? 68 : 75,
    status,
    endDate: status === "completed" ? `202${id}-06-30` : null,
    endWeight: status === "completed" ? (phase === "Cut" ? 68 : 75) : null,
    monthlyPlanStartDate: `202${id}-01-01`,
    monthlyPlanStartMonth: `202${id}-01`,
    monthlyPlanStartWeight: phase === "Cut" ? 75 : 70,
    monthlyPlanOverrides: [],
    monthlyPlanSnapshot: status === "completed" ? [{
      month: `202${id}-06`,
      targetWeight: phase === "Cut" ? 68 : 75,
      source: "auto_redistributed",
      requiredDeltaKg: phase === "Cut" ? -1 : 1,
      actualWeight: phase === "Cut" ? 68 : 75,
    }] : null,
    createdAt: `202${id}-01-01T00:00:00Z`,
    updatedAt: `202${id}-01-01T00:00:00Z`,
  };
}

function record(value: Season): SeasonHistoryRecord {
  return {
    season: value,
    seriesLabel: value.name,
    logs: [
      {
        id: 1,
        log_date: value.startDate,
        weight: value.startWeight,
        season: value.name,
        target_date: value.targetDate,
        note: null,
      },
    ],
    source: "daily_logs",
    latestWeight: value.startWeight,
    goalStatus: value.status === "completed" ? "achieved" : "not_achieved",
    planEntries: value.monthlyPlanSnapshot ?? [],
  };
}

const records = [
  record(season(1, "2021_Cut", "Cut", "completed")),
  record(season(2, "2022_Cut", "Cut", "completed")),
  record(season(3, "2023_Bulk", "Bulk", "completed")),
  record(season(4, "2024_Bulk", "Bulk", "active")),
];

const manyRecords = [1, 2, 3, 4, 5, 6, 7].map((id) =>
  record(season(id, `202${id}_Cut`, "Cut", id === 7 ? "active" : "completed"))
);

function toggleHistory() {
  fireEvent.click(screen.getByRole("button", { name: "シーズン一覧" }));
}

describe("SeasonHistoryExplorer", () => {
  it("進行中seasonを既定選択し同じBulkだけを比較する", () => {
    render(<SeasonHistoryExplorer records={records} legacyRecords={[]} unassignedLogCount={0} today="2024-03-01" dailyLogs={[]} />);

    expect(screen.getByRole("heading", { name: "シーズン比較" })).toBeVisible();
    expect(screen.getByRole("button", { name: "シーズン一覧" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("2024_Bulk の詳細")).not.toBeVisible();
    toggleHistory();
    expect(screen.getByText("2024_Bulk の詳細")).toBeInTheDocument();
    const table = screen.getByTestId("comparison-table");
    expect(table).toHaveTextContent("2024_Bulk,2023_Bulk");
    expect(table).not.toHaveTextContent("Cut");
    expect(screen.getAllByText("最新 2024-01-01 / 70.0 kg")).toHaveLength(2);
    expect(screen.getByText("目標まであと 5.0 kg")).toBeInTheDocument();
    expect(screen.queryByText("未達成")).not.toBeInTheDocument();
    expect(screen.getByTestId("days-chart")).toHaveTextContent("Bulk");
    expect(screen.queryByRole("button", { name: /過去のシーズンを表示/ })).not.toBeInTheDocument();
  });

  it("Cutを選ぶとCut同士の比較と保存済みsnapshotへ切り替わる", () => {
    render(<SeasonHistoryExplorer records={records} legacyRecords={[]} unassignedLogCount={0} today="2024-03-01" dailyLogs={[]} />);

    toggleHistory();
    fireEvent.click(screen.getByRole("button", { name: /2022_Cut/ }));

    fireEvent.click(screen.getByText(/全期間の月次計画/));
    expect(screen.getByText("計画上の増減")).toBeVisible();
    expect(screen.getByText("2022_Cut の詳細")).toBeInTheDocument();
    expect(screen.getByText("2022-06")).toBeInTheDocument();
    const table = screen.getByTestId("comparison-table");
    expect(table).toHaveTextContent("2022_Cut,2021_Cut");
    expect(table).not.toHaveTextContent("Bulk");
    expect(screen.getByRole("button", { name: "シーズン情報を編集" })).toBeInTheDocument();
  });

  it("2件・全件・任意の組み合わせをグラフと表へ同時に反映する", () => {
    render(<SeasonHistoryExplorer records={manyRecords} legacyRecords={[]} unassignedLogCount={0} today="2027-03-01" dailyLogs={[]} />);
    const chart = screen.getByTestId("days-chart");
    const table = screen.getByTestId("comparison-table");
    expect(table).toHaveTextContent(/^2027_Cut,2026_Cut$/);
    fireEvent.click(screen.getByRole("button", { name: "全7件" }));
    expect(table).toHaveTextContent("2021_Cut");
    fireEvent.click(screen.getByRole("button", { name: "2021_Cutを非表示" }));
    expect(table).not.toHaveTextContent("2021_Cut");
    expect(chart).not.toHaveTextContent("2021_Cut");
    fireEvent.click(screen.getByRole("button", { name: "2021_Cutを表示" }));
    expect(screen.getByRole("button", { name: "2027_Cut（基準）" })).toBeDisabled();
    // 任意の6件は2件比較を経由しても保持される。
    fireEvent.click(screen.getByRole("button", { name: "2件比較" }));
    expect(chart).toHaveTextContent(table.textContent!);
    fireEvent.click(screen.getByRole("button", { name: "複数選択" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "2025_Cut" }));
    expect(table).toHaveTextContent(/^2027_Cut,2026_Cut,2024_Cut,2023_Cut,2022_Cut$/);
    expect(chart).toHaveTextContent(table.textContent!);
  });

  it("未所属ログ件数とphase不明legacyの扱いを案内する", () => {
    render(
      <SeasonHistoryExplorer
        records={records}
        legacyRecords={[{ key: "legacy", name: "Legacy", targetDate: "2020-08-01", startDate: "2020-01-01", endDate: "2020-08-01", startWeight: 75, endWeight: 68, count: 20 }]}
        unassignedLogCount={3}
        today="2024-03-01"
        dailyLogs={[]}
      />
    );

    expect(screen.getByText(/シーズン未所属の日次ログが 3 件/)).toBeInTheDocument();
    const legacySection = screen.getByRole("heading", { name: "移行前のキャリア履歴" }).closest("section")!;
    expect(within(legacySection).getByText(/フェーズを推測せず/)).toBeInTheDocument();
    expect(within(legacySection).getByText(/Legacy:/)).toBeInTheDocument();
  });

  it.each([
    ["2022-03-01", "68.0 kg"],
    ["2022-02-20", "68.0 kg"],
    ["2022-03-10", "67.0 kg"],
  ])("終了日 %s のプレビューは対象シーズン内の体重だけを使う", (endDate, expected) => {
    const completed = { ...season(2, "旧名称", "Cut", "completed"), startDate: "2022-02-01", endDate: "2022-03-01" };
    render(
      <SeasonHistoryExplorer
        records={[record(completed)]}
        legacyRecords={[]}
        unassignedLogCount={1}
        today="2024-12-31"
        dailyLogs={[
          { log_date: "2022-01-01", weight: 78, season_id: 1 },
          { log_date: "2022-02-15", weight: 77, season_id: 3 },
          { log_date: "2022-03-10", weight: 67, season_id: null },
        ]}
        careerWeights={[{ log_date: "2022-02-20", weight: 68, season_id: 2 }]}
      />
    );
    toggleHistory();
    fireEvent.click(screen.getByRole("button", { name: "シーズン情報を編集" }));
    fireEvent.change(screen.getByLabelText("シーズン名"), { target: { value: "新名称" } });
    fireEvent.change(screen.getByLabelText("終了日"), { target: { value: endDate } });
    fireEvent.click(screen.getByRole("button", { name: "変更内容を確認" }));
    expect(screen.getByText(`68.0 kg → ${expected}`)).toBeInTheDocument();
    if (endDate === completed.endDate) expect(screen.getByText(/月次実績を維持/)).toBeInTheDocument();
  });

  it("終了済みseasonの変更内容と日次ログへの影響を保存前に確認できる", () => {
    render(
      <SeasonHistoryExplorer
        records={records}
        legacyRecords={[]}
        unassignedLogCount={1}
        today="2024-12-31"
        dailyLogs={[
          { log_date: "2022-06-29", weight: 68.2, season_id: 2 },
          { log_date: "2022-06-30", weight: 68, season_id: 2 },
          { log_date: "2022-07-01", weight: 68.1, season_id: null },
        ]}
      />
    );

    toggleHistory();
    fireEvent.click(screen.getByRole("button", { name: /2022_Cut/ }));
    fireEvent.click(screen.getByRole("button", { name: "シーズン情報を編集" }));
    fireEvent.change(screen.getByLabelText("シーズン名"), { target: { value: "2022_Bulk" } });
    fireEvent.change(screen.getByLabelText("フェーズ"), { target: { value: "Bulk" } });
    fireEvent.change(screen.getByLabelText("終了日"), { target: { value: "2022-07-01" } });
    fireEvent.click(screen.getByRole("button", { name: "変更内容を確認" }));

    expect(screen.getByText("2022_Cut → 2022_Bulk")).toBeInTheDocument();
    expect(screen.getByText("Cut → Bulk")).toBeInTheDocument();
    expect(screen.getByText("2022-06-30 → 2022-07-01")).toBeInTheDocument();
    expect(screen.getByText("1 件")).toBeInTheDocument();
    expect(screen.getByText(/比較グループと目標達成判定も変わります/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "変更を確定" })).toBeInTheDocument();
  });

  it("直近4件だけを初期表示し、残りの過去seasonを展開できる", () => {
    render(
      <SeasonHistoryExplorer
        records={manyRecords}
        legacyRecords={[]}
        unassignedLogCount={0}
        today="2027-03-01"
        dailyLogs={[]}
      />
    );

    toggleHistory();
    const seasonSection = screen.getByRole("heading", { name: "シーズン一覧" }).closest("section")!;
    expect(within(seasonSection).getAllByRole("button", { name: /202\d_Cut/ })).toHaveLength(4);
    expect(within(seasonSection).queryByRole("button", { name: /2023_Cut/ })).not.toBeInTheDocument();

    fireEvent.click(within(seasonSection).getByRole("button", { name: "過去のシーズンを表示（残り3件）" }));

    expect(within(seasonSection).getAllByRole("button", { name: /202\d_Cut/ })).toHaveLength(7);
    expect(within(seasonSection).getByRole("button", { name: "過去のシーズンを閉じる" })).toHaveAttribute("aria-expanded", "true");
  });

  it("過去seasonを選択したまま閉じると選択中カードだけを維持する", () => {
    render(
      <SeasonHistoryExplorer
        records={manyRecords}
        legacyRecords={[]}
        unassignedLogCount={0}
        today="2027-03-01"
        dailyLogs={[]}
      />
    );

    toggleHistory();
    const seasonSection = screen.getByRole("heading", { name: "シーズン一覧" }).closest("section")!;
    fireEvent.click(within(seasonSection).getByRole("button", { name: "過去のシーズンを表示（残り3件）" }));
    fireEvent.click(within(seasonSection).getByRole("button", { name: /2021_Cut/ }));
    fireEvent.click(within(seasonSection).getByRole("button", { name: "過去のシーズンを閉じる" }));

    expect(within(seasonSection).getByText("選択中の過去シーズン")).toBeInTheDocument();
    expect(within(seasonSection).getAllByRole("button", { name: /202\d_Cut/ })).toHaveLength(5);
    expect(screen.getByText("2021_Cut の詳細")).toBeInTheDocument();

    fireEvent.click(within(seasonSection).getByRole("button", { name: /2027_Cut/ }));
    expect(within(seasonSection).queryByText("選択中の過去シーズン")).not.toBeInTheDocument();
    expect(within(seasonSection).queryByRole("button", { name: /2021_Cut/ })).not.toBeInTheDocument();
  });
});

describe("終了済みシーズンの編集保護", () => {
  const button = (name: string) => screen.getByRole("button", { name });
  const card = (name: RegExp) => within(
    screen.getByRole("heading", { name: "シーズン一覧" }).closest("section")!
  ).getByRole("button", { name });
  const props = { records, legacyRecords: [], unassignedLogCount: 0, today: "2024-12-31", dailyLogs: [] };

  function openEditor() {
    const view = render(<SeasonHistoryExplorer {...props} />);
    toggleHistory();
    fireEvent.click(card(/2022_Cut/));
    fireEvent.click(button("シーズン情報を編集"));
    return view;
  }

  beforeEach(() => {
    jest.mocked(updateCompletedSeason).mockClear();
    mockRefresh.mockClear();
  });

  it.each(["logsUnavailable", "archiveUnavailable"])("取得失敗時は終了日による影響を0件と誤表示しない（%s）", (flag) => {
    const { rerender } = openEditor();
    fireEvent.change(screen.getByLabelText("終了日"), { target: { value: "2022-06-29" } });
    fireEvent.click(button("変更内容を確認"));
    expect(button("変更を確定")).toBeEnabled();
    rerender(<SeasonHistoryExplorer {...props} {...{ [flag]: true }} />);
    expect(screen.getByRole("alert")).toHaveTextContent("影響を確認できません");
    expect(button("変更内容を確認")).toBeDisabled();
    expect(screen.queryByText("未所属になる日次ログ")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("終了日"), { target: { value: "2022-06-30" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(updateCompletedSeason).not.toHaveBeenCalled();
  });

  it("入力と影響確認を保ち、明示的に破棄した場合だけ別の対象に移動する", () => {
    openEditor();
    fireEvent.change(screen.getByLabelText("シーズン名"), { target: { value: "夏の増量" } });
    fireEvent.change(screen.getByLabelText("フェーズ"), { target: { value: "Bulk" } });
    fireEvent.change(screen.getByLabelText("終了日"), { target: { value: "2022-07-01" } });
    fireEvent.click(card(/2022_Cut/));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const other = card(/2023_Bulk/);
    other.focus();
    fireEvent.click(other);
    expect(button("編集を続ける")).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(other).toHaveFocus();
    expect(card(/2022_Cut/)).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("シーズン名")).toHaveValue("夏の増量");
    expect(screen.getByLabelText("フェーズ")).toHaveValue("Bulk");
    expect(screen.getByLabelText("終了日")).toHaveValue("2022-07-01");

    fireEvent.click(button("変更内容を確認"));
    fireEvent.click(other);
    fireEvent.click(button("編集を続ける"));
    expect(screen.getByText("2022_Cut → 夏の増量")).toBeVisible();
    expect(screen.getByText("Cut → Bulk")).toBeVisible();
    expect(screen.getByText("2022-06-30 → 2022-07-01")).toBeVisible();
    expect(button("変更を確定")).toBeEnabled();
    fireEvent.click(other);
    fireEvent.click(button("変更を破棄して移動"));
    expect(other).toHaveAttribute("aria-pressed", "true");
    expect(updateCompletedSeason).not.toHaveBeenCalled();
  });

  it("フェーズ切替の取消で基準・編集入力が変わらない", () => {
    openEditor();
    fireEvent.change(screen.getByLabelText("シーズン名"), { target: { value: "下書き" } });
    toggleHistory();
    fireEvent.click(screen.getByRole("button", { name: "増量期 2" }));
    fireEvent.click(screen.getByRole("button", { name: "編集を続ける" }));
    toggleHistory();
    expect(screen.getByLabelText("基準シーズン")).toHaveValue("2");
    expect(screen.getByLabelText("シーズン名")).toHaveValue("下書き");
  });

  it("閉じるときも変更を保護し、元の値に戻すと確認を挟まない", () => {
    openEditor();
    fireEvent.change(screen.getByLabelText("シーズン名"), { target: { value: "変更中" } });
    fireEvent.click(button("キャンセル"));
    fireEvent.click(button("編集を続ける"));
    expect(screen.getByLabelText("シーズン名")).toHaveValue("変更中");
    fireEvent.change(screen.getByLabelText("シーズン名"), { target: { value: "2022_Cut" } });
    fireEvent.click(card(/2021_Cut/));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(card(/2021_Cut/)).toHaveAttribute("aria-pressed", "true");
  });

  it("保存中の重複送信と切替を止め、再取得後は最新の保存値で編集を開く", async () => {
    const { rerender } = openEditor();
    let resolveSave!: (result: { ok: true }) => void;
    jest.mocked(updateCompletedSeason).mockReturnValueOnce(new Promise((resolve) => { resolveSave = resolve; }));
    fireEvent.change(screen.getByLabelText("シーズン名"), { target: { value: " 新しい名称 " } });
    fireEvent.click(button("変更内容を確認"));
    fireEvent.click(button("変更を確定"));
    expect(button("保存中…")).toBeDisabled();
    fireEvent.click(button("保存中…"));
    fireEvent.click(card(/2024_Bulk/));
    expect(card(/2022_Cut/)).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(updateCompletedSeason).toHaveBeenCalledTimes(1);
    expect(updateCompletedSeason).toHaveBeenCalledWith(expect.objectContaining({ expectedCompletedSeasonId: 2 }));
    await act(async () => resolveSave({ ok: true }));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    const saved = records.map((r) => r.season.id === 2 ? record({ ...r.season, name: "新しい名称" }) : r);
    rerender(<SeasonHistoryExplorer {...props} records={saved} />);
    fireEvent.click(button("シーズン情報を編集"));
    expect(screen.getByLabelText("シーズン名")).toHaveValue("新しい名称");
    expect(button("変更内容を確認")).toBeDisabled();
  });

  it.each(["conflict", "network"])("保存失敗時は編集値を保持し再編集できる (%s)", async (reason) => {
    openEditor();
    if (reason === "conflict") {
      jest.mocked(updateCompletedSeason).mockResolvedValueOnce({ ok: false, reason, error: "更新が競合しました。" });
    } else {
      jest.mocked(updateCompletedSeason).mockRejectedValueOnce(new Error("offline"));
    }
    fireEvent.change(screen.getByLabelText("シーズン名"), { target: { value: "修正中" } });
    fireEvent.click(button("変更内容を確認"));
    fireEvent.click(button("変更を確定"));
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.getByLabelText("シーズン名")).toHaveValue("修正中");
    expect(button("変更内容を確認")).toBeEnabled();
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});

it("登録0件の場合だけ設定へ案内し、取得エラーでは登録へ誘導しない", () => {
  const empty = { records: [], legacyRecords: [], unassignedLogCount: 0, today: "2024-02-21", dailyLogs: [] };
  const { rerender } = render(<SeasonHistoryExplorer {...empty} />);
  expect(screen.getByRole("link", { name: /シーズンを開始/ })).toHaveAttribute("href", "/settings#settings-season");
  rerender(<SeasonHistoryExplorer {...empty} seasonsUnavailable />);
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
  expect(screen.getByText(/履歴を読み込めません/)).toBeInTheDocument();
});

it("単独の第8週は開始比と月別・最終目標を区別し、今週の欠測を前週で埋めない", () => {
  const solo = record({ ...season(4, "単独", "Bulk", "active"), targetWeight: 74 });
  solo.logs = [{ ...solo.logs[0]!, log_date: "2024-02-21", weight: 71.8 }];
  solo.planEntries = [{ month: "2024-02", targetWeight: 72, source: "manual", requiredDeltaKg: 2, actualWeight: 71.8 }];
  const page = (today: string) => <SeasonHistoryExplorer records={[solo]} legacyRecords={[]} unassignedLogCount={0} today={today} dailyLogs={[]} />;
  const { rerender } = render(page("2024-02-21"));
  expect(screen.getByText(/第8週（52日目）/)).toBeInTheDocument();
  expect(screen.getByText("+1.8 kg")).toBeInTheDocument();
  expect(screen.getByText("あと2.2 kg")).toBeInTheDocument();
  expect(screen.getByText("今月（2024-02）の目標 72.0 kg")).toBeInTheDocument();
  expect(screen.getByTestId("days-chart")).toHaveTextContent("Bulk:単独");
  expect(screen.getByTestId("comparison-table")).not.toBeVisible();
  expect(screen.queryByRole("columnheader", { name: "差" })).not.toBeInTheDocument();
  rerender(page("2024-03-01"));
  expect(screen.getByText("記録なし", { selector: "dd" })).toBeInTheDocument();
  expect(screen.queryByText("+1.8 kg")).not.toBeInTheDocument();
});
