"use client";
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { networkName } from "@/utils/beeper/network";
import type { Conversation } from "@/utils/beeper/types";
import { presenceRooms, type RoomPresence } from "@/utils/messages/presence";
import { readMessages } from "./read-messages";

export function useVisiblePresence(
  items: Conversation[],
  selected: Conversation | null,
) {
  const container = useRef<HTMLElement>(null);
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!container.current) return;
    const visible = new Set<Element>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      const ids = new Set(
        selected ? presenceRooms(selected).map((room) => room.id) : [],
      );
      for (const row of visible)
        for (const id of JSON.parse(
          row.getAttribute("data-presence-rooms") || "[]",
        ))
          ids.add(id);
      setQuery(
        new URLSearchParams(
          [...ids].slice(0, 128).map((id) => ["room", id]),
        ).toString(),
      );
    });
    const rows = container.current.querySelectorAll("[data-presence-rooms]");
    if (!rows.length)
      setQuery(
        selected
          ? new URLSearchParams(
              presenceRooms(selected).map((room) => ["room", room.id]),
            ).toString()
          : "",
      );
    rows.forEach((row) => observer.observe(row));
    return () => observer.disconnect();
  }, [items, selected]);
  const { data, error } = useSWR<RoomPresence>(
    query ? "/api/user/messages/presence?" + query : null,
    readMessages,
    { refreshInterval: 10000, revalidateOnFocus: true },
  );
  return { container, statuses: error ? {} : (data ?? {}) };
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
