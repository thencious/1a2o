import { MessageCircleIcon } from "lucide-react";
import type { ChangeEvent } from "react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import type { ParsedMessage } from "@/utils/types";
import type { RunRulesResult } from "@/utils/ai/choose-rule/run-rules";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { LoadingContent } from "@/components/LoadingContent";
import { isAutomationRule } from "@/utils/rule/scope";
import { useRules } from "@/hooks/useRules";
import { useModal } from "@/hooks/useModal";
import { NEW_RULE_ID } from "@/app/(app)/[emailAccountId]/assistant/consts";
import { Label } from "@/components/Input";
import { ButtonList } from "@/components/ButtonList";
import type { RulesResponse } from "@/app/api/user/rules/route";
import { ResultsDisplay } from "@/app/(app)/[emailAccountId]/assistant/ResultDisplay";
import { NONE_RULE_ID } from "@/app/(app)/[emailAccountId]/assistant/consts";
import { useSidebar } from "@/components/ui/sidebar";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { useChatCommands } from "@/providers/ChatProvider";
import {
  NEW_RULE_ID as CONST_NEW_RULE_ID,
  NONE_RULE_ID as CONST_NONE_RULE_ID,
} from "@/app/(app)/[emailAccountId]/assistant/consts";
import type { MessageContext } from "@/utils/ai/assistant/chat-context-validation";
import {
  serializeMatchReasons,
  type SerializedMatchReason,
} from "@/utils/ai/choose-rule/types";

type FixWithChatResult = RunRulesResult & {
  matchMetadata?: SerializedMatchReason[] | null;
};

