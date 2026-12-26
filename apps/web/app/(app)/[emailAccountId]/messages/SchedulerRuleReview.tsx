"use client";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import { ActionName } from "@/components/RuleHelp";
import type { useSchedulerInput } from "./useSchedulerInput";

export function SchedulerRuleReview({
  review,
}: {
  review: ReturnType<typeof useSchedulerInput>["review"];
}) {
  if (!review) return null;
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) review.cancel();
      }}
    >
      <AlertDialogContent className="max-w-[min(26rem,calc(100vw-2rem))] rounded-xl">
        <AlertDialogHeader>
          <AlertDialogTitle className="whitespace-normal [overflow-wrap:anywhere]">
            Run “{review.rule.name}”?
          </AlertDialogTitle>
          <AlertDialogDescription>
            These extra actions run now. You can still edit the message before
            scheduling it.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ol className="max-h-[40dvh] list-inside list-decimal overflow-auto text-sm [overflow-wrap:anywhere]">
          {review.rule.actions.map(
            (action, index) =>
              action.kind !== "general.input" && (
                <li key={index}>
                  <ActionName action={action} source="messages" />
                  {action.recipient && ` · ${action.recipient}`}
                </li>
              ),
          )}
        </ol>
        <AlertDialogFooter>
          <AlertDialogCancel type="button">Cancel automation</AlertDialogCancel>
          <AlertDialogAction type="button" onClick={review.confirm}>
            Run all actions
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
