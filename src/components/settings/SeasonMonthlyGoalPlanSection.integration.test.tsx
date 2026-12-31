// @jest-environment jest-environment-jsdom

import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockRefresh = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));
jest.mock("@/app/settings/seasonActions", () => ({
  saveSeasonPlanOverrides: jest.fn(),
}));

import { saveSeasonPlanOverrides } from "@/app/settings/seasonActions";
import { SeasonMonthlyGoalPlanSection } from "./SeasonMonthlyGoalPlanSection";
import type { Season } from "@/lib/domain/season";

const mockSave = saveSeasonPlanOverrides as jest.MockedFunction<typeof saveSeasonPlanOverrides>;

const activeSeason: Season = {
  id: 20,
  userId: "11111111-1111-1111-1111-111111111111",
  name: "2026_Cut",
  phase: "Cut",
  startDate: "2026-03-15",
  startWeight: 75,
  targetDate: "2026-06-30",
  targetWeight: 69,
  status: "active",
  endDate: null,
  endWeight: null,
  monthlyPlanStartDate: "2026-03-15",
  monthlyPlanStartMonth: "2026-03",
  monthlyPlanStartWeight: 75,
  monthlyPlanOverrides: [{ month: "2026-05", targetWeight: 71 }],
  monthlyPlanSnapshot: null,
  createdAt: "2026-03-15T00:00:00Z",
  updatedAt: "2026-04-01T00:00:00Z",
};

