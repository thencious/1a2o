"use client";
import { RuleDraftStrip } from "@/components/RuleDraftStrip";
import { uncachedJsonReader } from "@/utils/workspace/read-json";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
} from "react";
import useSWR from "swr";
import {
  Clock3,
  MessageSquare,
  Minimize2,
  Plus,
  RefreshCw,
  Search,
  Terminal,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FileDropHint, useFileDrop } from "@/components/FileDropHint";
import { getInboxZeroDesktopApp } from "@/utils/desktop-app";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { command, type AgentConnection } from "./agent-command";
import {
  parseSavedOrder,
  applySavedOrder,
  moveItem,
} from "@/utils/workspace/item-order";
import type { AgentActivity } from "./agent-activity";
import { ThreadComposer } from "./thread-composer";
import {
  useDefaultAgentEditor,
  type AgentEditor,
} from "@/hooks/useWorkspaceViewDefaults";
import { CloseScheduler, ScheduleDrafts } from "./AgentScheduleCard";
import {
  AgentViews,
  AgentScheduler,
  CompactScheduler,
  NewSchedule,
} from "./AgentScheduler";
import {
  scheduledCalls,
  type ScheduledCall,
  type ModelChoice,
} from "./agent-schedules";
import scheduleStyles from "./agent-schedule.module.css";
import dynamic from "next/dynamic";

import type {
  AgentPanel,
  AgentTask,
  AgentsState,
  AgentsMetadata,
} from "@/utils/agents/types";
import { AgentTerminal, type AgentTerminalHandle } from "./AgentTerminal";

const AgentConversation = dynamic(
  () =>
    import("./AgentConversation").then((module) => module.AgentConversation),
  { ssr: false },
);

const AGENT_PANEL_ORDER_KEY = "zenro:agent-panel-order:v1";
const readAgents = uncachedJsonReader("Could not load Agents.");

