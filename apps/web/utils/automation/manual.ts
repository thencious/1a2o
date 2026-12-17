import "server-only";
import type { z } from "zod";
import type { manualRuleInput } from "@/utils/actions/workspace-rules.validation";
import { listMessages, writableBeeperChat } from "@/utils/beeper/service";
import { getTodoState } from "@/utils/todo/storage";
import { SafeError } from "@/utils/error";
import type { Logger } from "@/utils/logger";
import { boundTrigger, hotkeyTrigger, takesArgument } from "./activation";
import { getWorkflows } from "./workspace-store";
import { actionNames, inlineCommand, type RuleEvent } from "./workspace";
import { executeAction } from "./execute";
import { preparePrompt } from "./prepare";

type ManualInput = z.infer<typeof manualRuleInput>;

export async function runManualRule(
  userId: string,
  input: ManualInput,
  logger: Logger,
) {
  const config = await getWorkflows(userId, input.domain);
  const rule = config.rules.find((r) => r.id === input.id && r.enabled);
  if (!rule || config.revision !== input.revision)
    throw new SafeError("This rule changed. Refresh before running it.");
  const bound = boundTrigger(rule.trigger);
  if (
    bound
      ? !input.binding || input.binding !== rule.command
      : rule.trigger !== "agents.run" || input.binding
  )
    throw new SafeError("This rule cannot run from that trigger.");
  if (
    input.argument &&
    (!bound || hotkeyTrigger(rule.trigger) || !takesArgument(rule))
  )
    throw new SafeError("This trigger does not take additional text.");
  if (inlineCommand(rule))
    throw new SafeError("Use the selected conversation to run this rule.");
  const item: RuleEvent = bound
    ? await currentItem(userId, input, rule.name)
    : { id: input.requestId, title: rule.name, text: rule.name };
  if (input.argument) item.argument = input.argument;
  const prepare = preparePrompt(rule, item);
  const results: string[] = [];
  for (const [index, action] of rule.actions.entries()) {
    const result = await executeAction(
      userId,
      {
        source: input.domain,
        manual: true,
        selectedItem: bound,
        key: `${rule.id}-${index}`,
        name: rule.name,
        action,
        item,
        prepare,
      },
      logger,
    );
    results.push(result.detail ?? actionNames[action.kind]);
  }
  return { message: results.join(" · ") };
}

async function currentItem(
  userId: string,
  input: ManualInput,
  name: string,
): Promise<RuleEvent> {
  const { selection: source = {}, domain, argument, requestId: id } = input;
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
  if (domain === "messages") {
    if (!chatId) throw new SafeError("Open a conversation to run this rule.");
    const { chat } = await writableBeeperChat(userId, chatId);
    const latest =
      argument ||
      (await listMessages(userId, chatId)).items
        .filter((m) => !m.deleted && m.text)
        .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))[0]?.text ||
      "";
    return {
      id,
      chatId,
      title: chat.title || "Conversation",
      text: latest.slice(0, 16_000),
      sender: chat.title || "",
      network: chat.network,
      account: chat.accountID,
    };
  }
  if ((domain === "tasks" || domain === "notes") && itemId) {
    const record = (await getTodoState(userId, domain)).tasks.find(
      (t) => t.id === itemId,
    );
    if (!record) throw new SafeError("This selection is no longer available.");
    const at = Number((record.deadline as { at?: unknown } | undefined)?.at);
    return {
      id,
      itemId,
      title: record.title,
      text: argument || record.notes.slice(0, 16_000),
      start:
        Number.isFinite(at) && at > 0 ? new Date(at).toISOString() : undefined,
    };
  }
  return {
    id,
    itemId,
    mailboxId: source.mailboxId,
    title: title || argument?.slice(0, 250) || name,
    text: argument || text || title || "",
    email,
    sender,
    network,
    account,
    start,
    end,
  };
}
