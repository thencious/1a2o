"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  CalendarClock,
  Check,
  Pause,
  Play,
  Trash2,
  X,
} from "lucide-react";
import type { AgentsMetadata } from "@/utils/agents/types";
import { command } from "./agent-command";
import {
  isDelivering,
  isSchedulePreview,
  stepScheduleChoice,
  scheduleStatus,
  weeklySummary,
  type ScheduledCall,
} from "./agent-schedules";
import {
  CallOptions,
  Countdown,
  TimingOptions,
  type CallSettings,
} from "./ScheduleOptions";
import { SchedulePrompt } from "./schedule-prompt";
import { useScheduleControls } from "./useScheduleControls";
import styles from "./agent-schedule.module.css";

const Drafts = createContext<Map<string, SchedulePrompt> | null>(null);

export function ScheduleDrafts({
  children,
  calls,
}: {
  children: ReactNode;
  calls: ScheduledCall[];
}) {
  const [drafts] = useState(() => new Map<string, SchedulePrompt>());
  useEffect(() => {
    const active = new Set(calls.map(({ task }) => task.id));
    for (const id of drafts.keys()) if (!active.has(id)) drafts.delete(id);
  }, [drafts, calls]);
  return <Drafts.Provider value={drafts}>{children}</Drafts.Provider>;
}

export function CloseScheduler({ onClose }: { onClose: () => void }) {
  return (
    <button
      type="button"
      className={styles.icon}
      onClick={onClose}
      title="Close scheduler"
      aria-label="Close scheduler"
    >
      <X />
    </button>
  );
}

export function useScheduledCall<T extends HTMLElement>(
  { task, panel }: ScheduledCall,
  refresh: () => Promise<unknown>,
  metadata?: AgentsMetadata,
  busy = false,
) {
  const target = { id: panel?.id ?? "", taskId: task.id };
  const drafts = useContext(Drafts);
  const [prompt] = useState(() => {
    const current = drafts?.get(task.id) ?? new SchedulePrompt(target, refresh);
    drafts?.set(task.id, current);
    return current;
  });
  const snapshot = useSyncExternalStore(
    prompt.subscribe,
    prompt.snapshot,
    prompt.snapshot,
  );
  const ref = useScheduleControls<T>((event) => {
    if (!panel || busy || isDelivering(task)) return;
    const choice = stepScheduleChoice(
      event,
      { ...task, ...prompt.snapshot().choice },
      panel,
      metadata,
    );
    if (choice) prompt.choose(choice);
  });
  return {
    prompt,
    snapshot,
    ref,
    task: snapshot.choice ? { ...task, ...snapshot.choice } : task,
  };
}

