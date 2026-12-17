"use client";
import { useMemo, useState } from "react";
import useSWR from "swr";
import { networkName } from "@/utils/beeper/network";
import type { Conversation } from "@/utils/beeper/types";
import { presenceRooms, type RoomPresence } from "@/utils/messages/presence";
import { readMessages } from "@/hooks/useMessagingStatus";

const noPresence: RoomPresence = {};

export function useVisiblePresence(selected: Conversation | null) {
  const [visible, setVisible] = useState<string[]>([]);
  const observe = useMemo(() => observePresenceRows(setVisible), []);
  const ids = new Set(
    selected ? presenceRooms(selected).map((room) => room.id) : [],
  );
  for (const id of visible) ids.add(id);
  const query = new URLSearchParams(
    [...ids].slice(0, 128).map((id) => ["room", id]),
  ).toString();
  const { data, error } = useSWR<RoomPresence>(
    query ? `/api/user/messages/presence?${query}` : null,
    readMessages,
    { refreshInterval: 10_000, revalidateOnFocus: true },
  );
  return { observe, statuses: error ? noPresence : (data ?? noPresence) };
}

// Ref cleanup follows the lifetime of a row. Reordering or typing a draft no
// longer disconnects every observer or re-reads the entire list from the DOM.
function observePresenceRows(publish: (ids: string[]) => void) {
  const visible = new Map<Element, string[]>();
  let observer: IntersectionObserver | undefined;
  const update = () => publish([...visible.values()].flat());
  return (row: HTMLButtonElement | null) => {
    if (!row || typeof IntersectionObserver === "undefined") return;
    observer ??= new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting && target.isConnected)
          visible.set(
            target,
            JSON.parse(target.getAttribute("data-presence-rooms") ?? "[]"),
          );
        else visible.delete(target);
      }
      update();
    });
    observer.observe(row);
    return () => {
      observer?.unobserve(row);
      if (visible.delete(row)) update();
    };
  };
}

const tones = {
  online: "bg-emerald-400",
  away: "bg-amber-400",
  busy: "bg-rose-400",
  offline: "bg-zinc-500",
};
export function ConversationPresence({
  conversation,
  statuses = {},
}: {
  conversation: Conversation;
  statuses?: RoomPresence;
}) {
  return presenceRooms(conversation).map((room) => {
    const state = statuses[room.id];
    if (!state) return null;
    const label =
      networkName(room.network) +
      " · " +
      (state === "busy"
        ? "Do not disturb"
        : state[0].toUpperCase() + state.slice(1));
    return (
      <span
        key={room.id}
        role="img"
        aria-label={label}
        title={label}
        className={`size-2 shrink-0 rounded-full ${tones[state]}`}
      />
    );
  });
}
