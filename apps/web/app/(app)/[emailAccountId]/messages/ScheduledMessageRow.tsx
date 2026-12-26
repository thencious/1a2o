"use client";

import { useSchedulerInput } from "./useSchedulerInput";
import { SchedulerRuleReview } from "./SchedulerRuleReview";
import { type ReactNode, useRef, useState } from "react";
import { TZDate } from "@date-fns/tz";
import { Check, ChevronRight, Clock3, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toastError } from "@/components/Toast";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  cancelScheduledMessageAction,
  sendScheduledMessageNowAction,
  updateScheduledMessageAction,
} from "@/utils/actions/message-command";
import { getActionErrorMessage } from "@/utils/error";
import {
  compactLocalTime,
  pickerValues,
  scheduledRowTime,
  type ScheduledMessagePreview,
} from "@/utils/messages/later-time";
import { DateField, StepField } from "./MessageLaterDialog";

const iconButton =
  "grid size-6 [@media(hover:none)]:size-9 shrink-0 place-items-center rounded hover:bg-muted hover:text-foreground disabled:opacity-40";
const textButton =
  "shrink-0 rounded px-0.5 py-1 [@media(hover:none)]:min-h-9 hover:text-foreground disabled:opacity-40";

export function ScheduledMessageRow({
  chatId,
  conversationId,
  message,
  onSave,
  onRemove,
  onRefresh,
}: {
  chatId: string;
  conversationId: string;
  message: ScheduledMessagePreview;
  onSave: (message: ScheduledMessagePreview) => void;
  onRemove: (id: string, sent?: boolean) => void;
  onRefresh: () => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const previewButton = useRef<HTMLButtonElement>(null);
  const draft = useSchedulerInput(chatId, conversationId, text, setText);
  const { time, date } = scheduledRowTime(message.sendAt, message.timezone);
  const revision = new Date(message.updatedAt).toISOString();
  const textRevision = useRef(revision);
  const editable = message.status === "PENDING";
  const change = async (action: () => Promise<void>) => {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    try {
      await action();
      return true;
    } catch (failure) {
      toastError({
        description:
          failure instanceof Error
            ? failure.message
            : "Could not update this scheduled message.",
      });
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const save = (newText: string, revision: string, localTime?: string) =>
    change(async () => {
      const result = await updateScheduledMessageAction({
        id: message.id,
        chatId,
        text: newText,
        timezone: message.timezone,
        revision,
        when: localTime ? { localTime } : undefined,
      });
      if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
      onSave(result.data);
    });
  const stopEditing = () => {
    setText(null);
    requestAnimationFrame(() => previewButton.current?.focus());
  };
  async function submitText() {
    if (busy || !text?.trim() || (await draft.run())) return;
    if (text === message.text || (await save(text, textRevision.current)))
      stopEditing();
  }
  const clock = <Clock3 aria-hidden className="size-3.5" />;
  return (
    <li className="relative flex min-h-7 min-w-0 items-center gap-1.5 px-1.5 whitespace-nowrap">
      {editable && !date ? (
        <TimingPopover
          kind="date"
          message={message}
          disabled={busy || text !== null}
          trigger={clock}
          triggerClass={iconButton}
          onSave={(value, revision) => save(message.text, revision, value)}
        />
      ) : (
        <span className="grid size-6 shrink-0 place-items-center">{clock}</span>
      )}
      {editable ? (
        <>
          <TimingPopover
            kind="time"
            message={message}
            disabled={busy || text !== null}
            trigger={time}
            triggerClass={textButton}
            onSave={(value, revision) => save(message.text, revision, value)}
          />
          {date && (
            <TimingPopover
              kind="date"
              message={message}
              disabled={busy || text !== null}
              trigger={date}
              triggerClass={textButton}
              onSave={(value, revision) => save(message.text, revision, value)}
            />
          )}
        </>
      ) : (
        <time
          className="shrink-0"
          dateTime={new Date(message.sendAt).toISOString()}
        >
          {time}
          {date && ` ${date}`}
        </time>
      )}
      {text !== null ? (
        <>
          <textarea
            aria-label="Scheduled message text"
            ref={draft.field}
            data-slash-ignore=""
            autoFocus
            rows={1}
            maxLength={12_000}
            className="h-6 min-w-0 flex-1 resize-none rounded border bg-background px-1 leading-5 text-foreground"
            value={text}
            disabled={busy}
            onChange={(event) => draft.edit(event.target.value)}
            onKeyDown={async (event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape") {
                event.preventDefault();
                stopEditing();
              }
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                event.stopPropagation();
                await submitText();
              }
            }}
          />
          <SchedulerRuleReview review={draft.review} />
          {draft.busy && (
            <progress
              aria-label="Preparing message"
              className="absolute bottom-0 left-0 h-0.5 w-full"
            />
          )}
          <button
            type="button"
            aria-label={
              draft.command ? "Run automation" : "Save scheduled text"
            }
            className={iconButton}
            disabled={busy || draft.busy || !text.trim()}
            onClick={submitText}
          >
            <Check className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label="Discard scheduled text edit"
            className={iconButton}
            disabled={busy}
            onClick={stopEditing}
          >
            <X className="size-3.5" />
          </button>
        </>
      ) : editable ? (
        <button
          ref={previewButton}
          type="button"
          aria-label={`Edit scheduled message: ${message.text}`}
          title={message.text}
          className="min-w-0 flex-1 truncate py-1 [@media(hover:none)]:min-h-9 text-left text-foreground hover:underline"
          disabled={busy}
          onClick={() => {
            textRevision.current = revision;
            draft.edit(message.text, true);
          }}
        >
          {message.text}
        </button>
      ) : (
        <span
          className="min-w-0 flex-1 truncate text-foreground"
          title={message.text}
        >
          {message.text}
        </span>
      )}
      {!editable && (
        <span
          className={
            message.status === "FAILED" ? "text-destructive" : undefined
          }
          title={message.failure ?? undefined}
        >
          {message.status === "FAILED" ? "Failed" : "Sending"}
        </span>
      )}
      {text === null && editable && (
        <button
          type="button"
          aria-label="Send scheduled message now"
          title="Send now"
          className={iconButton}
          disabled={busy}
          onClick={() =>
            change(async () => {
              const result = await sendScheduledMessageNowAction({
                id: message.id,
                revision,
              });
              if (!result?.data)
                throw new Error(getActionErrorMessage(result ?? {}));
              if (result.data.result === "submitted")
                onRemove(message.id, true);
              else onRefresh();
            })
          }
        >
          <ChevronRight className="size-4" />
        </button>
      )}
      {text === null && (editable || message.status === "FAILED") && (
        <button
          type="button"
          aria-label="Delete scheduled message"
          title="Delete scheduled message"
          className={iconButton}
          disabled={busy}
          onClick={() =>
            change(async () => {
              const result = await cancelScheduledMessageAction({
                id: message.id,
              });
              if (!result?.data)
                throw new Error(getActionErrorMessage(result ?? {}));
              onRemove(message.id);
            })
          }
        >
          <Trash2 className="size-3.5" />
        </button>
      )}
    </li>
  );
}

function TimingPopover({
  kind,
  message,
  disabled,
  trigger,
  triggerClass,
  onSave,
}: {
  kind: "date" | "time";
  message: ScheduledMessagePreview;
  disabled: boolean;
  trigger: ReactNode;
  triggerClass: string;
  onSave: (localTime: string, revision: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const initial = pickerValues(
    new TZDate(new Date(message.sendAt).getTime(), message.timezone),
  );
  const [selection, setSelection] = useState<{
    day: string;
    year: number | null;
  }>(initial);
  const revision = useRef(new Date(message.updatedAt).toISOString());
  const [hours, setHours] = useState(initial.clock.slice(0, 2));
  const [minutes, setMinutes] = useState(initial.clock.slice(2));
  const clock =
    /^\d{1,2}$/.test(hours) && /^\d{1,2}$/.test(minutes)
      ? hours.padStart(2, "0") + minutes.padStart(2, "0")
      : "";
  const local = compactLocalTime(
    selection.day,
    clock,
    selection.year,
    new TZDate(Date.now(), message.timezone),
  );
  const changeClock = (value: string, change: (part: string) => void) => {
    if (value.length === 4) {
      setHours(value.slice(0, 2));
      setMinutes(value.slice(2));
    } else change(value);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          revision.current = new Date(message.updatedAt).toISOString();
          setSelection(initial);
          setHours(initial.clock.slice(0, 2));
          setMinutes(initial.clock.slice(2));
        }
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className={triggerClass}
          disabled={disabled}
          aria-label={`Edit scheduled ${kind}`}
          title={`Edit scheduled ${kind}`}
        >
          {trigger}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="top"
        className="max-w-[calc(100vw-1rem)] p-3 [@media(hover:none)]:w-[22rem]"
      >
        <form
          className="space-y-2"
          onSubmit={async (event) => {
            event.preventDefault();
            if (local && (await onSave(local, revision.current)))
              setOpen(false);
          }}
        >
          {kind === "date" ? (
            <DateField
              digits={selection.day}
              nativeValue={local.slice(0, 10)}
              changeDigits={(day) =>
                setSelection({ day: day.slice(0, 4), year: null })
              }
              changeNative={(value) => {
                const [year, month, day] = value.split("-");
                setSelection((previous) => ({
                  ...previous,
                  year: Number(year),
                  day: value ? month + day : "",
                }));
              }}
            />
          ) : (
            <div className="grid grid-cols-2 gap-2 max-[370px]:grid-cols-1">
              <StepField
                label="Hour"
                value={hours}
                onChange={(value) => changeClock(value, setHours)}
                step={1}
                dropdownMax={23}
                clock
              />
              <StepField
                label="Minute"
                value={minutes}
                onChange={(value) => changeClock(value, setMinutes)}
                step={5}
                dropdownMax={59}
                clock
              />
            </div>
          )}
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={disabled || !local}>
              Save
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