export function FixWithChat({
  setInput,
  message,
  results,
}: {
  setInput: (input: string) => void;
  message: ParsedMessage;
  results: FixWithChatResult[];
}) {
  const { data: stored, isLoading, error } = useRules();
  const data = stored?.filter(isAutomationRule);
  const { isModalOpen, setIsModalOpen } = useModal();
  const [selectedRuleId, setSelectedRuleId] = useState<string | null>(null);
  const [explanation, setExplanation] = useState("");
  const [showExplanation, setShowExplanation] = useState(false);

  const { setOpen } = useSidebar();
  const { setContext } = useChatCommands();

  const selectedRuleName = useMemo(() => {
    if (!data) return null;
    if (selectedRuleId === NEW_RULE_ID) return "New automation";
    if (selectedRuleId === NONE_RULE_ID) return "None";
    return data.find((r) => r.id === selectedRuleId)?.name ?? null;
  }, [data, selectedRuleId]);

  const handleRuleSelect = (ruleId: string | null) => {
    setSelectedRuleId(ruleId);
    setShowExplanation(true);
  };

  const handleSubmit = () => {
    if (!selectedRuleId) return;

    let input: string;

    if (selectedRuleId === CONST_NEW_RULE_ID) {
      input = explanation?.trim()
        ? `Create a new automation for emails like this: ${explanation.trim()}`
        : "Create a new automation for emails like this: ";
    } else if (selectedRuleId === CONST_NONE_RULE_ID) {
      input = explanation?.trim()
        ? `This email shouldn't have matched any automation because ${explanation.trim()}`
        : "This email shouldn't have matched any automation because ";
    } else {
      const rulePart = selectedRuleName
        ? `the "${selectedRuleName}" automation`
        : "a different automation";
      input = explanation?.trim()
        ? `This email should have matched ${rulePart} because ${explanation.trim()}`
        : `This email should have matched ${rulePart} because `;
    }

    const context: MessageContext = {
      type: "fix-rule",
      message: {
        id: message.id,
        threadId: message.threadId,
        snippet: message.snippet,
        textPlain: message.textPlain,
        textHtml: message.textHtml,
        headers: {
          from: message.headers.from,
          to: message.headers.to,
          subject: message.headers.subject,
          cc: message.headers.cc,
          date: message.headers.date,
          "reply-to": message.headers["reply-to"],
        },
        internalDate: message.internalDate,
      },
      results: results.map((r) => ({
        ruleName: r.rule?.name ?? null,
        systemType: r.rule?.systemType ?? null,
        reason: r.reason ?? "",
        matchMetadata: r.matchMetadata ?? serializeMatchReasons(r.matchReasons),
      })),
      expected:
        selectedRuleId === CONST_NEW_RULE_ID
          ? "new"
          : selectedRuleId === CONST_NONE_RULE_ID
            ? "none"
            : {
                id: selectedRuleId,
                name: selectedRuleName || "Unknown",
              },
    };
    setContext(context);

    setInput(input);
    setOpen((arr) => [...arr, "chat-sidebar"]);
    setIsModalOpen(false);

    // Reset state
    setSelectedRuleId(null);
    setExplanation("");
    setShowExplanation(false);
  };

  const handleClose = (open: boolean) => {
    setIsModalOpen(open);
    if (!open) {
      // Reset state when closing
      setSelectedRuleId(null);
      setExplanation("");
      setShowExplanation(false);
    }
  };

  return (
    <Dialog open={isModalOpen} onOpenChange={handleClose}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <MessageCircleIcon className="mr-2 size-4" />
          Fix
        </Button>
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>Improve Automations</DialogTitle>
        </DialogHeader>

        <LoadingContent loading={isLoading} error={error}>
          {data && !showExplanation ? (
            <RuleMismatch
              results={results}
              rules={data}
              onSelectExpectedRuleId={handleRuleSelect}
            />
          ) : data && showExplanation ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">
                  Selected automation:
                </span>
                <Badge variant="secondary">
                  {selectedRuleId === NEW_RULE_ID
                    ? "✨ New automation"
                    : selectedRuleId === NONE_RULE_ID
                      ? "❌ None"
                      : data.find((r) => r.id === selectedRuleId)?.name ||
                        "Unknown"}
                </Badge>
              </div>

              <div>
                <Label
                  name="explanation"
                  label="Why should this automation have been applied? (optional)"
                />
                <Textarea
                  id="explanation"
                  name="explanation"
                  className="mt-1"
                  rows={2}
                  value={explanation}
                  onChange={(e: ChangeEvent<HTMLTextAreaElement>) =>
                    setExplanation(e.target.value)
                  }
                  aria-describedby="explanation-help"
                  autoFocus
                />
                <p
                  id="explanation-help"
                  className="mt-1 text-xs text-muted-foreground"
                >
                  Providing an explanation helps the AI understand your intent
                  better
                </p>
              </div>

              <div className="flex justify-between gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    setShowExplanation(false);
                    setSelectedRuleId(null);
                    setExplanation("");
                  }}
                >
                  Back
                </Button>
                <Button onClick={handleSubmit}>Next</Button>
              </div>
            </div>
          ) : null}
        </LoadingContent>
      </DialogContent>
    </Dialog>
  );
}

function RuleMismatch({
  results,
  rules,
  onSelectExpectedRuleId,
}: {
  results: FixWithChatResult[];
  rules: RulesResponse;
  onSelectExpectedRuleId: (ruleId: string | null) => void;
}) {
  return (
    <div>
      <Label name="matchedRule" label="Matched:" />
      <div className="mt-1">
        {results.length > 0 ? (
          <ResultsDisplay results={results} />
        ) : (
          <p>No automation matched</p>
        )}
      </div>
      <div className="mt-4">
        <ButtonList
          title="Which automation did you expect it to match?"
          emptyMessage="You haven't created any automations yet!"
          items={[
            { id: NONE_RULE_ID, name: "❌ None" },
            { id: NEW_RULE_ID, name: "✨ New automation" },
            ...rules,
          ]}
          onSelect={onSelectExpectedRuleId}
          itemClassName="h-auto min-h-10 justify-start whitespace-normal text-wrap py-2 text-left"
        />
      </div>
    </div>
  );
}
