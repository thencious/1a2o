"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ViewSwitcher } from "@/components/workspace/ViewSwitcher";
import {
  Check,
  ChevronDown,
  Clock3,
  Moon,
  SlidersHorizontal,
} from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type {
  AgentPanel,
  AgentsMetadata,
  AgentTask,
} from "@/utils/agents/types";
import type { WeeklyDelay } from "@/utils/actions/agents.validation";
import {
  remainingTime,
  panelChoice,
  stepScheduleChoice,
  scheduleModel,
  scheduleDate,
  timingLabel,
  weeklySummary,
} from "./agent-schedules";
import styles from "./agent-schedule.module.css";
import { useScheduleControls } from "./useScheduleControls";

type OptionProps = {
  task: AgentTask;
  metadata?: AgentsMetadata;
  disabled: boolean;
  onOpen: (active: boolean) => void;
  error: string;
  compact: boolean;
};

export function TimingOptions({
  task,
  metadata,
  disabled,
  compact,
  onOpen,
  error,
  onSave,
}: OptionProps & {
  onSave: (delay?: string | WeeklyDelay) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const weekly = typeof task.delay !== "string";
  function change(next: boolean) {
    setOpen(next);
    onOpen(next);
  }
  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={styles.option}
          data-weekly={weekly || undefined}
          aria-label={`Schedule time, ${timingLabel(task)}`}
          title={
            weekly
              ? `Non-urgent · ${weeklySummary(metadata)}`
              : `${timingLabel(task)} · Change delay or choose Non-urgent`
          }
          disabled={disabled}
        >
          {weekly ? <Moon /> : <Clock3 />}
          {compact && (task.due || task.status === "paused") && !weekly ? (
            <Countdown task={task} />
          ) : (
            <span>{timingLabel(task)}</span>
          )}
          <ChevronDown />
        </button>
      </PopoverTrigger>
      <OptionsPanel title="Schedule time" align="start">
        <TimingForm
          task={task}
          metadata={metadata}
          disabled={disabled}
          save={async (delay) => {
            if (await onSave(delay)) change(false);
          }}
        />
        {error && (
          <div className={styles.error} role="alert">
            {error}
          </div>
        )}
      </OptionsPanel>
    </Popover>
  );
}

function TimingForm({
  task,
  metadata,
  disabled,
  save,
}: {
  task: AgentTask;
  metadata?: AgentsMetadata;
  disabled: boolean;
  save: (delay?: string | WeeklyDelay) => Promise<void>;
}) {
  const weekly = typeof task.delay === "string" ? undefined : task.delay;
  const [flexible, setFlexible] = useState(!!weekly);
  const [hours, setHours] = useState(String(weekly?.windowHours ?? 24));
  const [minimum, setMinimum] = useState(String(weekly?.minRemaining ?? 10));
  const [delay, setDelay] = useState(
    typeof task.delay === "string" ? task.delay : "1:00",
  );
  const [error, setError] = useState("");
  const reset = metadata?.reset?.send_at;
  const submit = async () => {
    setError("");
    if (flexible) {
      if (
        !hours.trim() ||
        !Number.isInteger(Number(hours)) ||
        Number(hours) < 1 ||
        Number(hours) > 168
      )
        return setError("Enter 1 to 168 hours.");
      if (
        !minimum.trim() ||
        !Number.isInteger(Number(minimum)) ||
        Number(minimum) < 0 ||
        Number(minimum) > 99
      )
        return setError("Enter 0 to 99%.");
      await save({
        kind: "weekly",
        windowHours: Number(hours),
        minRemaining: Number(minimum),
      });
    } else {
      if (!delay.trim() || /^0+(?:[:.]0+)?$/.test(delay.trim()))
        return setError("Choose a future delay.");
      await save(delay.trim());
    }
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      noValidate
    >
      <ViewSwitcher
        className={styles.switcher}
        label="Timing"
        value={flexible}
        onChange={(next) => {
          setFlexible(next);
          setError("");
        }}
        options={[
          {
            value: false,
            label: (
              <>
                <Clock3 />
                Delay
              </>
            ),
          },
          {
            value: true,
            label: (
              <>
                <Moon />
                Non-urgent
              </>
            ),
          },
        ]}
      />
      {flexible ? (
        <>
          <NumberField
            label="Hours before weekly reset"
            value={hours}
            max={168}
            min={1}
            onChange={setHours}
          />
          <NumberField
            label="Weekly allowance above"
            value={minimum}
            max={99}
            min={0}
            onChange={setMinimum}
            unit="%"
          />
          <div className={styles.note}>{weeklySummary(metadata)}</div>
        </>
      ) : (
        <>
          <label className={styles.field}>
            <span>
              Delay <span className={styles.muted}>(h:mm)</span>
            </span>
            <input
              aria-label="Delay in hours and minutes"
              type="text"
              maxLength={30}
              value={delay}
              placeholder="1:00"
              onFocus={(event) => event.target.select()}
              onChange={(event) => setDelay(event.target.value)}
            />
          </label>
          {task.due && (
            <div className={styles.note}>
              Current timer <Countdown task={task} />
            </div>
          )}
          {reset && (
            <button
              type="button"
              className={styles.reset}
              disabled={disabled}
              onClick={() => save()}
            >
              <span>At next reset</span>
              <span>{scheduleDate(reset)}</span>
            </button>
          )}
        </>
      )}
      {error && (
        <div className={styles.error} role="alert">
          {error}
        </div>
      )}
      <div className={styles.actions}>
        <button type="submit" className={styles.primary} disabled={disabled}>
          Apply
        </button>
      </div>
    </form>
  );
}

