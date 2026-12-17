"use client";
import { TZDate } from "@date-fns/tz";
import { useId, useState } from "react";
import { CalendarDays, ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { getActionErrorMessage } from "@/utils/error";
import { scheduleLaterMessageAction } from "@/utils/actions/message-command";
import {
  compactLocalTime,
  getLaterSelection,
  pickerValues,
  type ScheduledMessagePreview,
} from "@/utils/messages/later-time";

export function MessageLaterDialog({
  chatId,
  recipient,
  initialText,
  defaultMinutes = 60,
  command = "/later",
  ruleRunId,
  scheduleId,
  onMessageChange,
  onCancel,
  onScheduled,
}: {
  chatId: string;
  recipient: string;
  initialText: string;
  defaultMinutes?: number;
  command?: string;
  ruleRunId?: string;
  scheduleId?: string;
  onMessageChange?: (message: string) => void;
  onCancel: (message: string) => void;
  onScheduled: (message: ScheduledMessagePreview) => void;
}) {
  const [id] = useState(() => scheduleId ?? crypto.randomUUID());
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [message, setMessage] = useState(initialText);
  const [initial] = useState(() =>
    pickerValues(new TZDate(Date.now() + defaultMinutes * 60_000, timezone)),
  );
  const [day, setDay] = useState(initial.day);
  const [hour, setHour] = useState(initial.clock.slice(0, 2));
  const [minute, setMinute] = useState(initial.clock.slice(2));
  const [year, setYear] = useState<number | null>(initial.year);
  const [mode, setMode] = useState<"delay" | "date">("delay");
  const [hours, setHours] = useState(String(Math.floor(defaultMinutes / 60))),
    [minutes, setMinutes] = useState(String(defaultMinutes % 60));
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const clock =
    /^\d{1,2}$/.test(hour) && /^\d{1,2}$/.test(minute)
      ? hour.padStart(2, "0") + minute.padStart(2, "0")
      : "";
  const selection = { mode, day, clock, year, hours, minutes };
  const now = new TZDate(Date.now(), timezone);
  let preview: Date | undefined;
  let hint = "";
  try {
    preview = getLaterSelection(selection, timezone, now).at;
  } catch (e) {
    hint = (e as Error).message;
  }
  const absolute = compactLocalTime(day, "0000", year, now);
  function setClock(value: string) {
    setHour(value.slice(0, 2));
    setMinute(value.slice(2));
  }
  function changeClockPart(value: string, setPart: (text: string) => void) {
    if (value.length === 4) setClock(value);
    else setPart(value);
  }
  function pickDay(offset: number) {
    const target = new TZDate(Date.now(), timezone);
    target.setDate(target.getDate() + offset);
    const preset = pickerValues(target);
    setDay(preset.day);
    setYear(preset.year);
    setMode("date");
    if (
      !/^([01]\d|2[0-3])[0-5]\d$/.test(clock) ||
      (!offset && clock <= pickerValues(now).clock)
    ) {
      const later = new TZDate(
        Math.min(
          now.getTime() + 3_600_000,
          new TZDate(
            now.getFullYear(),
            now.getMonth(),
            now.getDate(),
            23,
            59,
            timezone,
          ).getTime(),
        ),
        timezone,
      );
      setClock(offset ? initial.clock : pickerValues(later).clock);
    }
  }
  async function schedule() {
    if (busy || !message.trim()) return;
    setError("");
    setBusy(true);
    try {
      const payload = {
        chatId,
        text: message,
        timezone,
      };
      const result = await scheduleLaterMessageAction({
        ...payload,
        command,
        ruleRunId,
        id,
        when: getLaterSelection(selection, timezone, now).when,
      });
      if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
      if (result.data.status !== "PENDING" && result.data.status !== "SENDING")
        throw new Error(
          "This scheduling request is no longer pending. Check scheduled messages before retrying.",
        );
      onScheduled(result.data);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not schedule this message.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onCancel(message);
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Schedule message</DialogTitle>
          <DialogDescription>{recipient}</DialogDescription>
        </DialogHeader>
        <form
          className="min-w-0 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            schedule();
          }}
        >
          <label className="block space-y-1 text-sm">
            <span>Message</span>
            <textarea
              autoFocus
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                onMessageChange?.(e.target.value);
              }}
              maxLength={12_000}
              rows={3}
              className="block w-full resize-y rounded-md border bg-background px-3 py-2 text-sm"
            />
          </label>
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label="Schedule timing"
          >
            <Button
              type="button"
              size="sm"
              variant={mode === "delay" ? "secondary" : "outline"}
              aria-pressed={mode === "delay"}
              onClick={() => setMode("delay")}
            >
              In hours / minutes
            </Button>
            <Button
              type="button"
              size="sm"
              variant={mode === "date" ? "secondary" : "outline"}
              aria-pressed={mode === "date"}
              onClick={() => setMode("date")}
            >
              Date &amp; time
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => pickDay(0)}
            >
              Today
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => pickDay(1)}
            >
              Tomorrow
            </Button>
          </div>
          {mode === "delay" ? (
            <div className="grid grid-cols-2 gap-3">
              <StepField
                label="Hours"
                value={hours}
                onChange={setHours}
                step={1}
                dropdownMax={24}
              />
              <StepField
                label="Minutes"
                value={minutes}
                onChange={setMinutes}
                step={5}
                dropdownMax={59}
              />
            </div>
          ) : (
            <div className="space-y-3">
              <DateField
                digits={day}
                nativeValue={absolute.slice(0, 10)}
                changeDigits={(value) => {
                  setYear(null);
                  if (value.length === 8) {
                    setDay(value.slice(0, 4));
                    setClock(value.slice(4));
                  } else setDay(value);
                }}
                changeNative={(v) => {
                  const [y, m, d] = v.split("-");
                  setDay(v ? m + d : "");
                  setYear(v ? Number(y) : null);
                }}
              />
              <div className="grid grid-cols-2 gap-3">
                <StepField
                  label="Hour"
                  value={hour}
                  onChange={(value) => changeClockPart(value, setHour)}
                  step={1}
                  dropdownMax={23}
                  clock
                />
                <StepField
                  label="Minute"
                  value={minute}
                  onChange={(value) => changeClockPart(value, setMinute)}
                  step={5}
                  dropdownMax={59}
                  clock
                />
              </div>
            </div>
          )}
          {mode === "date" && (
            <p className="text-xs text-muted-foreground">
              Type HHMM in either time field, or MMDDHHMM in the date field.
            </p>
          )}
          <p aria-live="polite" className="text-xs text-muted-foreground">
            {preview
              ? new Intl.DateTimeFormat(undefined, {
                  weekday: "short",
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                  timeZoneName: "short",
                  timeZone: timezone,
                }).format(preview)
              : hint}
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => onCancel(message)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={busy || !preview || !message.trim()}
            >
              {busy ? "Saving…" : "Schedule"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
export function DateField({
  digits,
  nativeValue,
  changeDigits,
  changeNative,
}: {
  digits: string;
  nativeValue: string;
  changeDigits: (v: string) => void;
  changeNative: (v: string) => void;
}) {
  const id = useId();
  return (
    <div className="min-w-0 space-y-1 text-sm">
      <label htmlFor={id}>Date (MMDD)</label>
      <div className="flex h-10 items-center overflow-hidden rounded-md border bg-background focus-within:ring-1 focus-within:ring-ring">
        <input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          value={digits}
          maxLength={8}
          onFocus={(e) => e.target.select()}
          onChange={(e) => changeDigits(e.target.value.replace(/\D/g, ""))}
          className="min-w-0 flex-1 bg-transparent px-3 tabular-nums outline-none"
        />
        <span className="relative grid h-full w-10 shrink-0 place-items-center border-l text-muted-foreground">
          <CalendarDays aria-hidden className="size-4" />
          <input
            type="date"
            aria-label="Pick a date"
            value={nativeValue}
            onChange={(e) => changeNative(e.target.value)}
            onClick={(e) => {
              try {
                e.currentTarget.showPicker?.();
              } catch {
                /* Native control handles unsupported pickers. */
              }
            }}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          />
        </span>
      </div>
    </div>
  );
}

export function StepField({
  label,
  value,
  onChange,
  step,
  dropdownMax,
  clock,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  step: number;
  dropdownMax: number;
  clock?: boolean;
}) {
  const id = useId();
  const format = (number: number) =>
    String(number).padStart(clock ? 2 : 1, "0");
  const options = Array.from(
    { length: Math.floor(dropdownMax / step) + 1 },
    (_, index) => format(index * step),
  );
  const selectValue = format(Number(value));
  if (!options.includes(selectValue) && Number(value) <= dropdownMax) {
    options.push(selectValue);
    options.sort((a, b) => Number(a) - Number(b));
  }
  const adjust = (direction: number) => {
    const next = Number(value) + direction * step;
    onChange(
      format(
        clock
          ? ((next % (dropdownMax + 1)) + dropdownMax + 1) % (dropdownMax + 1)
          : Math.max(0, next),
      ),
    );
  };
  return (
    <div className="min-w-0 space-y-1 text-sm">
      <label htmlFor={id}>{label}</label>
      <div className="flex h-10 items-center rounded-md border bg-background focus-within:ring-1 focus-within:ring-ring">
        <input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          value={value}
          maxLength={clock ? 4 : 8}
          onChange={(event) => onChange(event.target.value.replace(/\D/g, ""))}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={() => {
            if (clock && /^\d$/.test(value)) onChange(value.padStart(2, "0"));
          }}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            adjust(event.key === "ArrowUp" ? 1 : -1);
          }}
          className="min-w-0 flex-1 bg-transparent px-3 tabular-nums outline-none"
        />
        <div className="flex h-full shrink-0 flex-col border-l">
          <button
            type="button"
            aria-label={`Increase ${label.toLowerCase()}`}
            className="grid w-7 flex-1 place-items-center hover:bg-muted"
            onClick={() => adjust(1)}
          >
            <ChevronUp aria-hidden className="size-3" />
          </button>
          <button
            type="button"
            aria-label={`Decrease ${label.toLowerCase()}`}
            className="grid w-7 flex-1 place-items-center border-t hover:bg-muted"
            onClick={() => adjust(-1)}
          >
            <ChevronDown aria-hidden className="size-3" />
          </button>
        </div>
        <div className="relative grid h-full w-9 shrink-0 place-items-center border-l text-muted-foreground hover:bg-muted">
          <ChevronDown aria-hidden className="size-4" />
          <select
            aria-label={`Choose ${label.toLowerCase()}`}
            value={options.includes(selectValue) ? selectValue : ""}
            onChange={(event) => onChange(event.target.value)}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          >
            <option value="" disabled>
              Choose {label.toLowerCase()}
            </option>
            {options.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}
