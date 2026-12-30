import type { SeasonPhase, SeasonStatus } from "@/lib/domain/season";
import { updateSeasonSelection as select } from "./seasonSelection";

function record(
  id: number,
  phase: SeasonPhase = "Cut",
  status: SeasonStatus = "completed",
  startDate = `202${id}-01-01`
) {
  return { season: { id, name: "大会", phase, status, startDate } };
}

const six = [2, 1, 5, 4, 6, 3].map((id) => record(id));

describe("updateSeasonSelection", () => {
  it("未登録、単独、2件で重複したモードを作らない", () => {
    expect(select([])).toMatchObject({ baseId: null, peerId: null, visibleIds: [] });
    expect(select([record(1), record(2, "Bulk")])).toMatchObject({
      phase: "Bulk", mode: "solo", visibleIds: [2], peerId: null,
    });
    const two = [record(1), record(2)];
    expect(select(two, select(two), { type: "mode", mode: "all" })).toMatchObject({
      mode: "pair", visibleIds: [2, 1],
    });
  });

  it("進行中を優先し、同名・同日や後発があっても開始日が直前の相手を選ぶ", () => {
    const records = [record(1), record(5), record(3, "Cut", "active"),
      record(4, "Cut", "completed", "2023-01-01"), record(2), record(6, "Bulk")];
    expect(select(records)).toMatchObject({ phase: "Cut", baseId: 3, peerId: 2, visibleIds: [3, 2] });
    expect(select(records.slice().reverse())).toEqual(select(records));
    expect(select([record(1, "Bulk", "active"), record(2, "Bulk")]).visibleIds).toEqual([1, 2]);
    expect(select([record(2), record(1, "Cut", "completed", "2022-01-01")]).visibleIds).toEqual([2, 1]);
  });

  it("表示中の基準への交換と非表示の基準への入れ替えで件数を保つ", () => {
    const pair = select(six, select(six), { type: "peer", id: 1 });
    const swapped = select(six, pair, { type: "base", id: 1 });
    expect(swapped).toMatchObject({ baseId: 1, peerId: 6, visibleIds: [1, 6] });
    expect(select(six, swapped, { type: "base", id: 3 }).visibleIds).toEqual([3, 6]);
    expect(pair.visibleIds).toEqual([6, 1]);
    const multi = select(six, pair, { type: "toggle", id: 3 });
    expect(select(six, multi, { type: "base", id: 1 }).visibleIds).toEqual([1, 6, 3]);
    expect(select(six, multi, { type: "base", id: 2 }).visibleIds).toEqual([2, 3, 1]);
  });

  it("基準と最後の比較先を外せず、存在しないID・他フェーズのIDも入れない", () => {
    const records = [...six, record(7, "Bulk")];
    const pair = select(records, undefined, { type: "phase", phase: "Cut" });
    for (const id of [6, 5, 7, 99]) {
      expect(select(records, pair, { type: "toggle", id })).toEqual(pair);
    }
    expect(select(records, pair, { type: "peer", id: 7 })).toEqual(pair);
    expect(select(records, pair, { type: "phase", phase: "Bulk" }).visibleIds).toEqual([7]);
    expect(select(records, pair, { type: "base", id: 7 }).visibleIds).toEqual([7]);
  });

  it("複数選択で決めた3件を全件と2件を経由して復元する", () => {
    const first = select(six, select(six), { type: "mode", mode: "multi" });
    const three = select(six, first, { type: "toggle", id: 5 });
    expect(three).toMatchObject({ mode: "multi", visibleIds: [6, 4, 3], peerId: 4 });
    const all = select(six, three, { type: "mode", mode: "all" });
    expect(all.visibleIds).toEqual([6, 5, 4, 3, 2, 1]);
    expect(select(six, all, { type: "mode", mode: "multi" })).toEqual(three);
    const pair = select(six, all, { type: "mode", mode: "pair" });
    expect(pair.visibleIds).toEqual([6, 4]);
    expect(select(six, pair, { type: "mode", mode: "multi" })).toEqual(three);
  });

  it("3件と7件以上の増量期にも件数制限を設けず、再取得時の追加に追随する", () => {
    const records = Array.from({ length: 8 }, (_, i) => record(i + 1, "Bulk"));
    const small = records.slice(0, 3);
    const all = select(small, select(small), { type: "toggle", id: 1 });
    expect(all.mode).toBe("all");
    expect(select(records, all).visibleIds).toEqual([3, 8, 7, 6, 5, 4, 2, 1]);
  });

  it("欠測で入れ替えず、再取得後はフェーズ外のIDを候補と任意選択から外す", () => {
    const original = select(six, select(six), { type: "mode", mode: "multi" });
    const noLogs = six.map((r) => ({ ...r, logs: [] }));
    expect(select(noLogs, original)).toEqual(original);
    const edited = [...six.filter((r) => r.season.id !== 5), record(5, "Bulk")];
    expect(select(edited, original)).toMatchObject({
      visibleIds: [6, 4, 3], customIds: [6, 4, 3], peerId: 4,
    });
    const moved = [...edited.filter((r) => r.season.id !== 6), record(6, "Bulk")];
    expect(select(moved, original)).toMatchObject({ phase: "Bulk", visibleIds: [6, 5] });
    expect(select([record(3)], original)).toMatchObject({ mode: "solo", visibleIds: [3] });
  });
});
