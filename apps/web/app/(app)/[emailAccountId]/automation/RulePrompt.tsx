"use client";
import { MessageSquareText } from "lucide-react";
import { RuleSectionCard } from "../assistant/RuleSectionCard";
import { field } from "./RuleDestination";
import {
  usesActionPrompt,
  type EditorRule,
} from "@/utils/automation/rule-editor";
import { boundTrigger } from "@/utils/automation/activation";

export function RulePrompt({
  draft,
  change,
}: {
  draft: EditorRule;
  change: (patch: Partial<EditorRule>) => void;
}) {
  const policy = draft.policy?.action;
  // A deterministic policy's description is help, not a prompt sent to a model.
  if (policy && policy !== "instruction" && policy !== "estimate") return null;
  const direct = usesActionPrompt(draft);
  const primary = draft.actions[0];
  const generic = !policy && !draft.classifier && !direct;
  const later = direct && primary.kind === "messages.later";
  const agent = direct && primary.kind.startsWith("agents.");
  const value = direct ? primary.text : draft.prompt;
  const writing = draft.promptMode === "write";
  const placeholder = later
    ? "Use the text after the trigger"
    : agent
      ? "Describe the command for the agent"
      : policy
        ? "Describe how to interpret a task"
        : draft.classifier
          ? "Describe what should match"
          : writing
            ? "What should AI write for the action?"
            : "Optional · Describe which items should match";
  return (
    <RuleSectionCard icon={MessageSquareText} title="Prompt" color="violet">
      {generic && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <select
            className="rounded-md border border-input bg-background px-2 py-1 text-sm text-foreground"
            aria-label="Prompt mode"
            value={writing ? "write" : "match"}
            onChange={(e) =>
              change({ promptMode: e.target.value as "match" | "write" })
            }
          >
            <option value="match">Match with AI</option>
            <option value="write">Write with AI</option>
          </select>
          <span>
            {writing
              ? "Fills {title} and {text}."
              : "Run only when the prompt matches."}{" "}
            Blank skips this step.
          </span>
        </div>
      )}
      {later && (
        <p className="text-xs text-muted-foreground">
          Default message when the trigger has no additional text.
        </p>
      )}
      <textarea
        value={value ?? ""}
        aria-label="Prompt"
        rows={direct && !later ? 4 : 3}
        placeholder={placeholder}
        maxLength={draft.classifier ? 4000 : 8000}
        className={`${field} resize-y leading-relaxed`}
        required={!!draft.classifier || !!policy || !!agent}
        onChange={(e) => {
          const text = e.target.value;
          if (direct)
            change({
              actions: [
                {
                  ...primary,
                  text,
                  ...(primary.kind === "agents.send" && { approved: false }),
                },
              ],
            });
          else change({ prompt: text });
        }}
      />
      {draft.classifier && (
        <p className="text-xs text-muted-foreground">
          First matching label rule wins.
        </p>
      )}
      {agent && boundTrigger(draft.trigger) && (
        <p className="text-xs text-muted-foreground">
          Select context below to include the active item.
        </p>
      )}
    </RuleSectionCard>
  );
}
