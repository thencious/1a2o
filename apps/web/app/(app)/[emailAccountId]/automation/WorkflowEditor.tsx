"use client";
import { useRef, useState } from "react";
import { ConditionType } from "@/utils/config";
import { Plus, Trash2, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { RuleSectionCard } from "../assistant/RuleSectionCard";
import { ActionList } from "./ActionList";
import { field } from "./RuleDestination";
import {
  filterFields,
  operators,
  timedTrigger,
  triggerDomain,
  commandDefaults,
  type Workflow,
  type Trigger,
} from "@/utils/automation/workspace";
import { RuleLabel } from "./RuleLabel";
import {
  activationConflict,
  boundTrigger,
  manualTrigger,
} from "@/utils/automation/activation";
import {
  type EditorRule,
  taskWhen,
  switchTrigger,
  updateEditorRule,
  changeRuleActions,
  usesActionPrompt,
  taskTiming,
  changePolicyAction,
  restorePolicy,
  classificationTrigger,
} from "@/utils/automation/rule-editor";
import { ActionPicker } from "./ActionPicker";
import { RuleTrigger, BindingFields } from "./RuleTrigger";
import { RulePrompt } from "./RulePrompt";
import { RuleDialog } from "../assistant/RuleDialog";

export function WorkflowEditor({
  initial,
  busy,
  error,
  save,
  close,
  editing,
  rules,
  mail = false,
}: {
  initial: EditorRule;
  busy: boolean;
  error: string;
  save: (r: EditorRule) => void;
  close: () => void;
  editing: boolean;
  rules: Workflow[];
  mail?: boolean;
}) {
  const [draft, setDraft] = useState(initial);
  const [mailbox, setMailbox] = useState<"thread" | "inbox" | null>(
    mail ? "inbox" : null,
  );
  const lastLabel = useRef(initial.label ?? "");
  const [changed, setChanged] = useState(false);
  const source = triggerDomain(draft.trigger);
  const command = boundTrigger(draft.trigger);
  const manual = manualTrigger(draft.trigger);
  const original = commandDefaults.find((r) => r.id === draft.id);
  const conflict = activationConflict(draft, rules);
  const timing = source === "tasks" ? taskTiming(draft) : undefined;
  const useLabel =
    classificationTrigger(draft.trigger) &&
    !draft.filters.length &&
    (!editing || !!draft.classifier);
  const update = (patch: Partial<EditorRule>) => {
    setChanged(true);
    if (patch.label !== undefined) lastLabel.current = patch.label;
    setDraft((current) => updateEditorRule(current, patch));
  };
  const changeTrigger = (trigger: Trigger) => {
    setChanged(false);
    setDraft(switchTrigger(draft, trigger));
    setMailbox(null);
  };
  if (mailbox)
    return (
      <RuleDialog
        isOpen
        onClose={close}
        onSuccess={close}
        initialRule={{
          name: draft.name,
          runOnThreads: mailbox === "inbox",
          ...(draft.prompt && {
            conditions: [
              { type: ConditionType.AI, instructions: draft.prompt },
            ],
          }),
        }}
        onWorkspaceTrigger={(trigger, name, prompt) => {
          setDraft({ ...switchTrigger(draft, trigger), name, prompt });
          setMailbox(null);
        }}
      />
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent
        data-slash-ignore=""
        aria-describedby={undefined}
        className="max-h-[92dvh] max-w-3xl grid-rows-[auto_minmax(0,1fr)] gap-3 overflow-hidden p-4 sm:p-5"
      >
        <DialogHeader>
          <DialogTitle>{editing ? "Edit Rule" : "Create Rule"}</DialogTitle>
        </DialogHeader>
        <form
          className="flex min-h-0 min-w-0 flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setChanged(true);
            if (!conflict) save(draft);
          }}
        >
          <div className="-mx-1 min-h-0 min-w-0 space-y-4 overflow-y-auto px-1 pb-1">
            <label className="block space-y-1.5 text-sm font-medium">
              Rule name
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
              value={draft.policy ? "policy" : draft.trigger}
              policyTiming={timing ? taskWhen[timing.action] : undefined}
              offerMailbox={source === "mail" && !editing}
              onChange={(trigger) => {
                if (trigger === "policy") {
                  setDraft(restorePolicy(draft));
                  setChanged(true);
                  return;
                }
                if (trigger === "inbox" || trigger === "thread") {
                  setMailbox(trigger);
                  return;
                }
                changeTrigger(trigger);
              }}
            >
              {command && (
                <BindingFields
                  draft={draft}
                  change={update}
                  conflict={changed || draft.command ? conflict : ""}
                />
              )}
              {!manual && !draft.policy && (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    {timedTrigger(draft.trigger) && (
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="number"
                          required
                          className={`${field} w-24`}
                          min={0}
                          max={43_200}
                          step={1}
                          value={draft.minutes ?? 0}
                          onChange={(e) =>
                            update({ minutes: Number(e.target.value) })
                          }
                        />
                        minutes
                      </label>
                    )}
                  </div>
                  {!manual && (
                    <>
                      {draft.filters.map((f, index) => {
                        const set = (values: Partial<typeof f>) =>
                          update({
                            filters: draft.filters.map((x, i) =>
                              i === index ? { ...f, ...values } : x,
                            ),
                          });
                        return (
                          <div
                            className="mt-3 flex flex-wrap items-center gap-2"
                            key={index}
                          >
                            <select
                              className={`${field} w-auto flex-1`}
                              aria-label="Filter field"
                              value={f.field}
                              onChange={(e) =>
                                set({ field: e.target.value as typeof f.field })
                              }
                            >
                              {Object.entries(filterFields).map(
                                ([key, label]) => (
                                  <option key={key} value={key}>
                                    {label}
                                  </option>
                                ),
                              )}
                            </select>
                            <select
                              className={`${field} w-auto flex-1`}
                              aria-label="Comparison"
                              value={f.operator}
                              onChange={(e) =>
                                set({
                                  operator: e.target.value as typeof f.operator,
                                })
                              }
                            >
                              {Object.entries(operators).map(([key, label]) => (
                                <option key={key} value={key}>
                                  {label}
                                </option>
                              ))}
                            </select>
                            <input
                              aria-label="Filter value"
                              className={`${field} w-auto min-w-28 flex-1`}
                              required
                              maxLength={500}
                              value={f.value}
                              onChange={(e) => set({ value: e.target.value })}
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="iconSm"
                              aria-label="Remove filter"
                              onClick={() =>
                                update({
                                  filters: draft.filters.filter(
                                    (_, i) => i !== index,
                                  ),
                                })
                              }
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </div>
                        );
                      })}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="mt-2"
                        Icon={Plus}
                        disabled={draft.filters.length >= 8}
                        onClick={() =>
                          update({
                            filters: [
                              ...draft.filters,
                              { field: "any", operator: "contains", value: "" },
                            ],
                          })
                        }
                      >
                        {draft.filters.length ? "And" : "Add filter"}
                      </Button>
                    </>
                  )}
                </>
              )}
            </RuleTrigger>
            <RulePrompt draft={draft} change={update} />
            <RuleSectionCard color="green" title="Action" icon={Zap}>
              {draft.policy ? (
                <TaskAction draft={draft} change={update} />
              ) : (
                <ActionList
                  source={source}
                  actions={draft.actions}
                  promptAbove={usesActionPrompt(draft)}
                  instruction={
                    source === "tasks" &&
                    draft.trigger === "tasks.created" &&
                    !draft.filters.length &&
                    !editing
                      ? () =>
                          update({
                            actions: [],
                            policy: { action: "instruction", value: 0 },
                          })
                      : undefined
                  }
                  onChange={(actions, withLabel) => {
                    const classifier =
                      !!withLabel || (!!draft.classifier && editing);
                    update(
                      changeRuleActions(
                        draft,
                        actions,
                        classifier,
                        withLabel
                          ? (draft.label ?? lastLabel.current)
                          : undefined,
                      ),
                    );
                  }}
                  label={
                    useLabel
                      ? {
                          active: draft.label !== undefined,
                          field: (
                            <RuleLabel
                              domain={
                                source === "messages" ? "messages" : "calendars"
                              }
                              value={draft.label}
                              onChange={(label) => update({ label })}
                            />
                          ),
                        }
                      : undefined
                  }
                />
              )}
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
            {original && (
              <Button
                type="button"
                className="mr-auto"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setDraft(original);
                  setChanged(true);
                }}
              >
                Reset command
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

function TaskAction({
  draft,
  change,
}: {
  draft: EditorRule;
  change: (patch: Partial<EditorRule>) => void;
}) {
  const policy = draft.policy!;
  const action = policy.action;
  const numeric = ["tomorrow", "urgent", "remind"].includes(action);
  const label =
    action === "tomorrow"
      ? "Cutoff hour (0–23)"
      : action === "urgent"
        ? "Hours before deadline, plus work estimate"
        : "Lead time in minutes (0 uses work estimate)";
  return (
    <div className="space-y-2 text-sm">
      <ActionPicker
        source="tasks"
        value={`tasks.${action}`}
        onChange={(next) => {
          const edited = changePolicyAction(draft, next);
          change({ ...edited, policy: edited.policy });
        }}
      />
      {action !== "instruction" && action !== "estimate" && draft.prompt && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          {draft.prompt}
        </p>
      )}
      {numeric && (
        <label className="block space-y-1">
          {label}
          <input
            required
            type="number"
            min={0}
            max={action === "tomorrow" ? 23 : 10_080}
            step={action === "tomorrow" ? 1 : "any"}
            className={field}
            value={policy.value}
            onChange={(e) =>
              change({
                policy: { ...policy, value: e.target.valueAsNumber || 0 },
              })
            }
          />
        </label>
      )}
    </div>
  );
}
