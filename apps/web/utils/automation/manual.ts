import "server-only";
import { contactProperties } from "./contact-fields";
import type { z } from "zod";
import type { manualRuleInput } from "@/utils/actions/workspace-rules.validation";
import { listMessages, writableBeeperChat } from "@/utils/beeper/service";
import { getTodoState } from "@/utils/todo/storage";
import { claimCooldowns } from "./cooldown-store";
import { describeCooldown } from "./cooldown";
import { SafeError } from "@/utils/error";
import type { Logger } from "@/utils/logger";
import {
  boundTrigger,
  highlightedContext,
  highlightTrigger,
  hotkeyTrigger,
  matchTypedAutomation,
  matchHotkeyRule,
  takesArgument,
} from "./activation";
import { conversationGroups } from "@/utils/messages/conversation-group-store";
import { getWorkflows, type Run } from "./workspace-store";
import { taskContext } from "./task-context";
import {
  actionNames,
  matchesFilters,
  triggerDomain,
  type Workflow,
  type RuleEvent,
} from "./workspace";
import { executeAction, runId, stepsFor } from "./execute";
import { preparePrompt } from "./prepare";
import { selectRuleActions, withLabelChoices } from "./rule-labels";
import { retainSteps } from "./events";
import { promptScope, threadScope } from "./prompt-scope";

type ManualInput = z.infer<typeof manualRuleInput>;

// Activation is validated separately. From here the preview and live input
// share one prompt and one ordered pipeline for the entire rule.
export function manualSteps(rule: Workflow, item: RuleEvent) {
  if (!matchesFilters(rule, item)) return [];
  const prepare = preparePrompt(rule, item);
  // A named destination may resolve to the current one. Use the same
  // action selection as automatic events once both identities are known.
  const plan = withLabelChoices(rule);
  const selected = selectRuleActions([plan], () => true, item).chosen.get(
    rule.id,
  );
  if (!selected) return [];
  const steps = stepsFor(plan.actions).map((step) => ({
    source: triggerDomain(rule.trigger),
    ruleId: rule.id,
    manual: true,
    selectedItem: rule.trigger !== "agents.run",
    key: `${rule.id}-${step.pipeline.index}`,
    name: rule.name,
    item,
    prepare,
    ...step,
  }));
  return retainSteps(steps, (s) => selected.has(s.pipeline.index));
}

export async function runManualRule(
  userId: string,
  input: ManualInput,
  logger: Logger,
) {
  const config = await getWorkflows(userId, input.domain);
  const rule = config.rules.find((r) => r.id === input.id && r.enabled);
  if (!rule || config.revision !== input.revision)
    throw new SafeError("This automation changed. Refresh before running it.");
  const bound = boundTrigger(rule.trigger);
  const highlight = highlightTrigger(rule.trigger);
  const fallback = rule.trigger === "all.slash";
  const selected = input.selection?.selection?.trim();
  if (input.origin && input.domain !== "all" && input.origin !== input.domain)
    throw new SafeError("Run this automation in its own tab.");
  const activated = bound
    ? !!input.binding && input.binding === rule.command
    : !input.binding &&
      ((highlight && !!selected) ||
        (fallback && !!input.argument?.trim()) ||
        rule.trigger === "agents.run");
  if (!activated)
    throw new SafeError("This automation cannot run from that trigger.");
  if (
    !fallback &&
    input.argument &&
    (!bound || hotkeyTrigger(rule.trigger) || !takesArgument(rule))
  )
    throw new SafeError("This trigger does not take additional text.");
  // The originating tab may have acquired a more specific binding since
  // the menu opened. Do not leak that input to the fallback on a stale client.
  if (input.domain === "all" && (fallback || bound)) {
    const local = input.origin
      ? (await getWorkflows(userId, input.origin)).rules
      : [];
    const available = [...local, ...config.rules];
    const submitted = fallback
      ? `/${input.argument}`
      : `${input.binding} ${input.argument ?? ""}`;
    const match = hotkeyTrigger(rule.trigger)
      ? matchHotkeyRule(input.binding!, available)
      : matchTypedAutomation(submitted, available)?.rule;
    if (match !== rule)
      throw new SafeError(
        "A more specific automation matches this input. Refresh before running it.",
      );
  }
  const item: RuleEvent =
    rule.trigger === "agents.run"
      ? { id: input.requestId, title: rule.name, text: rule.name }
      : await currentItem(userId, input, rule);
  item.argument = bound || fallback ? (input.argument ?? "") : undefined;
  item.selection = input.selection?.selection;
  if (highlight && selected) {
    // The selection is the item. Keep real IDs for targeted actions, but
    // never substitute the rest of the editor or thread for highlighted text.
    Object.assign(item, highlightedContext(selected));
  } else {
    item.input = input.selection?.input;
  }
  item.timezone =
    input.selection?.timezone ??
    Intl.DateTimeFormat().resolvedOptions().timeZone;
  item.now = new Date().toISOString();
  const results: string[] = [];
  const outputs: (NonNullable<Run["draft"]> & {
    id: string;
    action: Run["action"];
    dispatch?: true;
  })[] = [];
  const steps = manualSteps(rule, item);
  if (!steps.length)
    return {
      message: "The current item did not match the trigger filters.",
      outputs,
    };
  if (rule.cooldownMs) {
    const event = { trigger: rule.trigger, item };
    const now = Date.now();
    const remaining = (await claimCooldowns(userId, [{ rule, event }], now))
      .get(event)
      ?.get(rule.id);
    if (remaining)
      throw new SafeError(
        `This automation is on cooldown. Try again in ${describeCooldown(remaining - now)}.`,
      );
  }
  for (const invocation of steps) {
    const result = await executeAction(userId, invocation, logger, config);
    if (invocation.action.kind === "general.chat" && result.status === "done") {
      const { pipeline } = invocation;
      const text = pipeline.values[pipeline.index];
      if (typeof text === "string")
        outputs.push({
          id: runId(invocation),
          action: "general.chat",
          dispatch: true,
          target: item.chatId ?? "",
          text,
        });
    } else if (result.draft) {
      outputs.push({
        ...result.draft,
        id: runId(invocation),
        action: invocation.action.kind,
      });
    } else {
      results.push(result.detail ?? actionNames[invocation.action.kind]);
    }
  }
  return { message: results.join(" · "), outputs };
}

