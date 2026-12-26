import { format, isSameDay } from "date-fns";
import { ArrowLeft, Check, Plus } from "lucide-react";
import Link from "next/link";
import { Activity, useRef, useState } from "react";
import type { HomeItem } from "../todo/TodoWorkspace";
import { HomeEditor } from "./HomeEditor";
import useSWR from "swr";
import { setTaskCompletionAction } from "@/utils/actions/todo";
import type { TaskSummary } from "@/utils/todo/priorities";
import { uncachedJsonReader } from "@/utils/workspace/read-json";
import {
  Empty,
  SectionHeader,
  useHomeDestination,
  useHomeVisit,
} from "./HomeSection";
import { notifyWorkspace, useWorkspaceChanges } from "./workspace-edits";
import styles from "./home.module.css";

const read = uncachedJsonReader("Could not load tasks.");

export function HomeTasks({ now, userId }: { now: Date; userId: string }) {
  const base = useHomeDestination("todo");
  const visit = useHomeVisit();
  const { data, error, mutate } = useSWR<TaskSummary[]>(
    ["/api/user/todo/priorities", userId],
    ([url]: [string, string]) => read<TaskSummary[]>(url),
    {
      refreshInterval: 30_000,
      revalidateOnMount: true,
      revalidateOnFocus: true,
    },
  );
  const [completed, setCompleted] = useState(false);
  const [item, setItem] = useState<HomeItem | null>(null);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  // Serialize fast checkbox clicks against the revisioned task file.
  const queue = useRef(Promise.resolve());
  useWorkspaceChanges("tasks", mutate);
  function changeCompletion(task: TaskSummary) {
    setFailed(false);
    setPending((ids) => [...ids, task.id]);
    queue.current = queue.current.then(async () => {
      try {
        const result = await setTaskCompletionAction({
          id: task.id,
          createdAt: task.createdAt,
          done: !task.completedAt,
        });
        if (!result?.data) throw new Error("Task completion failed");
        await mutate();
        notifyWorkspace("tasks");
      } catch {
        setFailed(true);
        mutate();
      } finally {
        setPending((ids) => ids.filter((id) => id !== task.id));
      }
    });
  }
  const tasks = (data ?? []).filter(
    (t) => !!t.completedAt === completed && !pending.includes(t.id),
  );
  return (
    <>
      <Activity mode={item ? "hidden" : "visible"}>
        {adding ? (
          <form
            className={styles.sectionHeader}
            data-home-header=""
            onSubmit={(event) => {
              event.preventDefault();
              if (!title.trim()) return;
              const id = crypto.randomUUID();
              const visit = crypto.randomUUID();
              setItem({
                id,
                visit,
                create: {
                  title: title.trim(),
                  onCreated: () => {
                    setTitle("");
                    setAdding(false);
                    setCompleted(false);
                    setItem((current) =>
                      current?.id === id ? { id, visit } : current,
                    );
                  },
                },
              });
            }}
          >
            <button
              className={styles.iconButton}
              type="button"
              aria-label="Cancel new task"
              onClick={() => setAdding(false)}
            >
              <ArrowLeft size={16} />
            </button>
            <label className={styles.search}>
              <input
                ref={input}
                value={title}
                aria-label="New task title"
                placeholder="Add a task…"
                data-command-context={JSON.stringify({
                  tab: "tasks",
                  field: "Add a task",
                })}
                maxLength={250}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && !e.nativeEvent.isComposing)
                    setAdding(false);
                }}
              />
            </label>
            <button
              className={styles.iconButton}
              type="submit"
              title="Create task"
              aria-label="Create task"
              disabled={!title.trim()}
            >
              <Check size={16} />
            </button>
          </form>
        ) : (
          <SectionHeader tab="todo">
            <button
              type="button"
              className={styles.iconButton}
              title="Add task"
              aria-label="Add task"
              onClick={() => {
                setAdding(true);
                requestAnimationFrame(() =>
                  input.current?.focus({ preventScroll: true }),
                );
              }}
            >
              <Plus size={16} />
            </button>
            {error || failed ? (
              <button
                type="button"
                className={styles.warning}
                onClick={() => {
                  setFailed(false);
                  mutate();
                }}
              >
                {failed ? "Couldn’t complete · Refresh" : "Retry"}
              </button>
            ) : (
              <button
                type="button"
                className={styles.filter}
                aria-pressed={completed}
                onClick={() => setCompleted(!completed)}
                title={
                  completed ? "Back to open tasks" : "Show completed tasks"
                }
              >
                Completed
              </button>
            )}
          </SectionHeader>
        )}
        {tasks.length ? (
          <div className={styles.list} key={String(completed)}>
            {tasks.map((task, index) => (
              <div
                key={task.id}
                data-priority={task.priority}
                data-completed={completed || undefined}
                className={styles.task}
              >
                {!completed && tasks[index - 1]?.priority !== task.priority && (
                  <h3>{task.priority}</h3>
                )}
                <div>
                  <input
                    type="checkbox"
                    aria-label={`${completed ? "Reopen" : "Complete"} ${task.title}`}
                    checked={completed}
                    onChange={() => changeCompletion(task)}
                  />
                  <Link
                    href={`${base}&${new URLSearchParams({ taskId: task.id, visit })}`}
                    prefetch={false}
                    onNavigate={(event: { preventDefault(): void }) => {
                      event.preventDefault();
                      setItem({ id: task.id, visit: crypto.randomUUID() });
                    }}
                    title={task.title}
                  >
                    <span>{task.title || "Untitled task"}</span>
                    {task.completedAt ? (
                      <time title={format(task.completedAt, "PPp")}>
                        {format(task.completedAt, "MMM d")}
                      </time>
                    ) : (
                      task.due != null && (
                        <time
                          className={
                            task.due < now.getTime() &&
                            !(task.allDay && isSameDay(task.due, now))
                              ? styles.late
                              : undefined
                          }
                          title={format(task.due, task.allDay ? "PP" : "PPp")}
                        >
                          {format(
                            task.due,
                            isSameDay(task.due, now)
                              ? task.allDay
                                ? "'Today'"
                                : "'Today' HH:mm"
                              : "MMM d",
                          )}
                        </time>
                      )
                    )}
                  </Link>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty loading={!data && !error}>
            {error
              ? "Couldn’t load tasks"
              : completed
                ? "No completed tasks"
                : "No open tasks"}
          </Empty>
        )}
      </Activity>
      {item && (
        <HomeEditor
          workspace="tasks"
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
