"use client";
import { useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { useRuleDrafts, type RuleDraft } from "@/hooks/useWorkflows";
import { consumeRuleDraftAction } from "@/utils/actions/workspace-rules";
import { getActionErrorMessage } from "@/utils/error";

type Props = {
  domain: "messages" | "agents" | "calendars";
  target: string;
  alternatives?: { id: string; network: string }[];
  onUse: (draft: RuleDraft) => void | false | Promise<void>;
  disabled?: boolean;
  label?: string;
};

export function RuleDraftStrip({
  domain,
  target,
  alternatives,
  onUse,
  disabled,
  label = "Use draft",
}: Props) {
  const { data, mutate } = useRuleDrafts();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const drafts =
    data?.filter(
      (d) =>
        d.domain === domain &&
        (d.target === target || alternatives?.some((a) => a.id === d.target)),
    ) ?? [];
  if (!drafts.length) return null;
  async function handle(draft: RuleDraft, dismiss: boolean) {
    if (busy) return;
    setBusy(true);
    setFailure("");
    try {
      if (!dismiss && (await onUse(draft)) === false) return;
      const result = await consumeRuleDraftAction({
        id: draft.id,
        action: draft.action,
        dismiss,
      });
      if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
      await mutate((previous) => previous?.filter((d) => d.id !== draft.id), {
        revalidate: false,
      });
    } catch (e) {
      setFailure(
        e instanceof Error ? e.message : "Could not update this draft.",
      );
      await mutate().catch(() => {});
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="max-h-36 min-w-0 shrink-0 divide-y overflow-auto border-b bg-muted/30 text-xs">
      {drafts.map((draft) => (
        <div key={draft.id} className="flex min-w-0 items-start gap-1 p-1">
          <details className="group min-w-0 flex-1">
            <summary className="flex h-7 cursor-pointer items-center gap-1.5 px-1.5">
              <ChevronDown className="size-3.5 shrink-0 group-open:rotate-180" />
              <span className="truncate">
                <b>{draft.name}</b> ·{" "}
                {alternatives?.length
                  ? alternatives.find((a) => a.id === draft.target)?.network +
                    " · "
                  : ""}
                {draft.title ?? draft.text}
              </span>
            </summary>
            <p className="whitespace-pre-wrap break-words px-2 py-1">
              {draft.start && `${new Date(draft.start).toLocaleString()}\n`}
              {draft.text}
            </p>
          </details>
          <button
            type="button"
            className="h-7 shrink-0 rounded px-2 font-medium hover:bg-muted disabled:opacity-50"
            onClick={() => handle(draft, false)}
            disabled={busy || disabled}
          >
            {draft.action === "messages.later"
              ? "Schedule…"
              : draft.invite
                ? "Review"
                : label}
          </button>
          <button
            type="button"
            aria-label="Dismiss draft"
            className="grid size-7 shrink-0 place-items-center rounded hover:bg-muted"
            onClick={() => handle(draft, true)}
            disabled={busy}
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
      {failure && (
        <p role="alert" className="p-1 text-destructive">
          {failure}
        </p>
      )}
    </div>
  );
}