async function currentItem(
  userId: string,
  input: ManualInput,
  rule: Workflow,
): Promise<RuleEvent> {
  const { name } = rule;
  const { selection: source = {}, argument, requestId: id } = input;
  const domain = input.origin ?? input.domain;
  const highlight = highlightTrigger(rule.trigger);
  const {
    title,
    text,
    email,
    sender,
    network,
    account,
    start,
    end,
    itemId,
    chatId,
  } = source;
  if (domain === "messages" && (!highlight || chatId)) {
    if (!chatId)
      throw new SafeError("Open a conversation to run this automation.");
    const { chat } = await writableBeeperChat(userId, chatId);
    const conversationId = source.conversationId ?? chatId;
    if (conversationId !== chatId) {
      const groups = await conversationGroups(userId);
      if (
        !groups.some(
          (group) =>
            group.id === conversationId &&
            group.members.some((member) => member.id === chatId),
        )
      )
        throw new SafeError("This conversation changed. Open it again.");
    }
    // Scheduler and keyboard invocations may have no selected message. A
    // history request alone does not supply source text for deduplication.
    const readsHistory = threadScope(promptScope(domain, rule));
    const needsContent =
      !!rule.prompt?.trim() || rule.actions.some((a) => !!a.transform);
    const compareSource =
      rule.skipUnchanged ||
      rule.actions.some((a) => a.transform?.skipUnchanged);
    const latest =
      !highlight &&
      (!readsHistory || (compareSource && !argument)) &&
      !source.messageId &&
      !source.text &&
      (!argument || needsContent)
        ? (await listMessages(userId, chatId)).items
            .filter((m) => !m.deleted && m.text)
            .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))[0]
        : undefined;
    const original = source.text ?? latest?.text?.slice(0, 16_000) ?? "";
    return {
      id,
      chatId,
      conversationId,
      messageId: source.messageId ?? latest?.id,
      title: chat.title || "Conversation",
      text: argument || source.selection || source.input || original,
      sourceText: original,
      sender: chat.title || "",
      network: chat.network,
      account: chat.accountID,
    };
  }
  if (!highlight && (domain === "tasks" || domain === "notes") && itemId) {
    const state = await getTodoState(userId, domain);
    const record = state.tasks.find((t) => t.id === itemId);
    if (!record) throw new SafeError("This selection is no longer available.");
    return {
      ...taskContext(record, state.revision),
      id,
      text:
        argument ||
        source.selection ||
        source.input ||
        record.notes.slice(0, 16_000),
      sourceText: record.notes.slice(0, 16_000),
    };
  }
  return {
    id,
    itemId,
    ...(domain === "contacts" && contactProperties.parse(source)),
    mailboxId: source.mailboxId,
    messageId: source.messageId ?? (domain === "mail" ? itemId : undefined),
    eventId: source.eventId,
    calendarId: source.calendarId,
    connectionId: source.connectionId,
    etag: source.etag,
    calendarKey: source.calendarKey,
    title: title || argument?.slice(0, 250) || name,
    text: argument || source.selection || source.input || text || title || "",
    sourceText: text || title || "",
    email,
    sender,
    network,
    account,
    start,
    end,
    timing: start ? (start.includes("T") ? "Timed" : "All day") : undefined,
  };
}
