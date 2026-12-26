"use client";
import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { WorkspaceAlert } from "@/components/workspace/WorkspaceAlerts";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
} from "@/components/ui/dialog";
import { useWorkflows } from "@/hooks/useWorkflows";
import { reviewRulePromptAction } from "@/utils/actions/workspace-rules";
import {
  type ReviewRequest,
  requestPromptReview,
} from "@/utils/automation/prompt-review";
import type { ReviewDecision } from "@/utils/actions/workspace-rules.validation";
import { ActionName } from "@/components/RuleHelp";
import { getActionErrorMessage } from "@/utils/error";

const explanations = {
  pending: "Checking your prompt…",
  unclear: "When should this automation run and what should it do?",
  confirm:
    "Please confirm that this automation can perform the action shown below.",
  unavailable:
    "The prompt check couldn’t finish. Try again when the AI is available.",
};
export function RulePromptReview({
  request: { domain, token, open },
  dismiss,
  active,
  later,
  ready,
}: {
  active: boolean;
  ready: (token: string) => void;
  later: (token: string) => void;
  request: ReviewRequest;
  dismiss: (token: string) => void;
}) {
  const { data, mutate, isValidating } = useWorkflows(domain);
  const [busy, setBusy] = useState("");
  const [revision, setRevision] = useState<string>();
  const [error, setError] = useState("");
  const rule = data?.rules.find((r) => r.promptReview?.token === token);
  const review = rule?.promptReview;
  useEffect(() => {
    if (data && !review && !isValidating) dismiss(token);
  }, [data, review, isValidating, dismiss, token]);
  useEffect(() => {
    if (open === undefined && review && review.state !== "pending")
      ready(token);
  }, [open, ready, review, token]);
  if (!rule || !review || (review.state === "pending" && !open)) return null;
  const prompt = revision ?? rule.prompt ?? "";
  const changed = !!prompt.trim() && prompt.trim() !== rule.prompt?.trim();
  async function resolve(decision: ReviewDecision) {
    if (busy) return;
    setError("");
    setBusy(decision.type);
    try {
      const result = await reviewRulePromptAction({ domain, token, decision });
      if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
      await mutate(result.data, { revalidate: false });
      const next = result.data.rules.find(
        (r) => r.id === rule?.id,
      )?.promptReview;
      if (next) requestPromptReview(domain, next.token);
      dismiss(token);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not resolve this prompt.",
      );
      await mutate().catch(() => {});
    } finally {
      setBusy("");
    }
  }
  return (
    <>
      {review.state !== "pending" && (
        <WorkspaceAlert
          id={`prompt-${token}`}
          title={`Review automation “${rule.name}”`}
          description="This automation is off until you resolve its prompt."
          variant="warning"
          requiresResolution
          action={
            <button
              type="button"
              className="underline"
              onClick={() => requestPromptReview(domain, token, true)}
            >
              Review prompt
            </button>
          }
        />
      )}
      <Dialog
        open={active}
        onOpenChange={(v) => {
          if (!v && !busy) later(token);
        }}
      >
        <DialogContent
          data-slash-ignore=""
          className="max-h-[90dvh] max-w-lg overflow-auto"
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 pr-4">
              <TriangleAlert className="size-5 shrink-0 text-attention" />
              Review automation prompt
            </DialogTitle>
            <DialogDescription>
              {review.question || explanations[review.state]}
            </DialogDescription>
          </DialogHeader>
          <div className="min-w-0 space-y-1 text-sm [overflow-wrap:anywhere]">
            <p className="font-medium">{rule.name}</p>
            {review.state === "unclear" ? (
              <textarea
                aria-label="Automation prompt"
                className="block min-h-24 max-h-[40dvh] w-full resize-y rounded-lg border border-input bg-muted px-3 py-2 text-sm leading-relaxed text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                rows={4}
                maxLength={8000}
                value={prompt}
                disabled={!!busy}
                onChange={(e) => setRevision(e.target.value)}
              />
            ) : (
              <p className="max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3">
                {rule.prompt}
              </p>
            )}
            <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
              {rule.actions.map((action, index) => (
                <span key={index}>
                  {index > 0 && "→ "}
                  <ActionName action={action} source={domain} />
                </span>
              ))}
            </p>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {review.enable
              ? "This automation stays off until the review is complete."
              : "This automation will stay off."}
          </p>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={!!busy}
              onClick={() => later(token)}
            >
              Later
            </Button>
            {review.state === "unclear" && (
              <Button
                size="sm"
                disabled={!!busy || !changed}
                loading={busy === "revise"}
                onClick={() => resolve({ type: "revise", prompt })}
              >
                Save prompt
              </Button>
            )}
            {review.state === "unavailable" && (
              <Button
                size="sm"
                disabled={!!busy}
                loading={busy === "retry"}
                onClick={() => resolve({ type: "retry" })}
              >
                Retry
              </Button>
            )}
            {review.state === "confirm" && (
              <Button
                size="sm"
                disabled={!!busy}
                loading={busy === "confirm"}
                onClick={() => resolve({ type: "confirm" })}
              >
                {review.enable ? "Enable automation" : "Confirm"}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
