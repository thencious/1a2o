import "server-only";
import {
  ruleCheck,
  RuleChanged,
  DeliveryExpired,
  type RuleCheck,
  type RuleEligibility,
} from "./rule-execution";
import { setTimer } from "./timer-queue";
import { randomUUID } from "node:crypto";
import { assignRuleLabel } from "./label-store";
import { savePreparedContacts } from "@/utils/messages/add-contacts-service";

import { runPromptSteps, type Preparation } from "./prepare";
import { stepConversation } from "./prompt-scope";
import { z } from "zod";
import { sendMessage, writableBeeperChat } from "@/utils/beeper/service";
import {
  contactDetails,
  saveContactDetails,
} from "@/utils/contacts/save-details";
import { applyTaskAction, type TaskEditorResults } from "./task-action";
import { isMailOperation, taskPolicyKey, labelsSource } from "./action-catalog";
import { executeMailOperation } from "./mail-execution";
import { ruleMailbox, mailboxProvider } from "./mail-target";
import { actionMailbox } from "./mail-triggers";
import { SafeError } from "@/utils/error";
import type { Logger } from "@/utils/logger";
import { runAppFunction } from "./operation-service";
import { fieldText, promptFields } from "./operation-input";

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
import {
  finishRun,
  sourceStamp,
  readRuns,
  hashId,
  reserveRun,
  markDispatch,
  type Run,
  type WorkflowConfig,
} from "./workspace-store";

export type Invocation = {
  source: Domain;
  // Trusted, ephemeral provider context. Never serialized in a saved rule.
  delivery?: import("./mail-execution").MailDelivery;
  ruleId?: string;
  sequence?: object;
  occurrence?: string;
  labelEvent?: string;
  editor?: TaskEditorResults;
  calendarChoice?: import("./task-conflicts").CalendarChoice;
  conflict?: {
    prompt: import("@/utils/todo/calendar-types").CalendarPrompt;
    review: boolean;
  };
  options?: import("@/utils/todo/task-rules").TaskRule[];
  synced?: { labels?: string[] };
  manual?: boolean;
  selectedItem?: boolean;
  prepare?: Preparation;
  pipeline?: {
    values: unknown[];
    index: number;
    first?: boolean;
    last: boolean;
    cache?: { prepared?: RuleEvent | null };
  };
  background?: {
    retryAt?: number;
    eligible?: RuleEligibility;
    parentCheck?: RuleCheck;
    // A parent operation can need the result of even the last action again
    // until it has finished consuming all its child rules.
    retainUntil?: string;
  };
  key: string;
  name: string;
  item: RuleEvent;
  action: RuleAction;
};

type Effect = "write" | "read" | "replayable";
type BeforeCall = (kind?: Effect) => Promise<void>;

type Result = Pick<Run, "status" | "detail" | "draft"> & {
  value?: unknown;
  option?: import("@/utils/todo/task-rules").TaskRule;
  blocked?: boolean;
};
const done = (detail: string, value?: unknown): Result => ({
  status: "done",
  detail,
  value,
});

export function stepsFor(actions: RuleAction[]) {
  const values: unknown[] = [];
  const cache: { prepared?: RuleEvent | null } = {};
  return actions.map((action, index) => ({
    action,
    pipeline: { values, cache, index, last: index === actions.length - 1 },
  }));
}
function needed(value: string | undefined, label: string) {
  if (!value?.trim()) throw new SafeError(`Missing ${label} for this item.`);
  return value.trim();
}

// The scheduler's default fills an empty command. When a prompt wrote the
// message, use its output. Preview and delivery must resolve the same text.
export function actionText(action: RuleAction, item: RuleEvent) {
  const text = expand(action.text, item);
  if (action.kind !== "messages.later") return text;
  if (item.sourceTitle !== undefined) return text || item.text;
  return (
    item.argument || text || (item.argument === undefined ? item.text : "")
  );
}

