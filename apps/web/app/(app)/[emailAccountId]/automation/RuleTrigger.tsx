"use client";
import { Bolt, Keyboard } from "lucide-react";
import { useState } from "react";
import { RuleSectionCard } from "../assistant/RuleSectionCard";
import { field } from "./RuleDestination";
import {
  triggerKeys,
  triggerDomain,
  triggers,
  type Trigger,
  type Domain,
  type Workflow,
} from "@/utils/automation/workspace";
import {
  boundTrigger,
  hotkeyTrigger,
  textTrigger,
  takesArgument,
  canTakeArgument,
  hotkeyFromEvent,
} from "@/utils/automation/activation";

type TriggerChoice = Trigger | "inbox" | "thread" | "policy";
export function RuleTrigger({
  domain,
  value,
  policyTiming,
  optionsOnly,
  offerMailbox,
  onChange,
  children,
}: {
  domain: Domain;
  value: TriggerChoice;
  policyTiming?: string;
  optionsOnly?: boolean;
  offerMailbox?: boolean;
  onChange: (trigger: TriggerChoice) => void;
  children?: React.ReactNode;
}) {
  return (
    <RuleSectionCard icon={Bolt} title="Trigger" color="blue">
      <div
        className={
          value.endsWith(".command") || value.endsWith(".hotkey")
            ? "grid items-start gap-2 sm:grid-cols-[13rem_1fr]"
            : "space-y-2"
        }
      >
        <select
          aria-label="Trigger"
          className={field}
          value={value}
          onChange={(e) => onChange(e.target.value as TriggerChoice)}
        >
          {policyTiming && <option value="policy">{policyTiming}</option>}
          {offerMailbox && (
            <>
              <option value="inbox">New email · this inbox</option>
              <option value="thread">New thread · this inbox</option>
            </>
          )}
          {!optionsOnly &&
            triggerKeys
              .filter((t) => triggerDomain(t) === domain)
              .map((t) => (
                <option key={t} value={t}>
                  {triggers[t]}
                </option>
              ))}
        </select>
        {children}
      </div>
    </RuleSectionCard>
  );
}

export function BindingFields({
  draft,
  change,
  conflict,
}: {
  draft: Workflow;
  change: (changes: Partial<Workflow>) => void;
  conflict: string;
}) {
  const [recording, setRecording] = useState("");
  const hotkey = hotkeyTrigger(draft.trigger);
  if (!boundTrigger(draft.trigger)) return null;
  const canTakeText = canTakeArgument(draft);
  return (
    <div className="space-y-2">
      {hotkey ? (
        <div className="flex items-center gap-2">
          <Keyboard className="size-4 shrink-0 text-muted-foreground" />
          <input
            readOnly
            data-rule-recorder=""
            aria-label="Record hotkey"
            className={`${field} font-mono`}
            placeholder="Press a shortcut"
            value={recording || draft.command || ""}
            onBlur={() => setRecording("")}
            onKeyUp={() => setRecording("")}
            onKeyDown={(e) => {
              if (e.key === "Tab" || e.key === "Escape") return;
              e.preventDefault();
              e.stopPropagation();
              if (e.repeat) return;
              const next = hotkeyFromEvent(e.nativeEvent);
              if (
                !next &&
                ["Control", "Alt", "Shift", "Meta"].includes(e.key)
              ) {
                setRecording(
                  `${[
                    e.ctrlKey && "Ctrl",
                    e.altKey && "Alt",
                    e.shiftKey && "Shift",
                    e.metaKey && "Meta",
                  ]
                    .filter(Boolean)
                    .join("+")}+`,
                );
                return;
              }
              setRecording("");
              change({ command: next });
            }}
          />
        </div>
      ) : (
        <input
          aria-label="Text trigger"
          className={`${field} font-mono`}
          value={draft.command ?? ""}
          maxLength={100}
          placeholder="A word, phrase or symbol"
          onChange={(e) => change({ command: e.target.value })}
          required
        />
      )}
      {conflict && (
        <p className="text-sm text-destructive dark:text-rose-400" role="alert">
          {conflict}
        </p>
      )}
      {textTrigger(draft.trigger) && canTakeText && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={takesArgument(draft)}
            onChange={(event) => change({ arguments: event.target.checked })}
          />
          Allow additional text after a space
        </label>
      )}
      {!hotkey && (
        <p className="text-xs text-muted-foreground">
          Type it and press Enter, or open the rule launcher with Ctrl+;.
        </p>
      )}
    </div>
  );
}
