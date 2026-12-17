import "server-only";
import { randomUUID } from "node:crypto";
import { assignRuleLabel } from "./local-rules-service";
import { addConversationContacts } from "@/utils/messages/add-contacts-service";
import { prepareConversationInvite } from "@/utils/messages/invite-service";
import { getTodoIntegration } from "@/utils/todo/integration-store";
import type { Preparation } from "./prepare";
import { z } from "zod";
import { writableBeeperChat } from "@/utils/beeper/service";
import {
  contactDetails,
  saveContactDetails,
} from "@/utils/contacts/save-details";
import { applyTaskAction } from "./task-action";
import { isMailOperation, taskPolicyKey } from "./action-catalog";
import { executeMailOperation } from "./mail-execution";
import { ruleMailbox, mailboxProvider } from "./mail-target";
import { SafeError } from "@/utils/error";
import type { Logger } from "@/utils/logger";
import { generateConversationDraft } from "@/utils/messages/reply-draft";

import { escapeHtml } from "@/utils/string";
import {
  appendWorkspaceItem,
  getTodoState,
  saveTodoState,
} from "@/utils/todo/storage";
import { commandText, sendAgentCommand } from "./agent-command";
import {
  actionProblem,
  expand,
  type Domain,
  type RuleEvent,
  type RuleAction,
} from "./workspace";
import { finishRun, hashId, reserveRun, type Run } from "./workspace-store";

export type Invocation = {
  source: Domain;
  manual?: boolean;
  selectedItem?: boolean;
  prepare?: Preparation;
  key: string;
  name: string;
  item: RuleEvent;
  action: RuleAction;
};

type Result = Pick<Run, "status" | "detail" | "draft">;
const done = (detail: string): Result => ({ status: "done", detail });
function needed(value: string | undefined, label: string) {
  if (!value?.trim()) throw new SafeError(`Missing ${label} for this item.`);
  return value.trim();
}