export function textOutput(source: Domain, item: RuleEvent, text: string) {
  return {
    target:
      source === "messages" || (source === "all" && item.chatId)
        ? (item.chatId ?? "")
        : (item.itemId ?? ""),
    text: needed(text, "output"),
  };
}

export async function prepareActionItem(
  userId: string,
  input: Invocation,
  prepared: RuleEvent,
  {
    id,
    logger,
    check,
    mode,
  }: {
    id: string;
    logger: Logger;
    check?: RuleCheck;
    mode?: "preview";
  },
) {
  const { pipeline, action } = input;
  const steps = pipeline?.values.slice(0, pipeline.index) ?? [];
  const item: RuleEvent = {
    ...prepared,
    steps,
    requestId: randomUUID(),
    now: prepared.now ?? new Date().toISOString(),
    timezone:
      prepared.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
  if (action.transform) {
    const chat = stepConversation(action);
    const written = await runPromptSteps(
      userId,
      input.source,
      {
        ...item,
        requestId: id,
        ...(chat &&
          !mode && {
            chatId: chat,
            conversationId: chat,
            contextTime: undefined,
            time: undefined,
          }),
      },
      action.transform,
      ["write"],
      logger,
      { fields: promptFields([action]), step: action, check, mode },
    );
    if (!written) throw new SafeError("The prompt did not produce a result.");
    item.sourceTitle = written.sourceTitle;
    item.sourceText = written.sourceText;
    item.ai = written.ai;
    item.prepared = written.prepared;
    item.title = written.title;
    item.text = written.text;
  }

  return item;
}

export function runId(input: Invocation) {
  return hashId(input.source, input.key, input.occurrence ?? input.item.id);
}
export async function executeAction(
  userId: string,
  input: Invocation,
  logger: Logger,
  book?: WorkflowConfig,
) {
  const check = book ? ruleCheck(userId, book, input) : undefined;
  const id = runId(input);
  const pipeline = input.pipeline;
  // A second observer must not overtake the first while its lookup is
  // pending, or run a later write after an earlier step failed.
  if (
    pipeline &&
    pipeline.index > 0 &&
    !Object.hasOwn(pipeline.values, pipeline.index - 1)
  ) {
    // A finished chain has already discarded its private intermediate values.
    // Report its saved results without reopening any dependent action.
    const prior = input.background
      ? (await readRuns(userId)).find((r) => r.id === id)
      : undefined;
    if (prior) return duplicate(prior);
    return {
      status: "skipped" as const,
      detail: "An earlier action did not complete.",
      draft: undefined,
    };
  }
  const problem = actionProblem(input.action, input.source, input.manual);
  if (problem) throw new SafeError(problem);
  const parent = input.background?.retainUntil;
  const group = input.background
    ? (parent ??
      hashId(input.ruleId, input.source, input.occurrence ?? input.item.id))
    : undefined;
  const rule = book?.rules.find((row) => row.id === input.ruleId);
  const since = rule && book?.since[rule.id];
  const shared = rule?.skipUnchanged
    ? sourceStamp(rule, input.item, since)
    : undefined;
  const local =
    rule && input.action.transform?.skipUnchanged
      ? sourceStamp(rule, input.item, since, pipeline?.index ?? 0)
      : undefined;
  const reserved = await reserveRun(
    userId,
    {
      id,
      source: input.source,
      name: input.name,
      title: input.item.title.slice(0, 250),
      action: input.action.kind,
      at: Date.now(),
      status: "running",
    },
    !!input.background,
    [
      ...(shared && (pipeline?.first ?? !pipeline?.index) ? [shared] : []),
      ...(local ? [local] : []),
    ],
  );
  if (reserved !== true) {
    if (reserved.unchanged)
      return {
        status: "skipped" as const,
        detail: reserved.detail,
        draft: undefined,
      };
    const { checkpoint } = reserved;
    if (checkpoint?.option) input.options?.push(checkpoint.option);
    if (checkpoint && pipeline) {
      pipeline.values[pipeline.index] = checkpoint.value;
      if (pipeline.cache) pipeline.cache.prepared = checkpoint.prepared;
    }
    return duplicate(reserved);
  }
  // Preparation and explicitly idempotent writes can be retried. A failed
  // lookup is terminal but needs no uncertain-write marker in the journal.
  let effect: Effect | undefined;
  const beforeCall: BeforeCall = async (kind = "write") => {
    if (effect === "write") return;
    await check?.();
    if (kind === "write" && input.background) await markDispatch(userId, id);
    effect = kind;
  };
  try {
    if (input.prepare || input.action.transform) await check?.();
    const prepared =
      pipeline?.cache?.prepared !== undefined
        ? pipeline.cache.prepared
        : input.prepare
          ? await input.prepare(userId, logger, check)
          : input.item;
    // Keep caller-visible results private until validation and the journal
    // commit succeed. A cancelled rule must not leak a half-prepared result.
    const editor = input.editor && { ...input.editor };
    const conflict = input.conflict && { ...input.conflict };
    let consumed: string | undefined;
    let result: Result = { status: "skipped", detail: "Prompt did not match" };
    if (prepared) {
      const item = await prepareActionItem(userId, input, prepared, {
        id,
        logger,
        check,
      });
      if (item.prepared?.format === "task") consumed = item.prepared.data.group;
      result = await perform(
        userId,
        { ...input, item, editor, conflict },
        id,
        logger,
        beforeCall,
        check,
      );
      // Drafts, editor results and read-only functions have no write hook.
      if (!effect || effect === "read") await check?.();
    }
    // Store only unfinished chains in the private encrypted checkpoint.
    const { value, option, blocked, ...record } = result;
    const stepValue = value ?? result.draft ?? result.detail;
    const checkpoint =
      group &&
      pipeline &&
      (!pipeline.last || parent) &&
      (result.status === "done" || result.status === "draft" || !prepared)
        ? {
            group,
            value: stepValue,
            option,
            prepared: input.prepare ? prepared : undefined,
            at: Date.now(),
          }
        : parent
          ? undefined
          : group;
    await finishRun(
      userId,
      id,
      record,
      checkpoint,
      blocked && effect !== "write",
      consumed,
      [
        ...(shared && (!pipeline || pipeline.last) ? [shared] : []),
        ...(local ? [local] : []),
      ],
    );
    if (editor && input.editor) Object.assign(input.editor, editor);
    if (conflict && input.conflict) Object.assign(input.conflict, conflict);
    if (option) input.options?.push(option);
    if (
      pipeline &&
      (result.status === "done" || result.status === "draft" || !prepared)
    )
      pipeline.values[pipeline.index] = stepValue;
    return record;
  } catch (error) {
    if (error instanceof RuleChanged) {
      const expired = error instanceof DeliveryExpired;
      // As in retainSteps, an expired action is intentionally absent.
      // A missing slot would block even an unrelated later action.
      if (expired && pipeline) pipeline.values[pipeline.index] = undefined;
      const skipped = {
        status: "skipped" as const,
        detail: expired
          ? "The 24-hour delivery window closed during preparation."
          : "Automation changed during preparation.",
        draft: undefined,
      };
      await finishRun(userId, id, skipped, parent ? undefined : group);
      return skipped;
    }
    const detail =
      error instanceof SafeError
        ? error.message
        : "Could not complete this action. Check the destination before trying again.";
    const retryable = !effect || effect === "replayable";
    if (input.background?.retryAt && retryable) {
      const retry = {
        status: "retrying" as const,
        detail: `Preparation failed. Will retry after ${new Date(input.background.retryAt).toLocaleTimeString()}.`,
        draft: undefined,
      };
      await finishRun(userId, id, retry);
      return retry;
    }
    await finishRun(
      userId,
      id,
      { status: "failed", detail },
      parent ? undefined : group,
      retryable,
    );
    throw new SafeError(detail);
  }
}
function duplicate(prior: {
  status: Run["status"] | "unknown";
  detail?: string;
}) {
  return {
    status: "duplicate" as const,
    previousStatus: prior.status,
    detail: prior.detail ?? "Already handled.",
    draft: undefined,
  };
}

async function perform(
  userId: string,
  input: Invocation,
  id: string,
  logger: Logger,
  beforeWrite: BeforeCall,
  check?: RuleCheck,
): Promise<Result> {
  const { source, action, item, manual, selectedItem } = input;
  if (
    item.prepared?.format === "contacts" &&
    item.prepared.data.extractionError &&
    !(
      action.kind === "contacts.save" &&
      action.fromPrompt &&
      action.includeProfiles
    )
  )
    throw item.prepared.data.extractionError;
  if (isMailOperation(action.kind))
    return executeMailOperation(
      userId,
      input,
      action.kind,
      id,
      logger,
      beforeWrite,
    );
  const policy = taskPolicyKey(action.kind);
  if (policy || action.kind === "tasks.calendar")
    return applyTaskAction(
      userId,
      input,
      policy ?? "calendar",
      logger,
      beforeWrite,
      check,
    );
  const now = Date.now();
  const title =
    expand(action.title, item)
      .replace(/[\r\n]+/g, " ")
      .slice(0, 250) || item.title.slice(0, 250);
  const text = actionText(action, item);
  const target = action.target;
  switch (action.kind) {
    case "general.timer": {
      await beforeWrite();
      const alarm = await setTimer(userId, source, action.timer!, item, id);
      if (!alarm)
        return {
          status: "skipped",
          detail: "No applicable time for this item.",
        };
      return done(
        `${alarm.spec.name} · ${new Date(alarm.at).toLocaleString()}`,
        { id: alarm.id, at: new Date(alarm.at).toISOString() },
      );
    }
    case "general.chat":
      // Only a foreground activation can hand off directly to a composer.
      // Automatic events may contain untrusted text. Queue them for review.
      if (manual && selectedItem && input.pipeline?.last)
        return done("Prepared AI command", needed(text, "command"));
      return {
        status: "draft",
        detail: "Review AI command",
        draft: textOutput(source, item, text),
      };
    case "general.input":
    case "general.show":
      return {
        status: "draft",
        detail:
          action.kind === "general.input" ? "Ready to insert" : "Result ready",
        draft: textOutput(source, item, text),
      };
    case "general.operation": {
      const operation = await runAppFunction(
        userId,
        action,
        item,
        logger,
        beforeWrite,
      );
      if (operation.action)
        return perform(
          userId,
          {
            ...input,
            action: operation.action,
            calendarChoice: operation.calendarChoice,
          },
          id,
          logger,
          beforeWrite,
          check,
        );
      const { value, writes } = operation;
      const detail = `${action.operation!.name} completed`;
      if (!writes && (input.pipeline?.last ?? true))
        return {
          status: "draft",
          detail,
          draft: { target: "", text: fieldText(value).slice(0, 32_000) },
          value,
        };
      return done(detail, value);
    }
    case "tasks.create":
    case "notes.create": {
      const note = action.kind === "notes.create";
      const at = action.minutes ? now + action.minutes * 60_000 : undefined;
      await beforeWrite();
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
              expression: "Automation follow-up",
              parserVersion: 3,
            },
          }),
        },
        note ? "notes" : "tasks",
      );
      return done(note ? "Note created" : "Task created", {
        id: `rule-${id}`,
        title,
        text,
      });
    }
    case "notes.append": {
      const state = await getTodoState(userId, "notes");
      const noteId = target || (source === "notes" ? item.itemId : undefined);
      const note = state.tasks.find((t) => t.id === noteId);
      if (!note) throw new SafeError("The destination note no longer exists.");
      note.notes = `${note.notes.trimEnd()}\n\n${needed(text, "note text")}`;
      note.updatedAt = now;
      note.ruleAppendHash = hashId(note.title, note.notes);
      await beforeWrite();
      await saveTodoState(userId, state.revision, state.tasks, "notes");
      return done(`Added to ${note.title}`, {
        id: note.id,
        title: note.title,
        text,
      });
    }
    case "mail.draft": {
      const account = await ruleMailbox(
        userId,
        actionMailbox(source, action, item.mailboxId),
      );
      const to = z.email().safeParse(expand(action.recipient, item));
      if (!to.success)
        throw new SafeError("No valid recipient email address was found.");
      const provider = await mailboxProvider(account, logger);
      await beforeWrite();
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
      if (!(input.synced && labelsSource(action, source))) {
        await beforeWrite();
        await assignRuleLabel(
          userId,
          chat ? "messages" : "calendars",
          destination,
          label,
          ...(input.labelEvent ? [input.labelEvent] : []),
        );
      }
      return done(`Labeled as ${label}`);
    }
    case "calendars.invite": {
      const chatId = needed(target || item.chatId, "conversation");
      await writableBeeperChat(userId, chatId);
      if (
        item.prepared?.format !== "invitation" ||
        item.prepared.chatId !== chatId
      )
        throw new SafeError(
          "Prepare the invitation from the selected conversation.",
        );
      const data = item.prepared.data;
      const invite =
        data.kind === "email_request"
          ? {
              ...data,
              text: action.fallback!.trim(),
              proposal:
                action.offerInviteLink === false ? undefined : data.proposal,
            }
          : data;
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
          title: invite.proposal?.title,
          start: invite.proposal?.start ?? undefined,
        },
      };
    }
    case "messages.later": {
      const chatId = needed(target || item.chatId, "conversation");
      await writableBeeperChat(userId, chatId);
      if (text.length > 12_000)
        throw new SafeError("This message is too long to schedule.");
      return {
        status: "draft",
        detail: "Choose a time in Messages",
        draft: {
          target: chatId,
          text,
          minutes: action.minutes ?? 60,
          scheduleId: randomUUID(),
        },
      };
    }
    case "messages.send": {
      const chatId = needed(target || item.chatId, "conversation");
      const body = needed(text, "message");
      if (body.length > 12_000)
        throw new SafeError("This message is too long.");
      await beforeWrite();
      const sent = await sendMessage(userId, {
        chatId,
        text: body,
        requestId: hashId(userId, "automation-message", id),
      });
      return done("Message submitted", {
        chatId,
        id: sent.pendingMessageID,
      });
    }
    case "messages.text": {
      const chatId = needed(target || item.chatId, "conversation");
      await writableBeeperChat(userId, chatId);
      const body = needed(text, "message");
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
      if (action.fromPrompt) {
        if (item.prepared?.format !== "contacts")
          throw new SafeError("The prompt must return contact details.");
        await beforeWrite();
        const result = await savePreparedContacts(
          userId,
          item.prepared.data,
          !!action.includeProfiles,
        );
        const { created, updated, lines, profiles, warnings } = result;
        const summary = `${created} new, ${updated} updated contacts from ${lines} lines.`;
        const reason =
          created || updated
            ? ""
            : profiles
              ? "Participant contact information is already saved."
              : "No new attributable contact details found.";
        return done(
          [summary, reason, ...(warnings ?? [])].filter(Boolean).join(" "),
          result,
        );
      }
      const email = z.email().safeParse(expand(action.recipient, item));
      if (!email.success)
        throw new SafeError("No valid contact email address was found.");
      await beforeWrite();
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
      await beforeWrite();
      await sendAgentCommand(userId, thread, prompt);
      return done("Command accepted by Codex");
    }
    default:
      throw new SafeError("This automation action is unavailable.");
  }
}
