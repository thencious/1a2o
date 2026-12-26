import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { CodexItem } from "./CodexOutput";

export type PlanStep = {
  step: string;
  status: "pending" | "inProgress" | "completed";
};
export type Turn = {
  id: string;
  status?: string;
  startedAt?: number | null;
  items: CodexItem[];
  previousItems?: CodexItem[];
  itemsView?: "full" | "summary";
  plan?: PlanStep[];
};
export type ConversationHistory = { turns: Turn[]; cursor?: string };

// A fresh connection gives just the newest page of summaries. Retain the
// loaded prefix only when we can join it to the same turn without a gap.
export function reconnectHistory(
  previous: ConversationHistory,
  incoming: ConversationHistory,
): ConversationHistory {
  const start = previous.turns.findIndex(
    (turn) => turn.id === incoming.turns[0]?.id,
  );
  if (start < 0) return incoming;
  const loaded = new Map(
    previous.turns.slice(start).map((turn) => [turn.id, turn]),
  );
  const latest = incoming.turns.map((turn) => {
    const known = loaded.get(turn.id);
    if (!known || turn.itemsView !== "summary") return turn;
    if (
      known.itemsView === "full" &&
      known.status === "completed" &&
      turn.status === "completed"
    )
      return known;
    // Older partial output is display-only. It must never overwrite newer
    // details fetched from the host while the agent was disconnected.
    return { ...turn, previousItems: known.previousItems ?? known.items };
  });
  return {
    turns: [...previous.turns.slice(0, start), ...latest],
    cursor: start ? previous.cursor : incoming.cursor,
  };
}

export type SavedItem = { turnId: string; itemId: string };
export type SavedImage = SavedItem & {
  index: number;
  sourceKey?: string | null;
};
export type HistoryRpc = <T>(type: string, params: object) => Promise<T>;
export const HistoryContext = createContext<HistoryRpc | null>(null);

type Page = { data: CodexItem[]; nextCursor?: string | null };
export type ReadActivity = (
  type: "turnItems",
  params: { turnId: string; cursor?: string },
) => Promise<Page>;

// Read backwards from a fixed starting point, so actions arriving while the
// user is scrolling do not shift subsequent pages.
export async function savedItems(
  rpc: ReadActivity,
  turnId: string,
  signal: AbortSignal,
) {
  const items = new Map<string, CodexItem>();
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    signal.throwIfAborted();
    const page: Page = await rpc("turnItems", { turnId, cursor });
    for (const item of page.data) {
      if (!items.has(item.id)) items.set(item.id, item);
    }
    cursor = page.nextCursor ?? undefined;
    if (cursor && seen.has(cursor)) throw new Error("Repeated activity page.");
    if (cursor) seen.add(cursor);
  } while (cursor);
  return Array.from(items.values()).reverse();
}

// History supplies ordering. Live items already on screen win over their
// older snapshots, including partial replies and pending approvals.
export function mergeSavedItems(saved: CodexItem[], current: CodexItem[]) {
  const items = new Map(saved.map((item) => [item.id, item]));
  for (const item of current) items.set(item.id, item);
  return Array.from(items.values());
}

export function useNearTranscript<T extends HTMLElement>(
  enabled: boolean,
  root?: RefObject<HTMLDivElement | null>,
) {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!enabled || near || !ref.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          setNear(true);
        }
      },
      { root: root?.current, rootMargin: "450px 0px" },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [enabled, near, root]);
  return { ref, near: enabled && near };
}

export function useHistoryDetail<T>(
  action: "savedImage" | "savedOutput",
  reference: SavedItem,
) {
  const rpc = useContext(HistoryContext);
  const { ref, near } = useNearTranscript<HTMLSpanElement>(!!rpc);
  const [value, setValue] = useState<T>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!near || !rpc || failed || value !== undefined) return;
    let disposed = false;
    rpc<T>(action, reference).then(
      (result) => {
        if (!disposed) setValue(result);
      },
      () => {
        if (!disposed) setFailed(true);
      },
    );
    return () => {
      disposed = true;
    };
  }, [near, rpc, action, reference, failed, value]);
  return {
    ref,
    value,
    failed,
    retry() {
      setValue(undefined);
      setFailed(false);
    },
  };
}
