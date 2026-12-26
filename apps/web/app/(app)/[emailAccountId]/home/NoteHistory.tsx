import { ArrowLeft, ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import {
  Activity,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { HomeItem } from "../todo/TodoWorkspace";
import { HomeEditor } from "./HomeEditor";
import { panelNames } from "./home-layout";
import useSWR from "swr";
import {
  compactNoteTimestamp,
  noteTimestamp,
  visibleNotes,
} from "@/public/open-todo-zero/notes-list.mjs";
import { uncachedJsonReader } from "@/utils/workspace/read-json";
import { Empty, useHomeDestination, useHomeVisit } from "./HomeSection";
import { useWorkspaceChanges } from "./workspace-edits";
import styles from "./home.module.css";

type SavedNote = {
  id: string;
  title: string;
  notes: string;
  createdAt: number;
  updatedAt?: number;
};
const read = uncachedJsonReader("Could not load notes.");
const pageSize = 40;

export function NoteHistory({
  userId,
  onBack,
}: {
  userId: string;
  onBack: () => void;
}) {
  const base = useHomeDestination("notes");
  const visit = useHomeVisit();
  const { data, error, mutate } = useSWR<SavedNote[]>(
    ["/api/user/todo/state?workspace=notes&view=history", userId],
    ([url]: [string, string]) => read<SavedNote[]>(url),
    { revalidateOnMount: true, revalidateOnFocus: true },
  );
  useWorkspaceChanges("notes", mutate);
  const [query, setQuery] = useState("");
  const [item, setItem] = useState<HomeItem | null>(null);
  const term = useDeferredValue(query);
  const results: SavedNote[] = useMemo(
    () => visibleNotes(data ?? [], { query: term, sort: "edited-desc" }),
    [data, term],
  );
  const [limit, setLimit] = useState(pageSize);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const initial = useRef(true);
  useEffect(() => {
    if (!initial.current) return;
    initial.current = false;
    search.current?.focus({ preventScroll: true });
  }, []);
  return (
    <>
      <Activity mode={item ? "hidden" : "visible"}>
        <header className={styles.sectionHeader} data-home-header="">
          <button
            type="button"
            title={`Back to ${panelNames.notes}`}
            aria-label={`Back to ${panelNames.notes}`}
            className={styles.iconButton}
            onClick={onBack}
          >
            <ArrowLeft size={16} />
          </button>
          <label className={styles.search}>
            <Search size={14} aria-hidden />
            <input
              type="search"
              aria-label="Search notes"
              placeholder="Search notes"
              value={query}
              ref={search}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(pageSize);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Escape" && !query) onBack();
                if (e.key === "ArrowDown" || e.key === "Enter") {
                  e.preventDefault();
                  const first = list.current?.querySelector("a");
                  first?.focus();
                  if (e.key === "Enter") first?.click();
                }
              }}
            />
          </label>
          {error ? (
            <button
              type="button"
              className={styles.warning}
              onClick={() => mutate()}
            >
              Retry
            </button>
          ) : (
            <span className={styles.meta}>{results.length}</span>
          )}
        </header>
        {!results.length ? (
          <Empty loading={!data && !error}>
            {error
              ? "Couldn’t load notes"
              : term
                ? "No matching notes"
                : "No saved notes"}
          </Empty>
        ) : (
          <div
            className={styles.list}
            ref={list}
            key={term}
            onScroll={(e) => {
              const el = e.currentTarget;
              if (
                limit < results.length &&
                el.scrollHeight - el.scrollTop - el.clientHeight < 280
              )
                setLimit(limit + pageSize);
            }}
          >
            {results.slice(0, limit).map((note) => {
              const timestamp = noteTimestamp(note, "edited");
              const body = note.notes
                .replace(/^#{1,6}[ \t]+[^\n]*(?:\n|$)/, "")
                .trim();
              return (
                <Link
                  key={note.id}
                  className={styles.historyItem}
                  href={`${base}&${new URLSearchParams({ noteId: note.id, visit })}`}
                  prefetch={false}
                  onNavigate={(event: { preventDefault(): void }) => {
                    event.preventDefault();
                    setItem({ id: note.id, visit: crypto.randomUUID() });
                  }}
                >
                  <span className={styles.line}>
                    <ChevronRight size={13} />
                    <strong>{note.title}</strong>
                    <time title={new Date(timestamp).toLocaleString()}>
                      {compactNoteTimestamp(timestamp)}
                    </time>
                  </span>
                  {body && (
                    <span className={styles.text}>
                      {matchingLine(body, term)}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        )}
      </Activity>
      {item && (
        <HomeEditor
          workspace="notes"
          item={item}
          onBack={() => {
            setItem(null);
            mutate();
          }}
        />
      )}
    </>
  );
}

function matchingLine(body: string, term: string) {
  const text = term.trim().toLocaleLowerCase();
  const index = text ? body.toLocaleLowerCase().indexOf(text) : 0;
  return index > 32
    ? `…${body.slice(index - 28, index + 146)}`
    : body.slice(0, 180);
}