export function Countdown({ task }: { task: AgentTask }) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    if (task.status === "paused") return;
    const timer = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(timer);
  }, [task.status]);
  return <span className={styles.countdown}>{remainingTime(task, now)}</span>;
}

function NumberField({
  label,
  value,
  max,
  min,
  unit,
  onChange,
}: {
  label: string;
  value: string;
  max: number;
  min: number;
  unit?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <span className={styles.number}>
        <input
          type="number"
          aria-label={label}
          min={min}
          max={max}
          step={1}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        {unit}
      </span>
    </label>
  );
}

export type CallSettings = Pick<AgentPanel, "model" | "effort" | "cwd">;

export function ScheduleModel({
  model,
  effort,
  title,
  interactive = false,
}: ReturnType<typeof scheduleModel> & { interactive?: boolean }) {
  return (
    <span className={styles.modelPair} title={title}>
      <span
        data-schedule-control={interactive ? "model" : undefined}
        className={styles.modelName}
      >
        {model.startsWith("gpt-") ? (
          <>
            <span className={styles.modelPrefix}>gpt-</span>
            {model.slice(4)}
          </>
        ) : (
          model
        )}
      </span>
      <span
        data-schedule-control={interactive ? "effort" : undefined}
        className={styles.thinking}
      >
        {effort}
      </span>
    </span>
  );
}

export function CallOptions({
  task,
  panel,
  metadata,
  disabled,
  compact,
  onOpen,
  error,
  onSave,
}: OptionProps & {
  panel: AgentPanel;
  onSave: (settings: CallSettings) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  function change(next: boolean) {
    setOpen(next);
    onOpen(next);
  }
  const display = scheduleModel(task, panel, metadata);
  const settings = {
    model: task.model ?? "",
    effort: task.effort ?? "Default",
    cwd: task.cwd ?? panel.cwd,
  };
  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Agent settings"
          data-schedule-control="model"
          aria-keyshortcuts="Shift+ArrowUp Shift+ArrowDown Control+Shift+ArrowUp Control+Shift+ArrowDown"
          aria-description={display.title}
          title={display.title}
          disabled={disabled}
          className={`${styles.option} ${styles.modelButton}`}
        >
          {!compact && <SlidersHorizontal />}
          <ScheduleModel interactive {...display} />
          <ChevronDown />
        </button>
      </PopoverTrigger>
      <OptionsPanel title="Agent settings" align="end">
        <CallSettingsForm
          settings={settings}
          inherited={panelChoice(task, panel)}
          metadata={metadata}
          disabled={disabled}
          onSave={async (settings) => {
            if (await onSave(settings)) change(false);
          }}
        />
        {error && (
          <div className={styles.error} role="alert">
            {error}
          </div>
        )}
      </OptionsPanel>
    </Popover>
  );
}

