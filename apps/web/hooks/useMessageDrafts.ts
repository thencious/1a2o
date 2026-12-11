"use client";
import { useSyncExternalStore } from "react";
import {
  draftIdFromStorageKey,
  readMessageDraft,
  readMessageDrafts,
  saveMessageDraft,
  messageDraftEvent,
  type MessageDraft,
} from "@/utils/beeper/message-drafts";

const empty: Record<string, MessageDraft> = {};
let snapshot = empty;
let initialized = false;
const listeners = new Set<() => void>();

function getSnapshot() {
  if (!initialized) {
    try {
      snapshot = readMessageDrafts(localStorage);
    } catch {
      snapshot = empty;
    }
    initialized = true;
  }
  return snapshot;
}

function invalidate(id?: string) {
  if (id && initialized) {
    try {
      const draft = readMessageDraft(localStorage, id);
      if (
        draft?.text === snapshot[id]?.text &&
        draft?.updatedAt === snapshot[id]?.updatedAt
      )
        return;
      snapshot = { ...snapshot };
      if (draft) snapshot[id] = draft;
      else delete snapshot[id];
    } catch {
      initialized = false;
    }
  } else initialized = false;
  for (const listener of listeners) listener();
}

function storageChanged(event: StorageEvent) {
  if (!event.key) return invalidate();
  const id = draftIdFromStorageKey(event.key);
  if (id) invalidate(id);
}
function localChanged(event: Event) {
  invalidate(
    event instanceof CustomEvent && typeof event.detail === "string"
      ? event.detail
      : undefined,
  );
}
function subscribe(listener: () => void) {
  if (!listeners.size) {
    initialized = false;
    window.addEventListener(messageDraftEvent, localChanged);
    window.addEventListener("storage", storageChanged);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    window.removeEventListener(messageDraftEvent, localChanged);
    window.removeEventListener("storage", storageChanged);
    initialized = false;
  };
}
export function useMessageDrafts() {
  return useSyncExternalStore(subscribe, getSnapshot, () => empty);
}

export function persistMessageDraft(id: string, text: string) {
  if (saveMessageDraft(localStorage, id, text))
    window.dispatchEvent(new CustomEvent(messageDraftEvent, { detail: id }));
}
