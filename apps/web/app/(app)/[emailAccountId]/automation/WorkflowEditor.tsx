"use client";
import { useState } from "react";
import { useLabelColors } from "@/providers/LabelColorsProvider";
import {
  planLabelColors,
  randomLabelTone,
  labelColorId,
  type LabelEdits,
} from "@/utils/automation/label-colors";
import type { LabelColorChange } from "@/utils/actions/workspace-rules.validation";
import { Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  focusDialogOnTouch,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { RuleSectionCard } from "../assistant/RuleSectionCard";
import { ActionList } from "./ActionList";
import { field } from "./RuleDestination";
import {
  domainNames,
  maxActions,
  timerTrigger,
  sharedOutput,
  triggerDomain,
  type Workflow,
  type Trigger,
} from "@/utils/automation/workspace";

import {
  activationConflict,
  boundTrigger,
} from "@/utils/automation/activation";
import {
  type EditorRule,
  editorMailbox,
  chooseTrigger,
  updateEditorRule,
  changeRuleActions,
} from "@/utils/automation/rule-editor";
import { TimerChoice } from "./TimerFields";
import { timersIn, type TimerSpec } from "@/utils/automation/timers";
import { RuleTrigger, BindingFields } from "./RuleTrigger";
import { finishConditions } from "@/utils/automation/condition-rows";
import { prepareRuleSave } from "@/utils/automation/prompt-review";
import { withLabelChoices } from "@/utils/automation/rule-labels";
import { OutputFormat } from "./PromptControls";
import { RulePrompt } from "./RulePrompt";

export function WorkflowEditor({
  initial,
  busy,
  error,
  save,
  close,
  editing,
  rules,
  preset,
  mailboxId,
  mailboxTimers = [],
}: {
  initial: EditorRule;
  busy: boolean;
  error: string;
  save: (
    r: EditorRule,
    colors?: LabelColorChange[],
    colorsOnly?: boolean,
  ) => void;
  close: () => void;
  editing: boolean;
  rules: Workflow[];
  preset?: Workflow;
  mailboxId?: string;
  mailboxTimers?: TimerSpec[];
}) {
  const [original] = useState(() => withLabelChoices(initial));
  const [draft, setDraft] = useState(original);
  const saved = useLabelColors();
  const [seeds] = useState(() =>
    Array.from({ length: maxActions }, randomLabelTone),
  );
  const [edits, setEdits] = useState<LabelEdits>({});
  const {
    preview,
    automatic,
    updates: planned,
  } = planLabelColors(draft.actions, rules, saved, edits, seeds);

  const [changed, setChanged] = useState(false);
  const source = triggerDomain(draft.trigger);
  const command = boundTrigger(draft.trigger);
  const conflict = activationConflict(draft.setup ?? draft, rules);
  const timers = [
    ...timersIn(rules.filter((rule) => rule.id !== draft.id)),
    ...mailboxTimers,
  ];
  const update = (patch: Partial<EditorRule>) => {
    setChanged(true);

    setDraft((current) => updateEditorRule(current, patch));
  };
  const changeTrigger = (trigger: Trigger) => {
    setChanged(false);
    setDraft(chooseTrigger(draft, trigger, mailboxId, !editing));
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent
        onOpenAutoFocus={focusDialogOnTouch}
        data-slash-ignore=""
        aria-describedby={undefined}
        className="max-h-[92dvh] max-w-3xl grid-rows-[auto_minmax(0,1fr)] gap-3 overflow-hidden p-4 sm:p-5"
      >
        <DialogHeader className="flex-row items-center gap-2 space-y-0 pr-6">
          <DialogTitle>
            {editing ? "Edit Automation" : "Create Automation"}
          </DialogTitle>
          <span className="ml-auto text-sm text-muted-foreground">
            {domainNames[source]}
          </span>
        </DialogHeader>
        <form
          className="flex min-h-0 min-w-0 flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setChanged(true);
            if (conflict) return;
            // Each destination loads its own labels. Check the options present
            // at submission so an existing provider label keeps its color.
            const existing = new Set(
              new FormData(e.currentTarget).getAll("existing-label"),
            );
            const updates = planned.filter(
              ({ initial, domain, name }) =>
                !initial || !existing.has(labelColorId(domain, name)),
            );
            if (editing && draft === original && updates.length) {
              save(initial, updates, true);
              return;
            }
            const next = finishConditions(draft);
            const rule = prepareRuleSave(
              next.setup
                ? { ...next, setup: finishConditions(next.setup) }
                : next,
              editing ? initial : undefined,
            );
            if (updates.length) save(rule, updates);
            else save(rule);
          }}
        >
          <div className="-mx-1 min-h-0 min-w-0 space-y-4 overflow-y-auto px-1 pb-1">
            <label className="block space-y-1.5 text-sm font-medium">
              Automation name
              <input
                className={field}
                required
                maxLength={100}
                value={draft.name}
                onChange={(e) => update({ name: e.target.value })}
              />
            </label>
            <RuleTrigger
              domain={source}
              workflow={{ draft, change: update, mailboxId }}
              value={draft.trigger}
              onChange={(trigger) => {
                if (trigger !== "inbox" && trigger !== "thread")
                  changeTrigger(trigger);
              }}
            >
              {conflict && !command && !timerTrigger(draft.trigger) && (
                <p role="alert" className="text-sm text-destructive">
                  {conflict}
                </p>
              )}
              {command && (
                <BindingFields
                  draft={draft}
                  change={update}
                  conflict={changed || draft.command ? conflict : ""}
                />
              )}
              {timerTrigger(draft.trigger) && (
                <TimerChoice
                  source={source}
                  draft={draft}
                  timers={timers}
                  mailboxId={mailboxId}
                  conflict={conflict}
                  change={update}
                />
              )}
            </RuleTrigger>
            <RulePrompt draft={draft} change={update} />
            <RuleSectionCard
              color="green"
              title="Action"
              icon={Zap}
              trailing={
                (draft.prompt?.trim() ||
                  draft.format ||
                  sharedOutput(draft.actions)) && (
                  <OutputFormat
                    format={draft.format}
                    required={sharedOutput(draft.actions)}
                    change={update}
                  />
                )
              }
            >
              <ActionList
                colors={{
                  preview,
                  automatic,
                  change: (key, color) =>
                    setEdits((current) => ({ ...current, [key]: color })),
                }}
                mailboxId={editorMailbox(draft, rules, mailboxId)}
                source={source}
                draft={draft}
                rules={rules}
                inferred={
                  editing &&
                  initial.prompt === draft.prompt &&
                  initial.trigger === draft.trigger
                }
                onChange={(actions) =>
                  update(changeRuleActions(draft, actions))
                }
              />
            </RuleSectionCard>
          </div>
          {error && (
            <p
              role="alert"
              className="text-sm text-destructive dark:text-rose-400"
            >
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {editing && (
              <Button
                type="button"
                className="mr-auto"
                variant="ghost"
                size="sm"
                disabled={busy}
                title={
                  preset
                    ? "Restore the built-in automation"
                    : "Discard changes to this automation"
                }
                onClick={() => {
                  setEdits({});
                  setDraft(withLabelChoices(preset ?? initial));
                  setChanged(true);
                }}
              >
                Reset automation
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={close}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={busy || !!conflict}
              loading={busy}
            >
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
