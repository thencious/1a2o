"use client";
import { useState } from "react";
import { type TimerSpec, timerDescription } from "@/utils/automation/timers";
import type { Domain } from "@/utils/automation/workspace";
import {
  triggerKeys,
  triggerDomain,
  timerTrigger,
} from "@/utils/automation/workspace";
import { storeGroups } from "@/utils/automation/mail-triggers";
import { manualTrigger } from "@/utils/automation/activation";
import { type EditorRule, chooseTrigger } from "@/utils/automation/rule-editor";
import { ActionName } from "@/components/RuleHelp";
import { BindingFields, TriggerGroups, InboxScope } from "./RuleTrigger";
import { field } from "./RuleDestination";

export function TimerChoice({
  source,
  draft,
  timers,
  mailboxId,
  conflict,
  change,
}: {
  source: Domain;
  draft: EditorRule;
  timers: TimerSpec[];
  mailboxId?: string;
  conflict: string;
  change: (patch: Partial<EditorRule>) => void;
}) {
  const setup = draft.setup;
  const timer = setup?.actions[0].timer;
  const selected = timers.find((t) => t.id === draft.timerId);
  const options = triggerKeys.filter(
    (t) =>
      triggerDomain(t) === source && !timerTrigger(t) && t !== "mail.inbox",
  );
  const create = () => {
    const id = crypto.randomUUID();
    const anchor = source === "tasks" || source === "calendars";
    const timer: TimerSpec = {
      id,
      name: draft.name.trim(),
      anchor: anchor ? "start" : "now",
      offset: anchor ? -30 : 60,
      ...(source === "calendars" && { late: "skip" as const }),
    };
    change({
      timerId: id,
      setup: {
        id,
        name: `Set ${timer.name} timer`.slice(0, 100),
        enabled: true,
        ...storeGroups(
          [
            {
              trigger:
                source === "tasks"
                  ? "tasks.scheduled"
                  : source === "calendars"
                    ? "calendars.scheduled"
                    : options[0],
              filters: [],
            },
          ],
          source === "mail" ? mailboxId : undefined,
        ),
        actions: [{ kind: "general.timer", timer }],
      },
    });
  };
  return (
    <div className="space-y-2 text-sm">
      <select
        className={field}
        aria-label="Timer"
        required
        value={timer ? "new" : (draft.timerId ?? "")}
        onChange={(e) =>
          e.target.value === "new"
            ? create()
            : change({ timerId: e.target.value, setup: undefined })
        }
      >
        <option disabled value="">
          Choose a timer
        </option>
        {timers.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
        <option value="new">+ New timer</option>
      </select>
      {selected && (
        <p className="text-xs text-muted-foreground">
          {timerDescription(selected, source)}
        </p>
      )}
      {setup && timer && (
        <div className="space-y-2 rounded-md bg-muted/40 p-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <ActionName
                action={{ kind: "general.timer" }}
                label="Set timer when"
              />
              <InboxScope
                draft={setup}
                mailboxId={mailboxId}
                change={(patch) => change({ setup: { ...setup, ...patch } })}
              />
            </div>
            <TriggerGroups
              label="Set timer when"
              options={options}
              draft={setup}
              change={(patch) => change({ setup: { ...setup, ...patch } })}
              onChange={(trigger) =>
                change({
                  setup: chooseTrigger(setup, trigger, mailboxId),
                })
              }
            >
              {manualTrigger(setup.trigger) && (
                <BindingFields
                  draft={setup}
                  conflict={conflict}
                  change={(patch) => change({ setup: { ...setup, ...patch } })}
                />
              )}
            </TriggerGroups>
          </div>
          <TimerFields
            source={source}
            value={timer}
            change={(next) =>
              change({
                setup: {
                  ...setup,
                  name: `Set ${next.name} timer`.slice(0, 100),
                  actions: [{ kind: "general.timer", timer: next }],
                },
              })
            }
          />
          <p className="text-xs text-muted-foreground">
            Saving creates two automations. You can edit the timer and its
            actions separately.
          </p>
        </div>
      )}
    </div>
  );
}

export function TimerFields({
  source,
  value,
  change,
}: {
  source: Domain;
  value: TimerSpec;
  change: (value: TimerSpec) => void;
}) {
  const [unit, setUnit] = useState(() =>
    Math.abs(value.offset) >= 60 && value.offset % 60 === 0 ? 60 : 1,
  );
  const [before, setBefore] = useState(value.offset < 0);
  const update = (patch: Partial<TimerSpec>) => change({ ...value, ...patch });
  const relative = value.anchor === "now";
  return (
    <div className="space-y-2 text-sm">
      <label className="block space-y-1">
        Timer name
        <input
          className={field}
          aria-label="Timer name"
          required
          maxLength={100}
          value={value.name}
          onChange={(e) => update({ name: e.target.value })}
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <input
          className={field}
          type="number"
          required
          aria-label="Timer offset"
          min={relative ? 1 / unit : 0}
          max={604_800 / unit}
          step="any"
          value={Math.abs(value.offset) / unit}
          onChange={(e) =>
            update({
              offset:
                (e.target.valueAsNumber || 0) *
                unit *
                (!relative && before ? -1 : 1),
            })
          }
        />
        <select
          aria-label="Timer unit"
          className={field}
          value={unit}
          onChange={(e) => {
            const next = Number(e.target.value);
            setUnit(next);
            update({ offset: (value.offset / unit) * next });
          }}
        >
          <option value="1">minutes</option>
          <option value="60">hours</option>
          <option value="1440">days</option>
        </select>
        <select
          aria-label="Timer direction"
          className={field}
          disabled={relative}
          value={!relative && before ? "before" : "after"}
          onChange={(e) => {
            const negative = e.target.value === "before";
            setBefore(negative);
            update({ offset: Math.abs(value.offset) * (negative ? -1 : 1) });
          }}
        >
          <option value="before">before</option>
          <option value="after">after</option>
        </select>
        <select
          aria-label="Timer reference"
          className={field}
          value={value.anchor}
          onChange={(e) => {
            const anchor = e.target.value as TimerSpec["anchor"];
            const negative = anchor !== "now" && (relative || before);
            setBefore(negative);
            update({
              anchor,
              offset: Math.abs(value.offset) * (negative ? -1 : 1),
              estimate: anchor === "start" && value.estimate,
              late:
                anchor === "now"
                  ? undefined
                  : (value.late ?? (source === "calendars" ? "skip" : "now")),
            });
          }}
        >
          <option value="now">now</option>
          {source === "tasks" && <option value="start">deadline</option>}
          {source === "calendars" && (
            <>
              <option value="start">event start</option>
              <option value="end">event end</option>
            </>
          )}
        </select>
      </div>
      {source === "tasks" && value.anchor === "start" && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={!!value.estimate}
            onChange={(e) => update({ estimate: e.target.checked })}
          />
          Subtract estimated work time
        </label>
      )}
      {!relative && (
        <label className="block space-y-1">
          If the time has already passed
          <select
            className={field}
            value={value.late ?? "now"}
            onChange={(e) =>
              update({ late: e.target.value === "skip" ? "skip" : "now" })
            }
          >
            <option value="now">Fire immediately</option>
            <option value="skip">Skip this timer</option>
          </select>
        </label>
      )}
      <p className="text-xs text-muted-foreground">
        {timerDescription(value, source)}
      </p>
    </div>
  );
}
