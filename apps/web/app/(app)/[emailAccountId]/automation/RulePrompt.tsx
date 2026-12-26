"use client";

import { sharedConversation } from "@/utils/automation/prompt-scope";
import { MessageSquareText } from "lucide-react";
import { PromptControls } from "./PromptControls";
import { RuleSectionCard } from "../assistant/RuleSectionCard";
import { field } from "./RuleDestination";
import type { EditorRule } from "@/utils/automation/rule-editor";
import { needsOutput } from "@/utils/automation/prompt-review";
import { triggerDomain, sharedOutput } from "@/utils/automation/workspace";

export function RulePrompt({
  draft,
  change,
}: {
  draft: EditorRule;
  change: (patch: Partial<EditorRule>) => void;
}) {
  const required = sharedOutput(draft.actions);
  const format = required ?? draft.format;
  return (
    <RuleSectionCard
      icon={MessageSquareText}
      title="Prompt"
      optional
      color="violet"
    >
      <textarea
        value={draft.prompt ?? ""}
        aria-label="Prompt"
        rows={
          format
            ? 5
            : Math.min(
                6,
                Math.max(3, Math.ceil((draft.prompt?.length ?? 0) / 70)),
              )
        }
        placeholder={
          required || needsOutput({ ...draft, format: undefined })
            ? "Leave blank to use the action’s built-in AI instructions."
            : "Leave blank to use the trigger directly, or describe what to check or generate."
        }
        maxLength={8000}
        className={`${field} resize-y leading-relaxed placeholder:text-muted-foreground`}
        onChange={(event) => change({ prompt: event.target.value })}
      />
      <PromptControls
        source={triggerDomain(draft.trigger)}
        settings={draft}
        required={required}
        targeted={!!sharedConversation(draft.actions)}
        change={change}
      />
    </RuleSectionCard>
  );
}
