"use client";
import { useState } from "react";
import { slashOrigin, type SlashSubmit } from "@/utils/messages/slash-input";
import { ChevronDown, ChevronUp, Copy, X } from "lucide-react";
import { consumeRuleDraftAction } from "@/utils/actions/workspace-rules";
import { useRuleDrafts, type RuleDraft } from "@/hooks/useWorkflows";
import type { Domain } from "@/utils/automation/workspace";
import { toastError, toastSuccess } from "@/components/Toast";

export function RuleResults({
  domain,
  submit,
}: {
  domain: Domain;
  submit: SlashSubmit;
}) {
  const { data, mutate } = useRuleDrafts();
  const [minimized, setMinimized] = useState(false);
  const [busy, setBusy] = useState("");
  const results =
    data?.filter(
      (d) =>
        (d.source === domain || d.source === "all") && d.domain === "general",
    ) ?? [];
  if (!results.length) return null;
  async function dismiss(draft: RuleDraft) {
    setBusy(draft.id);
    try {
      const result = await consumeRuleDraftAction({
        id: draft.id,
        action: draft.action,
        dismiss: true,
      });
      if (!result?.data) throw new Error("Could not dismiss the result.");
      await mutate((previous) => previous?.filter((d) => d.id !== draft.id), {
        revalidate: false,
      });
    } catch {
      toastError({ description: "Could not dismiss the result." });
      await mutate().catch(() => {});
    } finally {
      setBusy("");
    }
  }
  return (
    <aside
      aria-label="Automation results"
      data-slash-ignore=""
      className="fixed bottom-4 right-4 z-50 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border bg-popover text-sm shadow-lg"
    >
      <button
        type="button"
        aria-expanded={!minimized}
        onClick={() => setMinimized(!minimized)}
        className="flex w-full items-center justify-between gap-4 px-3 py-2 text-xs font-medium hover:bg-muted"
      >
        {results.length === 1
          ? "Automation result"
          : `${results.length} automation results`}
        {minimized ? (
          <ChevronUp className="size-4" />
        ) : (
          <ChevronDown className="size-4" />
        )}
      </button>
      {!minimized && (
        <div className="max-h-[min(45dvh,26rem)] w-80 max-w-full divide-y overflow-auto border-t">
          {results.map((d) => (
            <section key={d.id} className="p-3">
              <div className="flex items-center gap-1">
                <strong className="min-w-0 flex-1 truncate font-medium">
                  {d.name}
                </strong>
                {d.action === "general.chat" && (
                  <button
                    type="button"
                    className="rounded-md px-2 py-1 text-xs hover:bg-muted"
                    disabled={!!busy}
                    onClick={(event) => {
                      const context = slashOrigin(
                        event.currentTarget,
                        location.pathname,
                      );
                      if (
                        submit(
                          d.text.startsWith("/") ? d.text : `/${d.text}`,
                          context,
                        )
                      )
                        return dismiss(d);
                      else
                        toastError({
                          description: "Chat is busy. Try again shortly.",
                        });
                    }}
                  >
                    Run in Chat
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Copy result"
                  title="Copy result"
                  className="grid size-7 shrink-0 place-items-center rounded-md hover:bg-muted"
                  onClick={() =>
                    navigator.clipboard.writeText(d.text).then(
                      () => toastSuccess({ description: "Result copied." }),
                      () =>
                        toastError({
                          description: "Select the text to copy it.",
                        }),
                    )
                  }
                >
                  <Copy className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label="Dismiss result"
                  disabled={!!busy}
                  className="grid size-7 shrink-0 place-items-center rounded-md hover:bg-muted"
                  onClick={() => dismiss(d)}
                >
                  <X className="size-4" />
                </button>
              </div>
              <p className="mt-1 select-text whitespace-pre-wrap [overflow-wrap:anywhere]">
                {d.text}
              </p>
            </section>
          ))}
        </div>
      )}
    </aside>
  );
}
