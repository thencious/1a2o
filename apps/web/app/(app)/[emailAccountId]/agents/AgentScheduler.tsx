"use client";

import { useEffect, useState } from "react";
import {
  CalendarClock,
  Check,
  ChevronDown,
  Clock3,
  Maximize2,
  Moon,
  Plus,
  Search,
} from "lucide-react";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { ViewSwitcher } from "@/components/workspace/ViewSwitcher";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import type { AgentPanel, AgentsMetadata } from "@/utils/agents/types";
import {
  AgentScheduleCard,
  CloseScheduler,
  useScheduledCall,
} from "./AgentScheduleCard";
import {
  byScheduleTime,
  scheduleModel,
  scheduleStatus,
  timingLabel,
  type ScheduledCall,
} from "./agent-schedules";
import {
  OptionsPanel,
  ScheduleModel,
  type CallSettings,
} from "./ScheduleOptions";
import styles from "./agent-schedule.module.css";

type SchedulerProps = {
  calls: ScheduledCall[];
  previews: ScheduledCall[];
  metadata?: AgentsMetadata;
  selected?: string;
  select: (id: string) => void;
  refresh: () => Promise<unknown>;
};

export function AgentViews({
  active,
  panels,
  count,
  onChange,
}: {
  active: boolean;
  panels: number;
  count: number;
  onChange: (active: boolean) => void;
}) {
  return (
    <ViewSwitcher
      label="Agents view"
      value={active}
      onChange={onChange}
      options={[
        {
          value: false,
          label: (
            <>
              Panels <span className={styles.count}>{panels}</span>
            </>
          ),
        },
        {
          value: true,
          label: (
            <>
              Scheduler <span className={styles.count}>{count}</span>
            </>
          ),
        },
      ]}
    />
  );
}

export function AgentScheduler({
  calls,
  previews,
  metadata,
  refresh,
  selected,
  select,
  query,
  onSearch,
  onBack,
}: SchedulerProps & {
  query: string;
  onSearch: (value: string) => void;
  onBack: () => void;
}) {
  const preview = previews.find((call) => call.task.id === selected);
  const detail = !!preview || calls.some((call) => call.task.id === selected);
  const normalized = query.trim().toLowerCase();
  const results = calls
    .filter(({ title, task, panel }) => {
      if (!normalized || task.id === selected) return true;
      const display = scheduleModel(task, panel, metadata);
      return [
        title,
        task.message,
        display.model,
        display.effort,
        timingLabel(task),
        scheduleStatus(task, metadata),
      ].some((value) => value?.toLowerCase().includes(normalized));
    })
    .sort(
      (a, b) =>
        byScheduleTime(a.task, metadata) - byScheduleTime(b.task, metadata),
    );
  const current =
    preview ?? results.find((row) => row.task.id === selected) ?? results[0];
  const currentId = current?.task.id;

  return (
    <div
      data-theme="scheduler"
      className={styles.workspace}
      data-detail={detail && !!current}
    >
      <ResizablePanelGroup
        autoSaveId="agent-scheduler-split"
        direction="horizontal"
        className="min-h-0 flex-1"
      >
        <ResizablePanel
          minSize={25}
          defaultSize={37}
          maxSize={65}
          className={styles.list}
        >
          <label className={`ui-search ${styles.search}`}>
            <Search />
            <input
              type="search"
              aria-label="Search scheduled tasks"
              placeholder="Search scheduled tasks"
              value={query}
              onChange={(event) => onSearch(event.target.value)}
            />
          </label>
          <div
            className={styles.rows}
            role="group"
            aria-label="Scheduled tasks"
          >
            {results.map((call) => (
              <ScheduleRow
                key={call.task.id}
                call={call}
                selected={call.task.id === currentId}
                refresh={refresh}
                metadata={metadata}
                select={select}
              />
            ))}
            {!results.length && (
              <div className={styles.empty}>
                <CalendarClock />
                <span>
                  {calls.length ? "No matching tasks" : "No scheduled tasks"}
                </span>
              </div>
            )}
          </div>
        </ResizablePanel>
        <ResizableHandle className={styles.divider} />
        <ResizablePanel
          minSize={35}
          className={styles.detail}
          onFocusCapture={() => {
            if (currentId && currentId !== selected) select(currentId);
          }}
        >
          {current ? (
            <AgentScheduleCard
              key={current.task.id}
              call={current}
              metadata={metadata}
              refresh={refresh}
              onBack={onBack}
            />
          ) : (
            <div className={styles.empty}>
              <CalendarClock />
              <span>
                {calls.length
                  ? "Select a scheduled task"
                  : "Choose New task to schedule a prompt."}
              </span>
            </div>
          )}
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}

function ScheduleRow({
  call,
  selected,
  refresh,
  metadata,
  select,
}: {
  call: ScheduledCall;
  selected: boolean;
} & Pick<SchedulerProps, "refresh" | "metadata" | "select">) {
  const { title, panel } = call;
  const { ref, task } = useScheduledCall<HTMLButtonElement>(
    call,
    refresh,
    metadata,
  );
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: "nearest" });
  }, [selected, ref]);
  const weekly = typeof task.delay !== "string";
  return (
    <button
      type="button"
      ref={ref}
      aria-current={selected}
      className={styles.row}
      onClick={() => select(task.id)}
    >
      <span className={styles.rowHead}>
        <strong title={title}>{title}</strong>
        <span className={styles.rowTime}>
          {weekly ? <Moon /> : <Clock3 />}
          {timingLabel(task)}
        </span>
      </span>
      <span className={styles.preview}>
        {task.message?.trim() || "Write a prompt…"}
      </span>
      <span className={styles.meta}>
        <span>{scheduleStatus(task, metadata)}</span>
        <ScheduleModel {...scheduleModel(task, panel, metadata)} />
      </span>
    </button>
  );
}

