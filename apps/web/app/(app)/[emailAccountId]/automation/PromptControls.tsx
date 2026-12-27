"use client";

import { useRef, useState } from "react";
import { RuleHelp } from "@/components/RuleHelp";
import {
  promptFormats,
  contextDomain,
  type Domain,
  type PromptSettings,
} from "@/utils/automation/workspace";
import {
  matchHistorySize,
  promptScope,
  scopeNotice,
  type PromptSource,
  scopeProblem,
  tabPreviewSize,
  threadScope,
  threadSource,
} from "@/utils/automation/prompt-scope";
import { highlightTrigger } from "@/utils/automation/activation";
import { ContextCount, control } from "./ContextCount";
import { ContextTabs } from "./ContextTabs";
import { RuleOptions } from "./RuleOptions";

type Props = {
  source: Domain;
  settings: PromptSource;
  required?: PromptSettings["format"];
  targeted?: boolean;
} & (
  | { change: (patch: PromptSettings) => void; fixed?: never }
  | { fixed: string; change?: never }
);
const select = `${control} pl-2.5 pr-8`;

export function PromptControls({
  source,
  settings,
  required,
  targeted,
  change = () => {},
  fixed,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const options = useRef<HTMLFieldSetElement>(null);
  function toggleOptions() {
    if (expanded) {
      const missing = options.current?.querySelector<
        HTMLInputElement | HTMLSelectElement
      >(":invalid");
      if (missing) {
        missing.focus();
        missing.reportValidity();
        return;
      }
    }
    setExpanded(!expanded);
  }
  const highlight = settings.trigger && highlightTrigger(settings.trigger);
  const itemLabel = highlight
    ? "Highlighted text or items"
    : settings.trigger === "all.slash"
      ? "Command text"
      : "Current item";
  const format = required ?? settings.format;
  const value = promptScope(source, { ...settings, format }, targeted);
  const thread = threadScope(value);
  const available = threadSource(source, targeted);
  const notice =
    fixed ?? scopeProblem(source, settings, targeted) ?? scopeNotice(settings);
  const page = value.scope === "tab";
  const count = value.scope === "item" ? undefined : value.historyLimit;
  const recentCount = useRef(matchHistorySize);
  const selected = settings.context?.filter(
    (t) => !page || contextDomain(t) !== source,
  );
  const details = [
    selected?.length &&
      `${selected.length} linked tab${selected.length === 1 ? "" : "s"}`,
    settings.skipUnchanged && "Skip unchanged",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="min-w-0 space-y-2 font-normal text-foreground">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <RuleHelp
          label="Context"
          className="text-sm font-normal text-muted-foreground"
          detail={
            fixed ??
            (highlight
              ? "The selected text or the selected items are the input. Link other tabs under More options to include additional context."
              : settings.trigger === "all.slash"
                ? "The command text is everything after the initial slash. A matching typed trigger takes priority."
                : "Current item uses the trigger and any text after it. This thread includes all available history or the most recent entries. Mail counts emails. Messages counts nonempty lines. This tab adds previews from the source tab.")
          }
        />
        <select
          aria-label="Context scope"
          className={select}
          disabled={!!fixed}
          value={thread ? "thread" : value.scope}
          onChange={(e) => {
            const next = e.target.value;
            if (next === "item")
              change({ scope: "item", historyLimit: undefined });
            if (next === "thread")
              change({ scope: "thread", historyLimit: matchHistorySize });
            if (next === "tab")
              change({ scope: "tab", historyLimit: tabPreviewSize });
          }}
        >
          <option value="item">{fixed ? "Managed by Mail" : itemLabel}</option>
          <option
            value="thread"
            disabled={!available}
            title={!available ? "This source has no thread." : undefined}
          >
            This thread
          </option>
          {source !== "all" && <option value="tab">This tab</option>}
        </select>
        {value.scope !== "item" && (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {thread && (
              <select
                className={select}
                aria-label="Thread range"
                value={count === undefined ? "all" : "recent"}
                onChange={(e) => {
                  if (count !== undefined) recentCount.current = count;
                  change({
                    scope: "thread",
                    historyLimit:
                      e.target.value === "all"
                        ? undefined
                        : recentCount.current,
                  });
                }}
              >
                <option value="all">All</option>
                <option value="recent">Most recent</option>
              </select>
            )}
            {page && <span className="text-muted-foreground">Up to</span>}
            {count !== undefined && (
              <ContextCount
                key={value.scope}
                unit={page ? "previews" : value.scope}
                value={count}
                change={(historyLimit) =>
                  change({ scope: page ? "tab" : "thread", historyLimit })
                }
              />
            )}
          </div>
        )}
      </div>
      {notice && (
        <p className="text-xs text-amber-700 dark:text-amber-300">{notice}</p>
      )}
      <RuleOptions
        section="Prompt"
        summary={details}
        expanded={expanded}
        onToggle={toggleOptions}
      />
      <fieldset
        ref={options}
        hidden={!expanded}
        className="min-w-0 space-y-3 text-xs text-foreground disabled:opacity-60"
        disabled={!!fixed}
      >
        <ContextTabs
          value={settings.context}
          included={page ? source : undefined}
          onChange={(context) => change({ context })}
        />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={!!settings.skipUnchanged}
            onChange={(e) =>
              change({ skipUnchanged: e.target.checked || undefined })
            }
          />
          Skip unchanged source text
        </label>
      </fieldset>
    </div>
  );
}

export function OutputFormat({
  format,
  required,
  change,
}: {
  format?: PromptSettings["format"];
  required?: PromptSettings["format"];
  change: (patch: PromptSettings) => void;
}) {
  const current = required ?? format;
  return (
    <details className="ml-auto min-w-0 max-w-full text-xs font-normal text-muted-foreground">
      <summary className="cursor-pointer select-none text-right">
        Output · {current ? promptFormats[current] : "Text"}
      </summary>
      <div className="mt-2 flex min-w-0 max-w-full flex-wrap items-center gap-2 text-sm">
        <RuleHelp
          label="Output"
          className="text-sm font-normal text-muted-foreground"
          detail="Choose the shape of the result. An action that needs specific fields fixes the output so the next step can read it."
        />
        <select
          aria-label="Prompt output"
          className={`${select} max-w-48 sm:max-w-64`}
          value={required ?? format ?? ""}
          disabled={!!required}
          onChange={(e) =>
            change({
              format: (e.target.value || undefined) as PromptSettings["format"],
            })
          }
        >
          <option value="">Text</option>
          {Object.entries(promptFormats).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
        {required && (
          <span className="text-xs text-muted-foreground">
            Required by action
          </span>
        )}
      </div>
    </details>
  );
}
