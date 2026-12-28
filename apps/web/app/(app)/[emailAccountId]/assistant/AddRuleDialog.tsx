"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { useAction } from "next-safe-action/hooks";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  draftRuleInput,
  type DraftRuleInput,
} from "@/utils/actions/workspace-rules.validation";
import { SparklesIcon } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { draftWorkspaceRuleAction } from "@/utils/actions/workspace-rules";
import type { EditorRule } from "@/utils/automation/rule-editor";
import { getActionErrorMessage } from "@/utils/error";

export function AddRuleDialog({
  disabled,
  onDraft,
}: {
  disabled: boolean;
  onDraft: (rule: EditorRule) => void;
}) {
  const [open, setOpen] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    formState: { isValid },
  } = useForm<DraftRuleInput>({
    resolver: zodResolver(draftRuleInput),
    defaultValues: { prompt: "" },
    mode: "onChange",
  });
  const {
    execute,
    isExecuting,
    hasErrored,
    result,
    reset: resetAction,
  } = useAction(draftWorkspaceRuleAction, {
    onSuccess: ({ data }) => {
      setOpen(false);
      onDraft(data);
    },
  });

  function changeOpen(next: boolean) {
    // Invalidate any in-flight response before the next dialog can open.
    resetAction();
    reset();
    setOpen(next);
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          className="rounded-full"
          Icon={SparklesIcon}
          disabled={disabled}
        >
          Create with AI
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-w-lg p-5"
        data-slash-ignore=""
        aria-describedby={undefined}
      >
        <DialogTitle className="pr-6">Create an automation</DialogTitle>
        <form
          className="space-y-4"
          onSubmit={handleSubmit((input) => {
            if (!isExecuting) execute(input);
          })}
        >
          <Textarea
            aria-label="Describe your automation"
            rows={4}
            maxLength={4000}
            placeholder="When I finish a task, save its title and details in a new note."
            {...register("prompt")}
            readOnly={isExecuting}
            required
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
          />
          {hasErrored && (
            <p
              role="alert"
              className="text-sm text-destructive dark:text-rose-400"
            >
              {getActionErrorMessage(
                result,
                "Could not draft this automation. Try again.",
              )}
            </p>
          )}
          <div className="flex items-center justify-end gap-2">
            <Button
              size="sm"
              variant="ghost"
              type="button"
              onClick={() => changeOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              loading={isExecuting}
              disabled={isExecuting || !isValid}
            >
              {isExecuting ? "Drafting…" : "Review automation"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
