// @jest-environment jest-environment-jsdom

import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockRefresh = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));
jest.mock("@/app/settings/seasonActions", () => ({
  startOrSwitchSeason: jest.fn(),
  endSeason: jest.fn(),
  updateSeasonGoal: jest.fn(),
  updateSeasonPlanStart: jest.fn(),
}));

import {
  endSeason,
  startOrSwitchSeason,
  updateSeasonGoal,
  updateSeasonPlanStart,
} from "@/app/settings/seasonActions";
import { SeasonLifecycleSection } from "./SeasonLifecycleSection";
import type { Season } from "@/lib/domain/season";

const mockStart = startOrSwitchSeason as jest.MockedFunction<typeof startOrSwitchSeason>;
const mockEnd = endSeason as jest.MockedFunction<typeof endSeason>;
const mockGoal = updateSeasonGoal as jest.MockedFunction<typeof updateSeasonGoal>;

const activeSeason: Season = {
  id: 10,
  userId: "11111111-1111-1111-1111-111111111111",
  name: "2026_Bulk",
  phase: "Bulk",
  startDate: "2026-03-01",
  startWeight: 75,
  targetDate: "2026-06-30",
  targetWeight: 79,
  status: "active",
  endDate: null,
  endWeight: null,
  monthlyPlanStartDate: "2026-03-01",
  monthlyPlanStartMonth: "2026-03",
  monthlyPlanStartWeight: 75,
  monthlyPlanOverrides: [],
  monthlyPlanSnapshot: null,
  createdAt: "2026-03-01T00:00:00Z",
  updatedAt: "2026-03-01T00:00:00Z",
};

