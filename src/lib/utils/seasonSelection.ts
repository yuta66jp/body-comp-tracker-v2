import type { Season, SeasonPhase } from "@/lib/domain/season";

type Candidate = Pick<Season, "id" | "phase" | "startDate" | "status">;
type Mode = "pair" | "multi" | "all";

export interface SeasonSelection {
  phase: SeasonPhase | null;
  baseId: number | null;
  peerId: number | null;
  /** 基準を先頭に、比較先を開始日の新しい順に並べる。 */
  visibleIds: number[];
  mode: Mode | "solo";
  customIds: number[];
}

export type SeasonSelectionAction =
  | { type: "phase"; phase: SeasonPhase }
  | { type: "mode"; mode: Mode }
  | { type: "base" | "peer" | "toggle"; id: number };

function preferred(seasons: Candidate[]) {
  return seasons.find((season) => season.status === "active") ?? seasons[0];
}

/** 初期表示、操作後、再取得後のいずれも、現在存在する同フェーズのIDで解決する。 */
export function updateSeasonSelection(
  records: readonly { season: Candidate }[],
  previous?: SeasonSelection,
  action?: SeasonSelectionAction
): SeasonSelection {
  const seasons = records.map(({ season }) => season).sort((a, b) =>
    b.startDate.localeCompare(a.startDate) || b.id - a.id
  );
  const current = seasons.find((season) => season.id === previous?.baseId);
  const requested = action?.type === "base"
    ? seasons.find((season) => season.id === action.id)
    : action?.type === "phase" && action.phase !== current?.phase
      ? preferred(seasons.filter((season) => season.phase === action.phase))
      : undefined;
  const base = requested ?? current ?? preferred(seasons);
  if (!base) {
    return { phase: null, baseId: null, peerId: null, visibleIds: [], mode: "solo", customIds: [] };
  }

  const { phase, id: baseId } = base;
  const others = seasons.filter((season) => season.phase === phase && season.id !== baseId);
  const otherIds = [...new Set(others.map((season) => season.id))];
  if (!others.length) {
    return { phase, baseId, peerId: null, visibleIds: [baseId], mode: "solo", customIds: [] };
  }

  const last = previous?.phase === phase ? previous : undefined;
  const fallback = others.find((season) => season.startDate < base.startDate) ?? others[0]!;
  // 表示中の基準変更なら集合を維持し、未表示なら旧基準だけを入れ替える。
  function rebase(ids: number[]) {
    const kept = new Set(ids);
    if (!kept.has(baseId) && last?.baseId != null) kept.delete(last.baseId);
    return [baseId, ...otherIds.filter((id) => kept.has(id))];
  }

  const previousPeer = last?.peerId === baseId ? last.baseId : last?.peerId;
  const peer = previousPeer != null && otherIds.includes(previousPeer) ? previousPeer : fallback.id;
  const pair = [baseId, peer];
  const all = [baseId, ...otherIds];
  let visibleIds = last?.mode === "all" ? all : rebase(last?.visibleIds ?? []);
  if (visibleIds.length < 2) visibleIds = pair;
  let customIds = rebase(last?.customIds ?? []);
  if (customIds.length < 3) customIds = [];

  if (action?.type === "peer" && otherIds.includes(action.id)) {
    visibleIds = [baseId, action.id];
  } else if (action?.type === "mode") {
    if (action.mode === "pair") visibleIds = pair;
    if (action.mode === "all") visibleIds = all;
    if (action.mode === "multi") {
      // モックの初期4件を目安にし、候補が少なければ3件で開く。
      const initial = [...pair, ...otherIds.filter((id) => id !== peer)];
      visibleIds = customIds.length >= 3
        ? customIds
        : rebase(initial.slice(0, all.length > 4 ? 4 : 3));
    }
  } else if (action?.type === "toggle" && otherIds.includes(action.id)) {
    if (!visibleIds.includes(action.id)) visibleIds = rebase([...visibleIds, action.id]);
    else if (visibleIds.length > 2) visibleIds = visibleIds.filter((id) => id !== action.id);
  }

  const mode = visibleIds.length === 2 ? "pair" : visibleIds.length === all.length ? "all" : "multi";
  if (mode === "multi") customIds = visibleIds;
  return {
    phase,
    baseId,
    peerId: visibleIds.includes(peer) ? peer : visibleIds[1]!,
    mode,
    visibleIds,
    customIds,
  };
}