function CallSettingsForm({
  settings,
  inherited,
  metadata,
  disabled,
  onSave,
}: {
  settings: CallSettings;
  inherited?: AgentTask["inherited"];
  metadata?: AgentsMetadata;
  disabled: boolean;
  onSave: (settings: CallSettings) => Promise<void>;
}) {
  const [values, setValues] = useState(settings);
  const ref = useScheduleControls<HTMLFormElement>((event) => {
    if (disabled) return;
    setValues((current) => {
      const choice = stepScheduleChoice(
        event,
        { ...current, inherited },
        undefined,
        metadata,
      );
      return choice ? { ...current, ...choice } : current;
    });
  });
  const defaults = scheduleModel(
    { model: values.model, inherited },
    undefined,
    metadata,
  );
  const levels = metadata?.levels[defaults.model] ?? [
    "low",
    "medium",
    "high",
    "xhigh",
    "max",
  ];
  return (
    <form
      ref={ref}
      onSubmit={(event) => {
        event.preventDefault();
        onSave(values);
      }}
    >
      <strong className={styles.formTitle}>Agent settings</strong>
      <label className={styles.setting}>
        Model
        <select
          aria-label="Agent model"
          aria-keyshortcuts="Control+Shift+ArrowUp Control+Shift+ArrowDown"
          data-schedule-control="model"
          value={values.model}
          onChange={(event) =>
            setValues({
              ...values,
              model: event.target.value,
              effort: "Default",
            })
          }
        >
          <option value="">
            {inherited?.model
              ? `Follow panel (${inherited.model})`
              : "Follow panel"}
          </option>
          {Array.from(
            new Set([...Object.keys(metadata?.levels ?? {}), values.model]),
          )
            .filter(Boolean)
            .map((model) => (
              <option key={model}>{model}</option>
            ))}
        </select>
      </label>
      <label className={styles.setting}>
        Thinking level
        <select
          aria-label="Thinking level"
          aria-keyshortcuts="Shift+ArrowUp Shift+ArrowDown"
          data-schedule-control="effort"
          value={values.effort}
          onChange={(event) =>
            setValues({ ...values, effort: event.target.value })
          }
        >
          {Array.from(
            new Set(["Default", ...[...levels].reverse(), values.effort]),
          ).map((level) => (
            <option key={level} value={level}>
              {level !== "Default"
                ? level
                : defaults.effort === "Default"
                  ? "Follow panel"
                  : inherited?.effort === defaults.effort
                    ? `Follow panel (${defaults.effort})`
                    : `Model default (${defaults.effort})`}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.setting}>
        Working folder
        <input
          aria-label="Working folder"
          value={values.cwd}
          onChange={(event) =>
            setValues({ ...values, cwd: event.target.value })
          }
        />
      </label>
      <div className={styles.actions}>
        <button
          type="submit"
          disabled={disabled || !values.cwd.trim()}
          className={styles.primary}
        >
          <Check />
          Apply
        </button>
      </div>
    </form>
  );
}

export function OptionsPanel({
  title,
  align,
  children,
}: {
  title: string;
  align: "start" | "end";
  children: ReactNode;
}) {
  return (
    <PopoverContent
      data-theme="settings"
      data-agent-options=""
      onOpenAutoFocus={(event) => {
        // Keyboard activation leaves focus on the trigger. Pointer clicks
        // should keep the caret in the current input.
        if (!document.activeElement?.matches('button[aria-expanded="true"]'))
          event.preventDefault();
      }}
      aria-label={title}
      className={styles.popover}
      align={align}
      collisionPadding={8}
      sideOffset={6}
    >
      {children}
    </PopoverContent>
  );
}