describe("SeasonLifecycleSection", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStart.mockResolvedValue({ ok: true });
    mockEnd.mockResolvedValue({ ok: true });
    mockGoal.mockResolvedValue({ ok: true });
  });

  it("進行中シーズンを読み取り専用で表示し、通常のフェーズ編集を出さない", () => {
    render(
      <SeasonLifecycleSection
        initialSeason={activeSeason}
        weightLogs={[]}
        today="2026-04-01"
      />
    );

    expect(screen.getByRole("heading", { name: "シーズン設定" })).toBeInTheDocument();
    expect(screen.getByText("2026_Bulk")).toBeInTheDocument();
    expect(screen.getByText("増量中")).toBeInTheDocument();
    expect(screen.queryByLabelText("新しいフェーズ")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "次のシーズンを開始" })).toBeInTheDocument();
  });

  it("シーズンなしから開始内容を確認し、開始RPCを呼ぶ", async () => {
    render(
      <SeasonLifecycleSection
        initialSeason={null}
        weightLogs={[{ log_date: "2026-04-01", weight: 74.5 }]}
        today="2026-04-01"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "シーズンを開始" }));
    fireEvent.change(screen.getByLabelText("新しいシーズン名"), { target: { value: "2026_Cut" } });
    fireEvent.change(screen.getByLabelText("新しい目標日"), { target: { value: "2026-08-30" } });
    fireEvent.change(screen.getByLabelText("新しい目標体重"), { target: { value: "68" } });
    expect(screen.getByText(/開始体重:/)).toHaveTextContent("74.5 kg");

    fireEvent.click(screen.getByRole("button", { name: "内容を確認" }));
    expect(screen.getByText("保存前の確認")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "開始を確定" }));

    await waitFor(() => {
      expect(mockStart).toHaveBeenCalledWith({
        expectedActiveSeasonId: null,
        expectedActiveSeasonUpdatedAt: null,
        name: "2026_Cut",
        phase: "Cut",
        startDate: "2026-04-01",
        targetDate: "2026-08-30",
        targetWeight: "68",
      });
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    });
  });

  it.each([
    ["Cut", "81", "高く", null, "このまま開始する"],
    ["Bulk", "79", "低く", activeSeason, "このまま切り替える"],
  ] as const)("%sの逆方向目標は入力の見直しと続行を選べる", async (phase, target, direction, season, submit) => {
    render(<SeasonLifecycleSection initialSeason={season}
      weightLogs={[{ log_date: "2026-04-01", weight: 80 }]} today="2026-04-01" />);
    if (season) fireEvent.click(screen.getByText("シーズン管理"));
    fireEvent.click(screen.getByRole("button", { name: season ? "次のシーズンを開始" : "シーズンを開始" }));
    fireEvent.change(screen.getByLabelText("新しいシーズン名"), { target: { value: "新シーズン" } });
    fireEvent.change(screen.getByLabelText("新しいフェーズ"), { target: { value: phase } });
    fireEvent.change(screen.getByLabelText("新しい目標日"), { target: { value: "2026-08-31" } });
    const confirm = (value: string) => {
      fireEvent.change(screen.getByLabelText("新しい目標体重"), { target: { value } });
      fireEvent.click(screen.getByRole("button", { name: "内容を確認" }));
    };
    confirm(target);
    expect(screen.getByRole("alert")).toHaveTextContent(`目標体重（${target} kg）が開始体重（80 kg）より${direction}`);
    fireEvent.click(screen.getByRole("button", { name: "見直す" }));
    expect(mockStart).not.toHaveBeenCalled();
    confirm("80");
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "戻る" }));
    confirm(target);
    fireEvent.click(screen.getByRole("button", { name: submit }));
    await waitFor(() => expect(mockStart).toHaveBeenCalledTimes(1));
    expect(mockStart).toHaveBeenCalledWith(expect.objectContaining({ phase, targetWeight: target }));
  });

  it("前日の記録しかない場合はBulk開始へ進めず、Cutは直近値を使える", () => {
    render(<SeasonLifecycleSection initialSeason={null}
      weightLogs={[{ log_date: "2026-03-31", weight: 75.2 }]} today="2026-04-01" />);
    fireEvent.click(screen.getByRole("button", { name: "シーズンを開始" }));
    expect(screen.getByText(/開始体重:/)).toHaveTextContent("75.2 kg");
    fireEvent.change(screen.getByLabelText("新しいシーズン名"), { target: { value: "増量" } });
    fireEvent.change(screen.getByLabelText("新しいフェーズ"), { target: { value: "Bulk" } });
    fireEvent.change(screen.getByLabelText("新しい目標日"), { target: { value: "2026-08-31" } });
    fireEvent.change(screen.getByLabelText("新しい目標体重"), { target: { value: "76" } });
    expect(screen.getByText(/開始体重:/)).not.toHaveTextContent("75.2 kg");
    fireEvent.click(screen.getByRole("button", { name: "内容を確認" }));
    expect(screen.getByRole("status")).toHaveTextContent("開始日当日");
    expect(screen.queryByRole("button", { name: "開始を確定" })).not.toBeInTheDocument();
    expect(mockStart).not.toHaveBeenCalled();
  });

  it("同じ開始日を再確認でき、月次上限を超える日への変更はできない", async () => {
    jest.mocked(updateSeasonPlanStart).mockResolvedValue({ ok: true });
    render(<SeasonLifecycleSection initialSeason={{ ...activeSeason, targetWeight: 76 }}
      weightLogs={[{ log_date: "2026-03-01", weight: 73 }, { log_date: "2026-03-30", weight: 70 }]}
      today="2026-04-01" />);
    fireEvent.click(screen.getByRole("button", { name: "目標を変更" }));
    fireEvent.click(screen.getByRole("button", { name: "増量計画開始日" }));
    const date = screen.getByLabelText("増量計画開始日");
    fireEvent.change(date, { target: { value: "2026-03-30" } });
    expect(screen.getByRole("button", { name: "変更内容を確認" })).toBeDisabled();
    fireEvent.change(date, { target: { value: "2026-03-01" } });
    fireEvent.click(screen.getByRole("button", { name: "変更内容を確認" }));
    expect(screen.getByText(/基準体重: 73.0 kg/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "開始日変更を確定" }));
    await waitFor(() => expect(updateSeasonPlanStart).toHaveBeenCalledWith(
      expect.objectContaining({ planStartDate: "2026-03-01" })
    ));
  });

  it("開始日時点の体重がない場合は確定へ進めない", () => {
    render(
      <SeasonLifecycleSection initialSeason={null} weightLogs={[]} today="2026-04-01" />
    );
    fireEvent.click(screen.getByRole("button", { name: "シーズンを開始" }));
    fireEvent.change(screen.getByLabelText("新しいシーズン名"), { target: { value: "2026_Cut" } });
    fireEvent.change(screen.getByLabelText("新しい目標日"), { target: { value: "2026-08-30" } });
    fireEvent.change(screen.getByLabelText("新しい目標体重"), { target: { value: "68" } });
    fireEvent.click(screen.getByRole("button", { name: "内容を確認" }));

    expect(screen.getByRole("status")).toHaveTextContent("先に体重を記録してください");
    expect(screen.queryByRole("button", { name: "開始を確定" })).not.toBeInTheDocument();
  });

  it("終了日当日の開始を確認前に止め、翌日からは開始できる", () => {
    render(<SeasonLifecycleSection initialSeason={null} lastEndDate="2026-03-31" today="2026-04-01"
      weightLogs={[{ log_date: "2026-03-31", weight: 77 }]} />);
    fireEvent.click(screen.getByRole("button", { name: "シーズンを開始" }));
    fireEvent.change(screen.getByLabelText("新しいシーズン名"), { target: { value: "2026_Cut" } });
    fireEvent.change(screen.getByLabelText("新しい目標日"), { target: { value: "2026-08-30" } });
    fireEvent.change(screen.getByLabelText("新しい目標体重"), { target: { value: "68" } });
    const start = screen.getByLabelText("新しい開始日");
    expect(start).toHaveAttribute("min", "2026-04-01");
    fireEvent.change(start, { target: { value: "2026-03-31" } });
    fireEvent.click(screen.getByRole("button", { name: "内容を確認" }));
    expect(screen.getByText(/開始日は2026-04-01以降/)).toBeInTheDocument();
    expect(screen.queryByText("開始を確定")).toBeNull();
    fireEvent.change(start, { target: { value: "2026-04-01" } });
    fireEvent.click(screen.getByRole("button", { name: "内容を確認" }));
    expect(screen.getByText("開始を確定")).toBeInTheDocument();
  });

  it("切り替え時に旧終了日が新開始日の前日であることを確認表示する", () => {
    render(
      <SeasonLifecycleSection
        initialSeason={activeSeason}
        weightLogs={[{ log_date: "2026-04-01", weight: 78 }]}
        today="2026-04-01"
      />
    );
    fireEvent.click(screen.getByText("シーズン管理"));
    fireEvent.click(screen.getByRole("button", { name: "次のシーズンを開始" }));
    fireEvent.change(screen.getByLabelText("新しいシーズン名"), { target: { value: "2026_Cut" } });
    fireEvent.change(screen.getByLabelText("新しい目標日"), { target: { value: "2026-08-30" } });
    fireEvent.change(screen.getByLabelText("新しい目標体重"), { target: { value: "68" } });
    fireEvent.click(screen.getByRole("button", { name: "内容を確認" }));

    expect(screen.getByText(/現在のシーズンは 2026-03-31 で終了します/)).toHaveTextContent("終了時体重 記録なし");
  });

  it("期限超過しても自動終了せず3つの選択肢を表示する", () => {
    render(
      <SeasonLifecycleSection
        initialSeason={{ ...activeSeason, targetDate: "2026-03-31" }}
        weightLogs={[]}
        today="2026-04-01"
      />
    );
    expect(screen.getByText(/自動終了はしません/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "次のシーズンを開始" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "目標を変更" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "シーズンを終了" })).toBeInTheDocument();
  });

  it("進行中シーズンの目標日と目標体重を更新する", async () => {
    render(
      <SeasonLifecycleSection
        initialSeason={activeSeason}
        weightLogs={[]}
        today="2026-04-01"
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "目標を変更" }));
    fireEvent.change(screen.getByLabelText("変更後の目標日"), {
      target: { value: "2026-07-31" },
    });
    fireEvent.change(screen.getByLabelText("変更後の目標体重"), {
      target: { value: "80" },
    });
    fireEvent.click(screen.getByRole("button", { name: "変更内容を確認" }));
    expect(screen.getByText("再計算後の月別目標")).toBeInTheDocument();
    expect(screen.getByText(/2026-07: 80.0 kg/)).toBeInTheDocument();
    expect(screen.getByText(/目標日.*→ 2026-07-31/)).toBeInTheDocument();
    expect(screen.getByText(/目標体重.*→ 80.0 kg/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "戻る" }));
    expect(mockGoal).not.toHaveBeenCalled();
    expect(screen.getByLabelText("変更後の目標体重")).toHaveValue(80);
    fireEvent.click(screen.getByRole("button", { name: "変更内容を確認" }));
    fireEvent.click(screen.getByRole("button", { name: "目標変更を確定" }));

    await waitFor(() => expect(mockGoal).toHaveBeenCalledWith({
      expectedActiveSeasonId: 10,
      expectedActiveSeasonUpdatedAt: activeSeason.updatedAt,
      targetDate: "2026-07-31",
      targetWeight: "80",
    }));
  });

  it("目標変更で範囲外になる手動設定を確定前に表示する", () => {
    render(
      <SeasonLifecycleSection
        initialSeason={{
          ...activeSeason,
          targetDate: "2026-08-31",
          targetWeight: 80,
          monthlyPlanOverrides: [
            { month: "2026-05", targetWeight: 77 },
            { month: "2026-07", targetWeight: 79 },
          ],
        }}
        weightLogs={[]}
        today="2026-04-01"
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "目標を変更" }));
    fireEvent.change(screen.getByLabelText("変更後の目標日"), {
      target: { value: "2026-06-30" },
    });
    fireEvent.change(screen.getByLabelText("変更後の目標体重"), {
      target: { value: "78" },
    });
    fireEvent.click(screen.getByRole("button", { name: "変更内容を確認" }));

    expect(screen.getByText(/保存時に解除される手動設定: 2026-07/)).toBeInTheDocument();
    expect(screen.getByText(/2026-05: 77.0 kg（手動）/)).toBeInTheDocument();
  });

  it("対象シーズンの開始日と終了日を含めた最後の測定を使う", () => {
    render(<SeasonLifecycleSection initialSeason={activeSeason} today="2026-04-01" weightLogs={[
      { log_date: "2026-03-01", weight: 75, season_id: 10 },
      { log_date: "2026-03-25", weight: 73, season_id: 9 },
      { log_date: "2026-03-31", weight: null, season_id: 10 },
      { log_date: "2026-04-01", weight: 77, season_id: 10 },
    ]} />);
    fireEvent.click(screen.getByText("シーズン管理"));
    fireEvent.click(screen.getByRole("button", { name: "シーズンを終了" }));
    expect(screen.getByText(/終了時体重:/)).toHaveTextContent("77.0 kg");
    fireEvent.change(screen.getByLabelText("終了日"), { target: { value: "2026-03-31" } });
    expect(screen.getByText(/終了時体重:/)).toHaveTextContent("75.0 kg");
  });

  it("同月の計画開始日前は入力直後に下限を伝え、計画開始日なら確認に進める", () => {
    render(<SeasonLifecycleSection initialSeason={{ ...activeSeason, monthlyPlanStartDate: "2026-03-14" }}
      weightLogs={[]} today="2026-03-14" />);
    fireEvent.click(screen.getByRole("button", { name: "目標を変更" }));
    const target = screen.getByLabelText("変更後の目標日");
    expect(target).toHaveAttribute("min", "2026-03-14");
    fireEvent.change(screen.getByLabelText("変更後の目標体重"), { target: { value: "75" } });
    fireEvent.change(target, { target: { value: "2026-03-13" } });
    expect(screen.getByText("目標日は2026-03-14以降にしてください")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "変更内容を確認" }));
    expect(screen.queryByText("目標変更を確定")).toBeNull();
    fireEvent.change(target, { target: { value: "2026-03-14" } });
    expect(screen.queryByText("目標日は2026-03-14以降にしてください")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "変更内容を確認" }));
    expect(screen.getByText("目標変更を確定")).toBeInTheDocument();
  });

  it("終了時体重なしを警告しつつ終了を許可する", async () => {
    render(
      <SeasonLifecycleSection
        initialSeason={activeSeason}
        weightLogs={[{ log_date: "2026-02-28", weight: 72, season_id: 10 }]}
        today="2026-04-01"
      />
    );
    fireEvent.click(screen.getByText("シーズン管理"));
    fireEvent.click(screen.getByRole("button", { name: "シーズンを終了" }));
    expect(screen.getByText(/終了時体重は未記録になります/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "終了内容を確認" }));
    fireEvent.click(screen.getByRole("button", { name: "終了を確定" }));
    await waitFor(() => expect(mockEnd).toHaveBeenCalledWith({
      expectedActiveSeasonId: 10,
      expectedActiveSeasonUpdatedAt: activeSeason.updatedAt,
      endDate: "2026-04-01",
    }));
  });
});