export function runId(input: Invocation) {
  return hashId(input.source, input.key, input.item.id);
}
export async function executeAction(
  userId: string,
  input: Invocation,
  logger: Logger,
) {
  const id = runId(input);
  const problem = actionProblem(input.action, input.source, input.manual);
  if (problem) throw new SafeError(problem);
  if (
    !(await reserveRun(userId, {
      id,
      source: input.source,
      name: input.name,
      title: input.item.title.slice(0, 250),
      action: input.action.kind,
      at: Date.now(),
      status: "running",
    }))
  )
    return { status: "duplicate" as const, detail: "Already handled." };
  try {
    const item = input.prepare ? await input.prepare(userId) : input.item;
    const result: Result = item
      ? await perform(userId, { ...input, item }, id, logger)
      : { status: "skipped", detail: "Prompt did not match" };
    await finishRun(userId, id, result);
    return result;
  } catch (error) {
    const detail =
      error instanceof SafeError
        ? error.message
        : "Could not complete this action. Check the destination before trying again.";
    await finishRun(userId, id, { status: "failed", detail });
    throw new SafeError(detail);
  }
}
async function perform(
  userId: string,
  input: Invocation,
  id: string,
  logger: Logger,
): Promise<Result> {
  const { source, action, item, manual, selectedItem } = input;
  const policy = taskPolicyKey(action.kind);
  if (policy) return applyTaskAction(userId, input, policy, logger);
  if (isMailOperation(action.kind))
    return executeMailOperation(userId, input, action.kind, id, logger);
  const now = Date.now();
  const title =
    expand(action.title, item)
      .replace(/[\r\n]+/g, " ")
      .slice(0, 250) || item.title.slice(0, 250);
  const text = expand(action.text, item);
  const target = action.target;
  switch (action.kind) {
    case "tasks.create":
    case "tasks.followup":
    case "notes.create": {
      const note = action.kind === "notes.create";
      const at = action.minutes ? now + action.minutes * 60_000 : undefined;
      await appendWorkspaceItem(
        userId,
        {
          id: `rule-${id}`,
          title: needed(title, "title"),
          notes: note ? `# ${title}\n\n${text}`.trimEnd() : text,
          createdAt: now,
          updatedAt: now,
          completedAt: null,
          ...(!note && { priority: action.priority ?? "important" }),
          ...(at && {
            deadlineOverride: true,
            deadline: {
              at,
              kind: "calendar",
              key: `rule:${id}`,
              anchor: now,
              source: "manual",
              expression: "Rule follow-up",
              parserVersion: 3,
            },
          }),
        },
        note ? "notes" : "tasks",
      );
      return done(note ? "Note created" : "Task created");
    }
    case "notes.append": {
      const state = await getTodoState(userId, "notes");
      const note = state.tasks.find((t) => t.id === target);
      if (!note) throw new SafeError("The destination note no longer exists.");
      note.notes = `${note.notes.trimEnd()}\n\n${needed(text, "note text")}`;
      note.updatedAt = now;
      note.ruleAppendHash = hashId(note.title, note.notes);
      await saveTodoState(userId, state.revision, state.tasks, "notes");
      return done(`Added to ${note.title}`);
    }
    case "mail.draft": {
      const account = await ruleMailbox(userId, target);
      const to = z.email().safeParse(expand(action.recipient, item));
      if (!to.success)
        throw new SafeError("No valid recipient email address was found.");
      const provider = await mailboxProvider(account, logger);
      await provider.createDraft({
        to: to.data,
        subject: needed(title, "subject"),
        messageHtml: escapeHtml(needed(text, "email body")).replace(
          /\n/g,
          "<br>",
        ),
      });
      return done("Email saved in Drafts");
    }
    case "messages.label":
    case "calendars.label": {
      const chat = action.kind === "messages.label";
      const destination = needed(
        target || (chat ? item.chatId : item.itemId),
        chat ? "conversation" : "calendar event",
      );
      const label = needed(action.label, "label");
      await assignRuleLabel(
        userId,
        chat ? "messages" : "calendars",
        destination,
        label,
      );
      return done(`Labeled as ${label}`);
    }
    case "contacts.extract": {
      const result = await addConversationContacts(
        userId,
        needed(target || item.chatId, "conversation"),
        action,
      );
      return done(`${result.created} new, ${result.updated} updated contacts`);
    }
    case "calendars.invite": {
      const chatId = needed(target || item.chatId, "conversation");
      await writableBeeperChat(userId, chatId);
      const { timezone } = await getTodoIntegration(userId);
      const invite = await prepareConversationInvite(
        userId,
        chatId,
        timezone,
        action,
      );
      return {
        status: "draft",
        detail: "Review invitation in Messages",
        draft: {
          target: chatId,
          invite,
          text:
            invite.kind === "email_request"
              ? invite.text
              : invite.proposal.title,
          start:
            invite.kind === "invitation"
              ? (invite.proposal.start ?? undefined)
              : undefined,
        },
      };
    }
    case "messages.later": {
      const chatId = needed(target || item.chatId, "conversation");
      await writableBeeperChat(userId, chatId);
      const body = item.argument || text || item.text;
      if (body.length > 12_000)
        throw new SafeError("This message is too long to schedule.");
      return {
        status: "draft",
        detail: "Choose a time in Messages",
        draft: {
          target: chatId,
          text: body,
          minutes: action.minutes ?? 60,
          scheduleId: randomUUID(),
        },
      };
    }
    case "messages.reply":
    case "messages.text": {
      const chatId = needed(target || item.chatId, "conversation");
      await writableBeeperChat(userId, chatId);
      const body =
        action.kind === "messages.reply"
          ? (
              await generateConversationDraft(
                userId,
                chatId,
                item.argument ?? "",
                action,
              )
            ).text
          : needed(text, "message");
      return {
        status: "draft",
        draft: { target: chatId, text: body },
        detail: "Ready in Messages",
      };
    }
    case "calendars.event": {
      const date = Date.parse(item.start ?? "");
      const start = new Date(
        (Number.isFinite(date) ? date : now) + (action.minutes ?? 60) * 60_000,
      ).toISOString();
      return {
        status: "draft",
        detail: "Review in Calendars",
        draft: {
          target: "calendar",
          title: needed(title, "event title"),
          text: text.slice(0, 20_000),
          start,
          duration: action.duration ?? 30,
        },
      };
    }
    case "contacts.save": {
      const email = z.email().safeParse(expand(action.recipient, item));
      if (!email.success)
        throw new SafeError("No valid contact email address was found.");
      await saveContactDetails(
        userId,
        contactDetails.parse({
          name: needed(expand(action.title, item), "contact name"),
          emails: [email.data],
          ...(text && { details: { Notes: [text.slice(0, 2000)] } }),
        }),
      );
      return done("Contact saved");
    }
    case "agents.draft":
    case "agents.send": {
      const thread = needed(target, "agent conversation");
      const prompt = await commandText(
        userId,
        action,
        source,
        item,
        logger,
        manual && !selectedItem,
      );
      if (action.kind === "agents.draft")
        return {
          status: "draft",
          detail: "Ready in Agents",
          draft: { text: prompt, target: thread },
        };
      await sendAgentCommand(userId, thread, prompt);
      return done("Command accepted by Codex");
    }
    default:
      throw new SafeError("This rule action is unavailable.");
  }
}
