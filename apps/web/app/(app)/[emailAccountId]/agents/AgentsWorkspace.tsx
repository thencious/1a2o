"use client";

import { WorkspaceAlert } from "@/components/workspace/WorkspaceAlerts";
import { toastError } from "@/components/Toast";
import { RuleDraftStrip } from "@/components/RuleDraftStrip";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
  type CSSProperties,
} from "react";
import useSWR from "swr";
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronDown,
  Clock3,
  MessageSquare,
  Minimize2,
  Plus,
  RefreshCw,
  Terminal,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FileDropHint, useFileDrop } from "@/components/FileDropHint";
import { getInboxZeroDesktopApp } from "@/utils/desktop-app";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { AgentTitle } from "@/components/agents/AgentTitle";
import {
  command,
  readAgents,
  renameFromTerminal,
  type AgentConnection,
} from "./agent-command";
import {
  editorChoice,
  expandedPanel,
  panelKey,
  recall,
  remember,
} from "./reading-position";
import { useAgentInputFocus } from "./useAgentInputFocus";
import {
  parseSavedOrder,
  applySavedOrder,
  moveItem,
} from "@/utils/workspace/item-order";
import type { AgentActivity } from "./agent-activity";
import { ThreadComposer, type ComposerStorage } from "./thread-composer";
import {
  useDefaultAgentEditor,
  type AgentEditor,
} from "@/hooks/useWorkspaceViewDefaults";
import { ScheduleDrafts } from "./AgentScheduleCard";
import { AgentViews, AgentScheduler, CompactScheduler } from "./AgentScheduler";
import {
  scheduleEntries,
  type ScheduledCall,
  type ModelChoice,
} from "./agent-schedules";
import scheduleStyles from "./agent-schedule.module.css";
import workspaceStyles from "./agents-workspace.module.css";
import dynamic from "next/dynamic";

import type {
  AgentPanel,
  AgentTask,
  AgentsState,
  AgentsMetadata,
} from "@/utils/agents/types";
import { useAgentPictures, type AgentPictures } from "./AgentAvatar";
import {
  lastAgentPanel,
  phoneAgentList,
  type AgentPointer,
  pickerAgents,
  resolveConversations,
  withConversationName,
  type PickerAgent,
} from "./agent-identity";
import {
  AgentStatus,
  agentStatusColors,
  agentDisplayStatus,
} from "./AgentStatus";
import { PhoneAgentList } from "./PhoneAgentList";
import { AgentPicker } from "./AgentPicker";
import { AgentPreloads, type AgentPreparation } from "./agent-preload";
import {
  AgentTerminal,
  loadTerminal,
  type AgentTerminalHandle,
} from "./AgentTerminal";

const loadConversation = () =>
  import("./AgentConversation").then((module) => module.AgentConversation);
const AgentConversation = dynamic(loadConversation, { ssr: false });

const AGENT_PANEL_ORDER_KEY = "zenro:agent-panel-order:v1";
const LAST_PANEL_KEY = "1a2o:last-agent:v1";
// Retained workspaces share the same desktop host and SWR state.
const preloads = new AgentPreloads();

// Both pickers open a saved or fresh agent through the same host operations.
// Add agent can supply the empty panel it started while the picker was open.
async function openAgentPanel(chatId?: string, prepared?: AgentPanel) {
  if (!chatId) return prepared ?? command<AgentPanel>({ op: "prepare" });
  const panel = prepared ?? (await command<AgentPanel>({ op: "add" }));
  try {
    return await command<AgentPanel>({
      op: "configure",
      id: panel.id,
      settings: { chat_id: chatId },
    });
  } catch (error) {
    await command({ op: "remove", id: panel.id }).catch(() => {});
    throw error;
  }
}

