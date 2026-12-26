"use client";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { TaskSurface, NoteSurface } from "@/components/WorkspaceSurface";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { z } from "zod";
import { toastSuccess } from "@/components/Toast";
import { useWorkspaceSession } from "@/components/WorkspaceSessions";
import { WorkspaceAlert } from "@/components/workspace/WorkspaceAlerts";
import { useAccount } from "@/providers/EmailAccountProvider";
import { prefixPath } from "@/utils/path";
import {
  saveTodoAction,
  confirmTaskTitleAction,
  analyzeTodoAction,
  getTodoPreferencesAction,
  saveTodoPreferencesAction,
  syncTodoCalendarAction,
  runTodoRemindersAction,
} from "@/utils/actions/todo";
import {
  saveNotesAction,
  noteToTaskAction,
  taskToNoteAction,
  analyzeNotesAction,
} from "@/utils/actions/notes";
import { getActionErrorMessage } from "@/utils/error";
import {
  saveTodo,
  confirmedTitle,
  analyzeTodo,
  todoPreferences,
  todoCalendarTask,
} from "@/utils/actions/todo.validation";
import type {
  CalendarPrompt,
  TodoCalendarResult,
} from "@/utils/todo/calendar-types";
import { TodoCalendarDialog } from "./TodoCalendarDialog";
import { useInlineImageViewer } from "@/components/ImageViewer";

const calendarWarnings = z.array(
  z.object({
    taskId: z.string(),
    title: z.string(),
    message: z.string(),
  }),
);

export type HomeItem = {
  id: string;
  visit: string;
  create?: { title: string; onCreated: () => void };
};

export function TodoWorkspace({
  workspace = "tasks",
  item,
  onBack,
}: {
  workspace?: "tasks" | "notes";
  item?: HomeItem;
  onBack?: () => void;
}) {
  const { emailAccountId } = useAccount();
  const params = useSearchParams();
  const { Slot } = workspace === "notes" ? NoteSurface : TaskSurface;
  return (
    <Slot>
      <TodoFrame
        workspace={workspace}
        emailAccountId={emailAccountId}
        itemId={
          item?.id ?? params.get(workspace === "tasks" ? "taskId" : "noteId")
        }
        visit={item?.visit ?? params.get("visit")}
        create={item?.create}
        onBack={onBack}
      />
    </Slot>
  );
}