export function AgentsWorkspace() {
  const { data, error, mutate } = useSWR<AgentsState>(
    "/api/user/agents",
    readAgents<AgentsState>,
    { refreshInterval: 2000, revalidateOnFocus: true },
  );
  const {
    data: metadata,
    error: metadataError,
    mutate: refreshMetadata,
  } = useSWR<AgentsMetadata>(
    "/api/user/agents/metadata",
    readAgents<AgentsMetadata>,
    { refreshInterval: 15_000, revalidateOnFocus: true },
  );
  const [panelOrder, setPanelOrder] = useState<string[]>(() => {
    try {
      return parseSavedOrder(localStorage.getItem(AGENT_PANEL_ORDER_KEY));
    } catch {
      return [];
    }
  });
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const dragFromControl = useRef(false);
  const [failure, setFailure] = useState("");
  const [adding, setAdding] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [schedulerOpen, setSchedulerOpen] = useState(false);
  const [selectedTask, selectTask] = useState<string>();
  const [scheduleSearch, setScheduleSearch] = useState("");
  const [creatingTask, setCreatingTask] = useState(false);
  const existingPanels = useRef(new Set<string>());
  const preparedChat = useRef<Promise<AgentPanel> | null>(null);
  const preparationGeneration = useRef(0);
  const openPicker = () => {
    setSearch("");
    setFailure("");
    setPickerOpen(true);
    refreshMetadata();
    const generation = ++preparationGeneration.current;
    const preparation: Promise<AgentPanel> = (async () => {
      const panel = await command<AgentPanel>({ op: "add" });
      try {
        const fresh = await command<AgentPanel>({ op: "new", id: panel.id });
        if (preparationGeneration.current === generation) await mutate();
        return fresh;
      } catch (error) {
        await command({ op: "remove", id: panel.id }).catch(() => {});
        throw error;
      }
    })();
    preparedChat.current = preparation;
    preparation.catch((error) => setFailure(error.message));
  };
  const closePicker = () => {
    setPickerOpen(false);
    preparationGeneration.current++;
    const preparation = preparedChat.current;
    preparedChat.current = null;
    preparation
      ?.then((panel) => command({ op: "remove", id: panel.id }))
      .then(() => mutate())
      .catch((error) => setFailure(error.message));
  };
  const add = async (chatId: string | null) => {
    existingPanels.current = new Set(data?.panels.map((panel) => panel.id));
    setAdding(true);
    let panel: AgentPanel | undefined;
    try {
      panel =
        (await preparedChat.current) ??
        (await command<AgentPanel>({ op: "add" }));
      if (chatId) {
        await command({
          op: "configure",
          id: panel.id,
          settings: { chat_id: chatId },
        });
      } else if (!panel.new_chat) {
        await command({ op: "new", id: panel.id });
      }
      await mutate();
      preparedChat.current = null;
      setExpandedId(null);
      setPickerOpen(false);
      setFailure("");
    } catch (error) {
      setFailure((error as Error).message);
      preparedChat.current = null;
      if (panel) {
        await command({ op: "remove", id: panel.id }).catch(() => {});
        await mutate();
      }
    } finally {
      setAdding(false);
    }
  };
  const panels = applySavedOrder(
    data?.panels.filter(
      (panel) => !adding || existingPanels.current.has(panel.id),
    ) ?? [],
    panelOrder,
  );
  // Both views share the panel's live choice, including the brief window
  // before the desktop host acknowledges a settings change.
  const [choices, setChoices] = useState<Record<string, ModelChoice>>({});
  const reportChoice = useCallback((id: string, choice: ModelChoice) => {
    setChoices((known) =>
      known[id]?.model === choice.model && known[id]?.effort === choice.effort
        ? known
        : { ...known, [id]: choice },
    );
  }, []);
  const calls = scheduledCalls(
    panels.map((panel) => ({
      ...panel,
      ...choices[`${panel.id}:${panel.chat_id}`],
    })),
    data?.tasks ?? [],
    metadata,
  );
  async function createSchedule(panel: AgentPanel) {
    setCreatingTask(true);
    setFailure("");
    try {
      const task = await command<AgentTask>({
        op: "timer",
        id: panel.id,
        append: true,
      });
      setScheduleSearch("");
      selectTask(task.id);
      await mutate();
    } catch (error) {
      setFailure(
        error instanceof Error ? error.message : "Could not create a schedule.",
      );
    } finally {
      setCreatingTask(false);
    }
  }
  const finishDrag = () => {
    setDraggingId(null);
    setDropTarget(null);
  };
  const expanded = panels.some((panel) => panel.id === expandedId);
  const reorder = (target: string) => {
    if (!draggingId) return;
    const next = moveItem(
      panels.map((panel) => panel.id),
      draggingId,
      target,
    );
    setPanelOrder(next);
    try {
      localStorage.setItem(AGENT_PANEL_ORDER_KEY, JSON.stringify(next));
    } catch {}
    finishDrag();
  };
  const workspaceError = [error?.message, data?.schedulerError]
    .filter(Boolean)
    .join("\n");
  const query = search.trim().toLowerCase();
  const chats = metadata?.chats.filter((chat) =>
    `${chat.title} ${chat.cwd} ${chat.model} ${chat.id}`
      .toLowerCase()
      .includes(query),
  );
  return (
    <section
      aria-label="Agents workspace"
      className="flex min-h-0 flex-1 flex-col gap-3 p-3"
    >
      <header className="flex shrink-0 flex-wrap items-center gap-2">
        <h1 className="mr-1 text-xl font-semibold">Agents</h1>
        <AgentViews
          active={schedulerOpen}
          panels={panels.length}
          count={calls.length}
          onChange={setSchedulerOpen}
        />
        {workspaceError && (
          <AgentStatusDot
            status="Disconnected"
            detail={workspaceError}
            onRetry={() => {
              mutate();
              refreshMetadata();
            }}
          />
        )}
        <div className="flex-1" />
        {schedulerOpen && panels.length ? (
          <NewSchedule
            panels={panels}
            metadata={metadata}
            onAdd={createSchedule}
            disabled={creatingTask}
          />
        ) : (
          <>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Refresh agents"
              onClick={() => {
                mutate();
                refreshMetadata();
              }}
            >
              <RefreshCw className="size-4" />
            </Button>
            <button
              type="button"
              className={`${scheduleStyles.primary} ${scheduleStyles.create}`}
              aria-label="Add agent"
              title="Add agent"
              disabled={adding}
              onClick={openPicker}
            >
              <Plus />
              <span>Add agent</span>
            </button>
          </>
        )}
        {schedulerOpen && (
          <CloseScheduler onClose={() => setSchedulerOpen(false)} />
        )}
      </header>
      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
      {!data && !error && <p role="status">Loading agents…</p>}
      <ScheduleDrafts calls={calls}>
        {data && schedulerOpen && (panels.length > 0 || calls.length > 0) && (
          <AgentScheduler
            calls={calls}
            metadata={metadata}
            selected={selectedTask}
            select={selectTask}
            query={scheduleSearch}
            onSearch={(value) => {
              setScheduleSearch(value);
              selectTask(undefined);
            }}
            onBack={() => selectTask(undefined)}
            refresh={() => mutate()}
          />
        )}
        {data && !panels?.length && !(schedulerOpen && calls.length) && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-dashed text-muted-foreground">
            <p>Add an agent, then choose a conversation or start a new one.</p>
            <Button variant="outline" onClick={openPicker}>
              <Plus className="mr-1 size-4" />
              Add agent
            </Button>
          </div>
        )}
        {!!panels?.length && (
          <div
            hidden={schedulerOpen}
            className={`${expanded ? "" : "agents-grid"} grid min-h-0 flex-1 gap-3 overflow-auto px-2`}
            style={{
              display: schedulerOpen ? "none" : undefined,
              gridTemplateColumns: `repeat(${expanded ? 1 : Math.min(4, panels.length)},minmax(0,1fr))`,
              gridAutoRows: expanded ? "minmax(0,1fr)" : "minmax(360px,1fr)",
            }}
          >
            {panels.map((panel, index) => (
              <AgentPane
                key={`${panel.id}:${panel.new_chat ? "new" : panel.chat_id}`}
                panel={panel}
                reportChoice={reportChoice}
                expanded={expandedId === panel.id}
                hidden={schedulerOpen || (expanded && expandedId !== panel.id)}
                toggleExpanded={() =>
                  setExpandedId((current) =>
                    current === panel.id ? null : panel.id,
                  )
                }
                isDragging={draggingId === panel.id}
                dropSide={
                  dropTarget === panel.id &&
                  draggingId &&
                  draggingId !== panel.id
                    ? panels.findIndex((item) => item.id === draggingId) > index
                      ? "before"
                      : "after"
                    : undefined
                }
                dragHandleProps={{
                  draggable: !expanded && panels.length > 1,
                  title: expanded
                    ? "Double-click to restore panels"
                    : "Double-click to expand · Drag to reorder",
                  onPointerDownCapture: (event) => {
                    dragFromControl.current = !!(
                      event.target as Element
                    ).closest("button, input, select, textarea, a");
                  },
                  onDragStart: (event) => {
                    if (dragFromControl.current) {
                      event.preventDefault();
                      return;
                    }
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData(
                      "application/x-zenro-agent-panel",
                      panel.id,
                    );
                    setDraggingId(panel.id);
                  },
                  onDragEnd: finishDrag,
                }}
                dropProps={{
                  onDragOver: (event) => {
                    if (!draggingId) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    setDropTarget(panel.id);
                  },
                  onDragLeave: (event) => {
                    if (
                      !event.currentTarget.contains(
                        event.relatedTarget as Node | null,
                      )
                    )
                      setDropTarget(null);
                  },
                  onDrop: (event) => {
                    if (
                      !draggingId ||
                      event.dataTransfer.getData(
                        "application/x-zenro-agent-panel",
                      ) !== draggingId
                    )
                      return;
                    event.preventDefault();
                    event.stopPropagation();
                    reorder(panel.id);
                  },
                }}
                metadata={metadata}
                calls={calls.filter((call) => call.panel?.id === panel.id)}
                openScheduler={(taskId) => {
                  setScheduleSearch("");
                  selectTask(taskId);
                  setSchedulerOpen(true);
                }}
                refresh={() => mutate()}
              />
            ))}
          </div>
        )}
      </ScheduleDrafts>
      <Dialog
        open={pickerOpen}
        onOpenChange={(open) => {
          if (!adding && !open) closePicker();
        }}
      >
        <DialogContent
          className="flex max-h-[85dvh] w-[calc(100vw_-_2rem)] max-w-3xl flex-col overflow-hidden rounded-lg p-4 sm:p-6"
          hideCloseButton={adding}
        >
          <DialogHeader className="shrink-0 pr-7 text-left">
            <DialogTitle>Choose a conversation</DialogTitle>
            <DialogDescription>
              Open a saved conversation as an agent, or start a new one.
            </DialogDescription>
          </DialogHeader>
          <label className="flex shrink-0 items-center gap-2 rounded-md border bg-background px-3">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              aria-label="Search conversations"
              placeholder="Search conversations or folders..."
              className="h-10 min-w-0 flex-1 border-0 bg-transparent px-0 text-sm shadow-none outline-none focus:ring-0"
              value={search}
              disabled={adding}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          {failure && (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          )}
          <section
            aria-label="Conversations"
            className="min-h-0 space-y-2 overflow-y-auto p-1"
          >
            <button
              type="button"
              disabled={adding}
              onClick={() => add(null)}
              className="flex w-full items-center gap-3 rounded-lg border border-foreground/20 bg-foreground/[0.08] p-4 text-left text-foreground transition-colors hover:bg-foreground/[0.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <Plus className="size-5 shrink-0" />
              <span>
                <span className="block text-sm font-semibold">New chat</span>
                <span className="block text-xs opacity-75">
                  Open a fresh, empty chat
                </span>
              </span>
            </button>
            {!metadata && !metadataError && (
              <p role="status" className="p-4 text-sm text-muted-foreground">
                Loading conversations...
              </p>
            )}
            {metadataError && (
              <div role="alert" className="p-3 text-sm text-destructive">
                Could not refresh conversations.
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => refreshMetadata()}
                >
                  Retry
                </Button>
              </div>
            )}
            {chats?.map((chat) => (
              <button
                key={chat.id}
                type="button"
                disabled={adding}
                onClick={() => add(chat.id)}
                className="block w-full space-y-1 rounded-lg border bg-card p-4 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                <span className="block break-words text-sm font-medium">
                  {chat.title || "Untitled conversation"}
                </span>
                <span
                  className="block truncate text-xs text-muted-foreground"
                  title={chat.cwd}
                >
                  {chat.cwd}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {chat.model || "Default model"} · {chat.id.slice(-8)}
                </span>
              </button>
            ))}
            {metadata && !chats?.length && (
              <p className="p-4 text-sm text-muted-foreground">
                {query
                  ? "No conversations match your search."
                  : "No saved conversations yet."}
              </p>
            )}
          </section>
          {adding && (
            <p role="status" className="shrink-0 text-sm text-muted-foreground">
              Opening agent...
            </p>
          )}
        </DialogContent>
      </Dialog>
      <style>
        {
          "@media(max-width:1100px){.agents-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}}@media(max-width:640px){.agents-grid{grid-template-columns:minmax(0,1fr)!important}}"
        }
      </style>
    </section>
  );
}