export function AgentScheduleCard({
  call,
  metadata,
  compact = false,
  refresh,
  onTerminalKey,
  onDefaults,
  tools,
  onClose,
  onBack,
}: {
  call: ScheduledCall;
  metadata?: AgentsMetadata;
  compact?: boolean;
  refresh: () => Promise<unknown>;
  onTerminalKey?: (key: string) => void;
  onDefaults?: (settings: CallSettings) => void;
  tools?: ReactNode;
  onClose?: () => void;
  onBack?: () => void;
}) {
  const { panel, title, index } = call;
  const [busy, setBusy] = useState(false);
  const { task, prompt, snapshot, ref } = useScheduledCall<HTMLElement>(
    call,
    refresh,
    metadata,
    busy,
  );
  const target = { id: panel?.id ?? "", taskId: task.id };
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const popover = useRef(false);
  const running = isDelivering(task);
  const disabled = running || busy || !panel;
  const message = snapshot.text ?? task.message ?? "";
  const active = task.status === "scheduled";
  const hasPreviewTime =
    isSchedulePreview(task) &&
    (task.due != null || typeof task.delay !== "string");
  const paused = task.status === "paused";
  const status = scheduleStatus(task, metadata);

  useEffect(
    () => () => {
      prompt.end();
    },
    [prompt],
  );
  useEffect(() => {
    if (!saved) return;
    const timeout = setTimeout(() => setSaved(false), 2000);
    return () => clearTimeout(timeout);
  }, [saved]);

  async function operate(job: () => Promise<unknown>) {
    if (disabled) return false;
    setError("");
    setBusy(true);
    try {
      await prompt.flush();
      await job();
      await refresh();
      return true;
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not update this schedule.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function schedule() {
    if (!message.trim()) {
      setError("Enter a prompt to schedule.");
      return;
    }
    const ok = await operate(async () => {
      if (
        (active || hasPreviewTime) &&
        task.due &&
        task.due <= Date.now() / 1000
      )
        throw new Error("This timer has elapsed. Choose a new delay.");
      if (paused) await command({ ...target, op: "pause" });
      else if (!active && !hasPreviewTime)
        await command({
          ...target,
          op: "timer",
          delay: task.delay || undefined,
        });
      await prompt.end();
    });
    if (ok) {
      input.current?.blur();
      setSaved(true);
    }
  }
  const options = {
    task,
    metadata,
    compact,
    disabled,
    error,
    onOpen: (open: boolean) => {
      popover.current = open;
      if (open) {
        setError("");
        prompt.begin();
      } else prompt.end();
    },
  };

  const controls = (
    <div className={styles.controls}>
      {panel && (active || paused) && (
        <button
          type="button"
          className={styles.icon}
          title={paused ? "Resume" : "Pause"}
          disabled={disabled}
          aria-label={`${paused ? "Resume" : "Pause"} scheduled call ${index}`}
          onClick={() =>
            operate(async () => {
              await command({ ...target, op: "pause" });
              await prompt.end();
            })
          }
        >
          {paused ? <Play /> : <Pause />}
        </button>
      )}
      {panel && (
        <button
          type="button"
          className={`${styles.icon} ${styles.remove}`}
          title="Cancel scheduled call"
          aria-label={`Cancel scheduled call ${index}`}
          disabled={disabled}
          onClick={() => operate(() => command({ ...target, op: "cancel" }))}
        >
          <Trash2 />
        </button>
      )}
      {onClose && <CloseScheduler onClose={onClose} />}
    </div>
  );
  const timing = (
    <TimingOptions
      {...options}
      onSave={(delay) =>
        operate(() => command({ ...target, op: "timer", delay }))
      }
    />
  );
  const settings = panel && (
    <CallOptions
      {...options}
      panel={panel}
      onSave={(values) =>
        operate(async () => {
          await command({ ...target, op: "edit_schedule", settings: values });
          onDefaults?.(values);
        })
      }
    />
  );
  const actionLabel = running
    ? "Running"
    : paused
      ? "Resume"
      : saved
        ? "Saved"
        : "Schedule";
  const action = (
    <button
      type="button"
      className={styles.primary}
      aria-label={actionLabel}
      title={actionLabel}
      disabled={disabled || !message.trim()}
      onClick={() => schedule()}
    >
      <span>{actionLabel}</span>
      {compact && (paused ? <Play /> : saved ? <Check /> : <CalendarClock />)}
    </button>
  );

  return (
    <section
      ref={ref}
      aria-label={`Scheduled call ${index}`}
      data-command-context={JSON.stringify({
        tab: "agents",
        agentId: panel?.id,
        taskId: task.id,
        title,
      })}
      className={compact ? styles.compact : styles.editor}
      onBlurCapture={(event) => {
        if (
          !popover.current &&
          !event.currentTarget.contains(event.relatedTarget as Node | null)
        )
          prompt.end();
      }}
    >
      {compact ? (
        <div className={styles.bar}>
          {tools}
          {controls}
        </div>
      ) : (
        <>
          <div className={styles.bar}>
            {onBack && (
              <button
                type="button"
                className={`${styles.icon} ${styles.back}`}
                aria-label="Back to schedules"
                onClick={onBack}
              >
                <ArrowLeft />
              </button>
            )}
            <div className={styles.heading}>
              <h2 title={title}>{title}</h2>
              <div className={styles.meta}>
                <span>{status}</span>
                {(active || hasPreviewTime) && task.due && (
                  <Countdown task={task} />
                )}
              </div>
            </div>
            {controls}
          </div>
          <div className={styles.editorOptions}>
            {timing}
            {settings}
          </div>
          {typeof task.delay !== "string" && (
            <div className={styles.conditions}>
              <span>
                Last {task.delay.windowHours}h before reset · Above{" "}
                {task.delay.minRemaining}% remaining
              </span>
              <span>{weeklySummary(metadata)}</span>
            </div>
          )}
        </>
      )}
      <div className={styles.composer}>
        <textarea
          ref={input}
          rows={compact ? 1 : 8}
          data-schedule-input={task.id}
          aria-label={`Message for call ${index}`}
          placeholder="Write a prompt…"
          maxLength={200_000}
          readOnly={disabled}
          value={message}
          onFocus={() => {
            if (!disabled) prompt.begin();
          }}
          onChange={(event) => {
            setError("");
            setSaved(false);
            prompt.update(event.target.value);
          }}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.nativeEvent.isComposing || disabled) return;
            if (
              onTerminalKey &&
              event.shiftKey &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.altKey &&
              ["ArrowLeft", "ArrowRight"].includes(event.key)
            ) {
              event.preventDefault();
              onTerminalKey(event.key);
            } else if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              schedule();
            }
          }}
        />
        <div className={styles.footer}>
          {compact ? (
            <>
              {timing}
              {settings}
            </>
          ) : (
            <span role="status" className={styles.note}>
              {!panel
                ? "Agent panel unavailable"
                : snapshot.text !== undefined
                  ? snapshot.error
                    ? "Unsaved changes"
                    : "Saving…"
                  : saved
                    ? "Saved"
                    : null}
            </span>
          )}
          {panel && action}
        </div>
      </div>
      {(error || snapshot.error || task.error) && (
        <div role="alert" className={styles.error}>
          {error || snapshot.error || task.error}
        </div>
      )}
    </section>
  );
}