export function CompactScheduler({
  panel,
  calls,
  previews,
  metadata,
  selected,
  select,
  refresh,
  busy,
  onAdd,
  onOpen,
  onClose,
  onTerminalKey,
  onChat,
  onDefaults,
}: SchedulerProps & {
  panel: AgentPanel;
  busy: boolean;
  onAdd: () => void;
  onOpen: (taskId: string) => void;
  onClose: () => void;
  onTerminalKey?: (key: string) => void;
  onChat: (chatId: string) => void;
  onDefaults: (settings: CallSettings) => void;
}) {
  const [open, setOpen] = useState(false);
  const preview = previews.find((row) => row.task.id === selected);
  const current =
    preview ?? calls.find((row) => row.task.id === selected) ?? calls[0];
  if (!current)
    return (
      <div className={styles.blank}>
        <select
          aria-label="Agent"
          value={panel.chat_id}
          disabled={busy}
          onChange={(event) => onChat(event.target.value)}
        >
          <option value="">Choose an agent…</option>
          {panel.chat_id &&
            !metadata?.chats.some((chat) => chat.id === panel.chat_id) && (
              <option value={panel.chat_id}>{panel.chat_title}</option>
            )}
          {metadata?.chats.map((chat) => (
            <option key={chat.id} value={chat.id}>
              {chat.title || "Untitled agent"}
            </option>
          ))}
          {!panel.chat_id && <option value="__new__">+ New agent</option>}
        </select>
        <button
          type="button"
          className={styles.icon}
          disabled={busy || !panel.chat_id}
          onClick={onAdd}
          aria-label="Add scheduled call"
          title="Add scheduled call"
        >
          <Plus />
        </button>
        <CloseScheduler onClose={onClose} />
      </div>
    );
  const { task, index } = current;
  const sameThread = !task.chat_id || task.chat_id === panel.chat_id;
  const label = scheduleStatus(task, metadata);
  return (
    <AgentScheduleCard
      key={task.id}
      call={sameThread ? { ...current, panel } : current}
      compact
      metadata={metadata}
      refresh={refresh}
      onTerminalKey={sameThread ? onTerminalKey : undefined}
      onClose={onClose}
      onDefaults={sameThread ? onDefaults : undefined}
      tools={
        <>
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Choose scheduled call"
                disabled={!calls.length}
                className={`${styles.option} ${styles.picker}`}
                title={label}
              >
                <span>
                  {!preview && calls.length > 1
                    ? `${index} / ${calls.length}`
                    : label}
                </span>
                {calls.length > 0 && <ChevronDown />}
              </button>
            </PopoverTrigger>
            <OptionsPanel align="start" title="Scheduled calls">
              <div className={styles.formTitle}>{current.title}</div>
              <div className={styles.menuList}>
                {calls.map((item) => (
                  <button
                    type="button"
                    key={item.task.id}
                    className={styles.menuItem}
                    aria-current={item.task.id === task.id}
                    onClick={() => {
                      setOpen(false);
                      select(item.task.id);
                    }}
                  >
                    <span>
                      <strong>
                        {timingLabel(item.task)} ·{" "}
                        {scheduleStatus(item.task, metadata)}
                      </strong>
                      <span>
                        {item.task.message?.trim() || "Write a prompt…"}
                      </span>
                    </span>
                    {item.task.id === task.id && <Check />}
                  </button>
                ))}
              </div>
            </OptionsPanel>
          </Popover>
          <button
            type="button"
            className={styles.icon}
            disabled={busy || !panel.chat_id || !!preview}
            onClick={onAdd}
            aria-label="Add scheduled call (+1 hour)"
            title="Add scheduled call (+1 hour)"
          >
            <Plus />
          </button>
          <button
            type="button"
            className={styles.icon}
            title="Open in scheduler"
            aria-label="Open in scheduler"
            onClick={() => onOpen(task.id)}
          >
            <Maximize2 />
          </button>
        </>
      }
    />
  );
}