function TodoFrame({
  workspace,
  emailAccountId,
  itemId,
  visit,
  create,
  onBack,
}: {
  workspace: "tasks" | "notes";
  emailAccountId: string;
  itemId: string | null;
  visit: string | null;
  create?: HomeItem["create"];
  onBack?: () => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const { showImage, imageViewer } = useInlineImageViewer();
  const compact = !!onBack;
  const [load, setLoad] = useState(0);
  const editorUrl = `/api/user/todo/app?workspace=${workspace}&v=home-2`;
  const [status, setStatus] = useState<"loading" | "ready" | "retry">(
    "loading",
  );

  // A retained frame may still show a different item while its local snapshot
  // catches up. Never expose that item under a newly selected Home row.
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const doc = element.contentDocument;
    const ready =
      doc &&
      doc.URL !== "about:blank" &&
      (doc.documentElement.hasAttribute("data-editor-ready") ||
        doc.readyState === "complete");
    const root = ready ? doc.documentElement : undefined;
    root?.toggleAttribute("data-home-editor", compact);
    if (!itemId) return;

    let observer: MutationObserver | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    function opened() {
      if (root?.dataset.editorItem !== itemId) return false;
      observer?.disconnect();
      clearTimeout(timeout);
      setStatus("ready");
      create?.onCreated();
      return true;
    }
    if (compact && opened()) return;
    if (compact) {
      setStatus("loading");
      timeout = setTimeout(() => setStatus("retry"), ready ? 6000 : 15_000);
      if (root) {
        observer = new MutationObserver(opened);
        observer.observe(root, {
          attributes: true,
          attributeFilter: ["data-editor-item"],
        });
      }
    }
    if (ready) {
      element.contentWindow?.postMessage(
        {
          channel: "inbox-todo-notice",
          message: {
            taskId: itemId,
            visit,
            attempt: load,
            control: create ? "create" : "open",
            title: create?.title,
          },
        },
        window.location.origin,
      );
    }
    return () => {
      observer?.disconnect();
      clearTimeout(timeout);
    };
  }, [itemId, visit, compact, create, load]);

  useEffect(() => {
    if (!onBack) return;
    function close(event: MessageEvent) {
      if (
        event.origin === window.location.origin &&
        event.source === frame.current?.contentWindow &&
        event.data?.channel === "inbox-todo" &&
        event.data.type === "back"
      )
        onBack?.();
    }
    window.addEventListener("message", close);
    return () => window.removeEventListener("message", close);
  }, [onBack]);
  const [warnings, setWarnings] = useState<z.infer<typeof calendarWarnings>>(
    [],
  );
  const [prompts, setPrompts] = useState<CalendarPrompt[]>([]);
  const addPrompt = useCallback(
    (prompt: CalendarPrompt) =>
      setPrompts((current) => [
        ...current.filter((item) => item.taskId !== prompt.taskId),
        prompt,
      ]),
    [],
  );
  useWorkspaceSession(frame, workspace, (element) => {
    if (workspace === "tasks")
      getTodoPreferencesAction()
        .then((result) => {
          for (const prompt of result?.data?.pending ?? []) addPrompt(prompt);
        })
        .catch(() => undefined);
    const receive = async (event: MessageEvent) => {
      if (
        event.origin !== window.location.origin ||
        event.source !== element.contentWindow ||
        event.data?.channel !== "inbox-todo"
      )
        return;
      if (event.data.type === "editor-ready") {
        setLoad((current) => current + 1);
        return;
      }
      if (event.data.type === "preview-image") {
        const { src, name } = event.data;
        if (
          typeof src === "string" &&
          /^(?:https?:|blob:|data:image\/)/i.test(src) &&
          typeof name === "string"
        )
          showImage({ src, name });
        return;
      }
      if (event.data.type === "calendar-warnings" && workspace === "tasks") {
        const result = calendarWarnings.safeParse(event.data.warnings);
        if (result.success) setWarnings(result.data);
        return;
      }
      if (event.data.type === "navigate") {
        element.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Tab",
            shiftKey: Boolean(event.data.shiftKey),
            bubbles: true,
            cancelable: true,
          }),
        );
        return;
      }
      const { id, type, input } = event.data;
      if (
        typeof id !== "string" ||
        ![
          "save",
          "analyze",
          "confirm-title",
          "calendar",
          "preferences-save",
          "reminders",
          "note-to-task",
          "task-to-note",
        ].includes(type)
      )
        return;
      const source = element.contentWindow;
      try {
        const perform = async () => {
          switch (type) {
            case "save":
              return (workspace === "notes" ? saveNotesAction : saveTodoAction)(
                saveTodo.parse(input),
              );
            case "note-to-task":
              return noteToTaskAction(input);
            case "task-to-note":
              return taskToNoteAction(input);
            case "confirm-title":
              return confirmTaskTitleAction(confirmedTitle.parse(input));
            case "analyze":
              return (
                workspace === "notes" ? analyzeNotesAction : analyzeTodoAction
              )(analyzeTodo.parse(input));
            case "calendar":
              return syncTodoCalendarAction(todoCalendarTask.parse(input));
            case "preferences-save":
              return saveTodoPreferencesAction(
                todoPreferences.parse({
                  ...input,
                  taskUrl: window.location.href.split("?")[0],
                }),
              );
            default:
              return runTodoRemindersAction();
          }
        };
        const result = await perform();
        if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
        if (type === "calendar") {
          const calendar = result.data as TodoCalendarResult;
          if (calendar.kind === "duplicate") addPrompt(calendar.prompt);
          if (calendar.kind === "created")
            confirmCalendar("Calendar event saved.");
        }
        source?.postMessage(
          { channel: "inbox-todo-result", id, data: result.data },
          window.location.origin,
        );
      } catch (error) {
        source?.postMessage(
          {
            channel: "inbox-todo-result",
            id,
            error:
              error instanceof Error
                ? error.message
                : "Could not complete the checklist request.",
          },
          window.location.origin,
        );
      }
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  });

  function openControl(taskId: string, control: "timing" | "calendar") {
    frame.current?.contentWindow?.postMessage(
      { channel: "inbox-todo-notice", message: { taskId, control } },
      window.location.origin,
    );
  }

  return (
    <section
      aria-label={workspace === "notes" ? "Notes" : "Tasks"}
      className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background"
    >
      {warnings.map(({ taskId, title, message }) => (
        <WorkspaceAlert
          key={taskId}
          id={`task-calendar:${taskId}`}
          title={`Task calendar · ${title || "Untitled task"}`}
          variant="warning"
          description={message}
          action={
            <div className="flex gap-x-3 gap-y-1">
              <button
                type="button"
                data-warning-navigate
                className="underline"
                onClick={() => openControl(taskId, "timing")}
              >
                Task timing
              </button>
              <Link
                href={prefixPath(emailAccountId, "/automation?domain=tasks")}
                className="underline"
              >
                Automation
              </Link>
              <button
                type="button"
                data-warning-navigate
                className="underline"
                onClick={() => openControl(taskId, "calendar")}
              >
                Default calendar
              </button>
            </div>
          }
        />
      ))}
      <iframe
        ref={frame}
        onLoad={() => setLoad((current) => current + 1)}
        style={
          compact && status !== "ready" ? { visibility: "hidden" } : undefined
        }
        data-workspace-editor
        src={editorUrl}
        title={
          workspace === "notes" ? "1a2o notes" : "Open Todo Zero checklist"
        }
        className="h-full w-full border-0"
        allow="clipboard-write"
      />
      {imageViewer}
      {compact && status !== "ready" && (
        <div className="absolute inset-0 flex items-center justify-center text-muted-foreground text-xs">
          {status === "retry" ? (
            <button
              type="button"
              className="underline"
              onClick={() => {
                const element = frame.current;
                if (!element) return;
                if (
                  !element.contentDocument?.documentElement.hasAttribute(
                    "data-editor-ready",
                  )
                )
                  element.src = editorUrl;
                setLoad((current) => current + 1);
              }}
            >
              Couldn’t open {workspace === "tasks" ? "task" : "note"} · Retry
            </button>
          ) : (
            <span role="status">Opening…</span>
          )}
        </div>
      )}
      {prompts[0] && (
        <TodoCalendarDialog
          key={`${prompts[0].taskId}-${prompts[0].proposal.hash}`}
          prompt={prompts[0]}
          onClose={(message) => {
            if (message) confirmCalendar(message);
            setPrompts((current) => current.slice(1));
          }}
        />
      )}
    </section>
  );
}

function confirmCalendar(description: string) {
  toastSuccess({ id: "task-calendar", description, duration: 2400 });
}
