"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { triggerDomain, type Workflow } from "@/utils/automation/workspace";
import { useSWRConfig } from "swr";
import { workflowsUrl } from "@/hooks/useWorkflows";
import { useCommandBindings } from "@/hooks/useCommandBindings";
import {
  consumeRuleDraftAction,
  runManualRuleAction,
} from "@/utils/actions/workspace-rules";
import {
  resolveMessageCommand,
  schedulerRule,
} from "@/utils/messages/commands";
import { getActionErrorMessage } from "@/utils/error";
import { toastError } from "@/components/Toast";

// The result belongs to this editor. Editing or closing it leaves a late
// result in the conversation's drafts and never changes an existing schedule.
export function useSchedulerInput(
  chatId: string,
  conversationId: string,
  value: string | null,
  change: (v: string) => void,
) {
  const { ready: data, load } = useCommandBindings("messages");
  const { mutate } = useSWRConfig();
  const field = useRef<HTMLTextAreaElement | null>(null);
  const version = useRef(0);
  const pending = useRef<symbol | null>(null);
  const destination = useRef({ chatId, conversationId });
  const [busy, setBusy] = useState(false);
  const [literal, setLiteral] = useState(false);
  const text = value ?? "";
  const [review, setReview] = useState<{
    rule: Workflow;
    revision: string;
    text: string;
    chatId: string;
    conversationId: string;
  }>();
  const currentReview =
    review &&
    review.text === text &&
    review.chatId === chatId &&
    review.conversationId === conversationId &&
    (!data || review.revision === data.owner(review.rule)?.revision)
      ? review
      : undefined;
  useLayoutEffect(() => {
    // A conversation switch can reuse the DOM node and even the same text.
    // Invalidate the edit before any earlier promise can consume a draft.
    if (
      destination.current.chatId === chatId &&
      destination.current.conversationId === conversationId
    )
      return;
    destination.current = { chatId, conversationId };
    version.current++;
    pending.current = null;
    setBusy(false);
    setLiteral(false);
    setReview(undefined);
  }, [chatId, conversationId]);
  const command =
    !literal &&
    !!text &&
    (text.startsWith("/") || !!resolveMessageCommand(text, data?.rules ?? []));
  function edit(text: string, literal = false) {
    version.current++;
    setReview(undefined);
    setLiteral(literal);
    change(text);
  }
  async function run(approved?: typeof review) {
    if (pending.current) return true;
    const input = field.current;
    if (!text || !input || literal) return false;
    if (data && !command) return false;
    const started = version.current;
    const unchanged = () =>
      input.isConnected &&
      field.current === input &&
      input.value === text &&
      started === version.current;
    const request = Symbol("scheduler input");
    pending.current = request;
    setBusy(true);
    try {
      const bindings = data ?? (await load());
      if (!unchanged()) return true;
      if (!bindings) throw new Error("Could not load automations. Try again.");
      const match = schedulerRule(text, bindings.rules, "review");
      if (!match) {
        if (
          !text.startsWith("/") &&
          !resolveMessageCommand(text, bindings.rules)
        )
          return false;
        throw new Error(
          "Use an enabled automation that returns text to this input. Start with a space for a literal message.",
        );
      }
      const config = bindings.owner(match.rule);
      if (!config) throw new Error("This automation changed. Try again.");
      if (
        match.rule.actions.some((action) => action.kind !== "general.input") &&
        (!approved ||
          approved !== currentReview ||
          approved.revision !== config.revision ||
          approved.rule.id !== match.rule.id)
      ) {
        setReview({
          rule: match.rule,
          revision: config.revision,
          text,
          chatId,
          conversationId,
        });
        return true;
      }
      setReview(undefined);
      const result = await runManualRuleAction({
        domain: triggerDomain(match.rule.trigger),
        origin: "messages",
        id: match.rule.id,
        revision: config.revision,
        binding: match.rule.command,
        argument: match.argument,
        requestId: crypto.randomUUID(),
        selection: {
          chatId,
          conversationId,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      });
      if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
      const drafts = result.data.outputs.filter(
        (out) => out.action === "general.input" && out.target === chatId,
      );
      const body = drafts.map((out) => out.text).join("\n");
      if (!body.trim())
        throw new Error(
          result.data.message || "This automation returned no text.",
        );
      if (body.length > 12_000)
        throw new Error(
          "The reply is too long for a scheduled message. It is available in conversation drafts.",
        );
      if (unchanged()) {
        edit(body, true);
        input.focus({ preventScroll: true });
        requestAnimationFrame(() => {
          if (input.isConnected && input.value === body)
            input.setSelectionRange(body.length, body.length);
        });
        await Promise.allSettled(
          drafts.map((draft) =>
            consumeRuleDraftAction({
              id: draft.id,
              action: "general.input",
              dismiss: false,
            }),
          ),
        );
      }
    } catch (error) {
      if (unchanged())
        toastError({
          description:
            error instanceof Error
              ? error.message
              : "Could not prepare a draft.",
        });
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setBusy(false);
      }
      mutate(`${workflowsUrl}?view=drafts`).catch(() => {});
    }
    return true;
  }
  return {
    field,
    edit,
    run,
    busy,
    command,
    review: currentReview && {
      rule: currentReview.rule,
      cancel: () => setReview(undefined),
      confirm: () => run(currentReview),
    },
  };
}