function AgentPane({
  panel,
  reportChoice,
  expanded,
  hidden,
  toggleExpanded,
  metadata,
  calls,
  openScheduler,
  refresh,
  isDragging,
  dropSide,
  dragHandleProps,
  dropProps,
}: {
  expanded: boolean;
  hidden: boolean;
  toggleExpanded: () => void;
  isDragging: boolean;
  dropSide?: "before" | "after";
  dragHandleProps: HTMLAttributes<HTMLElement>;
  dropProps: HTMLAttributes<HTMLElement>;
  panel: AgentPanel;
  reportChoice: (id: string, choice: ModelChoice) => void;
  metadata?: AgentsMetadata;
  calls: ScheduledCall[];
  openScheduler: (taskId: string) => void;
  refresh: () => Promise<unknown>;
}) {
  const [values, setValues] = useState(panel),
    [failure, setFailure] = useState(""),
    [busy, setBusy] = useState(false),
    [generation, setGeneration] = useState(0);
  const [controlsVisible, setControlsVisible] = useState(false);
  const [selectedCall, selectCall] = useState<string>();
  const [terminalStatus, setTerminalStatus] = useState<AgentConnection>({
    status: "Connecting",
  });
  const [appStatus, setAppStatus] = useState<AgentConnection>({
    status: "Connecting",
  });
  const [appGeneration, setAppGeneration] = useState(0);
  const [activity, setActivity] = useState<AgentActivity>();
  const [defaultEditor] = useDefaultAgentEditor();
  const [editor, setEditor] = useState<AgentEditor>();
  const appVisible = !!values.chat_id && (editor ?? defaultEditor) === "chat";
  const composer = useMemo(
    () =>
      values.chat_id
        ? new ThreadComposer(values.chat_id, setFailure)
        : undefined,
    [values.chat_id],
  );
  useEffect(() => {
    composer?.load();
  }, [composer]);
  const [appOpened, setAppOpened] = useState(false);
  const connection = appVisible ? appStatus : terminalStatus;
  const status =
    values.chat_id || values.new_chat ? connection.status : "Choose chat";

  const terminal = useRef<AgentTerminalHandle>(null),
    chatInput = useRef<HTMLTextAreaElement>(null),
    saved = useRef(JSON.stringify(panelSettings(panel)));
  function openConversation() {
    setEditor("chat");
  }
  useEffect(() => {
    if (appVisible) setAppOpened(true);
  }, [appVisible]);
  const pendingFiles = useRef<File[]>([]);
  const [dropVersion, setDropVersion] = useState(0);
  const takeDroppedFiles = useCallback(
    () => pendingFiles.current.splice(0),
    [],
  );
  const fileDrop = useFileDrop({
    disabled: values.chat_id
      ? undefined
      : "Choose a conversation to attach files",
    allowDirectories: !!getInboxZeroDesktopApp()?.getDroppedFilePath,
    onFiles(files) {
      pendingFiles.current.push(...files);
      setDropVersion((version) => version + 1);
      openConversation();
      return;
    },
  });
  // Conversation metadata owns the name; panel state only owns editable settings.
  const chatTitle =
    metadata?.chats.find((chat) => chat.id === values.chat_id)?.title ||
    values.chat_title;
  const [cliChoice, setCliChoice] = useState<ModelChoice>();
  const [chatChoice, setChatChoice] = useState<ModelChoice>();
  // The two editors remain mounted. Only the one chosen for this panel
  // owns its defaults, including changes made before the next message.
  const liveChoice = appVisible
    ? chatChoice
    : cliChoice && metadata?.levels[cliChoice.model]?.includes(cliChoice.effort)
      ? cliChoice
      : undefined;
  useEffect(() => {
    if (liveChoice && values.chat_id)
      reportChoice(`${panel.id}:${values.chat_id}`, liveChoice);
  }, [panel.id, values.chat_id, liveChoice, reportChoice]);
  const currentPanel = { ...values, ...liveChoice, chat_title: chatTitle };
  const settings = panelSettings(currentPanel);
  const serialized = JSON.stringify(settings);
  useEffect(() => {
    if (serialized === saved.current) return;
    const timer = setTimeout(() => {
      const previous = saved.current;
      saved.current = serialized;
      command({
        op: "configure",
        id: panel.id,
        settings: JSON.parse(serialized),
      }).catch((error) => {
        if (saved.current === serialized) saved.current = previous;
        setFailure(error.message);
      });
    }, 100);
    return () => clearTimeout(timer);
  }, [serialized, panel.id]);
  const run = async (operation: () => Promise<unknown>) => {
    setBusy(true);
    setFailure("");
    try {
      await operation();
      await refresh();
    } catch (error) {
      setFailure((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const flush = () =>
    command<AgentPanel>({ op: "configure", id: panel.id, settings });
  const selectChat = async (value: string) =>
    run(async () => {
      if (value === "__new__") {
        await flush();
        const created = await command<AgentPanel>({ op: "new", id: panel.id });
        setValues(created);
      } else {
        const updated = await command<AgentPanel>({
          op: "configure",
          id: panel.id,
          settings: { chat_id: value },
        });
        setValues(updated);
        setGeneration((value) => value + 1);
      }
    });
  const addSchedule = () =>
    run(async () => {
      await flush();
      const created = await command<AgentTask>({
        op: "timer",
        id: panel.id,
        append: true,
      });
      selectCall(created.id);
    });
  const closeControls = () => setControlsVisible(false);
  const toggleControls = () => {
    if (controlsVisible) return closeControls();
    setControlsVisible(true);
    if (!calls.length && values.chat_id) return addSchedule();
  };
  const tasksBusy = calls.some(({ task }) =>
    ["running", "resuming"].includes(task.status),
  );
  const mutate = (change: Partial<AgentPanel>) =>
    setValues((value) => ({ ...value, ...change }));
  return (
    <div
      {...dropProps}
      hidden={hidden}
      className={hidden ? "hidden" : "relative flex min-h-0 min-w-0"}
    >
      {dropSide && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-1 z-20 w-0.5 rounded-full bg-foreground/70 ${dropSide === "before" ? "-left-[7px]" : "-right-[7px]"}`}
        />
      )}
      <article
        {...fileDrop.dropProps}
        data-rule-source="agents"
        data-rule-item={JSON.stringify({ title: chatTitle })}
        aria-label={`Agent panel ${chatTitle}`}
        className={`flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card ${isDragging ? "opacity-50" : ""}`}
      >
        <FileDropHint hint={fileDrop.hint} />
        <header
          {...dragHandleProps}
          onClick={(event) => {
            if (isAgentHeaderControl(event.target)) return;
            if (appVisible) chatInput.current?.focus({ preventScroll: true });
            else terminal.current?.focus();
          }}
          onDoubleClick={(event) => {
            if (!isAgentHeaderControl(event.target)) toggleExpanded();
          }}
          className="flex h-8 shrink-0 cursor-grab select-none items-center gap-1 border-b px-2 active:cursor-grabbing"
        >
          <AgentStatusDot
            status={status}
            detail={status === "Choose chat" ? undefined : connection.detail}
            onRetry={
              status === "Disconnected"
                ? () => {
                    if (appVisible) setAppGeneration((value) => value + 1);
                    else setGeneration((value) => value + 1);
                  }
                : undefined
            }
          />
          <span
            className="min-w-0 flex-1 truncate ps-[3px] text-xs"
            title={chatTitle}
          >
            {chatTitle}
          </span>
          {expanded && (
            <Button
              size="icon"
              variant="ghost"
              className="size-6"
              aria-label="Restore panel grid"
              title="Restore panel grid"
              onClick={toggleExpanded}
            >
              <Minimize2 className="size-3.5" />
            </Button>
          )}
          <Button
            variant={controlsVisible ? "secondary" : "ghost"}
            size="icon"
            className="size-6"
            aria-label="Timer and agent settings"
            aria-expanded={controlsVisible}
            aria-controls={`agent-controls-${panel.id}`}
            title={controlsVisible ? "Hide scheduler" : "Show scheduler"}
            disabled={busy}
            onClick={toggleControls}
          >
            <Clock3 className="size-3.5" />
          </Button>
          <Button
            variant={appVisible ? "secondary" : "ghost"}
            size="icon"
            className="size-6"
            aria-label={appVisible ? "Show CLI editor" : "Show Chat editor"}
            title={appVisible ? "Show CLI editor" : "Show Chat editor"}
            disabled={!values.chat_id}
            onClick={() => {
              if (appVisible) {
                setEditor("cli");
                requestAnimationFrame(() => terminal.current?.focus());
              } else openConversation();
            }}
          >
            {appVisible ? (
              <Terminal className="size-3.5" />
            ) : (
              <MessageSquare className="size-3.5" />
            )}
          </Button>
          {!appVisible && terminalStatus.status === "CLI exited" && (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-[10px]"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await command({ op: "restart", id: panel.id });
                  setGeneration((value) => value + 1);
                })
              }
            >
              Resume CLI
            </Button>
          )}
          <Button
            size="icon"
            variant="ghost"
            className="size-6"
            aria-label={
              controlsVisible ? "Hide scheduler" : "Close agent panel"
            }
            title={controlsVisible ? "Hide scheduler" : "Close agent panel"}
            disabled={!controlsVisible && (busy || tasksBusy)}
            onClick={
              controlsVisible
                ? closeControls
                : () => run(() => command({ op: "remove", id: panel.id }))
            }
          >
            <X className="size-3.5" />
          </Button>
        </header>
        {composer && values.chat_id && (
          <RuleDraftStrip
            domain="agents"
            target={values.chat_id}
            label="Insert"
            onUse={async (draft) => {
              await composer.load();
              composer.setDraft((current) => ({
                ...current,
                text: current.text
                  ? `${current.text}\n${draft.text}`
                  : draft.text,
              }));
              openConversation();
            }}
          />
        )}
        {failure && (
          <p
            role="alert"
            className="max-h-16 shrink-0 overflow-auto px-2 py-1 text-xs text-destructive"
          >
            {failure}
          </p>
        )}
        <div
          id={`agent-controls-${panel.id}`}
          hidden={!controlsVisible}
          data-theme="scheduler"
          className={scheduleStyles.slot}
        >
          {controlsVisible && !hidden && (
            <CompactScheduler
              panel={currentPanel}
              calls={calls}
              selected={selectedCall}
              select={selectCall}
              metadata={metadata}
              busy={busy}
              refresh={refresh}
              onAdd={addSchedule}
              onOpen={openScheduler}
              onClose={closeControls}
              onChat={selectChat}
              onDefaults={(settings) =>
                mutate({
                  cwd: settings.cwd,
                  cwd_manual: settings.cwd !== values.cwd || values.cwd_manual,
                })
              }
              onTerminalKey={
                appVisible
                  ? undefined
                  : (key) => {
                      terminal.current?.key(
                        {
                          ArrowLeft: "\x1b[1;2D",
                          ArrowRight: "\x1b[1;2C",
                        }[key]!,
                      );
                      terminal.current?.focus();
                    }
              }
            />
          )}
        </div>
        {values.chat_id || values.new_chat ? (
          <div
            hidden={appVisible}
            className={appVisible ? "" : "flex min-h-0 flex-1 flex-col"}
          >
            <AgentTerminal
              key={`${generation}:${values.chat_id || "new"}`}
              ref={terminal}
              id={panel.id}
              composer={composer}
              active={!appVisible && !hidden}
              onActivity={setActivity}
              onModel={setCliChoice}
              threadId={values.chat_id || "new"}
              onError={setFailure}
              onStatus={setTerminalStatus}
              onSession={(session) =>
                setValues((value) =>
                  value.chat_id === session.chat_id
                    ? value
                    : { ...value, ...session },
                )
              }
            />
          </div>
        ) : (
          <div className="flex min-h-20 flex-1 items-center justify-center px-4 text-center text-xs text-muted-foreground">
            Use the clock above to choose a chat and open its CLI here.
          </div>
        )}
        {(appOpened || appVisible) && composer && values.chat_id && (
          <div
            hidden={!appVisible}
            className={appVisible ? "flex min-h-0 flex-1 flex-col" : ""}
          >
            <AgentConversation
              key={values.chat_id}
              id={panel.id}
              threadId={values.chat_id}
              composer={composer}
              inputRef={chatInput}
              onModel={setChatChoice}
              nativeActivity={
                terminalStatus.status === "Connected" ? activity : undefined
              }
              active={appVisible && !hidden}
              dropVersion={dropVersion}
              takeDroppedFiles={takeDroppedFiles}
              generation={appGeneration}
              onStatus={setAppStatus}
            />
          </div>
        )}
      </article>
    </div>
  );
}

function isAgentHeaderControl(target: EventTarget) {
  return (
    target instanceof Element &&
    target.closest("button, input, select, textarea, a, [tabindex]") !== null
  );
}

const agentStatusColor = {
  Connected: "bg-green-500",
  Connecting: "bg-amber-400",
  Reconnecting: "bg-amber-400",
  Disconnected: "bg-red-500",
  "CLI exited": "bg-red-500",
  "Choose chat": "bg-muted-foreground",
};

function AgentStatusDot({
  status,
  detail,
  onRetry,
}: {
  status: keyof typeof agentStatusColor;
  detail?: string;
  onRetry?: () => void;
}) {
  const dot = (
    <span
      role="status"
      aria-label={status}
      className={`block size-2 rounded-full ${agentStatusColor[status]}`}
    />
  );
  const hitArea =
    "-mx-1 inline-flex size-4 shrink-0 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-1";
  return (
    <Tooltip disableHoverableContent>
      <TooltipTrigger asChild>
        {onRetry ? (
          <button
            className={hitArea}
            type="button"
            aria-label="Reconnect"
            onClick={onRetry}
          >
            {dot}
          </button>
        ) : (
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users can focus this status to read its tooltip.
          <span className={hitArea} tabIndex={0}>
            {dot}
          </span>
        )}
      </TooltipTrigger>
      <TooltipContent
        side="bottom"
        align="start"
        collisionPadding={8}
        className="max-w-72 whitespace-pre-line break-words"
      >
        <span className="block font-medium">{status}</span>
        {detail && <span className="block">{detail}</span>}
        {onRetry && <span className="block">Click to retry</span>}
      </TooltipContent>
    </Tooltip>
  );
}

function panelSettings(values: AgentPanel, chatTitle = values.chat_title) {
  return {
    chat_id: values.chat_id,
    chat_title: chatTitle,
    cwd: values.cwd,
    model: values.model,
    effort: values.effort,
    message: values.message,
    cwd_manual: values.cwd_manual,
  };
}
