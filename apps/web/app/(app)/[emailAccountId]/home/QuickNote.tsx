import { Check, History } from "lucide-react";
import { NoteHistory } from "./NoteHistory";
import { useEffect, useRef, useState } from "react";
import { saveQuickNoteAction } from "@/utils/actions/notes";
import { panelNames } from "./home-layout";
import { SectionHeader } from "./HomeSection";
import { notifyWorkspace } from "./workspace-edits";
import styles from "./home.module.css";

type Draft = { id: string; text: string };
const empty: Draft = { id: "", text: "" };

function readDraft(key: string): Draft {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null");
    if (typeof value?.text === "string" && typeof value.id === "string")
      return value;
  } catch {}
  return empty;
}

export function QuickNote({ userId }: { userId: string }) {
  const key = `1a2o:home:quick-note:${userId}`;
  const [draft, setDraft] = useState<Draft>(() => readDraft(key));
  const [status, setStatus] = useState<"idle" | "saving" | "failed" | "saved">(
    "idle",
  );
  const [temporary, setTemporary] = useState(false);
  const [history, setHistory] = useState(false);
  const current = useRef(draft);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (status !== "saved") return;
    const timer = setTimeout(() => setStatus("idle"), 2000);
    return () => clearTimeout(timer);
  }, [status]);

  function edit(text: string) {
    const next = text ? { id: crypto.randomUUID(), text } : empty;
    current.current = next;
    setDraft(next);
    if (status !== "saving") setStatus("idle");
    try {
      if (text) localStorage.setItem(key, JSON.stringify(next));
      else localStorage.removeItem(key);
      setTemporary(false);
    } catch {
      setTemporary(true);
    }
  }

  async function save() {
    const snapshot = current.current;
    if (!snapshot.text.trim() || status === "saving") return;
    setStatus("saving");
    try {
      const result = await saveQuickNoteAction(snapshot);
      if (result?.data?.id !== snapshot.id) throw new Error("Note save failed");
    } catch {
      setStatus("failed");
      return;
    }
    // A slow response must never erase keystrokes made since submission.
    if (current.current === snapshot) {
      current.current = empty;
      setDraft(empty);
      setTemporary(false);
      try {
        if (readDraft(key).id === snapshot.id) localStorage.removeItem(key);
      } catch {}
    }
    setStatus("saved");
    notifyWorkspace("notes");
  }

  if (history)
    return (
      <NoteHistory
        userId={userId}
        onBack={() => {
          setHistory(false);
          requestAnimationFrame(() =>
            field.current?.focus({ preventScroll: true }),
          );
        }}
      />
    );
  return (
    <>
      <SectionHeader tab="notes">
        <span role="status" className={styles.warning}>
          {status === "failed"
            ? "Couldn’t save"
            : temporary
              ? "Draft in memory"
              : null}
        </span>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Browse and search notes"
          title="Browse and search notes"
          onClick={() => setHistory(true)}
        >
          <History size={16} />
        </button>
        <button
          type="button"
          className={styles.save}
          aria-keyshortcuts="Control+Enter Meta+Enter"
          disabled={!draft.text.trim() || status === "saving"}
          title="Save to Notes (Ctrl+Enter)"
          onClick={() => {
            save();
            field.current?.focus();
          }}
        >
          {status === "saving" ? (
            "Saving…"
          ) : status === "saved" && !draft.text ? (
            <>
              <Check size={14} />
              Saved
            </>
          ) : (
            "Save"
          )}
        </button>
      </SectionHeader>
      <textarea
        ref={field}
        className={styles.note}
        aria-label={panelNames.notes}
        placeholder="Write a note…"
        data-command-context={JSON.stringify({
          tab: "notes",
          field: panelNames.notes,
        })}
        maxLength={249_990}
        value={draft.text}
        onChange={(event) => edit(event.target.value)}
        onKeyDown={(event) => {
          if (
            (event.ctrlKey || event.metaKey) &&
            event.key === "Enter" &&
            !event.nativeEvent.isComposing
          ) {
            event.preventDefault();
            save();
          }
        }}
      />
    </>
  );
}