describe("SeasonMonthlyGoalPlanSection", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSave.mockResolvedValue({ ok: true });
  });

  it("月別目標に集中しシーズン情報と開始日設定を重複表示しない", () => {
    render(<SeasonMonthlyGoalPlanSection initialSeason={activeSeason} today="2026-04-01" />);

    expect(screen.getByRole("heading", { name: "月別目標" })).toBeInTheDocument();
    expect(screen.queryByText("2026_Cut")).not.toBeInTheDocument();
    expect(screen.queryByText("2026-03-15")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("増量計画開始日")).not.toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("最初は閲覧のみで、全期間と今月以降を切り替えても入力は残る", () => {
    render(<SeasonMonthlyGoalPlanSection initialSeason={activeSeason} today="2026-05-01" />);
    expect(screen.queryByText("2026年4月")).toBeNull();
    expect(screen.queryByRole("spinbutton")).toBeNull();
    fireEvent.click(screen.getByText("全期間"));
    expect(screen.getByText("2026年4月")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "月別目標を編集" }));
    expect(screen.queryByLabelText("2026年4月 目標体重")).toBeNull();
    const input = screen.getByLabelText("2026年5月 目標体重");
    fireEvent.change(input, { target: { value: "71.5" } });
    fireEvent.blur(input);
    fireEvent.click(screen.getByText("今月以降"));
    expect(screen.getByLabelText("2026年5月 目標体重")).toHaveValue(71.5);
    expect(mockSave).not.toHaveBeenCalled();
  });

  it("当月の手動設定をseason専用actionで保存する", async () => {
    render(<SeasonMonthlyGoalPlanSection initialSeason={activeSeason} today="2026-04-01" />);

    fireEvent.click(screen.getByRole("button", { name: "月別目標を編集" }));
    const input = screen.getByLabelText("2026年4月 目標体重");
    fireEvent.change(input, { target: { value: "72.5" } });
    fireEvent.blur(input);
    fireEvent.click(screen.getByRole("button", { name: "月別目標を保存" }));

    await waitFor(() => expect(mockSave).toHaveBeenCalledWith({
      expectedActiveSeasonId: 20,
      expectedActiveSeasonUpdatedAt: activeSeason.updatedAt,
      overrides: [
        { month: "2026-05", targetWeight: 71 },
        { month: "2026-04", targetWeight: 72.5 },
      ],
      resetAll: false,
    }));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it("同じシーズンの更新後propsを1つのセクションへ同期する", async () => {
    const { rerender } = render(
      <SeasonMonthlyGoalPlanSection initialSeason={activeSeason} today="2026-04-01" />
    );

    rerender(
      <SeasonMonthlyGoalPlanSection
        initialSeason={{
          ...activeSeason,
          monthlyPlanOverrides: [{ month: "2026-04", targetWeight: 72.5 }],
          updatedAt: "2026-04-01T01:00:00Z",
        }}
        today="2026-04-01"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "月別目標を編集" }));
    await waitFor(() => {
      expect(screen.getByLabelText("2026年4月 目標体重")).toHaveValue(72.5);
    });
    expect(screen.getAllByRole("heading", { name: "月別目標" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "月別目標を保存" })).toBeNull();
  });

  it("入力エラーを他の月の再配分後も保ち、保存せずに取り消せる", () => {
    render(<SeasonMonthlyGoalPlanSection initialSeason={activeSeason} today="2026-04-01" />);
    fireEvent.click(screen.getByRole("button", { name: "月別目標を編集" }));
    const input = screen.getByLabelText("2026年4月 目標体重");
    fireEvent.change(input, { target: { value: "250" } });
    fireEvent.blur(input);
    const may = screen.getByLabelText("2026年5月 目標体重");
    fireEvent.change(may, { target: { value: "71.2" } });
    fireEvent.blur(may);
    expect(input).toHaveValue(250);
    expect(screen.getByRole("button", { name: "月別目標を保存" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "未保存の変更を元に戻す" }));
    expect(screen.getByLabelText("2026年4月 目標体重")).not.toHaveValue(250);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("確認後に進行中シーズンのoverrideを全件解除する", async () => {
    render(<SeasonMonthlyGoalPlanSection initialSeason={activeSeason} today="2026-04-01" />);

    fireEvent.click(screen.getByRole("button", { name: "月別目標を編集" }));
    fireEvent.click(screen.getByRole("button", { name: "手動設定をすべて解除" }));
    expect(screen.getByText(/手動設定 1 件をすべて解除/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "自動に戻す" }));
    expect(mockSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "未保存の変更を元に戻す" }));
    expect(screen.getByText("手動")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "手動設定をすべて解除" }));
    fireEvent.click(screen.getByRole("button", { name: "自動に戻す" }));
    fireEvent.click(screen.getByRole("button", { name: "月別目標を保存" }));

    await waitFor(() => expect(mockSave).toHaveBeenCalledWith({
      expectedActiveSeasonId: 20,
      expectedActiveSeasonUpdatedAt: activeSeason.updatedAt,
      overrides: [],
      resetAll: true,
    }));
  });

  it("全解除後に再指定した月は通常の変更として送信する", async () => {
    render(<SeasonMonthlyGoalPlanSection initialSeason={activeSeason} today="2026-04-01" />);
    fireEvent.click(screen.getByRole("button", { name: "月別目標を編集" }));
    fireEvent.click(screen.getByText("手動設定をすべて解除"));
    fireEvent.click(screen.getByRole("button", { name: "自動に戻す" }));
    fireEvent.click(screen.getByRole("button", { name: "2026年4月 この値で固定" }));
    expect(mockSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("月別目標を保存"));
    await waitFor(() => expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({
      overrides: [expect.objectContaining({ month: "2026-04" })], resetAll: false,
    })));
    expect(mockSave).toHaveBeenCalledTimes(1);
  });

  it("進行中シーズンがなければ開始を案内する", () => {
    render(<SeasonMonthlyGoalPlanSection initialSeason={null} today="2026-04-01" />);
    expect(screen.getByText(/先にシーズンを開始してください/)).toBeInTheDocument();
  });

  it("Bulkの月+1kg上限を超える手動設定は保存できない", () => {
    const bulkSeason: Season = {
      ...activeSeason,
      name: "2026_Bulk",
      phase: "Bulk",
      startDate: "2026-03-01",
      targetWeight: 79,
      monthlyPlanOverrides: [],
    };
    render(<SeasonMonthlyGoalPlanSection initialSeason={bulkSeason} today="2026-04-01" />);

    fireEvent.click(screen.getByRole("button", { name: "月別目標を編集" }));
    const input = screen.getByLabelText("2026年4月 目標体重");
    fireEvent.change(input, { target: { value: "77.5" } });
    fireEvent.blur(input);

    expect(screen.getByRole("button", { name: "月別目標を保存" })).toBeDisabled();
    expect(screen.getAllByText(/上限 .*kgを超えています/).length).toBeGreaterThan(0);
    expect(mockSave).not.toHaveBeenCalled();
  });

});