export function AgentsWorkspace({
  onOpenAgents,
  phone,
}: {
  onOpenAgents?: () => void;
  phone?: {
    exit: () => void;
    options: React.ReactNode;
    generation: number;
    storage: ComposerStorage;
    resume: (thread: string) => Promise<AgentPanel>;
    online: boolean;
  };
} = {}) {
  const compact = !!onOpenAgents;
  const [initialPanel] = useState<AgentPointer | undefined>(() => {
    try {
      return (
        JSON.parse(localStorage.getItem(LAST_PANEL_KEY) ?? "null") ?? undefined
      );
    } catch {
      return;
    }
  });
  const lastPanel = useRef(initialPanel);
  const [visited, setVisited] = useState(() => new Set<string>());
  const openedGrid = useRef(!compact);
  useEffect(() => {
    if (!compact) openedGrid.current = true;
  }, [compact]);
  const rememberPanel = useCallback(({ id, chat_id }: AgentPointer) => {
    if (lastPanel.current?.id === id && lastPanel.current?.chat_id === chat_id)
      return;
    lastPanel.current = { id, chat_id };
    try {
      localStorage.setItem(LAST_PANEL_KEY, JSON.stringify(lastPanel.current));
    } catch {}
  }, []);
  const pictures = useAgentPictures();
  const [defaultEditor] = useDefaultAgentEditor();
  const {
    data: state,
    error,
    mutate,
  } = useSWR<AgentsState>(
    "/api/user/agents",
    (url: string) => preloads.read(() => readAgents<AgentsState>(url)),
    {
      refreshInterval: phone ? 0 : 2000,
      revalidateOnFocus: true,
    },
  );
  const {
    data: catalog,
    error: metadataError,
    mutate: refreshMetadata,
  } = useSWR<AgentsMetadata>(
    "/api/user/agents/metadata",
    readAgents<AgentsMetadata>,
    { refreshInterval: phone ? 0 : 15_000, revalidateOnFocus: true },
  );
  const { data, metadata } = useMemo(
    () => resolveConversations(state, catalog),
    [state, catalog],
  );
  const onRename = useCallback(
    (threadId: string, title: string) => {
      mutate((current) => withConversationName(current, threadId, title), {
        revalidate: false,
      });
    },
    [mutate],
  );
  const [panelOrder, setPanelOrder] = useState<string[]>(() => {
    try {
      return parseSavedOrder(localStorage.getItem(AGENT_PANEL_ORDER_KEY));
    } catch {
      return [];
    }
  });
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(() =>
    phone ? null : (recall("expanded", expandedPanel) ?? null),
  );
  useEffect(() => {
    if (!phone) remember("expanded", expandedId);
  }, [expandedId, phone]);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const dragFromControl = useRef(false);
  const [failure, setFailure] = useState("");
  const [adding, setAdding] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [warming, setWarming] = useState<AgentPanel>();
  const [schedulerSelected, setSchedulerSelected] = useState(false);
  const [homeScheduler, setHomeScheduler] = useState(false);
  const schedulerOpen = compact ? homeScheduler : schedulerSelected;
  const setSchedulerOpen = compact ? setHomeScheduler : setSchedulerSelected;
  const { workspace, selection, onPickerClose } = useAgentInputFocus(!!phone);
  const [selectedTask, selectTask] = useState<string>();
  const [scheduleSearch, setScheduleSearch] = useState("");
  const [creatingTask, setCreatingTask] = useState(false);
  const preparedChat = useRef<AgentPreparation | null>(null);
  const cancelPreload = useCallback(() => {
    const pending = preparedChat.current;
    preparedChat.current = null;
    if (!pending) return;
    setWarming(undefined);
    setPickerOpen(false);
    preloads
      .discard(pending, (id) => command({ op: "remove", id }))
      .catch((error) => toastError({ description: error.message }));
  }, []);
  useEffect(() => cancelPreload, [cancelPreload]);

  const openPicker = () => {
    if (pickerOpen || adding || creatingTask || preparedChat.current) return;
    setFailure("");
    setPickerOpen(true);
    refreshMetadata();
    if (schedulerOpen || phone) return;
    const pending = preloads.start(() => openAgentPanel());
    // Fetch editor code while the desktop host allocates the new panel.
    loadTerminal().catch(() => {});
    if (defaultEditor === "chat") loadConversation().catch(() => {});
    preparedChat.current = pending;
    pending.then((panel) => {
      if (preparedChat.current === pending) setWarming(panel);
    });
  };
  const closePicker = () => {
    if (adding) return;
    if (preparedChat.current) cancelPreload();
    else setPickerOpen(false);
  };
  const chooseAgent = async (agent?: PickerAgent) => {
    if (adding || creatingTask) return;
    if (schedulerOpen) {
      setPickerOpen(false);
      return createSchedule(agent);
    }
    // A live agent without a first turn has no history to reopen yet.
    if (agent?.panel && (phone || compact || !agent.saved)) {
      closePicker();
      selection.current = { id: agent.panel.id };
      if (compact) activateHomePanel(agent.panel);
      else {
        rememberPanel(agent.panel);
        setExpandedId(agent.panel.id);
      }
      return;
    }
    setAdding(true);
    const pending = preparedChat.current;
    preparedChat.current = null;
    try {
      // Adopt the running CLI directly. A later host poll only reconciles
      // the session, it never gates the first visible frame.
      const panel = await openAgentPanel(
        agent?.id,
        warming ?? (await pending) ?? undefined,
      );
      await mutate((current) => preloads.commit(pending, current, panel), {
        revalidate: false,
      });
      selection.current = { id: panel.id, mode: defaultEditor };
      if (compact) activateHomePanel(panel);
      else rememberPanel(panel);
      setExpandedId(phone ? panel.id : null);
      setPickerOpen(false);
      setFailure("");
    } catch (error) {
      if (pending) preloads.release(pending);
      setFailure((error as Error).message);
    } finally {
      setWarming(undefined);
      setAdding(false);
    }
  };
  const panels = applySavedOrder(data?.panels ?? [], panelOrder);
  const phoneRows = phone ? phoneAgentList(data?.panels ?? [], metadata) : [];
  const phoneSelection = phoneRows.find(
    (p) =>
      p.id === expandedId || (p.chat_id && `saved:${p.chat_id}` === expandedId),
  );
  const homePanel = compact
    ? lastAgentPanel(panels, lastPanel.current, metadata)
    : undefined;
  // Start only the active panel on a cold Home load, then retain sessions
  // already visited so switching between agents preserves prompts and output.
  const activateHomePanel = (panel: AgentPanel) => {
    rememberPanel(panel);
    setVisited(
      (seen) =>
        new Set([...seen, ...(homePanel ? [homePanel.id] : []), panel.id]),
    );
  };
  const visibleId = compact
    ? homePanel?.id
    : (phoneSelection?.id ?? expandedId);
  // Keep the exact same keyed pane mounted across confirmation, but out of
  // the picker, scheduler, layout and panel count until then.
  const mountedPanels = phone
    ? phoneSelection
      ? [phoneSelection]
      : []
    : compact && !openedGrid.current
      ? panels.filter(
          (panel) => panel.id === homePanel?.id || visited.has(panel.id),
        )
      : warming && !panels.some((panel) => panel.id === warming.id)
        ? [...panels, warming]
        : panels;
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
  const livePanels = panels.map((panel) => ({
    ...panel,
    ...choices[`${panel.id}:${panel.chat_id}`],
  }));
  const { calls, previews } = scheduleEntries(
    livePanels,
    data?.tasks ?? [],
    metadata,
  );
  // A fresh CLI announces its conversation ID after it mounts. Wait for this
  // specific panel, including across a missed socket event or SWR revalidation.
  const startingPanel = useRef<{
    id: string;
    ready: () => void;
    cancel: () => void;
  } | null>(null);
  useEffect(() => {
    const waiting = startingPanel.current;
    if (
      waiting &&
      data?.panels.some((panel) => panel.id === waiting.id && panel.chat_id)
    )
      waiting.ready();
  }, [data]);
  useEffect(() => () => startingPanel.current?.cancel(), []);

  async function createSchedule(agent?: PickerAgent) {
    if (creatingTask) return;
    setCreatingTask(true);
    setFailure("");
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    try {
      const target = agent?.panel ?? (await openAgentPanel(agent?.id));
      if (!agent?.panel) setExpandedId(null);
      if (!target.chat_id) {
        await new Promise<void>((ready, reject) => {
          const cancel = () => {
            cancelled = true;
            ready();
          };
          startingPanel.current = { id: target.id, ready, cancel };
          timeout = setTimeout(
            () =>
              reject(
                new Error(
                  "The new agent hasn’t connected yet. Check its panel before scheduling.",
                ),
              ),
            45_000,
          );
          mutate().catch(reject);
        });
        if (cancelled) return;
      }
      const task = await command<AgentTask>({
        op: "timer",
        id: target.id,
        append: true,
      });
      setScheduleSearch("");
      await mutate();
      selectTask(task.id);
      requestAnimationFrame(() => {
        const input = workspace.current?.querySelector<HTMLTextAreaElement>(
          `[data-schedule-input="${CSS.escape(task.id)}"]`,
        );
        if (
          input?.getClientRects().length &&
          (!document.activeElement ||
            document.activeElement === document.body ||
            document.activeElement.closest("button"))
        ) {
          input.focus({ preventScroll: true });
        }
      });
    } catch (error) {
      toastError({
        description:
          error instanceof Error
            ? error.message
            : "Could not create a schedule.",
      });
    } finally {
      clearTimeout(timeout);
      startingPanel.current = null;
      setCreatingTask(false);
    }
  }
  const finishDrag = () => {
    setDraggingId(null);
    setDropTarget(null);
  };
  const expanded = phone
    ? !!phoneSelection
    : panels.some((panel) => panel.id === visibleId);
  const phonePanel = !!phone && expanded && !schedulerOpen;
  const [panelQuery, setPanelQuery] = useState("");
  useEffect(() => {
    if (!phone) return;
    function back() {
      if (schedulerOpen && selectedTask) return selectTask(undefined);
      if (schedulerOpen) return setSchedulerOpen(false);
      const hide = workspace.current?.querySelector<HTMLButtonElement>(
        'button[aria-label="Hide scheduler"]',
      );
      if (hide) return hide.click();
      if (expanded) return setExpandedId(null);
      if (panelQuery) return setPanelQuery("");
      phone?.exit();
    }
    const choose = (event: Event) => {
      setSchedulerOpen(false);
      setExpandedId((event as CustomEvent<string>).detail);
    };
    window.addEventListener("agents:back", back);
    window.addEventListener("agents:select", choose);
    return () => {
      window.removeEventListener("agents:back", back);
      window.removeEventListener("agents:select", choose);
    };
  }, [
    phone,
    expanded,
    schedulerOpen,
    selectedTask,
    panelQuery,
    setSchedulerOpen,
    workspace,
  ]);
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
  const picker = (
    <AgentPicker
      iconOnly={compact && !!panels.length}
      pictures={pictures}
      schedule={schedulerOpen}
      open={pickerOpen}
      busy={adding || creatingTask}
      agents={
        pickerOpen
          ? pickerAgents(
              livePanels,
              metadata,
              warming?.chat_id,
              schedulerOpen ? "panels" : "recent",
            )
          : []
      }
      loading={!metadata && !metadataError}
      loadError={!!metadataError}
      error={failure}
      onRefresh={() => refreshMetadata()}
      onOpenChange={(open) => (open ? openPicker() : closePicker())}
      onCloseAutoFocus={onPickerClose}
      onSelect={chooseAgent}
    />
  );
  const workspaceError = [error?.message, data?.schedulerError]
    .filter(Boolean)
    .join("\n");
  return (
    <section
      ref={workspace}
      aria-label="Agents workspace"
      data-phone-agents={phone ? "" : undefined}
      data-slash-ignore=""
      className={`${workspaceStyles.workspace} flex min-h-0 min-w-0 flex-1 flex-col ${compact ? workspaceStyles.compact : "gap-3 p-3"}`}
    >
      {compact && !panels.length && !schedulerOpen && (data || error) && (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
          {error ? <span>Agents unavailable</span> : picker}
          <Button variant="ghost" size="sm" onClick={onOpenAgents}>
            Open Agents <ArrowUpRight className="size-4" />
          </Button>
        </div>
      )}
      <header
        data-home-header={compact && schedulerOpen ? "" : undefined}
        style={
          phonePanel || (compact && !schedulerOpen)
            ? { display: "none" }
            : undefined
        }
        className={`${workspaceStyles.header} flex min-h-10 shrink-0 flex-wrap items-center gap-2`}
      >
        {phone && (
          <Button
            size="icon"
            variant="ghost"
            aria-label="Close Agents"
            onClick={phone.exit}
          >
            <ArrowLeft className="size-4" />
          </Button>
        )}
        {!phone && !compact && <h1 className="ui-title mr-1">Agents</h1>}
        <AgentViews
          active={schedulerOpen}
          panels={phone ? phoneRows.length : panels.length}
          count={calls.length}
          onChange={(open) => {
            if (!open && previews.some(({ task }) => task.id === selectedTask))
              selectTask(undefined);
            setSchedulerOpen(open);
          }}
        />
        {workspaceError && (
          <AgentStatus
            status="Disconnected"
            detail={workspaceError}
            onRetry={() => {
              mutate();
              refreshMetadata();
            }}
          />
        )}
        <div className="flex-1" />
        {!phone && !schedulerOpen && (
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
        )}
        {(!compact || schedulerOpen) && picker}
        {phone?.options}
      </header>
      {phone && data && (
        <PhoneAgentList
          online={phone.online}
          hidden={schedulerOpen || expanded}
          rows={phoneRows}
          pictures={pictures}
          query={panelQuery}
          setQuery={setPanelQuery}
          scheduled={new Set(calls.map((c) => c.panel?.id))}
          loading={!metadata && !metadataError}
          onSelect={(panel) => {
            rememberPanel(panel);
            setExpandedId(panel.id);
          }}
        />
      )}
      {!compact && !data && !error && <p role="status">Loading agents…</p>}
      <ScheduleDrafts calls={[...calls, ...previews]}>
        {data && schedulerOpen && (
          <AgentScheduler
            calls={calls}
            previews={previews}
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
        {data && !panels.length && !schedulerOpen && !compact && !phone && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-dashed text-muted-foreground">
            <Button variant="primaryPill" onClick={openPicker}>
              <Plus className="mr-1 size-4" />
              Add agent
            </Button>
          </div>
        )}
        {!!mountedPanels.length && (
          <div
            hidden={schedulerOpen || (!phone && !panels.length)}
            className={`${workspaceStyles.grid} ${expanded ? "" : "agents-grid"} grid min-h-0 flex-1 gap-3 overflow-auto`}
            style={{
              display:
                schedulerOpen || (!phone && !panels.length)
                  ? "none"
                  : undefined,
              gridTemplateColumns: `repeat(${expanded ? 1 : Math.max(1, Math.min(4, panels.length))},minmax(0,1fr))`,
              gridAutoRows: expanded ? "minmax(0,1fr)" : "minmax(360px,1fr)",
            }}
          >
            {mountedPanels.map((panel, index) => (
              <AgentPane
                key={
                  phone
                    ? panel.chat_id || panel.id
                    : `${panel.id}:${panel.new_chat ? "new" : panel.chat_id}`
                }
                panel={panel}
                resumeSaved={
                  phone && panel.savedOnly
                    ? () => phone.resume(panel.chat_id)
                    : undefined
                }
                phoneGeneration={phone?.generation}
                storage={phone?.storage}
                pictures={pictures}
                defaultEditor={defaultEditor}
                reportChoice={reportChoice}
                onPrepared={
                  panel.id === warming?.id
                    ? (session) => {
                        setWarming((current) =>
                          current?.id === panel.id
                            ? { ...current, ...session }
                            : current,
                        );
                      }
                    : undefined
                }
                expanded={!phone && !compact && expandedId === panel.id}
                onOpenAgents={onOpenAgents}
                homePicker={
                  homePanel?.id === panel.id && !schedulerOpen ? (
                    <>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-6"
                            aria-label="Switch agent"
                            title="Switch agent"
                          >
                            <ChevronDown className="size-3.5" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          className="max-h-[60vh] max-w-72 overflow-y-auto"
                        >
                          <DropdownMenuRadioGroup
                            value={panel.id}
                            onValueChange={(id) => {
                              const next = panels.find(
                                (item) => item.id === id,
                              );
                              if (next) activateHomePanel(next);
                            }}
                          >
                            {panels.map((item) => (
                              <DropdownMenuRadioItem
                                key={item.id}
                                value={item.id}
                              >
                                <span className="truncate">
                                  {item.chat_title || "New agent"}
                                </span>
                              </DropdownMenuRadioItem>
                            ))}
                          </DropdownMenuRadioGroup>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onSelect={() => {
                              setScheduleSearch("");
                              selectTask(undefined);
                              setHomeScheduler(true);
                            }}
                          >
                            <Clock3 className="mr-2 size-4" /> Scheduler
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                      {picker}
                    </>
                  ) : undefined
                }
                rememberPanel={rememberPanel}
                hidden={
                  schedulerOpen ||
                  panel.id === warming?.id ||
                  (expanded && visibleId !== panel.id)
                }
                toggleExpanded={
                  onOpenAgents ??
                  (() =>
                    setExpandedId((current) =>
                      phone || current === panel.id ? null : panel.id,
                    ))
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
                  onPointerDownCapture: (event) => {
                    dragFromControl.current =
                      isAgentHeaderControl(event.target) ||
                      (event.pointerType === "touch" &&
                        !!(event.target as Element).closest(
                          "[data-agent-title]",
                        ));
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
                onRename={onRename}
                calls={calls.filter((call) => call.panel?.id === panel.id)}
                previews={previews.filter(
                  (call) => call.panel?.id === panel.id,
                )}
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
  resumeSaved,
  phoneGeneration,
  storage,
  onOpenAgents,
  homePicker,
  rememberPanel,
  pictures,
  defaultEditor,
  reportChoice,
  onPrepared,
  onRename,
  expanded,
  hidden,
  toggleExpanded,
  metadata,
  calls,
  previews,
  openScheduler,
  refresh,
  isDragging,
  dropSide,
  dragHandleProps,
  dropProps,
}: {
  expanded: boolean;
  onOpenAgents?: () => void;
  homePicker?: React.ReactNode;
  rememberPanel: (panel: AgentPointer) => void;
  hidden: boolean;
  toggleExpanded: () => void;
  isDragging: boolean;
  dropSide?: "before" | "after";
  dragHandleProps: HTMLAttributes<HTMLElement>;
  dropProps: HTMLAttributes<HTMLElement>;
  panel: AgentPanel;
  resumeSaved?: () => Promise<AgentPanel>;
  phoneGeneration?: number;
  storage?: ComposerStorage;
  pictures: AgentPictures;
  defaultEditor: AgentEditor;
  reportChoice: (id: string, choice: ModelChoice) => void;
  onPrepared?: (
    panel: Pick<AgentPanel, "chat_id" | "chat_title" | "new_chat">,
  ) => void;
  onRename: (threadId: string, title: string) => void;
  metadata?: AgentsMetadata;
  calls: ScheduledCall[];
  previews: ScheduledCall[];
  openScheduler: (taskId: string) => void;
  refresh: () => Promise<unknown>;
}) {
  // A panel can follow a different thread without being recreated. Keep only
  // unsaved directory edits locally, never a second copy of its identity.
  const [directory, setDirectory] =
    useState<Pick<AgentPanel, "cwd" | "cwd_manual">>();
  const values = directory ? { ...panel, ...directory } : panel;
  const avatar = useMemo(
    () => (panel.chat_id ? pictures.get(panel.chat_id) : null),
    [panel.chat_id, pictures],
  );
  const background = pictures.surface(avatar);
  const [failure, setFailure] = useState(""),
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
  const [chatWorking, setChatWorking] = useState(false);
  const readingKey = panelKey(panel.id, values.chat_id);
  const [editor, setEditor] = useState<AgentEditor | undefined>(() =>
    recall(`editor:${readingKey}`, editorChoice),
  );
  useEffect(() => {
    if (editor) remember(`editor:${readingKey}`, editor);
  }, [editor, readingKey]);
  const phone = phoneGeneration !== undefined;
  const appVisible =
    !!values.chat_id && (phone || (editor ?? defaultEditor) === "chat");
  const composer = useMemo(
    () =>
      values.chat_id
        ? new ThreadComposer(values.chat_id, setFailure, storage)
        : undefined,
    [values.chat_id, storage],
  );
  useEffect(() => {
    composer?.load();
  }, [composer]);
  const [appOpened, setAppOpened] = useState(false);
  const [reveal, setReveal] = useState<{ threadId: string; path: string }>();
  const finishReveal = useCallback((error?: string) => {
    setReveal(undefined);
    if (error) setFailure(error);
  }, []);
  useEffect(() => {
    if (reveal && appStatus.status === "Disconnected")
      finishReveal(
        appStatus.detail || "Reconnect the chat editor to show this file.",
      );
  }, [reveal, appStatus, finishReveal]);
  const connection = appVisible ? appStatus : terminalStatus;
  // Both views observe the same conversation. Ignore stale activity from a
  // disconnected view, and always show the selected view's connection errors.
  const working =
    (terminalStatus.status === "Connected" && !!activity) ||
    (appStatus.status === "Connected" && chatWorking);
  const status =
    !values.chat_id && !values.new_chat
      ? "Choose chat"
      : !values.chat_id && connection.status === "Connected"
        ? "Connecting"
        : connection.status;
  const displayStatus = agentDisplayStatus(status, working, panel.savedOnly);

  const terminal = useRef<AgentTerminalHandle>(null),
    chatInput = useRef<HTMLTextAreaElement>(null),
    saved = useRef(JSON.stringify(panelSettings(panel)));
  const renameRef = useRef<((name: string) => Promise<void>) | null>(null);
  const [renaming, setRenaming] = useState<{ thread: string; title: string }>();
  function focusPrompt() {
    if (appVisible) chatInput.current?.focus({ preventScroll: true });
    else terminal.current?.focus();
  }
  async function rename(title: string) {
    const thread = values.chat_id;
    setRenaming({ thread, title });
    try {
      if (appStatus.status === "Connected" && renameRef.current)
        await renameRef.current(title);
      else await renameFromTerminal(panel.id, thread, title);
      onRename(thread, title);
    } catch (error) {
      toastError({ description: (error as Error).message });
    } finally {
      setRenaming(undefined);
    }
  }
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
  const pendingTitle =
    renaming?.thread === values.chat_id ? renaming.title : undefined;
  const chatTitle = pendingTitle ?? values.chat_title;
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
  const currentPanel = { ...values, ...liveChoice };
  const settings = panelSettings(currentPanel);
  const serialized = JSON.stringify(settings);
  const preparing = !!onPrepared;
  useEffect(() => {
    if (panel.savedOnly || preparing || serialized === saved.current) return;
    const timer = setTimeout(() => {
      const previous = saved.current;
      saved.current = serialized;
      command({
        op: "configure",
        id: panel.id,
        threadId: panel.chat_id || undefined,
        settings: JSON.parse(serialized),
      }).catch((error) => {
        if (saved.current === serialized) saved.current = previous;
        setFailure(error.message);
      });
    }, 100);
    return () => clearTimeout(timer);
  }, [serialized, panel.id, panel.chat_id, panel.savedOnly, preparing]);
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
    command<AgentPanel>({
      op: "configure",
      id: panel.id,
      threadId: panel.chat_id || undefined,
      settings,
    });
  const selectChat = async (value: string) =>
    run(async () => {
      if (value === "__new__") {
        await flush();
        await command({ op: "new", id: panel.id });
      } else {
        await command({
          op: "configure",
          id: panel.id,
          settings: { chat_id: value },
        });
        setDirectory(undefined);
      }
    });
  const addSchedule = () =>
    run(async () => {
      const target = resumeSaved ? await resumeSaved() : await flush();
      const created = await command<AgentTask>({
        op: "timer",
        id: target.id,
        append: true,
      });
      selectCall(created.id);
    });
  const closeControls = () => setControlsVisible(false);
  const toggleControls = () => {
    if (controlsVisible) return closeControls();
    setControlsVisible(true);
    if (!calls.length && values.chat_id) return addSchedule();
    if (!calls.some(({ task }) => task.id === selectedCall))
      selectCall(calls[0]?.task.id);
  };
  const tasksBusy = calls.some(({ task }) =>
    ["running", "resuming"].includes(task.status),
  );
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
        data-agent-panel={panel.id}
        style={
          {
            "--agent-background": background,
            "--agent-status-color": agentStatusColors[displayStatus],
          } as CSSProperties
        }
        // Restoring a retained tab can focus an older input automatically.
        // Only deliberate interaction should change the panel shown on Home.
        onPointerDownCapture={() => rememberPanel(panel)}
        onInputCapture={() => rememberPanel(panel)}
        onKeyDownCapture={() => rememberPanel(panel)}
        data-rule-source="agents"
        data-rule-item={JSON.stringify({ title: chatTitle })}
        aria-label={`Agent panel ${chatTitle}`}
        className={`flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card ${isDragging ? "opacity-50" : ""}`}
      >
        <FileDropHint hint={fileDrop.hint} />
        <header
          {...(phone ? {} : dragHandleProps)}
          onClick={(event) => {
            if (phone || isAgentHeaderControl(event.target)) return;
            focusPrompt();
          }}
          onDoubleClick={(event) => {
            if (!phone && !isAgentHeaderControl(event.target)) toggleExpanded();
          }}
          className="flex h-8 shrink-0 cursor-grab select-none items-center gap-1 border-b px-2 active:cursor-grabbing"
        >
          {phone && (
            <Button
              size="icon"
              variant="ghost"
              aria-label="All agents"
              onClick={toggleExpanded}
            >
              <ArrowLeft className="size-4" />
            </Button>
          )}
          <AgentStatus
            avatar={avatar}
            key={panel.chat_id}
            onChangePicture={
              avatar ? () => pictures.change(panel.chat_id) : undefined
            }
            onResetPicture={
              pictures.customized(panel.chat_id)
                ? () => pictures.reset(panel.chat_id)
                : undefined
            }
            status={displayStatus}
            detail={[
              status === "Choose chat" ? undefined : connection.detail,
              failure,
            ]
              .filter(Boolean)
              .join("\n")}
            onRetry={
              status === "Disconnected"
                ? () => {
                    if (appVisible) setAppGeneration((value) => value + 1);
                    else setGeneration((value) => value + 1);
                  }
                : undefined
            }
          />
          <div className="flex h-full min-w-0 flex-1 items-center ps-0.5 text-[13px] leading-5 text-foreground dark:text-white">
            <AgentTitle
              key={values.chat_id}
              title={chatTitle}
              onRename={values.chat_id && !pendingTitle ? rename : undefined}
              onFinish={phone ? undefined : focusPrompt}
              decorate={
                phone
                  ? undefined
                  : (label) => (
                      <Tooltip disableHoverableContent>
                        <TooltipTrigger asChild>{label}</TooltipTrigger>
                        <TooltipContent
                          side="bottom"
                          align="start"
                          collisionPadding={8}
                          className="max-w-80 break-words"
                        >
                          <span className="block font-medium">{chatTitle}</span>
                          {onOpenAgents
                            ? "Double-click to open Agents"
                            : expanded
                              ? "Double-click to restore panels"
                              : dragHandleProps.draggable
                                ? "Double-click to expand · Drag to reorder"
                                : "Double-click to expand"}
                          {values.chat_id && " · Slow double-click to rename"}
                        </TooltipContent>
                      </Tooltip>
                    )
              }
            />
          </div>
          {homePicker}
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
          {!phone && (
            <Button
              variant={appVisible ? "secondary" : "ghost"}
              size="icon"
              className="size-6"
              data-editor-switch=""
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
          )}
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
          {onOpenAgents && !controlsVisible ? (
            <Button
              size="icon"
              variant="ghost"
              className="size-6"
              aria-label="Open Agents"
              title="Open Agents"
              onClick={onOpenAgents}
            >
              <ArrowUpRight className="size-4" />
            </Button>
          ) : (
            <Button
              size="icon"
              variant="ghost"
              className="size-6"
              aria-label={
                controlsVisible
                  ? "Hide scheduler"
                  : panel.savedOnly
                    ? "Back to agents"
                    : "Close agent panel"
              }
              title={
                controlsVisible
                  ? "Hide scheduler"
                  : panel.savedOnly
                    ? "Back to agents"
                    : "Close agent panel"
              }
              disabled={!controlsVisible && (busy || tasksBusy)}
              onClick={
                controlsVisible
                  ? closeControls
                  : panel.savedOnly
                    ? toggleExpanded
                    : () => {
                        if (
                          phone &&
                          !window.confirm(
                            calls.length
                              ? "Close this agent on the PC and cancel its scheduled calls? Saved conversation history will remain."
                              : "Close this agent on the PC? Saved conversation history will remain.",
                          )
                        )
                          return;
                        run(async () => {
                          await command({ op: "remove", id: panel.id });
                          if (phone) toggleExpanded();
                        });
                      }
              }
            >
              <X className="size-3.5" />
            </Button>
          )}
        </header>
        {composer && values.chat_id && !panel.savedOnly && (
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
          <WorkspaceAlert
            id={`agent:${panel.id}:${failure}`}
            title={`Agent · ${chatTitle}`}
            description={failure}
          />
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
              previews={previews}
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
                setDirectory({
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
        {phone ? (
          !values.chat_id && (
            <p className="m-auto text-muted-foreground">
              Waiting for the PC to start this agent…
            </p>
          )
        ) : values.chat_id || values.new_chat ? (
          <div
            hidden={appVisible}
            data-agent-editor="cli"
            className={appVisible ? "" : "flex min-h-0 flex-1 flex-col"}
          >
            <AgentTerminal
              key={generation}
              readingKey={readingKey}
              ref={terminal}
              background={background}
              light={pictures.light}
              id={panel.id}
              composer={composer}
              active={!appVisible && !hidden}
              onRevealFile={(path) => {
                if (!values.chat_id) return;
                setAppOpened(true);
                setReveal({ threadId: values.chat_id, path });
              }}
              onActivity={setActivity}
              onModel={setCliChoice}
              onError={setFailure}
              onStatus={setTerminalStatus}
              onSession={(session) => {
                if (!session.chat_id || session.chat_id === values.chat_id)
                  return;
                if (onPrepared) return onPrepared(session);
                refresh().catch((error) =>
                  setFailure((error as Error).message),
                );
              }}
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
            data-agent-editor="chat"
            className={appVisible ? "flex min-h-0 flex-1 flex-col" : ""}
          >
            <AgentConversation
              key={values.chat_id}
              id={panel.id}
              threadId={values.chat_id}
              composer={composer}
              inputRef={chatInput}
              reveal={reveal?.threadId === values.chat_id ? reveal : undefined}
              finishReveal={finishReveal}
              onModel={setChatChoice}
              onRename={onRename}
              renameRef={renameRef}
              nativeActivity={
                terminalStatus.status === "Connected" ? activity : undefined
              }
              active={appVisible && !hidden}
              dropVersion={dropVersion}
              takeDroppedFiles={takeDroppedFiles}
              generation={appGeneration + (phoneGeneration ?? 0)}
              onStatus={setAppStatus}
              onWorking={setChatWorking}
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
    !target.closest("[data-agent-title]") &&
    target.closest(
      "button, input, select, textarea, a, [tabindex], [data-agent-options]",
    ) !== null
  );
}

function panelSettings(values: AgentPanel) {
  // Only an explicit conversation selection may change the host's thread.
  return {
    chat_title: values.chat_title,
    cwd: values.cwd,
    model: values.model,
    effort: values.effort,
    message: values.message,
    cwd_manual: values.cwd_manual,
  };
}
