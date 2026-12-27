import { listMessages, sendMessage } from "@/utils/beeper/service";
import { hash } from "@/public/open-todo-zero/deadlines.js";
import { matchConditions } from "./rule-matching";
import { mailObservations, sentMailSince } from "./mail-event";
import type { EmailForAction } from "@/utils/ai/types";
import { prepareRuleSave } from "./prompt-review";
import { prepareTaskOutput } from "./task-output";
import { preparePrompt, runPromptSteps } from "./prepare";
import { checkRulePrompts, resolvePromptReview } from "./infer-prompt";
import { labelGroups, peersForLabel } from "./rule-labels";
import {
  assignRuleLabel,
  applyLabels,
  update as updateLabels,
  labelsForItem,
  path as labelFile,
  read as readLabels,
} from "./label-store";
import { commitPredictions } from "./classification-results";
import type { Observed } from "./events";
import { eligibleEvents } from "./events";
import { deliveryIssues, enqueueObserved } from "./event-queue";
import { drainObserved } from "./background";
import { actionCompletion } from "@/utils/ai-routing/dispatch";
import {
  prepareContactDetails,
  savePreparedContacts,
} from "@/utils/messages/add-contacts-service";
import { prepareConversationInvite } from "@/utils/messages/invite-service";
import {
  getLocalRules,
  saveClassification,
  setLocalRules,
  testRuleMatches,
} from "./local-rules-service";
import {
  getCalendarMonth,
  getMonthWriteTarget,
  saveMonthEvent,
} from "@/utils/calendar/month-service";
import { planDelivery, planEvents } from "./events";
import {
  getTodoIntegration,
  saveTaskRules,
  updateTodoIntegration,
} from "@/utils/todo/integration-store";
import { confirmTaskTitle, taskReadyForCalendar } from "./task-events";
import { taskSignals } from "@/utils/todo/task-signals";
import { timerPair } from "./timers";
import {
  acknowledgeTimers,
  alarmEvent,
  createAlarm,
  pendingTimers,
} from "./timer-queue";
import { separateDateInstructions, taskPolicy } from "@/utils/todo/task-rules";
import { analysisInstruction, taskCalendarRule } from "./task-workflows";
import { switchTrigger, workflowValue, updateEditorRule } from "./rule-editor";
import { saveRuleBook } from "@/utils/actions/workspace-rules.validation";
import { runManualRule } from "./manual";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, basename } from "node:path";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { createScopedLogger } from "@/utils/logger";
import {
  appendWorkspaceItem,
  getTodoState,
  saveTodoState,
} from "@/utils/todo/storage";
import {
  newAction,
  domains,
  allDefaults,
  commandDefaults,
  saveWorkflows,
  type RuleAction,
  type RuleEvent,
  type Workflow,
  type Domain,
  triggerDomain,
} from "./workspace";
import { blankWorkflow } from "./examples";
import { executeAction, type Invocation } from "./execute";
import { synchronizedRule } from "./upgrade";
import { saveLocalRules } from "./local-rules";
import { dispatchSynced, classifiedMessage } from "./apply-classification";
import {
  calendarWindow,
  snapshotEvents,
  primeSource,
  processObserved,
} from "./observe";
import {
  getWorkflows,
  savedGroupNames,
  labelRulesFor,
  compareSnapshot,
  workspaceFile,
  reserveRun,
  markDispatch,
  hashId,
  saveWorkflowConfig,
  readRuns,
  takeDraft,
} from "./workspace-store";

import {
  readEncryptedJson,
  writeEncryptedJson,
} from "@/utils/storage/encrypted-json";
import { sendAgentCommand } from "./agent-command";
import { conversationContext, mailMatchHistory, tabContext } from "./context";

const fixture = vi.hoisted(() => ({ root: "" }));
vi.mock("./label-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./label-store")>()),
  assignRuleLabel: vi.fn(),
}));
vi.mock("@/utils/messages/invite-service", () => ({
  prepareConversationInvite: vi.fn(async () => ({
    kind: "email_request",
    text: "What email should I use?",
    proposal: {
      title: "Project meeting",
      description: "",
      guests: [],
      candidateEmails: [],
      start: "2026-11-10T18:00:00.000Z",
      end: "2026-11-10T19:00:00.000Z",
      location: "",
      mode: "online",
      conference: "google_meet",
      hasMeetingUrl: false,
      warnings: [],
    },
  })),
}));
vi.mock("@/utils/messages/add-contacts-service", () => ({
  prepareContactDetails: vi.fn(async () => ({
    extraction: { contacts: [{ name: "Sam" }] },
  })),
  savePreparedContacts: vi.fn(async () => ({
    created: 1,
    updated: 2,
    lines: 1,
  })),
}));
vi.mock("@/utils/ai-routing/dispatch", () => ({ actionCompletion: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/utils/local-workspace", () => ({
  localWorkspaceRoot: () => fixture.root,
}));
vi.mock("@/utils/encryption", () => ({
  encryptToken: (value: string) =>
    `v1:${Buffer.from(value).toString("base64")}`,
  decryptToken: (value: string) =>
    Buffer.from(value.replace(/^v1:/, ""), "base64").toString(),
}));
vi.mock("@/utils/email/provider", () => ({ createEmailProvider: vi.fn() }));
vi.mock("@/utils/prisma", () => ({ default: {} }));
vi.mock("@/utils/calendar/month-service", () => ({
  getCalendarMonth: vi.fn(),
  getMonthWriteTarget: vi.fn(),
  saveMonthEvent: vi.fn(),
}));
vi.mock("@/utils/contacts/directory", () => ({ contactDirectory: vi.fn() }));
vi.mock("@/utils/contacts/save-details", () => ({
  contactDetails: {},
  saveContactDetails: vi.fn(),
}));
vi.mock("@/utils/beeper/service", () => ({
  sendMessage: vi.fn(async () => ({
    pendingMessageID: "pending-one",
    chatID: "one",
  })),
  writableBeeperChat: vi.fn(async () => ({ chat: { title: "Selected chat" } })),
  listMessages: vi.fn(async () => ({
    items: [{ text: "Client project", time: "2026-12-14T10:00:00Z" }],
  })),
}));
vi.mock("./context", () => ({
  conversationContext: vi.fn(async () => [{ text: "Prior message" }]),
  mailMatchHistory: vi.fn(async () => [
    { from: "old@example.test", date: "2026-12-01", content: "Earlier terms" },
  ]),
  tabContext: vi.fn(async () => ({})),
}));
vi.mock("./agent-command", () => ({
  commandText: vi.fn(async () => "Fixed instruction"),
  sendAgentCommand: vi.fn(),
}));
vi.mock("@/utils/todo/storage", () => ({
  assertTodoOwner: vi.fn(),
  appendWorkspaceItem: vi.fn(),
  getTodoState: vi.fn(),
  saveTodoState: vi.fn(),
}));

const user = "owner",
  logger = createScopedLogger("workspace-rule-test");
const item: RuleEvent = {
  id: "new-1",
  title: "Roadmap",
  text: "Review before Friday",
  chatId: "chat",
};
const invoke = (action: RuleAction): Invocation => ({
  key: "demo",
  source: "messages",
  action,
  item,
  name: "Follow up",
});

beforeEach(async () => {
  vi.clearAllMocks();
  vi.mocked(actionCompletion).mockReset();
  vi.stubEnv("LOCAL_BEEPER_OWNER_ID", user);
  fixture.root = await mkdtemp(join(tmpdir(), "workspace-rules-test-"));
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  if (
    dirname(fixture.root) === tmpdir() &&
    basename(fixture.root).startsWith("workspace-rules-test-")
  )
    await rm(fixture.root, { recursive: true, force: true });
});

describe("saved commands", () => {
  it("loads the owner's new command configuration, rejects stale writes and does not fall back to a disabled action", async () => {
    expect(
      (await getWorkflows(user, "messages")).rules.filter((r) => r.command),
    ).toEqual(commandDefaults);
    const next = saveWorkflows.parse({
      domain: "messages",
      revision: "initial",
      enabled: true,
      rules: commandDefaults.map((r) =>
        r.command === "/draft"
          ? {
              ...r,
              command: "/write",
              prompt: "One sentence.",
              historyLimit: 7,
            }
          : { ...r, enabled: false },
      ),
    });
    const saved = await saveWorkflowConfig(user, next);
    await expect(saveWorkflowConfig(user, next)).rejects.toThrow(
      /another window/,
    );
    const invocation = {
      domain: "messages" as const,
      id: "command-draft",
      binding: "/write",
      argument: "In Spanish",
      selection: { chatId: "chat" },
      requestId: crypto.randomUUID(),
      revision: saved.revision,
    };
    answer({ title: "Respuesta", text: "De acuerdo." });
    const result = await runManualRule(user, invocation, logger);
    expect(result.outputs).toMatchObject([
      { target: "chat", text: "De acuerdo.", action: "general.input" },
    ]);
    expect(conversationContext).toHaveBeenCalledWith(user, "chat", {
      scope: "lines",
      historyLimit: 7,
      before: undefined,
    });
    const req = vi.mocked(actionCompletion).mock.calls[0][2];
    expect(
      JSON.parse(JSON.parse(String(req.body)).messages[1].content),
    ).toMatchObject({ prompt: "One sentence.", argument: "In Spanish" });
    await expect(
      runManualRule(user, { ...invocation, binding: "/draft" }, logger),
    ).rejects.toThrow();
    await expect(
      runManualRule(
        user,
        { ...invocation, id: "command-later", binding: "/later" },
        logger,
      ),
    ).rejects.toThrow();
    await expect(
      runManualRule(
        user,
        { ...invocation, binding: "/add", id: "command-add" },
        logger,
      ),
    ).rejects.toThrow();
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    expect((await readRuns(user))[0]).toMatchObject({
      status: "draft",
      title: "Selected chat",
    });
    await expect(
      runManualRule("another-user", invocation, logger),
    ).rejects.toThrow();
  });
});

describe("skip unchanged source text", () => {
  it("checks the latest source for a scheduler command with no supplied message", async () => {
    const rule = { ...commandDefaults[2], skipUnchanged: true };
    const book = await replaceRules("messages", [rule]);
    const run = () =>
      runManualRule(
        user,
        {
          domain: "messages",
          id: rule.id,
          revision: book.revision,
          binding: rule.command!,
          requestId: crypto.randomUUID(),
          selection: { chatId: "one" },
        },
        logger,
      );
    answer({ title: "First", text: "First" });
    answer({ title: "Changed", text: "Changed" });
    expect((await run()).outputs[0].text).toBe("First");
    expect((await run()).outputs).toEqual([]);
    vi.mocked(listMessages).mockResolvedValueOnce({
      items: [
        {
          chatId: "one",
          id: "m2",
          text: "Another project",
          sender: "Client",
          time: "2026-12-15T10:00:00Z",
          deleted: false,
          outgoing: false,
          attachments: [],
        },
      ],
      cursor: null,
      hasMore: false,
    });
    expect((await run()).outputs[0]?.text).toBe("Changed");
    expect(actionCompletion).toHaveBeenCalledTimes(2);
  });
  it.each([
    "shared",
    "step",
  ])("remembers only a successful %s prompt for one item and always runs with new instructions", async (position) => {
    const shared = position === "shared";
    const rule: Workflow = {
      ...blankWorkflow("messages"),
      id: "tidy",
      name: "Tidy",
      enabled: true,
      trigger: "messages.command",
      command: "tidy",
      arguments: true,
      filters: [],
      ...(shared
        ? { prompt: "Tidy up", promptSteps: ["write"], skipUnchanged: true }
        : {}),
      actions: [
        {
          ...newAction("general.input"),
          ...(!shared
            ? { transform: { prompt: "Tidy up", skipUnchanged: true } }
            : {}),
        },
      ],
    };
    const book = await replaceRules("messages", [rule]);
    const run = (text: string, chatId = "one", argument?: string) =>
      runManualRule(
        user,
        {
          id: rule.id,
          domain: "messages",
          binding: "tidy",
          revision: book.revision,
          requestId: crypto.randomUUID(),
          selection: { chatId, text },
          argument,
        },
        logger,
      );
    answer({ bad: "invalid" });
    await expect(run("A")).rejects.toThrow(/invalid/);
    for (const text of [
      "A",
      "same title on other item",
      "B",
      "A again",
      "first instruction",
      "second instruction",
    ])
      answer({ title: "Tidy", text });
    expect((await run("A")).outputs[0].text).toBe("A");
    expect((await run("A")).outputs).toEqual([]);
    expect((await run("A", "two")).outputs[0].text).toBe(
      "same title on other item",
    );
    expect((await run("B")).outputs[0].text).toBe("B");
    expect((await run("A")).outputs[0].text).toBe("A again");
    expect((await run("A", "one", "brief")).outputs[0].text).toBe(
      "first instruction",
    );
    expect((await run("A", "one", "brief")).outputs[0].text).toBe(
      "second instruction",
    );
    expect(actionCompletion).toHaveBeenCalledTimes(7);
  });
  it("does not mark an unfinished action chain as completed or spend another call on the next unchanged occurrence", async () => {
    const rule: Workflow = {
      ...blankWorkflow("notes"),
      name: "New note",
      enabled: true,
      trigger: "notes.changed",
      prompt: "Only if it is a plan",
      promptSteps: ["match"],
      matchPolicy: "all",
      skipUnchanged: true,
      actions: [newAction("tasks.create"), newAction("notes.create")],
    };
    const book = await replaceRules("notes", [rule]);
    const now = Date.now() + 100;
    const plan = (id: string, text = "Project") =>
      planEvents(
        user,
        book,
        [
          {
            trigger: rule.trigger,
            item: { id, itemId: "n1", title: "Plan", text, time: now },
          },
        ],
        now,
      );
    answer({ results: [{ id: "0", ruleIds: [rule.id] }] });
    const first = await plan("first");
    expect(first).toHaveLength(2);
    await executeAction(user, first[0], logger, book);
    answer({ results: [{ id: "0", ruleIds: [rule.id] }] });
    expect(await plan("unfinished")).toHaveLength(2);
    await executeAction(user, first[1], logger, book);
    expect(await plan("unchanged")).toHaveLength(0);
    expect(actionCompletion).toHaveBeenCalledTimes(2);
    answer({ results: [{ id: "0", ruleIds: [rule.id] }] });
    expect(await plan("changed", "Updated")).toHaveLength(2);
  });
});

describe("prompt selection across the pipeline", () => {
  it.each([
    { historyLimit: 0 },
    { scope: "item" as const },
  ])("separates item-only conditions from the normal thread batch for %o", async (scope) => {
    const base: Workflow = {
      ...blankWorkflow("messages"),
      id: "ordinary",
      name: "Ordinary",
      trigger: "messages.received",
      prompt: "Is this work?",
      promptSteps: ["match"],
      matchPolicy: "all",
      actions: [{ kind: "messages.label", label: "Work" }],
    };
    const rules = [base, { ...base, ...scope, id: "current", name: "Current" }];
    const page = [
      {
        trigger: base.trigger,
        item,
        synced: {
          revision: "1",
          fingerprint: "key",
          context: "Earlier message for default only",
        },
      },
    ];
    answer({ results: [{ id: "0", ruleIds: [] }] });
    answer({ results: [{ id: "0", ruleIds: [] }] });
    const [decision] = await matchConditions(user, rules, page, {
      mode: "preview",
    });
    expect(decision.failure).toBeUndefined();
    const requests = vi
      .mocked(actionCompletion)
      .mock.calls.map((c) =>
        JSON.parse(JSON.parse(String(c[2].body)).messages[1].content),
      );
    expect(requests).toHaveLength(2);
    expect(
      JSON.stringify(
        requests.find((r) => JSON.stringify(r).includes('"ordinary"')),
      ),
    ).toContain("Earlier message for default only");
    const isolated = JSON.stringify(
      requests.find((r) => JSON.stringify(r).includes('"current"')),
    );
    expect(isolated).toContain(item.text);
    expect(isolated).not.toContain("Earlier message for default only");
  });
  it("uses exactly the selected evidence for a contact result and for a condition", async () => {
    const lines = [
      {
        id: "1",
        senderId: "p",
        sender: "Pat",
        text: "hi",
        outgoing: false,
        time: new Date(1000).toISOString(),
      },
    ];
    vi.mocked(conversationContext).mockResolvedValueOnce(lines);
    answer({ matches: true });
    const saved: Workflow = {
      ...commandDefaults[0],
      scope: "thread",
      historyLimit: 1,
      context: ["contacts"],
      promptSteps: ["match", "write"],
    };
    const output = await preparePrompt(saved, {
      ...item,
      argument: "Only Pat",
    })!(user, logger);
    expect(output?.prepared?.format).toBe("contacts");
    expect(conversationContext).toHaveBeenCalledTimes(1);
    const req = vi.mocked(actionCompletion).mock.calls[0][2];
    expect(
      JSON.parse(JSON.parse(String(req.body)).messages[1].content),
    ).toMatchObject({ argument: "Only Pat", transcript: [{ text: "hi" }] });
    expect(prepareContactDetails).toHaveBeenCalledWith(
      user,
      "chat",
      expect.objectContaining({ history: lines, argument: "Only Pat" }),
    );
    expect(tabContext).toHaveBeenCalledTimes(1);
  });
  it("respects item-only on an invitation instead of defaulting to 50 lines", async () => {
    const saved: Workflow = {
      ...commandDefaults[1],
      scope: "item",
      historyLimit: undefined,
    };
    await preparePrompt(saved, item)!(user, logger);
    expect(conversationContext).not.toHaveBeenCalled();
    expect(prepareConversationInvite).toHaveBeenCalledWith(
      user,
      "chat",
      expect.any(String),
      expect.objectContaining({
        history: [expect.objectContaining({ text: item.text })],
      }),
    );
  });
  it("lets a step use extra tabs and a different source window", async () => {
    answer({ title: "Short", text: "OK" });
    const step: RuleAction = {
      ...newAction("general.input"),
      transform: {
        prompt: "Rewrite",
        scope: "tab",
        historyLimit: 6,
        context: ["mail", "messages"],
      },
    };
    await executeAction(user, invoke(step), logger);
    expect(conversationContext).not.toHaveBeenCalled();
    expect(tabContext).toHaveBeenCalledWith(
      user,
      expect.arrayContaining(["messages", "mail"]),
      logger,
      { domain: "messages", limit: 6 },
    );
  });
  it("ignores live data in a preview and rejects a missing thread in a real run", async () => {
    const options = {
      prompt: "Check",
      scope: "thread" as const,
      context: ["notes" as const],
    };
    const source = { ...item, chatId: undefined };
    answer({ matches: true });
    await runPromptSteps(user, "messages", source, options, ["match"], logger, {
      mode: "preview",
    });
    await expect(
      runPromptSteps(user, "messages", source, options, ["match"], logger, {}),
    ).rejects.toThrow(/thread/i);
    expect(conversationContext).not.toHaveBeenCalled();
    expect(tabContext).not.toHaveBeenCalled();
    expect(actionCompletion).toHaveBeenCalledTimes(1);
  });
});
describe("trigger cooldown", () => {
  const rule: Workflow = {
    id: "follow-up",
    name: "Follow up",
    trigger: "messages.received",
    enabled: true,
    filters: [],
    cooldownMs: 1250,
    actions: [{ kind: "tasks.create" }],
  };
  const now = Date.parse("2026-12-26T23:59:59.990Z");
  const event = (id: string, chatId = "chat") => ({
    trigger: "messages.received" as const,
    item: { ...item, chatId, id, messageId: id },
  });
  const plan = (
    rows: ReturnType<typeof event>[],
    ms: number,
    rules = [rule],
    preview = false,
  ) =>
    planEvents(
      user,
      {
        revision: "r",
        enabled: true,
        since: Object.fromEntries(rules.map((r) => [r.id, 0])),
        rules,
      },
      rows,
      now + ms,
      preview,
    );
  it("holds only subsequent events in the same conversation for the exact interval", async () => {
    const first = event("one");
    const other = event("three", "other");
    expect(
      (await plan([first, event("two"), other], 0)).map((a) => a.item.id),
    ).toEqual(["one", "three"]);
    expect(await plan([event("four")], 1249)).toEqual([]);
    expect(await plan([event("four")], 1250)).toHaveLength(1);
  });
  it("keeps retries eligible without extending the hold and leaves previews read only", async () => {
    expect(await plan([event("preview")], 0, [rule], true)).toHaveLength(1);
    expect(await plan([event("a")], 1)).toHaveLength(1);
    expect(await plan([event("a")], 600)).toHaveLength(1);
    expect(await plan([event("b")], 1200)).toEqual([]);
    expect(await plan([event("b")], 1251)).toHaveLength(1);
  });
  it("isolates rules and bypasses the gate for disabled cooldowns", async () => {
    const rules = [
      rule,
      { ...rule, id: "other", cooldownMs: 250 },
      { ...rule, id: "all", cooldownMs: undefined },
    ];
    expect(await plan([event("a")], 0, rules)).toHaveLength(3);
    expect((await plan([event("b")], 250, rules)).map((s) => s.ruleId)).toEqual(
      ["other", "all"],
    );
    expect(
      await plan([event("c")], 251, [{ ...rule, cooldownMs: 0 }]),
    ).toHaveLength(1);
  });
  it("does not consume the interval for a rejected trigger condition", async () => {
    const filtered: Workflow = {
      ...rule,
      filters: [{ field: "title", operator: "equals", value: "Roadmap" }],
    };
    const no = event("no");
    no.item.title = "Other";
    expect(await plan([no], 0, [filtered])).toEqual([]);
    expect(await plan([event("ok")], 1, [filtered])).toHaveLength(1);
  });
  it("admits only one of two concurrent checks for the same chat", async () => {
    const pages = await Promise.all([
      plan([event("a")], 0),
      plan([event("b")], 0),
    ]);
    expect(pages.flat()).toHaveLength(1);
  });
  it("shares one interval across OR branches, isolated by selected item", async () => {
    const note: Workflow = {
      ...rule,
      trigger: "notes.created",
      orTriggers: ["notes.changed"],
    };
    const book = {
      revision: "notes",
      rules: [note],
      enabled: true,
      since: { [rule.id]: 0 },
    };
    const change = (id: string, itemId: string): Observed => ({
      trigger: "notes.changed",
      item: { id, itemId, title: "A", text: "body" },
    });
    const steps = await planEvents(
      user,
      book,
      [
        { ...change("1", "a"), trigger: "notes.created" },
        change("2", "a"),
        change("3", "b"),
      ],
      now,
    );
    expect(steps.map((s) => s.item.id)).toEqual(["1", "3"]);
  });
  it("shares a cooldown across mail direction without blocking other threads or inboxes", async () => {
    const mail: Workflow = {
      ...rule,
      trigger: "mail.received",
      orTriggers: ["mail.sent"],
    };
    const book = {
      revision: "inbox",
      rules: [mail],
      enabled: true,
      since: { [rule.id]: 0 },
    };
    const email = (
      id: string,
      threadId: string,
      mailboxId: string,
    ): Observed => ({
      trigger: "mail.received",
      item: {
        id,
        messageId: id,
        threadId,
        mailboxId,
        title: "hello",
        text: "text",
      },
    });
    const steps = await planEvents(
      user,
      book,
      [
        email("1", "a", "home"),
        { ...email("2", "a", "home"), trigger: "mail.sent" },
        email("3", "b", "home"),
        email("4", "a", "work"),
      ],
      now,
    );
    expect(steps.map((s) => s.item.id)).toEqual(["1", "3", "4"]);
  });
  it("limits a typed command in its current chat until the chosen time", async () => {
    const command: Workflow = {
      ...rule,
      trigger: "messages.command",
      command: "/copy",
      actions: [newAction("general.input")],
    };
    const config = await replaceRules("messages", [command]);
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const run = (chatId: string) =>
      runManualRule(
        user,
        {
          domain: "messages",
          id: command.id,
          requestId: crypto.randomUUID(),
          binding: command.command,
          selection: { chatId, text: "Details" },
          revision: config.revision,
        },
        logger,
      );
    expect((await run("x")).outputs[0].text).toBe("Details");
    await expect(run("x")).rejects.toThrow(/cooldown.*1s 250ms/);
    expect((await run("y")).outputs[0].text).toBe("Details");
    clock.mockReturnValue(now + 1250);
    expect((await run("x")).outputs[0].text).toBe("Details");
  });
  const label: Workflow = {
    ...rule,
    matchPolicy: "all",
    promptSteps: ["match"],
    scope: "item",
    prompt: "Is it work?",
    actions: [{ kind: "messages.label", label: "Work" }],
  };
  const match = (yes: boolean) =>
    answer({ results: [{ id: "0", ruleIds: yes ? [label.id] : [] }] });
  it("counts a negative match without another AI call for a new message during the interval", async () => {
    match(false);
    expect(await plan([event("a")], 0, [label])).toEqual([]);
    expect(await plan([event("b")], 1249, [label])).toEqual([]);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    match(true);
    expect(await plan([event("c")], 1250, [label])).toHaveLength(1);
    expect(actionCompletion).toHaveBeenCalledTimes(2);
  });
  function feeds(config: Awaited<ReturnType<typeof getWorkflows>>) {
    return {
      live: async (id: string, time: number) => {
        const incoming = event(id);
        await enqueueObserved(user, "messages", config, [
          { ...incoming, item: { ...incoming.item, time } },
        ]);
        await drainObserved(user, "messages", config, logger);
      },
      sync: (id: string, time: number) =>
        dispatchSynced(
          user,
          "messages",
          config,
          [
            {
              item: {
                id: "chat",
                version: new Date(time).toISOString(),
                text: "Review before…",
                title: item.title,
              },
              metadata: {
                messageId: id,
                chatId: "chat",
                time,
                text: item.text,
              },
              context: "Robin: Review before Friday",
            },
          ],
          logger,
        ),
    };
  }
  it.each([
    "sync",
    "live",
  ])("deduplicates both AI feeds with %s first, even without a cooldown", async (order) => {
    const { live, sync } = feeds(
      await replaceRules("messages", [
        { ...label, scope: "thread", historyLimit: 8, cooldownMs: undefined },
      ]),
    );
    const time = Date.now();
    match(true);
    if (order === "sync") {
      await sync("a", time);
      await live("a", time);
    } else {
      await live("a", time);
      await sync("a", time);
    }
    const state = await readLabels(user, "messages");
    expect(labelsForItem(state, "chat")).toEqual(["Work"]);
    expect(state.history).toHaveLength(1);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
  });
  it("catches up deferred labels while unrelated actions continue on every new message", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const { live, sync } = feeds(
      await replaceRules("messages", [
        label,
        { ...rule, id: "task", cooldownMs: undefined },
      ]),
    );
    match(false);
    await live("1", now);
    clock.mockReturnValue(now + 100);
    await live("2", now + 100);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(2);
    await sync("2", now + 100);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(now + 1250);
    match(true);
    await sync("2", now + 100);
    expect(actionCompletion).toHaveBeenCalledTimes(2);
    expect(labelsForItem(await readLabels(user, "messages"), "chat")).toEqual([
      "Work",
    ]);
    clock.mockReturnValue(now + 86_400_000 + 5000);
    await sync("2", now + 100);
    expect(actionCompletion).toHaveBeenCalledTimes(2);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(2);
  });
  it("does not record a false no-match or erase a label while its only rule is cooling down", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const { live, sync } = feeds(await replaceRules("messages", [label]));
    match(true);
    await live("a", now);
    clock.mockReturnValue(now + 50);
    await live("b", now + 50);
    const pending = await readLabels(user, "messages");
    expect(pending.history).toHaveLength(1);
    expect(labelsForItem(pending, "chat")).toEqual(["Work"]);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(now + 1250);
    match(true);
    await sync("b", now + 50);
    expect((await readLabels(user, "messages")).history).toHaveLength(2);
    expect(actionCompletion).toHaveBeenCalledTimes(2);
  });
  it("does not consume the first live event on old history or re-run cross-tab actions", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const task = { ...label, actions: rule.actions };
    const { live, sync } = feeds(await replaceRules("messages", [task]));
    await sync("past", now - 60_000);
    expect(actionCompletion).not.toHaveBeenCalled();
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    clock.mockReturnValue(now + 10);
    match(true);
    await live("new", now + 10);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
  });
  it("uses the saved classifier clock on upgrade and keeps old alternative filters distinct", async () => {
    vi.spyOn(Date, "now").mockReturnValue(now);
    const old = {
      ...label,
      scope: undefined,
      cooldownMs: undefined,
      trigger: "messages.synced",
    };
    const combined = {
      ...old,
      id: "alternative",
      filters: [{ field: "title", operator: "equals", value: "Alex" }],
      orTriggers: [
        {
          trigger: "messages.received",
          filters: [{ field: "title", operator: "equals", value: "Blair" }],
        },
      ],
    };
    await writeEncryptedJson(workspaceFile(user, "messages"), {
      revision: "v9",
      enabled: true,
      workflowVersion: 9,
      timerVersion: 1,
      syncRevision: "ok",
      rules: [old, combined],
      since: { [label.id]: 0, alternative: 0 },
    });
    await writeEncryptedJson(labelFile(user, "messages"), {
      results: {
        chat: {
          at: new Date(now - 1000).toISOString(),
          lastAttemptAt: new Date(now - 900).toISOString(),
        },
      },
    });
    const book = await getWorkflows(user, "messages");
    expect(book.rules[0]).toMatchObject({
      scope: "thread",
      historyLimit: 8,
      cooldownMs: 86_400_000,
    });
    expect(book.rules[1].cooldownMs).toBeUndefined();
    expect(book.rules[1].filters[0].value).toBe("Alex");
    expect(book.rules[1].orTriggers).toMatchObject([
      { trigger: "messages.received", filters: [{ value: "Blair" }] },
    ]);
    expect(
      await planEvents(user, book, [event("held")], now + 86_400_000 - 901),
    ).toEqual([]);
    expect(actionCompletion).not.toHaveBeenCalled();
    match(true);
    expect(
      await planEvents(user, book, [event("eligible")], now + 86_400_000 - 900),
    ).toHaveLength(1);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
  });
  it("migrates the old daily trigger without changing its label, order, scope or activation", async () => {
    const path = workspaceFile(user, "messages");
    const old = {
      ...rule,
      trigger: "messages.synced",
      cooldownMs: undefined,
      historyLimit: 22,
      scope: "thread",
      actions: [
        { kind: "messages.label", label: "Work", exclusiveGroup: "All" },
      ],
    };
    const next = { ...rule, id: "unlimited", cooldownMs: undefined };
    await writeEncryptedJson(path, {
      revision: "r1",
      enabled: true,
      workflowVersion: 9,
      timerVersion: 1,
      syncRevision: "saved",
      rules: [old, next],
      since: { [rule.id]: 28, unlimited: 29 },
    });
    const migrated = await getWorkflows(user, "messages");
    expect(migrated.rules.map((r) => [r.id, r.trigger, r.cooldownMs])).toEqual([
      [rule.id, "messages.received", 86_400_000],
      ["unlimited", "messages.received", undefined],
    ]);
    expect(migrated.rules[0]).toMatchObject({
      actions: old.actions,
      historyLimit: 22,
      scope: "thread",
    });
    expect(migrated.since).toEqual({ [rule.id]: 28, unlimited: 29 });
    expect(migrated.syncRevision).toBe("saved");
    expect(await getWorkflows(user, "messages")).toEqual(migrated);
  });
});

describe("event delivery", () => {
  it("sends the contact prompt to a different destination without saving contacts, even when renamed", async () => {
    const rule = {
      ...commandDefaults[0],
      id: "chosen",
      name: "Only show",
      command: "/show",
      historyLimit: 12,
      prompt: "Find participants",
      actions: [newAction("general.input")],
    };
    const { revision } = await saveWorkflowConfig(user, {
      revision: "initial",
      domain: "messages",
      enabled: true,
      rules: [rule],
    });
    const result = await runManualRule(
      user,
      {
        domain: "messages",
        revision,
        requestId: crypto.randomUUID(),
        selection: { chatId: "conversation" },
        binding: rule.command,
        id: rule.id,
      },
      logger,
    );
    expect(prepareContactDetails).toHaveBeenCalledWith(
      user,
      "conversation",
      expect.objectContaining({ limit: 12, text: rule.prompt }),
    );
    expect(JSON.parse(result.outputs[0].text)).toEqual({
      contacts: [{ name: "Sam" }],
    });
    expect(savePreparedContacts).not.toHaveBeenCalled();
  });
  it("shares a single contact result across multiple actions and honours edits to the profile option", async () => {
    const rule = {
      ...commandDefaults[0],
      actions: [
        { ...commandDefaults[0].actions[0], includeProfiles: false },
        newAction("general.show"),
      ],
    };
    const { revision } = await saveWorkflowConfig(user, {
      revision: "initial",
      domain: "messages",
      enabled: true,
      rules: [rule],
    });
    const result = await runManualRule(
      user,
      {
        domain: "messages",
        revision,
        requestId: crypto.randomUUID(),
        selection: { chatId: "conversation" },
        binding: rule.command,
        id: rule.id,
      },
      logger,
    );
    expect(prepareContactDetails).toHaveBeenCalledTimes(1);
    expect(savePreparedContacts).toHaveBeenCalledWith(
      user,
      expect.objectContaining({ extraction: { contacts: [{ name: "Sam" }] } }),
      false,
    );
    expect(JSON.parse(result.outputs[0].text)).toEqual({
      contacts: [{ name: "Sam" }],
    });
  });
  it("keeps Return to input in the originating chat when an invitation uses another conversation", async () => {
    const base = commandDefaults[1];
    const rule = {
      ...base,
      actions: [
        {
          ...base.actions[0],
          target: "meeting-chat",
          offerInviteLink: false,
          fallback: "Where should I email the invite?",
        },
        newAction("general.input"),
      ],
    };
    const { revision } = await saveWorkflowConfig(user, {
      revision: "initial",
      domain: "messages",
      enabled: true,
      rules: [rule],
    });
    const result = await runManualRule(
      user,
      {
        domain: "messages",
        revision,
        requestId: crypto.randomUUID(),
        selection: { chatId: "source-chat" },
        binding: rule.command,
        id: rule.id,
      },
      logger,
    );
    expect(prepareConversationInvite).toHaveBeenCalledWith(
      user,
      "meeting-chat",
      expect.any(String),
      expect.any(Object),
    );
    expect(result.outputs).toMatchObject([
      {
        action: "calendars.invite",
        target: "meeting-chat",
        invite: {
          kind: "email_request",
          text: "Where should I email the invite?",
        },
      },
      { action: "general.input", target: "source-chat" },
    ]);
    expect(result.outputs[0].invite?.proposal).toBeUndefined();
  });
  it("routes cross-tab suggestions to their chosen chats, even if another chat triggered the rule", async () => {
    await updateTodoIntegration(user, async (settings) => {
      settings.timezone = "America/Los_Angeles";
    });
    const workflow = {
      ...blankWorkflow("messages"),
      name: "Plan next steps",
      command: "/plan",
      trigger: "messages.command" as const,
      actions: [
        {
          ...newAction("messages.text"),
          target: "reply",
          transform: { prompt: "Write a reply", historyLimit: 50 },
        },
        { ...newAction("calendars.invite"), target: "meeting" },
        { ...newAction("messages.later"), target: "later", minutes: 75 },
        {
          kind: "contacts.save" as const,
          fromPrompt: true,
          includeProfiles: true,
          target: "new-contact",
          transform: {
            prompt: "Get contacts",
            format: "contacts" as const,
            historyLimit: 100,
          },
        },
      ],
    };
    const { revision } = await saveWorkflowConfig(user, {
      revision: "initial",
      enabled: true,
      domain: "messages",
      rules: [workflow],
    });
    const input = {
      revision,
      domain: "messages" as const,
      id: workflow.id,
      binding: "/plan",
      argument: "The budget review",
      requestId: crypto.randomUUID(),
      selection: { chatId: "source", timezone: "America/Los_Angeles" },
    };
    answer({ title: "Reply", text: "Ready for review" });
    await runManualRule(user, input, logger);
    await runManualRule(user, input, logger);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    expect(conversationContext).toHaveBeenCalledWith(user, "reply", {
      scope: "lines",
      historyLimit: 50,
      before: undefined,
    });
    expect(prepareConversationInvite).toHaveBeenCalledWith(
      user,
      "meeting",
      "America/Los_Angeles",
      expect.objectContaining({ limit: 50 }),
    );
    expect(savePreparedContacts).toHaveBeenCalledTimes(1);
    expect(prepareContactDetails).toHaveBeenCalledWith(
      user,
      "new-contact",
      expect.objectContaining({ limit: 100 }),
    );
    const runs = await readRuns(user);
    expect(runs).toHaveLength(4);
    expect(
      runs.find((r) => r.action === "messages.later")?.draft,
    ).toMatchObject({
      target: "later",
      minutes: 75,
      text: input.argument,
      scheduleId: expect.any(String),
    });
    expect(
      runs.find((r) => r.action === "calendars.invite")?.draft?.invite,
    ).toMatchObject({
      kind: "email_request",
      proposal: {
        title: "Project meeting",
        guests: [],
        conference: "google_meet",
      },
    });
    expect(runs.find((r) => r.action === "messages.text")?.draft?.target).toBe(
      "reply",
    );
  });
  it("uses the real event or conversation identity, never the observation hash, for labels", async () => {
    await executeAction(
      user,
      {
        ...invoke({ kind: "calendars.label", label: "Review" }),
        source: "calendars",
        item: { ...item, itemId: "work:calendar:42" },
      },
      logger,
    );
    await executeAction(
      user,
      {
        ...invoke({
          kind: "messages.label",
          target: "inbox:friend",
          label: "Casual",
        }),
        source: "notes",
      },
      logger,
    );
    expect(assignRuleLabel).toHaveBeenCalledWith(
      user,
      "calendars",
      "work:calendar:42",
      "Review",
    );
    expect(assignRuleLabel).toHaveBeenCalledWith(
      user,
      "messages",
      "inbox:friend",
      "Casual",
    );
  });
  it("allows an event only once even with concurrent desktop scans", async () => {
    const input = invoke({
      ...newAction("tasks.create"),
      title: "Follow up · {title}",
      minutes: 1440,
    });
    const results = await Promise.all([
      executeAction(user, input, logger),
      executeAction(user, input, logger),
    ]);
    expect(results.map((v) => v.status).sort()).toEqual(["done", "duplicate"]);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
    expect(appendWorkspaceItem).toHaveBeenCalledWith(
      user,
      expect.objectContaining({
        title: "Follow up · Roadmap",
        deadlineOverride: true,
        notes: item.text,
      }),
      "tasks",
    );
    expect(await readRuns(user)).toHaveLength(1);
  });
  it("keeps prepared replies until explicitly used, without sending or replacing a composer", async () => {
    answer({ title: "Reply", text: "Ready for review" });
    await executeAction(
      user,
      invoke({
        ...newAction("messages.text"),
        transform: { prompt: "Write a reply", historyLimit: 50 },
      }),
      logger,
    );
    const [run] = await readRuns(user);
    expect(conversationContext).toHaveBeenCalledWith(user, "chat", {
      scope: "lines",
      historyLimit: 50,
      before: undefined,
    });
    expect(run).toMatchObject({
      status: "draft",
      draft: { target: "chat", text: "Ready for review" },
    });
    await expect(
      takeDraft(user, run.id, "agents.draft", false),
    ).rejects.toThrow();
    await takeDraft(user, run.id, "messages.text", false);
    await expect(
      takeDraft(user, run.id, "messages.text", false),
    ).rejects.toThrow();
    expect((await readRuns(user))[0].draft).toBeUndefined();
  });
  it("does not replay old classification matches, including when an old page is opened", async () => {
    const now = Date.now();
    const rule = {
      id: "new",
      action: "label" as const,
      name: "Staff",
      condition: "Staff",
      label: "Business",
      enabled: true,
      steps: [newAction("tasks.create")],
    };
    const row = { ...item, version: "v1" };
    const sync = synchronizedRule("messages", rule);
    const config = await saveWorkflowConfig(user, {
      domain: "messages",
      revision: "initial",
      enabled: true,
      rules: [sync],
    });
    config.since[rule.id] = now - 2000;
    const run = async (time: number) => {
      answer({ results: [{ id: "0", ruleIds: [rule.id] }] });
      return dispatchSynced(
        user,
        "messages",
        config,
        [{ item: { ...row, version: String(time) }, metadata: { time } }],
        logger,
      );
    };
    for (const time of [now - 4000, Number.NaN, now + 200_000]) await run(time);
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    await run(now);
    await run(now);
    expect(actionCompletion).toHaveBeenCalledTimes(4);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
  });
  it("keeps a useful failure in history and never retries an ambiguous agent send", async () => {
    vi.mocked(sendAgentCommand).mockRejectedValueOnce(
      new Error("sensitive details"),
    );
    const input = invoke({
      kind: "agents.send",
      text: "Review",
      target: "chat",
      approved: true,
    });
    await expect(executeAction(user, input, logger)).rejects.toThrow(
      /Check the destination/,
    );
    expect((await executeAction(user, input, logger)).status).toBe("duplicate");
    expect(sendAgentCommand).toHaveBeenCalledTimes(1);
    const [run] = await readRuns(user);
    expect(run.status).toBe("failed");
    expect(run.detail).not.toContain("sensitive");
  });
  it("can append to the triggering note without hard-coding a destination", async () => {
    const note = { id: "n1", title: "Brief", notes: "Original", createdAt: 1 };
    const other = { id: "n2", title: "Keep", notes: "Unchanged", createdAt: 2 };
    vi.mocked(getTodoState).mockResolvedValueOnce({
      revision: "r1",
      tasks: [note, other],
    });
    await executeAction(
      user,
      {
        ...invoke({ kind: "notes.append", text: "{text}" }),
        source: "notes",
        item: { ...item, itemId: "n1" },
      },
      logger,
    );
    expect(saveTodoState).toHaveBeenCalledWith(
      user,
      "r1",
      [
        expect.objectContaining({
          id: "n1",
          notes: `Original\n\n${item.text}`,
        }),
        other,
      ],
      "notes",
    );
  });
  it("ignores its own note appends but notices the next manual revision", async () => {
    const note = { id: "note", title: "Brief", notes: "Section", createdAt: 1 };
    vi.mocked(getTodoState).mockResolvedValueOnce({
      revision: "old",
      tasks: [note],
    });
    await executeAction(
      user,
      invoke({ ...newAction("notes.append"), target: "note" }),
      logger,
    );
    expect(saveTodoState).toHaveBeenCalledWith(
      user,
      "old",
      [
        expect.objectContaining({
          notes: "Section\n\nRoadmap\nReview before Friday",
        }),
      ],
      "notes",
    );
    const base = { at: 5, items: { [hashId(note.id)]: "previous" } };
    const row = { item: { ...item, id: note.id }, version: "v2" };
    expect(
      snapshotEvents("notes", [{ ...row, skip: true }], base, 9),
    ).toHaveLength(0);
    expect(snapshotEvents("notes", [row], base, 9)[0].trigger).toBe(
      "notes.changed",
    );
  });
  it("does not feed generated records into creation rules but observes later human completion", () => {
    const row = { item: { ...item, id: "rule-id" }, version: "new" };
    const base = { at: 5, items: {} };
    expect(snapshotEvents("tasks", [row], base, 9)).toHaveLength(0);
    expect(
      snapshotEvents("tasks", [{ ...row, completed: 8 }], base, 9)[0].trigger,
    ).toBe("tasks.completed");
  });
  it("includes follow-ups after a weekend and lead times outside the visible calendar month", () => {
    const day = 86_400_000;
    const now = Date.now();
    expect(calendarWindow(now, [])).toEqual({
      from: now - day,
      to: now + 31 * day,
    });
    expect(calendarWindow(now, [-45 * 1440, 3 * 1440])).toEqual({
      from: now - 4 * day,
      to: now + 46 * day,
    });
  });
  it("applies the lead time once, never before activation or when paused", () => {
    const now = Date.now();
    const rule = {
      ...blankWorkflow("calendars"),
      name: "Agenda",
      trigger: "calendars.scheduled" as const,
      actions: [
        newAction("notes.create"),
        {
          ...newAction("tasks.create"),
          title: "Follow up · {title}",
          minutes: 1440,
        },
      ],
    };
    const [setup, listener] = timerPair(rule, { anchor: "start", offset: -30 });
    const config = {
      revision: "1",
      enabled: true,
      rules: [setup, listener],
      since: { [rule.id]: now - 10, [setup.id]: now - 10 },
    };
    const scheduled = snapshotEvents(
      "calendars",
      [
        {
          item: { ...item, start: new Date(now + 1_800_000).toISOString() },
          version: "1",
        },
      ],
      { at: 0, items: {} },
      now,
    );
    const start = eligibleEvents(config, scheduled, now);
    expect(start).toHaveLength(1);
    const alarm = createAlarm(
      start[0].action.timer!,
      start[0].item,
      "test",
      now,
    )!;
    expect(alarm.at).toBe(now);
    const events = [alarmEvent("calendars", alarm)];
    expect(eligibleEvents(config, events, now - 1)).toHaveLength(0);
    expect(eligibleEvents(config, events, now)).toHaveLength(2);
    expect(
      eligibleEvents({ ...config, enabled: false }, events, now),
    ).toHaveLength(0);
    expect(
      eligibleEvents(
        { ...config, since: { [rule.id]: now + 1 } },
        events,
        now + 5,
      ),
    ).toHaveLength(0);
  });
});

it("turns only new checklist entries into tasks, even after multiple scans with intervening saves", async () => {
  const now = Date.now();
  const note = {
    id: "note",
    title: "Project",
    notes: "- [ ] Previous task",
    createdAt: now - 100_000,
  };
  vi.mocked(getTodoState).mockResolvedValueOnce({
    revision: "initial",
    tasks: [note],
  });
  await primeSource(user, "notes", logger);
  const rule = {
    ...blankWorkflow("notes"),
    name: "Work",
    trigger: "notes.checklist" as const,
    actions: [
      { kind: "tasks.create" as const, title: "{text}", text: "{title}" },
    ],
  };
  const config = await saveWorkflowConfig(user, {
    domain: "notes",
    enabled: true,
    revision: "initial",
    rules: [rule],
  });
  const saved = {
    ...note,
    notes: `${note.notes}\n- [ ] New work\n- [x] Done`,
    updatedAt: now + 10_000,
  };
  vi.mocked(getTodoState).mockResolvedValue({
    revision: "saved",
    tasks: [saved],
  });
  try {
    vi.spyOn(Date, "now").mockReturnValue(now + 12_000);
    await processObserved(user, new Map([["notes", config]]), [], logger);
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    vi.spyOn(Date, "now").mockReturnValue(now + 40_000);
    await processObserved(user, new Map([["notes", config]]), [], logger);
    expect(appendWorkspaceItem).toHaveBeenCalledWith(
      user,
      expect.objectContaining({ title: "New work", notes: "Project" }),
      "tasks",
    );
    vi.spyOn(Date, "now").mockReturnValue(now + 70_000);
    await processObserved(user, new Map([["notes", config]]), [], logger);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
  } finally {
    vi.restoreAllMocks();
  }
});

function answer(result: unknown) {
  vi.mocked(actionCompletion).mockResolvedValueOnce(
    Response.json({
      choices: [{ message: { content: JSON.stringify(result) } }],
    }),
  );
}
describe("match inputs", () => {
  it.each([
    ["messages.received", "Messages classification"],
    ["calendars.created", "Calendars classification"],
    ["mail.received", "Choose rule"],
    ["notes.created", "Workspace rule prompt"],
    ["contacts.created", "Workspace rule prompt"],
    ["tasks.created", "Workspace rule prompt"],
    ["agents.completed", "Workspace rule prompt"],
  ] as const)("keeps the provider setting and the same source text when adding context to %s", async (trigger, feature) => {
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);
    const source = triggerDomain(trigger);
    const text = `${"X".repeat(7000)} End of terms`;
    for (const scope of ["item", "tab"] as const) {
      const rule: Workflow = {
        id: "proposal",
        name: "Proposal",
        trigger,
        enabled: true,
        filters: [],
        matchPolicy: "all",
        prompt: "Match a proposal.",
        promptSteps: ["match"],
        scope,
        ...(scope === "tab" && { historyLimit: 3 }),
        actions: [{ kind: "general.show", text: "Review" }],
      };
      const book = await replaceRules(source, [rule]);
      answer(
        scope === "item"
          ? { results: [{ id: "0", ruleIds: [rule.id] }] }
          : { matches: true },
      );
      const plan = await planEvents(
        user,
        book,
        [{ trigger, item: { id: scope, time: now, title: "Contract", text } }],
        now,
      );
      expect(plan).toHaveLength(1);
      const request = vi.mocked(actionCompletion).mock.calls.at(-1)![2];
      expect(new Headers(request.headers).get("x-inbox-zero-feature")).toBe(
        feature,
      );
      const input = JSON.parse(
        JSON.parse(String(request.body)).messages[1].content,
      );
      expect((input.item ?? input.items[0]).text).toBe(text);
    }
  });
});

describe("background prompt checks", () => {
  const proposed = {
    ...blankWorkflow("notes"),
    name: "Invoice review",
    trigger: "notes.created" as const,
    prompt: "For an invoice, summarize the balance.",
    actions: [newAction("tasks.create")],
  };
  async function pending(enabled = true) {
    const config = await getWorkflows(user, "notes");
    const rule = prepareRuleSave({ ...proposed, enabled });
    const saved = await saveWorkflowConfig(
      user,
      saveWorkflows.parse({ ...config, domain: "notes", rules: [rule] }),
    );
    expect(saved.rules[0]).toMatchObject({
      enabled: false,
      promptReview: { state: "pending", enable: enabled },
    });
    expect(
      eligibleEvents(saved, [{ trigger: "notes.created", item }]),
    ).toHaveLength(0);
    return saved.rules[0].promptReview!.token;
  }
  it.each([
    ["match", ["match"]],
    ["write", ["write"]],
    ["both", ["match", "write"]],
  ] as const)("checks %s once and retains the steps on rename or reload", async (intent, steps) => {
    await pending();
    answer({ intent, exclusive: false });
    await checkRulePrompts(user, "notes", logger);
    await checkRulePrompts(user, "notes", logger);
    const [rule] = (await getWorkflows(user, "notes")).rules;
    expect(rule).toMatchObject({
      enabled: true,
      promptSteps: steps,
      prompt: proposed.prompt,
    });
    expect(
      prepareRuleSave({ ...rule, name: "Renamed" }, rule).promptReview,
    ).toBeUndefined();
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    if (intent !== "both") return;
    const config = await getWorkflows(user, "notes");
    const plan = async (id: string) =>
      (
        await planEvents(user, config, [
          { trigger: "notes.created", item: { ...item, id } },
        ])
      )[0]?.prepare?.(user, logger);
    answer({ results: [{ id: "0", ruleIds: [] }] });
    expect(await plan("negative")).toBeUndefined();
    expect(actionCompletion).toHaveBeenCalledTimes(2);
    answer({ results: [{ id: "0", ruleIds: [rule.id] }] });
    answer({ title: "Invoice", text: "Balance due" });
    expect(await plan("positive")).toMatchObject({
      text: "Balance due",
      sourceText: item.text,
    });
  });
  it("infers exclusivity once per prompt, applies it in order and clears it on edits", async () => {
    const config = await getWorkflows(user, "notes");
    const rules = [
      "Make this the only matching category for bids.",
      "Use the first qualifying category only for quotes.",
      "Flag prices, even if another category applies.",
    ].map((prompt, i) =>
      prepareRuleSave({
        ...proposed,
        id: `check-${i}`,
        prompt,
        actions: [
          { kind: "messages.label", label: `Category ${i}`, target: "chat" },
          newAction("tasks.create"),
        ],
      }),
    );
    await saveWorkflowConfig(
      user,
      saveWorkflows.parse({ ...config, domain: "notes", rules }),
    );
    for (const exclusive of [true, true, false])
      answer({ intent: "match", exclusive });
    await checkRulePrompts(user, "notes", logger);
    const saved = await getWorkflows(user, "notes");
    expect(saved.rules.map((r) => r.matchPolicy)).toEqual([
      "first",
      "first",
      "all",
    ]);
    expect(saved.rules.every((r) => r.enabled && !r.promptReview)).toBe(true);
    expect(actionCompletion).toHaveBeenCalledTimes(3);
    const ids = saved.rules.map((r) => r.id);
    answer({ results: [{ id: "0", ruleIds: [...ids].reverse() }] });
    const plan = await planEvents(
      user,
      saved,
      [{ trigger: "notes.created", item }],
      Date.now(),
      true,
    );
    expect(plan.map((s) => [s.ruleId, s.action.kind])).toEqual([
      [ids[0], "messages.label"],
      [ids[0], "tasks.create"],
      [ids[1], "tasks.create"],
      [ids[2], "messages.label"],
      [ids[2], "tasks.create"],
    ]);
    const edits = [
      "Flag all bids even when another rule matches.",
      "Summarize this note.",
      "",
    ].map((prompt, i) =>
      prepareRuleSave({ ...saved.rules[i], prompt }, saved.rules[i]),
    );
    await saveWorkflowConfig(
      user,
      saveWorkflows.parse({ ...saved, domain: "notes", rules: edits }),
    );
    answer({ intent: "match", exclusive: false });
    answer({ intent: "write", exclusive: false });
    await checkRulePrompts(user, "notes", logger);
    const changed = (await getWorkflows(user, "notes")).rules;
    expect(changed.map((r) => r.matchPolicy)).toEqual([
      "all",
      undefined,
      undefined,
    ]);
    expect(changed.map((r) => r.promptSteps)).toEqual([
      ["match"],
      ["write"],
      undefined,
    ]);
    expect(changed.every((r) => r.enabled && !r.promptReview)).toBe(true);
    expect(actionCompletion).toHaveBeenCalledTimes(6);
  });
  it("also infers changes from compact clients and ignores overrides from a stale projection", async () => {
    const original = await getLocalRules(user, "messages");
    const rule = original.rules[0];
    await setLocalRules(user, {
      ...original,
      domain: "messages",
      rules: [
        { ...rule, condition: "Pick a single category. Match invoices." },
      ],
    });
    const changed = (await getWorkflows(user, "messages")).rules[0];
    expect(changed.enabled).toBe(false);
    expect(changed.promptReview?.state).toBe("pending");
    answer({ intent: "match", exclusive: true });
    await checkRulePrompts(user, "messages", logger);
    const reviewed = await getLocalRules(user, "messages");
    expect(reviewed.rules[0]).toMatchObject({
      matchPolicy: "first",
      enabled: true,
    });
    await setLocalRules(user, {
      ...reviewed,
      domain: "messages",
      rules: [{ ...reviewed.rules[0], matchPolicy: "all", name: "Bills" }],
    });
    expect((await getWorkflows(user, "messages")).rules[0]).toMatchObject({
      name: "Bills",
      matchPolicy: "first",
      enabled: true,
    });
    expect(actionCompletion).toHaveBeenCalledTimes(1);
  });
  it.each([
    true,
    undefined,
  ])("never infers competition for a non-label action (provider returned %s)", async (exclusive) => {
    await pending();
    answer({ intent: "both", exclusive });
    await checkRulePrompts(user, "notes", logger);
    const [rule] = (await getWorkflows(user, "notes")).rules;
    expect(rule).toMatchObject({
      enabled: true,
      matchPolicy: "all",
      promptSteps: ["match", "write"],
    });
  });
  it("keeps an unresolved question from activating a proposed match", async () => {
    await pending();
    const question = "Which type of document qualifies?";
    answer({ intent: "match", exclusive: false, question });
    await checkRulePrompts(user, "notes", logger);
    const [rule] = (await getWorkflows(user, "notes")).rules;
    expect(rule).toMatchObject({
      enabled: false,
      promptReview: { state: "unclear", question },
    });
  });
  it("leaves an unrecognized prompt decision off without guessing a step", async () => {
    await pending();
    answer({ intent: "unknown", exclusive: false });
    await checkRulePrompts(user, "notes", logger);
    const [rule] = (await getWorkflows(user, "notes")).rules;
    expect(rule).toMatchObject({
      enabled: false,
      promptReview: { state: "unavailable" },
    });
  });
  it("keeps a label rule off when the provider omits its exclusivity decision", async () => {
    await replaceRules("notes", [
      prepareRuleSave({
        ...proposed,
        actions: [
          { kind: "messages.label", label: "Invoice", target: "chat" },
          newAction("tasks.create"),
        ],
      }),
    ]);
    answer({ intent: "both" });
    await checkRulePrompts(user, "notes", logger);
    const [rule] = (await getWorkflows(user, "notes")).rules;
    expect(rule.enabled).toBe(false);
    expect(rule.promptReview?.state).toBe("unavailable");
  });
  it("migrates a saved no-match choice into a regular editable prompt once without replaying activity", async () => {
    const old = await getWorkflows(user, "messages");
    const rules = old.rules.slice(0, 3);
    const saved = {
      ...old,
      workflowVersion: 3,
      timerVersion: 1,
      rules: [
        ...rules,
        {
          ...old.rules[3],
          id: "triage",
          name: "Needs attention",
          actions: [{ kind: "messages.label", label: "Review" }],
          matchPolicy: "fallback",
          prompt: "",
          promptSteps: undefined,
        },
      ],
      since: { ...old.since, triage: 235 },
    };
    await writeEncryptedJson(workspaceFile(user, "messages"), saved);
    const updated = await getWorkflows(user, "messages");
    const rule = updated.rules[3];
    expect(rule).toMatchObject({
      id: "triage",
      name: "Needs attention",
      matchPolicy: "all",
      promptSteps: ["match"],
      enabled: true,
      actions: saved.rules[3].actions,
    });
    expect(rule.prompt?.trim().length).toBeGreaterThan(0);
    expect(updated.rules.slice(0, 3)).toEqual(rules);
    expect(updated.since.triage).toBe(235);
    expect(updated.syncRevision).toBe(old.syncRevision);
    expect(await getWorkflows(user, "messages")).toEqual(updated);
    expect(actionCompletion).not.toHaveBeenCalled();
    expect(
      saveWorkflows.safeParse({ ...saved, domain: "messages" }).success,
    ).toBe(false);
    expect(
      saveWorkflows.safeParse({ ...updated, domain: "messages" }).success,
    ).toBe(true);
  });
  it("preserves exclusivity for old prompts and limits the migration to one pass", async () => {
    const book = await getWorkflows(user, "notes");
    const first = {
      ...proposed,
      id: "single",
      enabled: true,
      promptSteps: ["match", "write"],
      matchPolicy: "first",
    };
    const rest = {
      ...first,
      id: "deferred",
      enabled: false,
      matchPolicy: "fallback",
      prompt: "When it is a draft, summarize it.",
    };
    await writeEncryptedJson(workspaceFile(user, "notes"), {
      ...book,
      revision: "previous",
      since: { single: 125, deferred: 987 },
      rules: [first, rest],
      timerVersion: 1,
      workflowVersion: 4,
    });
    const updated = await getWorkflows(user, "notes");
    expect(updated.rules[0]).toMatchObject({
      ...first,
      prompt: expect.stringContaining(first.prompt),
    });
    expect(updated.rules[0].prompt).not.toEqual(first.prompt);
    expect(updated.rules[1]).toMatchObject({
      ...rest,
      matchPolicy: "all",
      prompt: expect.stringContaining(rest.prompt),
    });
    expect(updated.rules[1].prompt).not.toEqual(rest.prompt);
    expect(updated.since).toEqual({ single: 125, deferred: 987 });
    expect(updated.revision).not.toBe("previous");
    expect(await getWorkflows(user, "notes")).toEqual(updated);
    expect(actionCompletion).not.toHaveBeenCalled();
  });
  it("uses a single transcript for the condition and output and skips writing on a miss", async () => {
    const rule = {
      ...commandDefaults[2],
      prompt: "Only if asked about an invoice, write a short reply.",
      promptSteps: ["match" as const, "write" as const],
    };
    const source = { ...item, chatId: "one" };
    const run = () => preparePrompt(rule, source)!(user, logger);
    answer({ matches: false });
    expect(await run()).toBeNull();
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    answer({ matches: true });
    answer({ title: "Invoice", text: "I will check." });
    const prepared = preparePrompt(rule, source)!;
    const [first, second] = await Promise.all([
      prepared(user, logger),
      prepared(user, logger),
    ]);
    expect(first?.text).toBe("I will check.");
    expect(second).toBe(first);
    expect(actionCompletion).toHaveBeenCalledTimes(3);
    expect(conversationContext).toHaveBeenCalledTimes(2);
  });
  it("keeps ambiguous rules off until a plain-language edit resolves the question", async () => {
    const token = await pending();
    const question = "Which invoices should be summarized?";
    answer({ intent: "unclear", question });
    await checkRulePrompts(user, "notes", logger);
    const config = await getWorkflows(user, "notes");
    const [rule] = config.rules;
    expect(rule).toMatchObject({
      enabled: false,
      promptReview: { state: "unclear", question },
    });
    expect(
      saveWorkflows.safeParse({
        ...config,
        domain: "notes",
        rules: [{ ...rule, enabled: true }],
      }).success,
    ).toBe(false);
    await expect(
      resolvePromptReview(user, "notes", token, { type: "confirm" }),
    ).rejects.toThrow();
    const prompt = "For unpaid invoices only, summarize the amount due.";
    const revised = await resolvePromptReview(user, "notes", token, {
      type: "revise",
      prompt,
    });
    expect(revised.rules[0]).toMatchObject({
      enabled: false,
      prompt,
      promptReview: { state: "pending", enable: true },
    });
    expect(revised.rules[0].promptReview!.token).not.toBe(token);
    await expect(
      resolvePromptReview(user, "notes", token, { type: "retry" }),
    ).rejects.toThrow();
    answer({ intent: "both", exclusive: false });
    await checkRulePrompts(user, "notes", logger);
    const saved = await getWorkflows(user, "notes");
    expect(saved.rules[0]).toMatchObject({
      enabled: true,
      prompt,
      promptSteps: ["match", "write"],
    });
    expect(saved.rules[0].promptReview).toBeUndefined();
  });
  it("requires confirmation before enabling an approved send, even when the intent looks clear", async () => {
    const config = await getWorkflows(user, "notes");
    const rule = prepareRuleSave({
      ...proposed,
      actions: [
        {
          kind: "agents.send",
          target: "test-agent",
          text: "Review {text}",
          approved: true,
        },
      ],
    });
    await saveWorkflowConfig(
      user,
      saveWorkflows.parse({ ...config, domain: "notes", rules: [rule] }),
    );
    answer({ intent: "both", exclusive: false });
    await checkRulePrompts(user, "notes", logger);
    const saved = await getWorkflows(user, "notes");
    expect(saved.rules[0]).toMatchObject({
      enabled: false,
      promptReview: { state: "confirm" },
      promptSteps: ["match", "write"],
    });
    expect(
      eligibleEvents(saved, [{ trigger: "notes.created", item }]),
    ).toHaveLength(0);
    expect(sendAgentCommand).not.toHaveBeenCalled();
    const sent = JSON.parse(
      String(vi.mocked(actionCompletion).mock.calls[0][2].body),
    );
    expect(sent.messages[1].content).not.toContain("test-agent");
    const confirmed = await resolvePromptReview(
      user,
      "notes",
      saved.rules[0].promptReview!.token,
      { type: "confirm" },
    );
    expect(confirmed.rules[0].enabled).toBe(true);
    expect(confirmed.rules[0].promptReview).toBeUndefined();
  });
  it("keeps a disabled rule disabled and rotates the ticket on retry", async () => {
    const token = await pending(false);
    answer({ bad: "response" });
    await checkRulePrompts(user, "notes", logger);
    expect(
      (await getWorkflows(user, "notes")).rules[0].promptReview?.state,
    ).toBe("unavailable");
    const retried = await resolvePromptReview(user, "notes", token, {
      type: "retry",
    });
    expect(retried.rules[0].promptReview?.token).not.toBe(token);
    answer({ intent: "both", exclusive: false });
    await checkRulePrompts(user, "notes", logger);
    expect((await getWorkflows(user, "notes")).rules[0]).toMatchObject({
      enabled: false,
      promptSteps: ["match", "write"],
    });
  });
  it("ignores an old AI answer after the prompt was edited during its request", async () => {
    const token = await pending();
    vi.mocked(actionCompletion).mockImplementationOnce(async () => {
      const config = await getWorkflows(user, "notes");
      const edited = prepareRuleSave(
        { ...config.rules[0], prompt: "Summarize everything" },
        config.rules[0],
      );
      expect(edited.promptReview?.token).not.toBe(token);
      await saveWorkflowConfig(
        user,
        saveWorkflows.parse({ ...config, domain: "notes", rules: [edited] }),
      );
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                intent: "match",
                exclusive: false,
              }),
            },
          },
        ],
      });
    });
    await checkRulePrompts(user, "notes", logger);
    const [rule] = (await getWorkflows(user, "notes")).rules;
    expect(rule).toMatchObject({
      enabled: false,
      prompt: "Summarize everything",
      promptReview: { state: "pending" },
    });
  });
});

describe("mail label delivery", () => {
  it.each([
    "mail.received",
    "mail.sent",
  ] as const)("lets exclusive All win across the %s and provider feeds in either direction", async (trigger) => {
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);
    const direction = trigger === "mail.sent" ? "Outgoing" : "Incoming";
    for (const global of [true, false]) {
      const specific: Workflow = {
        id: "specific",
        name: "In one inbox",
        enabled: true,
        mailboxId: inbox.id,
        trigger: "mail.inbox",
        filters: [{ field: "direction", operator: "equals", value: direction }],
        actions: [
          {
            kind: "mail.label",
            label: "Single",
            exclusiveGroup: global ? null : "All",
          },
        ],
      };
      const common: Workflow = {
        id: "common",
        name: "In all inboxes",
        enabled: true,
        trigger,
        filters: [],
        actions: [
          {
            kind: "mail.label",
            label: "Common",
            exclusiveGroup: global ? "All" : null,
          },
        ],
      };
      const plain: Workflow = {
        ...common,
        id: "plain",
        actions: [{ kind: "mail.label", label: "Plain" }],
      };
      const book = await replaceRules("mail", [plain, specific, common]);
      const any = arrive(`test-${global}`, [], direction, now).find(
        (x) => x.trigger === trigger,
      )!;
      const inboxFeed: Observed = {
        trigger: "mail.inbox",
        item: { ...any.item, mailStage: "Live", thread: "New or continuing" },
      };
      for (const preview of [true, false, false]) {
        const plan = await planEvents(
          user,
          book,
          [inboxFeed, any],
          now,
          preview,
        );
        expect(plan.map((s) => s.ruleId)).toEqual([
          global ? "common" : "specific",
        ]);
      }
    }
  });

  it.each([
    "mail.sent",
    "mail.received",
  ] as const)("shares one ordered decision across inbox scopes for %s", async (trigger) => {
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);
    const direction = trigger === "mail.sent" ? "Outgoing" : "Incoming";
    const specific: Workflow = {
      id: "specific",
      name: "Here",
      enabled: true,
      trigger: "mail.inbox",
      mailboxId: inbox.id,
      filters: [{ field: "direction", operator: "equals", value: direction }],
      actions: [
        { kind: "mail.label", label: "Local", exclusiveGroup: "Stage" },
      ],
    };
    const common: Workflow = {
      id: "common",
      name: "Across inboxes",
      enabled: true,
      trigger,
      filters: [],
      actions: [
        { kind: "mail.label", label: "Common", exclusiveGroup: "stage" },
      ],
    };
    const independent: Workflow = {
      ...common,
      id: "other",
      actions: [
        {
          kind: "mail.label",
          label: "Independent",
          exclusiveGroup: "Priority",
        },
      ],
    };
    for (const [i, rules] of [
      [common, specific, independent],
      [specific, common, independent],
    ].entries()) {
      const book = await replaceRules("mail", rules);
      const feed = arrive(`mail-${i}`, [], direction, now);
      const any = feed.find((e) => e.trigger === trigger)!;
      const delivery: Observed = {
        trigger: "mail.inbox",
        item: { ...any.item, mailStage: "Live", thread: "New or continuing" },
      };
      const other = {
        ...any,
        item: { ...any.item, mailboxId: "other", id: `other-${i}` },
      };
      for (const preview of [true, false, false]) {
        const check = async (events: Observed[]) =>
          (await planEvents(user, book, events, now, preview)).map(
            (s) => s.ruleId,
          );
        expect(await check([delivery, any])).toEqual([
          rules[0].id,
          independent.id,
        ]);
        expect(await check([any, delivery])).toEqual([
          rules[0].id,
          independent.id,
        ]);
        expect(await check([other])).toEqual([common.id, independent.id]);
      }
      const test = await testRuleMatches(
        user,
        "mail.inbox",
        delivery.item,
        true,
      );
      expect(test.ruleIds).toEqual([rules[0].id]);
    }
  });
  const inbox = { id: "one", email: "user@example.test" };
  function arrive(
    id: string,
    labels?: string[],
    direction: "Incoming" | "Outgoing" = "Incoming",
    at = Date.now(),
  ) {
    const mail = {
      id,
      threadId: "thread-1",
      internalDate: String(at),
      headers: { subject: "Invoice", from: "Office <a@example.test>" },
      textPlain: "Details",
    } as EmailForAction;
    return mailObservations(mail, inbox, direction, at, labels);
  }
  const titles = () =>
    vi.mocked(appendWorkspaceItem).mock.calls.map(([, entry]) => entry.title);
  const trigger = {
    field: "labels",
    operator: "equals",
    value: "To Reply",
  } as const;
  function note(id: string, filters: Workflow["filters"]) {
    return {
      ...blankWorkflow("mail"),
      id,
      name: id,
      trigger: "mail.received" as const,
      filters,
      actions: [
        { kind: "notes.create" as const, title: id, text: "{threadId}" },
      ],
    };
  }
  async function subscribe(rules: Workflow[]) {
    const config = await saveWorkflowConfig(
      user,
      saveWorkflows.parse({
        domain: "mail",
        revision: "initial",
        enabled: true,
        rules,
      }),
    );
    const tick = (events: Observed[]) =>
      processObserved(user, new Map([["mail", config]]), events, logger, true);
    return { config, tick };
  }
  it("runs label and ordinary rules together in the chosen order once, without a second assessment", async () => {
    const { tick } = await subscribe([
      note("First", [trigger]),
      note("Second", []),
      note("Third", [{ ...trigger, value: "Project" }]),
      note("Fourth", []),
    ]);
    const events = arrive("letter", ["Project", "To Reply"]);
    await tick(events);
    await tick(events);
    expect(titles()).toEqual(["First", "Second", "Third", "Fourth"]);
    expect(actionCompletion).not.toHaveBeenCalled();
  });
  it("uses the captured label on the original message and ignores missing, stale and sent mail", async () => {
    const { tick, config } = await subscribe([note("Reply", [trigger])]);
    expect(sentMailSince(config, inbox.email)).toBeUndefined();
    await tick([
      ...arrive("wrong", ["Marketing"]),
      ...arrive("missing"),
      ...arrive("empty", []),
      ...arrive("old", ["To Reply"], "Incoming", config.since.Reply - 1),
      ...arrive("unknown", ["To Reply"], "Incoming", Number.NaN),
      ...arrive("sent", ["To Reply"], "Outgoing"),
    ]);
    expect(titles()).toEqual([]);
    await tick(arrive("right", ["To Reply", "Billing"]));
    expect(titles()).toEqual(["Reply"]);
    expect(appendWorkspaceItem).toHaveBeenCalledWith(
      user,
      expect.objectContaining({ notes: "# Reply\n\nthread-1" }),
      "notes",
    );
    expect(actionCompletion).not.toHaveBeenCalled();
  });
  it.each([
    "Incoming",
    "Outgoing",
  ] as const)("batches the same implicit and explicit eight emails for %s outside an inbox", async (direction) => {
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);
    const trigger = direction === "Incoming" ? "mail.received" : "mail.sent";
    const rule: Workflow = {
      id: "implicit",
      name: "Orders",
      trigger,
      enabled: true,
      filters: [],
      matchPolicy: "all",
      prompt: "Match orders",
      promptSteps: ["match"],
      actions: [newAction("notes.create")],
    };
    const explicit: Workflow = {
      ...rule,
      id: "explicit",
      scope: "thread",
      historyLimit: 8,
    };
    const book = await replaceRules("mail", [rule, explicit]);
    const event = arrive("letter", [], direction, now).find(
      (e) => e.trigger === trigger,
    )!;
    const match = () =>
      answer({ results: [{ id: "0", ruleIds: [explicit.id, rule.id] }] });
    match();
    expect(
      (await planEvents(user, book, [event], now, true)).map((s) => s.ruleId),
    ).toEqual([rule.id, explicit.id]);
    expect(mailMatchHistory).not.toHaveBeenCalled();
    match();
    for (let i = 0; i < 2; i++)
      expect(
        (await planEvents(user, book, [event], now)).map((s) => s.ruleId),
      ).toEqual([rule.id, explicit.id]);
    expect(mailMatchHistory).toHaveBeenCalledExactlyOnceWith(
      user,
      expect.objectContaining({
        mailboxId: "one",
        messageId: "letter",
        threadId: "thread-1",
        time: now,
      }),
      expect.anything(),
    );
    expect(actionCompletion).toHaveBeenCalledTimes(2);
    const req = vi.mocked(actionCompletion).mock.calls.at(-1)![2];
    const input = JSON.parse(JSON.parse(String(req.body)).messages[1].content);
    expect(input.items[0].text).toMatchObject({
      current: { content: "Details" },
      previousNewestFirst: [{ content: "Earlier terms" }],
    });
    const supplied = {
      ...event,
      item: { ...event.item, id: "other" },
      evidence: {
        context: { previousNewestFirst: [{ content: "Already known" }] },
      },
    };
    match();
    await planEvents(user, book, [supplied], now);
    expect(mailMatchHistory).toHaveBeenCalledTimes(1);
    expect(
      String(vi.mocked(actionCompletion).mock.calls.at(-1)![2].body),
    ).toContain("Already known");
  });

  it("isolates a failed thread lookup, preserves current-item matches, and retries only missing evidence", async () => {
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);
    const rule: Workflow = {
      id: "orders",
      name: "Orders",
      trigger: "mail.received",
      enabled: true,
      filters: [],
      matchPolicy: "all",
      prompt: "Match orders",
      promptSteps: ["match"],
      actions: [newAction("notes.create")],
    };
    const current: Workflow = { ...rule, id: "now", scope: "item" };
    const book = await replaceRules("mail", [rule, current]);
    const events = ["one", "two"].map(
      (id) => arrive(id, [], "Incoming", now)[0],
    );
    vi.mocked(mailMatchHistory).mockRejectedValueOnce(
      new Error("provider busy"),
    );
    answer({ results: [{ id: "0", ruleIds: ["orders"] }] });
    answer({
      results: [
        { id: "0", ruleIds: ["now"] },
        { id: "1", ruleIds: [] },
      ],
    });
    const plan = await planDelivery(user, book, events, now);
    expect(plan.actions.map((a) => [a.ruleId, a.item.messageId])).toEqual([
      ["orders", "two"],
      ["now", "one"],
    ]);
    expect(plan.unresolved.get(events[0])?.rules.map((r) => r.id)).toEqual([
      "orders",
    ]);
    expect(plan.unresolved.has(events[1])).toBe(false);
    expect(
      String(vi.mocked(actionCompletion).mock.calls[1][2].body),
    ).not.toContain("Earlier terms");
    answer({ results: [{ id: "0", ruleIds: ["orders"] }] });
    const retry = await planDelivery(user, book, events, now);
    expect(retry.unresolved.size).toBe(0);
    expect(retry.actions.map((a) => [a.ruleId, a.item.messageId])).toEqual([
      ["orders", "one"],
      ["orders", "two"],
      ["now", "one"],
    ]);
    expect(mailMatchHistory).toHaveBeenCalledTimes(3);
    expect(actionCompletion).toHaveBeenCalledTimes(3);
  });

  it("keeps activation and previous decisions when a displayed default is explicitly saved", async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const rule: Workflow = {
      id: "local",
      name: "Local",
      trigger: "mail.inbox",
      mailboxId: "one",
      filters: [],
      enabled: true,
      matchPolicy: "all",
      prompt: "Classify invoices",
      promptSteps: ["match"],
      actions: [{ kind: "mail.label", label: "Invoice" }],
    };
    const book = await replaceRules("mail", [rule]);
    const event: Observed = {
      trigger: "mail.inbox",
      item: { ...arrive("existing")[0].item, mailStage: "Live" },
      evidence: { context: "Previously arrived" },
    };
    answer({ results: [{ id: "0", ruleIds: [rule.id] }] });
    expect(await planEvents(user, book, [event])).toHaveLength(1);
    clock.mockReturnValue(now + 100);
    const edited = prepareRuleSave(
      updateEditorRule(rule, { scope: "thread", historyLimit: 8 }),
      rule,
    );
    const same = await replaceRules("mail", [edited]);
    expect(same.since).toEqual(book.since);
    expect(await planEvents(user, same, [event])).toHaveLength(1);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    const different = await replaceRules("mail", [
      { ...edited, historyLimit: 7 },
    ]);
    expect(different.since.local).toBe(now + 100);
    expect(await planEvents(user, different, [event])).toEqual([]);
  });

  it("upgrades encrypted rules once and preserves mailbox ownership, activations, order and drafts", async () => {
    const file = workspaceFile(user, "mail");
    const before = {
      workflowVersion: 5,
      timerVersion: 1,
      revision: "v5",
      enabled: true,
      since: { local: 12, alert: 14 },
      mailOrigins: { local: "one" },
      sentFrom: 19,
      rules: [
        {
          ...note("local", []),
          trigger: "mail.inbox",
          mailboxId: "one",
          prompt: "When someone needs a reply.",
          promptSteps: ["match"],
          matchPolicy: "first",
          actions: [
            {
              kind: "mail.label",
              label: "Needs answer",
              threadStatus: "TO_REPLY",
            },
            { kind: "mail.draftReply", threadDraft: true },
          ],
        },
        {
          ...note("alert", []),
          trigger: "mail.status",
          mailboxId: "one",
          filters: [
            { field: "direction", operator: "equals", value: "Incoming" },
            {
              field: "conversationStatus",
              operator: "equals",
              value: "To Reply",
              where: { field: "title", operator: "contains", value: "invoice" },
            },
          ],
          actions: [
            {
              kind: "notes.create",
              title: "{conversationStatus}",
              text: "{threadId}",
            },
          ],
        },
      ],
    };
    await writeEncryptedJson(file, before);
    const config = await getWorkflows(user, "mail");
    expect(config.revision).not.toBe(before.revision);
    expect(config.since).toEqual(before.since);
    expect(config.mailOrigins).toEqual(before.mailOrigins);
    expect(config.sentFrom).toBe(19);
    expect(config.rules.map((r) => r.id)).toEqual(["local", "alert"]);
    expect(config.rules[0]).toEqual({
      ...before.rules[0],
      exclusiveGroup: "Conversation status",
      actions: [
        { kind: "mail.label", label: "Needs answer" },
        { kind: "mail.draftReply", threadDraft: true },
      ],
    });
    expect(config.rules[1]).toMatchObject({
      trigger: "mail.inbox",
      mailboxId: "one",
      filters: [
        { field: "direction", value: "Incoming" },
        { field: "labels", value: "Needs answer" },
        { field: "title", value: "invoice" },
      ],
      actions: [{ kind: "notes.create", title: "{labels}" }],
    });
    expect(
      saveWorkflows.safeParse({
        domain: "mail",
        revision: config.revision,
        enabled: true,
        rules: config.rules,
      }).success,
    ).toBe(true);
    expect(await readEncryptedJson(file)).toMatchObject({
      workflowVersion: 10,
      rules: config.rules,
    });
    expect(await getWorkflows(user, "mail")).toEqual(config);
  });
});

describe("background delivery", () => {
  async function inbox(actions: RuleAction[], match = false) {
    const rule = {
      id: "test-delivery",
      name: "Review",
      trigger: "messages.received" as const,
      enabled: true,
      filters: [],
      actions,
      ...(match
        ? {
            prompt: "Project discussions",
            promptSteps: ["match" as const],
            matchPolicy: "all" as const,
          }
        : {}),
    };
    const config = await saveWorkflowConfig(user, {
      domain: "messages",
      revision: "initial",
      enabled: true,
      rules: [rule],
    });
    const tick = (incoming = false) =>
      processObserved(
        user,
        new Map([["messages", config]]),
        incoming ? [{ trigger: rule.trigger, item }] : [],
        logger,
      );
    return { config, tick };
  }
  it("recovers an unclassified observation from disk without receiving the same message again", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now());
    const { tick } = await inbox([newAction("notes.create")], true);
    vi.mocked(actionCompletion).mockResolvedValueOnce(
      new Response("unavailable", { status: 503 }),
    );
    await tick(true);
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    await tick(true);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    now.mockReturnValue(Date.now() + 61_000);
    answer({ results: [{ id: "0", ruleIds: ["test-delivery"] }] });
    await tick();
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
    await tick(true);
    expect(actionCompletion).toHaveBeenCalledTimes(2);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
  });
  it("honors a rule disabled during generation and suppresses the rest of its actions", async () => {
    const { config, tick } = await inbox([
      {
        ...newAction("notes.create"),
        transform: { prompt: "Summarize the conversation" },
      },
      newAction("tasks.create"),
    ]);
    vi.mocked(actionCompletion).mockImplementationOnce(async () => {
      await saveWorkflowConfig(user, {
        ...config,
        domain: "messages",
        rules: config.rules.map((rule) => ({ ...rule, enabled: false })),
      });
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                title: "Summary",
                text: "Never save this",
              }),
            },
          },
        ],
      });
    });
    await tick(true);
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    expect(await readRuns(user)).toMatchObject([
      { status: "skipped", detail: "Automation changed during preparation." },
    ]);
  });
  it("reuses a completed step when generation fails before a subsequent write", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now());
    const { tick } = await inbox([
      newAction("notes.create"),
      {
        ...newAction("tasks.create"),
        transform: { prompt: "Describe the last result" },
      },
    ]);
    vi.mocked(actionCompletion).mockResolvedValueOnce(
      new Response("unavailable", { status: 503 }),
    );
    await tick(true);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
    expect((await readRuns(user)).map((r) => r.status)).toContain("retrying");
    now.mockReturnValue(Date.now() + 61_000);
    answer({ title: "Follow up", text: "Follow up on the note" });
    await tick();
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(2);
    expect(appendWorkspaceItem).toHaveBeenLastCalledWith(
      user,
      expect.objectContaining({ notes: "Follow up on the note" }),
      "tasks",
    );
    expect((await readRuns(user)).map((r) => r.status)).toEqual([
      "done",
      "done",
    ]);
  });
  it("does not retry uncertain writes or run their dependent actions", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now());
    const { tick } = await inbox([
      newAction("notes.create"),
      newAction("tasks.create"),
    ]);
    vi.mocked(appendWorkspaceItem).mockRejectedValueOnce(
      new Error("ambiguous network outcome"),
    );
    await tick(true);
    now.mockReturnValue(Date.now() + 3_600_000);
    await tick(true);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
    expect((await readRuns(user)).map((r) => r.status)).toEqual(["failed"]);
  });
});

describe("trigger to prompt to action", () => {
  it.each([
    "messages.command",
    "messages.hotkey",
  ] as const)("retargets an existing classifier to %s, applies its label exactly once and restores its priority", async (trigger) => {
    const local = await getLocalRules(user, "messages");
    const book = await getWorkflows(user, "messages");
    const old = book.rules[0];
    const command = trigger === "messages.command" ? "/work" : "Ctrl+Alt+Y";
    const moved = workflowValue({ ...switchTrigger(old, trigger), command });
    const updated = await saveWorkflowConfig(
      user,
      saveRuleBook.parse({
        domain: "messages",
        enabled: true,
        revision: book.revision,
        rules: [moved, ...book.rules.slice(1)],
      }),
    );
    const stored = await getLocalRules(user, "messages");
    expect(stored.rules.map((r) => r.id)).toEqual(
      local.rules.slice(1).map((r) => r.id),
    );
    expect(
      eligibleEvents(updated, [{ trigger: "messages.received", item }]),
    ).toEqual([]);
    expect(await getWorkflows(user, "messages")).toEqual(updated);
    const attempt = {
      requestId: crypto.randomUUID(),
      domain: "messages" as const,
      id: old.id,
      binding: command,
      revision: updated.revision,
      selection: { chatId: "chat" },
    };
    answer({ matches: true });
    await runManualRule(user, attempt, logger);
    await runManualRule(user, attempt, logger);
    expect(assignRuleLabel).toHaveBeenCalledTimes(1);
    expect(assignRuleLabel).toHaveBeenCalledWith(
      user,
      "messages",
      "chat",
      "Business",
    );
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    await saveWorkflowConfig(user, {
      domain: "messages",
      enabled: true,
      revision: updated.revision,
      rules: [old, ...updated.rules.slice(1)],
    });
    expect((await getLocalRules(user, "messages")).rules).toEqual(local.rules);
    expect(
      (await getWorkflows(user, "messages")).rules.filter((r) => r.command),
    ).toEqual(commandDefaults);
    await expect(runManualRule(user, attempt, logger)).rejects.toThrow(
      /changed/,
    );
  });
  it("rejects stale edits on either side of a trigger change without a partial write", async () => {
    const original = await getLocalRules(user, "messages");
    const before = await getWorkflows(user, "messages");
    const first = before.rules[0];
    const moved = workflowValue({
      ...switchTrigger(first, "messages.command"),
      command: "assign",
    });
    const input = {
      domain: "messages" as const,
      ...before,
      rules: [moved, ...before.rules.slice(1)],
    };
    await setLocalRules(user, {
      domain: "messages",
      enabled: false,
      revision: original.revision,
      rules: original.rules,
    });
    const changed = await getWorkflows(user, "messages");
    expect(changed.rules).toEqual(before.rules);
    await expect(saveWorkflowConfig(user, input)).rejects.toThrow(
      /another window/,
    );
    await expect(
      saveClassification(user, {
        domain: "messages",
        revision: original.revision,
        rules: original.rules,
        enabled: true,
      }),
    ).rejects.toThrow(/another window/);
    expect(await getWorkflows(user, "messages")).toEqual(changed);
    expect(
      saveRuleBook.safeParse({ ...input, rules: [...input.rules, first] })
        .success,
    ).toBe(false);
  });
  it.each([
    "sync",
    "live",
  ])("deduplicates the live listener and conversation list for a single incoming message with %s first", async (order) => {
    const book = await getWorkflows(user, "messages");
    const rule: Workflow = {
      id: "file",
      name: "Capture",
      trigger: "messages.received",
      filters: [{ field: "text", operator: "contains", value: "review" }],
      actions: [newAction("tasks.create")],
      enabled: true,
    };
    const config = await saveWorkflowConfig(
      user,
      saveRuleBook.parse({
        domain: "messages",
        revision: book.revision,
        enabled: true,
        rules: [rule],
      }),
    );
    const time = Date.now();
    const live = async (messageId = "a") => {
      await enqueueObserved(user, "messages", config, [
        {
          trigger: "messages.received",
          item: { ...item, time, id: `live-${messageId}`, messageId },
        },
      ]);
      await drainObserved(user, "messages", config, logger);
    };
    const sync = () =>
      dispatchSynced(
        user,
        "messages",
        config,
        [
          {
            item: {
              ...item,
              id: "chat",
              version: new Date(time).toISOString(),
            },
            metadata: { time, messageId: "a", chatId: "chat" },
          },
        ],
        logger,
      );
    if (order === "sync") {
      await sync();
      await live();
    } else {
      await live();
      await sync();
    }
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
    await live("b");
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(2);
    expect(actionCompletion).not.toHaveBeenCalled();
  });
  it("persists promptless trigger groups, projects the same message event and labels without AI", async () => {
    const book = await getWorkflows(user, "messages");
    const first = book.rules[0];
    const filtered = prepareRuleSave<Workflow>(
      {
        ...first,
        trigger: "messages.received",
        matchPolicy: "first",
        prompt: " ",
        filters: [
          { field: "title", operator: "contains", value: "Plan" },
          { join: "or", field: "text", operator: "contains", value: "Friday" },
          {
            join: "andNot",
            field: "network",
            operator: "equals",
            value: "SMS",
          },
        ],
      },
      first,
    );
    const sms: Workflow = {
      ...book.rules[3],
      filters: [
        { field: "network", operator: "equals", value: "SMS" },
        { field: "title", operator: "contains", value: "Plan", join: "andNot" },
      ],
      prompt: undefined,
      promptSteps: undefined,
    };
    const config = await saveWorkflowConfig(
      user,
      saveRuleBook.parse({
        domain: "messages",
        revision: book.revision,
        enabled: true,
        rules: [filtered, sms],
      }),
    );
    const reloaded = await getWorkflows(user, "messages");
    expect(reloaded.rules).toEqual(config.rules);
    expect(
      (await getLocalRules(user, "messages")).rules.map((r) => r.id),
    ).toEqual([filtered.id, sms.id]);
    const messages = ["WhatsApp", "SMS", "SMS"].map((network, index) => ({
      item: {
        ...item,
        id: `m${index}`,
        network,
        title: index === 2 ? "Plan" : item.title,
        version: "v1",
      },
    }));
    const result = await dispatchSynced(
      user,
      "messages",
      reloaded,
      messages,
      logger,
    );
    expect(messages.map((m) => result?.get(m.item.id)?.labels)).toEqual([
      ["Business"],
      ["Other"],
      ["Business"],
    ]);
    expect(
      (
        await planEvents(
          user,
          reloaded,
          messages.map((m) => ({
            trigger: "messages.received" as const,
            item: { ...m.item, chatId: m.item.id, id: `next-${m.item.id}` },
          })),
        )
      ).map((step) => step.item.id),
    ).toEqual([]); // Already checked these conversations inside the cooldown.
    const after = await planEvents(
      user,
      reloaded,
      messages.map((m) => ({
        trigger: "messages.received",
        item: { ...m.item, chatId: m.item.id },
      })),
      Date.now() + 86_400_001,
    );
    expect(after.map((step) => step.item.id)).toEqual(["m0", "m2", "m1"]);
    expect(actionCompletion).not.toHaveBeenCalled();
  });

  it("allows overlapping classifications while taking only the earliest exclusive match", async () => {
    const book = await getWorkflows(user, "messages");
    const rules = book.rules.map((rule, i) =>
      i < 2 ? { ...rule, matchPolicy: "first" as const } : rule,
    );
    const config = await saveWorkflowConfig(user, {
      domain: "messages",
      revision: book.revision,
      enabled: true,
      rules,
    });
    answer({
      results: [{ id: "0", ruleIds: ["notification", "casual", "business"] }],
    });
    const result = await dispatchSynced(
      user,
      "messages",
      config,
      [{ item: { ...item, version: "v1" } }],
      logger,
    );
    expect(result?.get(item.id)?.labels).toEqual(["Business", "Notification"]);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    expect((await readRuns(user)).map((r) => r.name).reverse()).toEqual([
      "Business conversations",
      "Notifications",
    ]);
  });
  it("filters conditional matches before AI and journals the actual action", async () => {
    const book = await getWorkflows(user, "messages");
    const filtered = {
      ...book.rules[0],
      filters: [
        {
          field: "network" as const,
          operator: "equals" as const,
          value: "SMS",
        },
      ],
    };
    const config = await saveWorkflowConfig(user, {
      domain: "messages",
      revision: book.revision,
      enabled: true,
      rules: [filtered, ...book.rules.slice(1)],
    });
    answer({ results: [{ id: "0", ruleIds: ["casual"] }] });
    const result = await dispatchSynced(
      user,
      "messages",
      config,
      [{ item: { ...item, version: "v1", network: "WhatsApp" } }],
      logger,
    );
    expect(result?.get(item.id)?.labels).toEqual(["Casual"]);
    const request = JSON.parse(
      String(vi.mocked(actionCompletion).mock.calls[0][2].body),
    );
    expect(JSON.parse(request.messages[1].content).rules).toEqual(
      book.rules
        .slice(1, 4)
        .map(({ id, prompt }) => ({ id, condition: prompt })),
    );
    expect(book.rules[3].prompt?.trim()).toBeTruthy();
    expect(await readRuns(user)).toMatchObject([
      {
        name: "Casual conversations",
        action: "messages.label",
        status: "done",
      },
    ]);
  });
  it("upgrades untouched task pairs once without changing timing instructions, activation or timer links", async () => {
    const initial = await getWorkflows(user, "tasks");
    const other = initial.rules.filter(
      (rule) =>
        !["date-language", "explicit-times", "timed", "all-day"].includes(
          rule.id,
        ),
    );
    const before: Workflow[] = [
      ...separateDateInstructions().map(analysisInstruction),
      taskCalendarRule(
        { id: "timed", name: "Timed tasks to calendar", enabled: true },
        "Timed",
      ),
      taskCalendarRule(
        { id: "all-day", name: "Date-only tasks to calendar", enabled: true },
        "All day",
      ),
      ...other,
    ];
    const file = workspaceFile(user, "tasks");
    const since = Object.fromEntries(before.map((r) => [r.id, 123]));
    await writeEncryptedJson(file, {
      ...initial,
      workflowVersion: 6,
      timerVersion: 1,
      rules: before,
      since,
    });
    const after = await getWorkflows(user, "tasks");
    expect(after.revision).not.toBe(initial.revision);
    expect(after.rules.slice(2)).toEqual(other);
    expect(after.rules).toHaveLength(before.length - 2);
    expect(after.rules[0].actions).toEqual([
      {
        kind: "tasks.instruction",
        text: taskPolicy(separateDateInstructions()).aiInstructions,
      },
    ]);
    expect(after.since).toEqual(
      Object.fromEntries(after.rules.map((r) => [r.id, 123])),
    );
    expect(after.rules[1].orTriggers).toHaveLength(1);
    expect(await getWorkflows(user, "tasks")).toEqual(after);
    await expect(
      saveWorkflowConfig(user, { ...initial, domain: "tasks" }),
    ).rejects.toThrow("changed in another window");
    for (const timing of ["Timed", "All day", undefined]) {
      const event = {
        trigger: "tasks.calendar" as const,
        item: { ...item, time: 124, timing },
      };
      const planned = await planEvents(user, after, [event], 124);
      expect(planned.map((p) => p.action.kind)).toEqual(
        timing ? ["tasks.calendar"] : [],
      );
    }
  });

  it("keeps analysis rules in the same book when editing timers and preserves calendar settings", async () => {
    const initial = await getTodoIntegration(user);
    await updateTodoIntegration(user, async (state) => {
      state.defaultCalendar = {
        connectionId: "account",
        calendarId: "calendar",
      };
    });
    const prefs = initial.taskRules.map((r) =>
      r.action === "tomorrow" ? { ...r, value: 4 } : r,
    );
    await saveTaskRules(user, {
      revision: initial.rulesRevision,
      rules: prefs,
    });
    const config = await getWorkflows(user, "tasks");
    expect(config.rules.filter((r) => r.timerId)).toHaveLength(3);
    expect(
      config.rules.filter((r) => r.trigger === "tasks.analysis"),
    ).toHaveLength(4);
    expect(taskPolicy(prefs)).toEqual(
      taskPolicy((await getTodoIntegration(user)).taskRules),
    );
    expect(
      config.rules.find((r) => r.actions[0].kind === "tasks.tomorrow")
        ?.actions[0].value,
    ).toBe(4);
    const edited = config.rules.map((r) =>
      r.actions[0].kind === "tasks.urgent"
        ? { ...r, actions: [newAction("notes.create")] }
        : r,
    );
    await saveWorkflowConfig(user, {
      domain: "tasks",
      ...config,
      rules: edited,
    });
    const saved = await getTodoIntegration(user);
    expect(taskPolicy(saved.taskRules).lateNightHour).toBe(4);
    expect(saved.defaultCalendar?.calendarId).toBe("calendar");
    expect((await getWorkflows(user, "tasks")).rules).toEqual(edited);
  });
  async function manual(
    trigger = "notes.command",
    binding = "recap",
    prompt?: string,
  ) {
    const config = await saveWorkflowConfig(
      user,
      saveWorkflows.parse({
        enabled: true,
        revision: "initial",
        domain: "notes",
        rules: [
          {
            ...blankWorkflow("notes"),
            id: "review",
            name: "Review",
            trigger,
            command: binding,
            prompt,
            promptSteps: ["write"],
            actions: [newAction("tasks.create"), newAction("notes.create")],
          },
        ],
      }),
    );
    return {
      requestId: "5d6cf1ee-b467-439d-96c1-2af0ae80b407",
      domain: "notes" as const,
      id: "review",
      binding,
      revision: config.revision,
      selection: { title: item.title, text: item.text },
    };
  }
  it("shares one prompt result across actions and does not run it again on replay", async () => {
    const input = await manual(
      "notes.command",
      "recap",
      "Turn this into a short follow-up.",
    );
    answer({ title: "Review the plan", text: "Ask the team for feedback." });
    await runManualRule(user, input, logger);
    await runManualRule(user, input, logger);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(2);
    for (const kind of ["tasks", "notes"])
      expect(appendWorkspaceItem).toHaveBeenCalledWith(
        user,
        expect.objectContaining({
          title: "Review the plan",
          notes:
            kind === "notes"
              ? "# Review the plan\n\nAsk the team for feedback."
              : "Ask the team for feedback.",
        }),
        kind,
      );
  });
  it("checks the revision, exact binding and trigger kind before running a hotkey", async () => {
    const input = await manual("notes.hotkey", "Ctrl+Alt+J");
    await expect(
      runManualRule(user, { ...input, revision: "old" }, logger),
    ).rejects.toThrow();
    await expect(
      runManualRule(user, { ...input, binding: "Ctrl+Alt+K" }, logger),
    ).rejects.toThrow();
    await expect(
      runManualRule(user, { ...input, argument: "unexpected" }, logger),
    ).rejects.toThrow();
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    await runManualRule(user, input, logger);
    expect(actionCompletion).not.toHaveBeenCalled();
    expect(appendWorkspaceItem).toHaveBeenCalledWith(
      user,
      expect.objectContaining({ title: item.title, notes: item.text }),
      "tasks",
    );
  });
  it("keeps message hotkeys and multi-word bindings connected to the existing command handlers", async () => {
    await saveWorkflowConfig(
      user,
      saveWorkflows.parse({
        domain: "messages",
        revision: "initial",
        enabled: true,
        rules: [
          {
            ...commandDefaults[2],
            trigger: "messages.hotkey",
            command: "alt+ctrl+j",
          },
          {
            ...commandDefaults[3],
            arguments: true,
            command: "send in an hour",
          },
        ],
      }),
    );
    const config = await getWorkflows(user, "messages");
    const input = {
      domain: "messages" as const,
      revision: config.revision,
      id: "command-draft",
      requestId: crypto.randomUUID(),
      binding: "Ctrl+Alt+J",
      selection: { chatId: "chat" },
    };
    answer({ title: "Reply", text: "Ready for review" });
    expect((await runManualRule(user, input, logger)).outputs[0].text).toBe(
      "Ready for review",
    );
    expect(conversationContext).toHaveBeenCalledWith(user, "chat", {
      scope: "lines",
      historyLimit: 50,
      before: undefined,
    });
    const scheduler = {
      ...input,
      id: "command-later",
      binding: "send in an hour",
      requestId: crypto.randomUUID(),
    };
    const opened = await runManualRule(user, scheduler, logger);
    expect(opened.outputs).toMatchObject([
      {
        action: "messages.later",
        text: "",
        target: "chat",
        minutes: 60,
        scheduleId: expect.any(String),
      },
    ]);
    const prefilled = await runManualRule(
      user,
      {
        ...scheduler,
        argument: "Reply at noon",
        requestId: crypto.randomUUID(),
      },
      logger,
    );
    expect(prefilled.outputs[0].text).toBe("Reply at noon");
    expect(
      (await readRuns(user))
        .filter((r) => r.action === "messages.later")
        .map((r) => r.status),
    ).toEqual(["draft", "draft"]);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    await expect(
      runManualRule(user, { ...input, binding: "/draft" }, logger),
    ).rejects.toThrow();
  });
  it("checks conditions once after filters, skips non-matches and refuses unexpected model fields", async () => {
    const now = Date.now(),
      base = {
        ...blankWorkflow("mail"),
        name: "Review",
        prompt: "Only proposals",
        promptSteps: ["match" as const],
        filters: [
          {
            field: "text" as const,
            operator: "contains" as const,
            value: "Review",
          },
        ],
        actions: [newAction("tasks.create"), newAction("notes.create")],
      };
    const config = await saveWorkflowConfig(
      user,
      saveWorkflows.parse({
        domain: "mail",
        revision: "initial",
        enabled: true,
        rules: [base],
      }),
    );
    const observe = async (id: string, text: string) =>
      processObserved(
        user,
        new Map([["mail", config]]),
        [
          {
            trigger: "mail.received",
            item: {
              ...item,
              id,
              text,
              time: Math.max(now, config.since[base.id]),
            },
          },
        ],
        logger,
      );
    await observe("irrelevant", "unrelated");
    expect(actionCompletion).not.toHaveBeenCalled();
    answer({ matches: false });
    await observe("no", item.text);
    expect((await readRuns(user)).map((x) => x.status)).toEqual([
      "skipped",
      "skipped",
    ]);
    answer({ matches: true, target: "other mailbox" });
    await observe("invalid", item.text);
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    answer({ matches: true });
    await observe("yes", item.text);
    await observe("yes", item.text);
    expect(actionCompletion).toHaveBeenCalledTimes(3);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(2);
  });
});

describe("shared app functions", () => {
  const op = (name: string, values: unknown): RuleAction => ({
    kind: "general.operation",
    approved: true,
    operation: { name, input: JSON.stringify(values) },
  });
  async function setup(actions: RuleAction[], prompt?: string) {
    const config = await saveWorkflowConfig(
      user,
      saveWorkflows.parse({
        revision: "initial",
        domain: "messages",
        enabled: true,
        rules: [
          {
            id: "test",
            name: "My custom command",
            trigger: "messages.command",
            command: "/custom",
            enabled: true,
            filters: [],
            prompt,
            promptSteps: ["write"],
            actions,
          },
        ],
      }),
    );
    return {
      requestId: crypto.randomUUID(),
      domain: "messages" as const,
      id: "test",
      revision: config.revision,
      binding: "/custom",
      selection: { chatId: "source", text: "A new message", messageId: "new" },
    };
  }
  it("resolves the target revision and fails safely if it changes between reading and updating", async () => {
    const note = { id: "note", title: "Project", notes: "First", createdAt: 1 };
    vi.mocked(getTodoState)
      .mockResolvedValueOnce({ revision: "r1", tasks: [note] })
      .mockResolvedValueOnce({ revision: "r2", tasks: [note] });
    const input = await setup([
      op("workspace.mutate", {
        workspace: "notes",
        operation: "update",
        id: "note",
        notes: "{text}",
      }),
    ]);
    await expect(runManualRule(user, input, logger)).rejects.toThrow(
      /workspace changed/,
    );
    expect(saveTodoState).not.toHaveBeenCalled();
  });
  it("reads and updates exactly one note by revision and uses both step results without a second AI call", async () => {
    const note = { id: "note", title: "Project", notes: "First", createdAt: 1 };
    const other = { id: "other", title: "Second", notes: "Keep", createdAt: 2 };
    vi.mocked(getTodoState).mockResolvedValue({
      revision: "r1",
      tasks: [note, other],
    });
    vi.mocked(saveTodoState).mockResolvedValue({ revision: "r2" });
    const input = await setup([
      op("workspace.read", { workspace: "notes", id: "note" }),
      op("workspace.mutate", {
        workspace: "notes",
        operation: "update",
        revision: "{result.revision}",
        id: "{result.item.id}",
        notes: "{result.item.notes}\n{text}",
      }),
      { kind: "general.input", text: "Added to {steps.1.item.title}." },
    ]);
    const result = await runManualRule(user, input, logger);
    expect(saveTodoState).toHaveBeenCalledWith(
      user,
      "r1",
      [{ ...note, notes: "First\nA new message" }, other],
      "notes",
    );
    expect(result.outputs).toMatchObject([
      { text: "Added to Project.", target: "source" },
    ]);
    expect(actionCompletion).not.toHaveBeenCalled();
    expect(JSON.stringify(await readRuns(user))).not.toContain("First");
    await runManualRule(user, input, logger);
    expect(saveTodoState).toHaveBeenCalledTimes(1);
  });
  it("can transform a lookup result for a new custom command without a special handler", async () => {
    vi.mocked(getTodoState).mockResolvedValue({
      revision: "r1",
      tasks: [
        { id: "note", title: "Brief", notes: "A long text", createdAt: 1 },
      ],
    });
    const input = await setup([
      op("workspace.read", { workspace: "notes", id: "note" }),
      {
        ...newAction("general.input"),
        transform: { prompt: "Summarize the note in Italian" },
      },
    ]);
    answer({ title: "Brief", text: "In breve." });
    expect((await runManualRule(user, input, logger)).outputs[0]).toMatchObject(
      { text: "In breve.", action: "general.input" },
    );
    const req = vi.mocked(actionCompletion).mock.calls[0][2];
    expect(
      JSON.parse(JSON.parse(String(req.body)).messages[1].content)
        .previousResult,
    ).toContain("A long text");
    expect(actionCompletion).toHaveBeenCalledTimes(1);
  });
  it("validates named prompt outputs before any writes and shares one generation across actions", async () => {
    const input = await setup(
      [
        { kind: "general.input", text: "{text}" },
        {
          kind: "notes.create",
          title: "{ai.project}",
          text: "{ai.localTime} · {text}",
        },
      ],
      "Extract the project and time",
    );
    answer({
      title: "Brief",
      text: "Complete",
      ai: { project: "Apollo", localTime: "2027-01-01T14:00" },
    });
    const result = await runManualRule(user, input, logger);
    expect(result.outputs[0].text).toBe("Complete");
    expect(appendWorkspaceItem).toHaveBeenCalledWith(
      user,
      expect.objectContaining({
        title: "Apollo",
        notes: "# Apollo\n\n2027-01-01T14:00 · Complete",
      }),
      "notes",
    );
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    answer({
      title: "New",
      text: "No time",
      ai: { project: "Secret", localTime: null },
    });
    await expect(
      runManualRule(user, { ...input, requestId: crypto.randomUUID() }, logger),
    ).rejects.toThrow(/invalid result/);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
  });

  it("does not run a dependent write if the earlier lookup failed during automatic processing", async () => {
    vi.mocked(getTodoState).mockResolvedValue({ revision: "r1", tasks: [] });
    const rule = {
      id: "lookup",
      name: "Review",
      enabled: true,
      trigger: "messages.received" as const,
      filters: [],
      actions: [
        op("workspace.read", { workspace: "notes", id: "missing" }),
        newAction("tasks.create"),
      ],
    };
    const config = await saveWorkflowConfig(user, {
      domain: "messages",
      revision: "initial",
      enabled: true,
      rules: [rule],
    });
    const observed = [{ trigger: rule.trigger, item }];
    await processObserved(
      user,
      new Map([["messages", config]]),
      observed,
      logger,
    );
    await processObserved(
      user,
      new Map([["messages", config]]),
      observed,
      logger,
    );
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    expect((await readRuns(user)).map((r) => r.status)).toEqual(["failed"]);
  });
  it("records only its own note revision and leaves the next human edit eligible", async () => {
    const previous = {
      id: "note",
      title: "Project",
      notes: "Start",
      createdAt: 1,
    };
    const updated = { ...previous, notes: "Updates\n- [ ] Follow up" };
    await compareSnapshot(user, "notes", {
      [hashId("note")]: hashId(previous.title, previous.notes),
    });
    vi.mocked(getTodoState)
      .mockResolvedValueOnce({ revision: "r1", tasks: [previous] })
      .mockResolvedValueOnce({ revision: "r2", tasks: [updated] });
    vi.mocked(saveTodoState).mockResolvedValue({ revision: "r2" });
    const input = await setup([
      op("workspace.mutate", {
        workspace: "notes",
        operation: "update",
        revision: "r1",
        id: "note",
        notes: updated.notes,
      }),
    ]);
    await runManualRule(user, input, logger);
    const records = { [hashId("note")]: hashId(updated.title, updated.notes) };
    const prior = await compareSnapshot(user, "notes", records, false);
    expect(prior.items[hashId("note")]).toBe(records[hashId("note")]);
    expect(prior.items[hashId(hashId("note", "Follow up"))]).toBe(
      hashId("Follow up"),
    );
    const now = Date.now();
    const row = {
      item: { id: "note", title: "Project", text: updated.notes },
      version: records[hashId("note")],
    };
    expect(snapshotEvents("notes", [row], prior, now)).toHaveLength(0);
    expect(
      snapshotEvents("notes", [{ ...row, version: "manual" }], prior, now)[0]
        .trigger,
    ).toBe("notes.changed");
  });
  it("does not let simultaneous scans split a sequence between observers", async () => {
    const rule = {
      id: "race",
      name: "Record",
      enabled: true,
      trigger: "messages.received" as const,
      filters: [],
      actions: [
        newAction("notes.create"),
        { ...newAction("tasks.create"), text: "{result.id}" },
      ],
    };
    const config = await saveWorkflowConfig(user, {
      domain: "messages",
      revision: "initial",
      enabled: true,
      rules: [rule],
    });
    const run = () =>
      processObserved(
        user,
        new Map([["messages", config]]),
        [{ trigger: rule.trigger, item }],
        logger,
      );
    await Promise.all([run(), run(), run()]);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(2);
    expect(appendWorkspaceItem).toHaveBeenLastCalledWith(
      user,
      expect.objectContaining({
        notes: vi.mocked(appendWorkspaceItem).mock.calls[0][1].id,
      }),
      "tasks",
    );
  });
});

it("binds a classification to its incoming message even if a newer message arrives", () => {
  const item = { id: "room", version: "2026-06-05T13:30:00Z" };
  const trigger = {
    chatId: "room",
    id: "first",
    sender: "Sam",
    time: item.version,
    text: "hello",
    outgoing: false,
    deleted: false,
    attachments: [],
  };
  const next = { ...trigger, id: "second", time: "2026-06-05T13:30:01Z" };
  expect(classifiedMessage(item, [next, trigger])).toMatchObject({
    messageId: "first",
    text: "hello",
    sender: "Sam",
  });
  for (const messages of [
    [next],
    [{ ...trigger, deleted: true }],
    [{ ...trigger, outgoing: true }],
    [{ ...trigger, chatId: "another" }],
    [trigger, { ...trigger, id: "ambiguous" }],
  ]) {
    expect(classifiedMessage(item, messages)).toBeUndefined();
  }
});

describe("durable rule timers", () => {
  const start = Date.UTC(2026, 11, 22, 10);
  const hour = 3_600_000;
  function task(due = start + 15 * hour, estimate = 3600) {
    return {
      id: "task-example",
      title: "Project review",
      notes: "Plan",
      createdAt: start,
      confirmedAt: start,
      updatedAt: start,
      deadlineOverride: true,
      deadline: { at: due },
      estimatedSeconds: estimate,
    };
  }
  const readTasks = (tasks: ReturnType<typeof task>[]) =>
    vi.mocked(getTodoState).mockResolvedValue({ tasks, revision: "fixture" });
  const check = async () => {
    const config = await getWorkflows(user, "tasks");
    await processObserved(user, new Map([["tasks", config]]), [], logger, true);
  };
  it.each([
    ["mail", "mail.received", "general.show"],
    ["messages", "messages.received", "notes.create"],
    ["calendars", "calendars.created", "tasks.create"],
    ["tasks", "tasks.created", "notes.create"],
    ["notes", "notes.created", "tasks.create"],
    ["agents", "agents.completed", "general.show"],
    ["contacts", "contacts.created", "notes.create"],
  ] as const)("dispatches a named timer from %s through the same stored queue and action pipeline", async (source, trigger, kind) => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const rules = timerPair(
      {
        ...blankWorkflow(source),
        trigger,
        name: "Follow up",
        actions: [newAction(kind)],
      },
      { anchor: "now", offset: 5 },
    );
    const saved = saveWorkflows.parse({
      domain: source,
      enabled: true,
      revision: "initial",
      rules,
    });
    const config = {
      ...saved,
      since: Object.fromEntries(rules.map((r) => [r.id, start])),
    };
    const item = {
      id: "first",
      itemId: "one",
      title: "Example",
      text: "Follow up here",
      time: start,
    };
    const rows = [{ item }];
    const setup = eligibleEvents(config, [{ trigger, item }]);
    expect(setup).toHaveLength(1);
    expect((await executeAction(user, setup[0], logger)).status).toBe("done");
    const alarms = await pendingTimers(user, source, config, rows);
    expect(alarms).toHaveLength(1);
    const event = alarmEvent(source, alarms[0]);
    expect(eligibleEvents(config, [event])).toHaveLength(0);
    clock.mockReturnValue(start + 5 * 60_000);
    const due = eligibleEvents(config, [event]);
    expect(due).toHaveLength(1);
    expect(due[0].action.kind).toBe(kind);
    const status = (await executeAction(user, due[0], logger)).status;
    expect(status).toBe(kind === "general.show" ? "draft" : "done");
    expect((await executeAction(user, due[0], logger)).status).toBe(
      "duplicate",
    );
    await acknowledgeTimers(user, source, alarms);
    expect(await pendingTimers(user, source, config, rows)).toEqual([]);
  });
  it("remembers a live schedule across journal pruning and only admits newly activated rules until rescheduled", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    readTasks([task(start + 96 * hour)]);
    const rule: Workflow = {
      id: "original",
      name: "Keep track",
      enabled: true,
      trigger: "tasks.scheduled",
      filters: [],
      actions: [newAction("notes.create")],
    };
    await replaceRules("tasks", [rule]);
    await check();
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
    // Simulate activity in other tabs filling both bounded histories, then
    // use the real reservation path to roll the oldest entries out.
    const path = workspaceFile(user, "activity");
    const log = (await readEncryptedJson<{
      runs: Awaited<ReturnType<typeof readRuns>>;
      seen: Record<string, number>;
    }>(path))!;
    const original = log.runs[0];
    for (let i = 1; i <= 20_000; i++) {
      const id = `other-${i}`;
      log.seen[id] = start + i;
      if (i <= 400) log.runs.unshift({ ...original, id, at: start + i });
    }
    await writeEncryptedJson(path, log);
    clock.mockReturnValue(start + 48 * hour);
    await reserveRun(user, { ...original, id: "latest", at: Date.now() });
    expect((await readRuns(user)).some((row) => row.id === original.id)).toBe(
      false,
    );
    const more = { ...rule, id: "second", name: "Additional reminder" };
    await replaceRules("tasks", [rule, more]);
    await check();
    await check();
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(2);
    readTasks([task(start + 98 * hour)]);
    await check();
    await check();
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(4);
  });

  it.each([
    "calendar",
    "account",
    "rescheduled",
  ] as const)("keeps a pending schedule across a partial calendar read and verifies the original time on return (%s)", async (missing) => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const calendar = {
      id: "work",
      connectionId: "owner",
      calendarId: "work-provider",
      name: "Work",
      provider: "google",
      accountEmail: "owner@example.org",
      writable: true,
      primary: true,
    };
    const slot = (hours: number) => ({
      id: "appointment",
      calendarKey: calendar.id,
      title: "Check in",
      description: "Review the budget",
      location: "",
      guests: [],
      etag: "v1",
      start: new Date(start + hours * hour).toISOString(),
      end: new Date(start + (hours + 1) * hour).toISOString(),
      allDay: false,
      editable: true,
      recurring: false,
      descriptionLocked: false,
    });
    const book = await replaceRules("calendars", [
      {
        id: "write",
        name: "Meeting brief",
        enabled: true,
        trigger: "calendars.scheduled",
        filters: [],
        prompt: "Summarize",
        promptSteps: ["write"],
        actions: [newAction("notes.create")],
      },
    ]);
    const scan = () =>
      processObserved(user, new Map([["calendars", book]]), [], logger, true);
    const before = { calendars: [calendar], events: [slot(6)], warnings: [] };
    vi.mocked(getCalendarMonth).mockResolvedValueOnce(before);
    vi.mocked(actionCompletion).mockRejectedValueOnce(new Error("offline"));
    await scan();
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(start + 65_000);
    vi.mocked(getCalendarMonth).mockResolvedValueOnce(
      missing === "account"
        ? {
            calendars: [],
            events: [],
            warnings: ["Offline"],
            unavailableAccounts: [
              { provider: calendar.provider, email: calendar.accountEmail },
            ],
          }
        : {
            calendars: [calendar],
            events: [],
            warnings: ["Offline"],
            unavailableCalendarIds: [calendar.id],
          },
    );
    await scan();
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    clock.mockReturnValue(start + 210_000);
    answer({ title: "Budget", text: "Review the budget" });
    vi.mocked(getCalendarMonth).mockResolvedValue({
      ...before,
      events: [slot(missing === "rescheduled" ? 7 : 6)],
    });
    await scan();
    await scan();
    expect(actionCompletion).toHaveBeenCalledTimes(2);
    const body = String(vi.mocked(actionCompletion).mock.calls[1][2].body);
    expect(body).toContain(slot(missing === "rescheduled" ? 7 : 6).start);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
  });

  it("rechecks the original calendar date for opted-in timers after a long shutdown, without treating a partial read as deletion", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const calendar = {
      id: "work",
      connectionId: "owner",
      calendarId: "main",
      name: "Work",
      provider: "google" as const,
      accountEmail: "owner@example.org",
      writable: true,
      primary: true,
    };
    const events = ["kept", "cancelled", "moved"].map((id, i) => ({
      id,
      calendarKey: "work",
      title: id,
      description: "Before",
      location: "",
      guests: [],
      etag: "v1",
      start: new Date(start + (i + 1) * hour).toISOString(),
      end: new Date(start + (i + 2) * hour).toISOString(),
      allDay: false,
      editable: true,
      recurring: false,
      descriptionLocked: false,
    }));
    const rules = timerPair(
      {
        id: "summarize",
        enabled: true,
        name: "Meeting recap",
        trigger: "calendars.scheduled",
        filters: [],
        actions: [
          { ...newAction("notes.create"), runLate: true },
          newAction("tasks.create"),
        ],
      },
      { anchor: "end", offset: 0 },
    );
    const config = await replaceRules("calendars", rules);
    let phase = "initial";
    let reviews = 0;
    vi.mocked(getCalendarMonth).mockImplementation(async (_user, from, to) => {
      const empty = { calendars: [calendar], events: [], warnings: [] };
      if (phase === "initial") return { ...empty, events };
      if (Date.parse(from) > Date.parse(events[0].start)) return empty;
      reviews++;
      expect(Date.parse(to) - Date.parse(from)).toBeLessThanOrEqual(24 * hour);
      if (phase === "offline")
        return {
          ...empty,
          unavailableCalendarIds: [calendar.id],
          warnings: ["Provider unavailable"],
        };
      return {
        ...empty,
        events: [
          { ...events[0], description: "Latest description" },
          { ...events[2], end: new Date(start + 7 * hour).toISOString() },
        ],
      };
    });
    const scan = () =>
      processObserved(user, new Map([["calendars", config]]), [], logger, true);
    await scan();
    clock.mockReturnValue(start + 72 * hour);
    phase = "offline";
    await scan();
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    phase = "back";
    await scan();
    await scan();
    expect(
      vi.mocked(appendWorkspaceItem).mock.calls.map((c) => [c[2], c[1].notes]),
    ).toEqual([["notes", expect.stringContaining("Latest description")]]);
    expect(reviews).toBe(2);
  });

  it("reads durable alarms, dispatches just the selected timer's listeners once and leaves manual priority intact", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task();
    readTasks([t]);
    const original = await getWorkflows(user, "tasks");
    const first = original.rules.find((r) => r.id === "urgent")!;
    await saveWorkflowConfig(user, {
      domain: "tasks",
      ...original,
      rules: [
        ...original.rules,
        { ...first, id: "extra", actions: [newAction("notes.create")] },
      ],
    });
    await check();
    expect((await readRuns(user)).map((r) => r.action)).toEqual([
      "general.timer",
      "general.timer",
      "general.timer",
    ]);
    const config = await getWorkflows(user, "tasks");
    const loaded = await pendingTimers(user, "tasks", config, [
      {
        item: {
          id: t.id,
          itemId: t.id,
          title: t.title,
          text: t.notes,
          start: new Date(t.deadline.at).toISOString(),
          estimatedSeconds: 3600,
        },
      },
    ]);
    expect(loaded.map((alarm) => alarm.at)).toEqual([
      start + 2 * hour,
      start + 14 * hour,
      t.deadline.at,
    ]);
    clock.mockReturnValue(start + 2 * hour - 1);
    await check();
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    clock.mockReturnValue(start + 2 * hour);
    await Promise.all([check(), check()]);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
    expect(saveTodoState).not.toHaveBeenCalled();
    expect(await taskSignals(user, [t])).toMatchObject([
      { kind: "urgent", taskId: t.id },
    ]);
    clock.mockReturnValue(start + 14 * hour);
    await check();
    await check();
    expect(
      (await readRuns(user)).filter((r) => r.action === "tasks.remind"),
    ).toHaveLength(1);
    expect((await taskSignals(user, [t])).map((s) => s.kind)).toEqual([
      "urgent",
      "remind",
    ]);
    expect(
      await taskSignals(user, [{ ...t, completedAt: Date.now() }]),
    ).toEqual([]);
  });
  it("cancels on completion, deletion, and a changed estimate and rearms when the old deadline returns", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task();
    readTasks([t]);
    await check();
    clock.mockReturnValue(start + hour);
    readTasks([task(start + 30 * hour)]);
    await check();
    clock.mockReturnValue(start + 2 * hour);
    await check();
    expect(await taskSignals(user, [t])).toEqual([]);
    readTasks([task(t.deadline.at, 0)]);
    await check();
    expect(await taskSignals(user, [t])).toEqual([]);
    readTasks([t]);
    await check();
    expect(await taskSignals(user, [t])).toHaveLength(1);
    vi.mocked(getTodoState).mockResolvedValue({
      revision: "done",
      tasks: [{ ...t, completedAt: Date.now() }],
    });
    await check();
    clock.mockReturnValue(start + 14 * hour);
    readTasks([]);
    await check();
    expect(
      (await readRuns(user)).some((r) => r.action === "tasks.remind"),
    ).toBe(false);
  });
  it("accepts a relative timer on a note shortcut, runs filters at fire time, and never calls the previous action", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const [setup, fire] = timerPair(
      {
        ...blankWorkflow("notes"),
        name: "Check in",
        trigger: "notes.command",
        command: "/alarm",
        actions: [newAction("tasks.create")],
      },
      { anchor: "now", offset: 15 },
    );
    const initial = await saveWorkflowConfig(user, {
      domain: "notes",
      revision: "initial",
      enabled: true,
      rules: [setup, fire],
    });
    const t = task();
    readTasks([t]);
    await runManualRule(
      user,
      {
        domain: "notes",
        id: setup.id,
        binding: "/alarm",
        selection: { itemId: t.id },
        argument: "Revisit",
        requestId: crypto.randomUUID(),
        revision: initial.revision,
      },
      logger,
    );
    const updated = await saveWorkflowConfig(user, {
      domain: "notes",
      ...initial,
      rules: [
        setup,
        { ...fire, actions: [newAction("general.show")] },
        {
          ...fire,
          id: "exclude",
          filters: [{ field: "text", operator: "equals", value: "Other" }],
        },
      ],
    });
    clock.mockReturnValue(start + 15 * 60_000);
    await processObserved(
      user,
      new Map([["notes", updated]]),
      [],
      logger,
      true,
    );
    expect(
      (await readRuns(user)).find((r) => r.action === "general.show")?.draft
        ?.text,
    ).toBe("Revisit");
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
  });
  it("retires an urgent marker on a timing change but keeps timers through a rename", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task(start + 5 * hour);
    readTasks([t]);
    await check();
    expect(await taskSignals(user, [t])).toHaveLength(1);
    const change = async (offset: number) => {
      const config = await getWorkflows(user, "tasks");
      const setter = config.rules.find((r) => r.id === "timer-urgent")!;
      const timer = setter.actions[0].timer!;
      setter.actions[0].timer = { ...timer, name: "Revised", offset };
      await saveWorkflowConfig(user, { domain: "tasks", ...config });
      await check();
    };
    clock.mockReturnValue(start + hour);
    await change(-720);
    expect(await taskSignals(user, [t])).toHaveLength(1);
    expect(
      (await readRuns(user)).filter((r) => r.action === "tasks.urgent"),
    ).toHaveLength(1);
    await change(-60);
    expect(await taskSignals(user, [t])).toEqual([]);
    clock.mockReturnValue(start + 3 * hour);
    await check();
    expect(await taskSignals(user, [t])).toHaveLength(1);
  });
  it("delays an action from the completed trigger and cancels it on reopen", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task();
    const rules = timerPair(
      {
        ...blankWorkflow("tasks"),
        name: "Follow up",
        trigger: "tasks.completed",
        actions: [newAction("notes.create")],
      },
      { anchor: "now", offset: 15 },
    );
    await saveWorkflowConfig(user, {
      domain: "tasks",
      revision: "initial",
      enabled: true,
      rules,
    });
    const done = (time: number) =>
      vi.mocked(getTodoState).mockResolvedValue({
        revision: "complete",
        tasks: [{ ...t, completedAt: time }],
      });
    done(start);
    await check();
    clock.mockReturnValue(start + hour / 4);
    await check();
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
    done(start + hour / 4);
    await check();
    readTasks([t]);
    clock.mockReturnValue(start + hour / 2);
    await check();
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
  });
  it("routes live title analysis and the calendar picker through the saved actions", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task();
    readTasks([t]);
    vi.mocked(actionCompletion).mockResolvedValueOnce(
      Response.json({
        choices: [
          {
            message: {
              tool_calls: [
                {
                  function: {
                    name: "record_deadline",
                    arguments: JSON.stringify({
                      has_deadline: false,
                      local_datetime: "",
                      expression: "",
                      estimated_seconds: 900,
                      calendar_kind: "none",
                      calendar_explicit_time: false,
                    }),
                  },
                },
              ],
            },
          },
        ],
      }),
    );
    expect(await confirmTaskTitle(user, t.id, start, logger)).toMatchObject({
      analysis: { estimatedSeconds: 900 },
      estimateOnly: false,
    });
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    expect(saveTodoState).not.toHaveBeenCalled();
    expect(await taskReadyForCalendar(user, t.id, logger)).toEqual({
      kind: "needs-calendar",
      taskId: t.id,
    });
  });
  function analysisAnswer() {
    vi.mocked(actionCompletion).mockResolvedValueOnce(
      Response.json({
        choices: [
          {
            message: {
              tool_calls: [
                {
                  function: {
                    name: "record_deadline",
                    arguments: JSON.stringify({
                      has_deadline: false,
                      local_datetime: "",
                      expression: "",
                      estimated_seconds: 900,
                      calendar_kind: "none",
                      calendar_explicit_time: false,
                    }),
                  },
                },
              ],
            },
          },
        ],
      }),
    );
  }
  function setupCalendarTask(allDay = false, first = start + 14 * hour) {
    let current = {
      ...task(first),
      ...(allDay && {
        calendarTiming: {
          start: new Date(first).toISOString().slice(0, 10),
          end: new Date(first + 24 * hour).toISOString().slice(0, 10),
          allDay: true,
          timezone: "UTC",
        },
      }),
    };
    const calendar = {
      id: "primary",
      connectionId: "connection",
      calendarId: "work",
      name: "Work",
      provider: "google",
      primary: true,
      accountEmail: "owner@example.com",
      writable: true,
    };
    const writes: string[] = [];
    vi.mocked(getCalendarMonth).mockResolvedValue({
      calendars: [calendar],
      events: [],
      warnings: [],
    });
    vi.mocked(getMonthWriteTarget).mockResolvedValue({
      calendar,
      userId: user,
      provider: {
        calendar: vi.fn(),
        calendars: vi.fn(),
        events: vi.fn(),
        remove: vi.fn(),
        save: vi.fn(),
        readEvent: async () => ({
          id: "linked-event",
          calendarKey: calendar.id,
          editable: true,
          title: current.title,
          location: "",
          description: "",
          descriptionLocked: false,
          recurring: false,
          guests: [],
          etag: "version",
          start: writes.at(-1)!,
          end: new Date(Date.parse(writes.at(-1)!) + hour).toISOString(),
          allDay,
        }),
      },
    });
    vi.mocked(saveMonthEvent).mockImplementation(async (_, input) => {
      writes.push(input.start);
      return { id: "linked-event" };
    });
    const configure = async (mode: "default" | "off" | "ask") => {
      await updateTodoIntegration(user, async (state) => {
        state.timezone = "UTC";
        state.calendarMode = mode;
        if (mode === "default")
          state.defaultCalendar = {
            connectionId: calendar.connectionId,
            calendarId: calendar.calendarId,
          };
      });
    };
    function sync(at = first, version = start) {
      current = { ...current, updatedAt: version, deadline: { at } };
      readTasks([current]);
      return taskReadyForCalendar(user, current.id, logger);
    }
    return { configure, writes, sync, first };
  }

  // Exercise the previous rules with the real dispatcher, then simulate an
  // app update with that same persisted book and its encrypted history.
  async function beforeTaskConsolidation() {
    const { rules } = await getWorkflows(user, "tasks");
    const split = rules.flatMap((rule) => {
      if (rule.id === "date-language")
        return separateDateInstructions().map(analysisInstruction);
      if (rule.id === "timed")
        return [
          taskCalendarRule(
            { id: "timed", name: "Timed tasks to calendar", enabled: true },
            "Timed",
          ),
          taskCalendarRule(
            {
              id: "all-day",
              name: "Date-only tasks to calendar",
              enabled: true,
            },
            "All day",
          ),
        ];
      return [rule];
    });
    const original = await replaceRules("tasks", split);
    const path = workspaceFile(user, "tasks");
    return async () => {
      await writeEncryptedJson(path, {
        ...original,
        timerVersion: 1,
        workflowVersion: 6,
      });
      const [first, concurrent] = await Promise.all([
        getWorkflows(user, "tasks"),
        getWorkflows(user, "tasks"),
      ]);
      expect(first).toEqual(concurrent);
      expect(first.rules).toHaveLength(original.rules.length - 2);
    };
  }

  it.each([
    true,
    false,
  ])("carries a blocked calendar sync across consolidation without replaying it (all day %s)", async (allDay) => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const upgrade = await beforeTaskConsolidation();
    const { configure, writes, sync } = setupCalendarTask(
      allDay,
      start + 110 * hour,
    );
    await configure("ask");
    expect((await sync()).kind).toBe("needs-calendar");
    expect(writes).toEqual([]);
    clock.mockReturnValue(start + 48 * hour);
    await upgrade();
    await configure("default");
    expect((await sync()).kind).toBe("created");
    await sync();
    expect(writes).toHaveLength(1);
    const calendarHistory = (await readRuns(user)).filter(
      (r) => r.action === "tasks.calendar",
    );
    expect(calendarHistory).toHaveLength(1);
    expect(calendarHistory[0].status).toBe("done");
  });

  it("does not admit a completed all-day calendar action again, including after an interrupted book write", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const upgrade = await beforeTaskConsolidation();
    const { configure, writes, sync } = setupCalendarTask(true);
    await configure("default");
    expect((await sync()).kind).toBe("created");
    await upgrade();
    await upgrade();
    await sync();
    expect(writes).toHaveLength(1);
    expect(
      (await readRuns(user)).filter((r) => r.action === "tasks.calendar"),
    ).toHaveLength(1);
    expect(getMonthWriteTarget).toHaveBeenCalledTimes(1);
  });

  it("keeps the no-repeat guard for an interrupted provider write across consolidation", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const upgrade = await beforeTaskConsolidation();
    const { configure, sync, writes } = setupCalendarTask(true);
    await configure("ask");
    expect((await sync()).kind).toBe("needs-calendar");
    const pending = (await readRuns(user)).find(
      (run) => run.action === "tasks.calendar",
    )!;
    expect(
      await reserveRun(user, { ...pending, status: "running" }, true),
    ).toBe(true);
    await markDispatch(user, pending.id);
    await upgrade();
    await configure("default");
    await expect(sync()).rejects.toThrow(/Interrupted during an action/);
    await expect(sync()).rejects.toThrow(/Interrupted during an action/);
    expect(writes).toEqual([]);
    expect(saveMonthEvent).not.toHaveBeenCalled();
    const history = (await readRuns(user)).filter(
      (run) => run.action === "tasks.calendar",
    );
    expect(history).toHaveLength(1);
    expect(history[0].status).toBe("failed");
  });

  it("keeps both instructions when retrying a partially completed analysis across consolidation", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const upgrade = await beforeTaskConsolidation();
    const t = task();
    readTasks([t]);
    const confirm = () => confirmTaskTitle(user, t.id, start, logger);
    vi.mocked(actionCompletion).mockRejectedValueOnce(
      new Error("Model offline"),
    );
    await expect(confirm()).rejects.toThrow();
    await upgrade();
    analysisAnswer();
    expect((await confirm()).analysis?.estimatedSeconds).toBe(900);
    const prompts = vi
      .mocked(actionCompletion)
      .mock.calls.map(
        ([, , req]) => JSON.parse(String(req.body)).messages[0].content,
      );
    expect(prompts).toHaveLength(2);
    for (const instruction of separateDateInstructions())
      expect(prompts[0]).toContain(instruction.condition);
    expect(prompts[1]).toEqual(prompts[0]);
    expect(
      (await readRuns(user)).filter((r) => r.action === "tasks.instruction"),
    ).toHaveLength(2);
  });

  it.each([
    false,
    true,
  ])("restores an earlier calendar value after a real change and ignores duplicate observations (all-day %s)", async (allDay) => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const { configure, writes, sync, first } = setupCalendarTask(allDay);
    await configure("default");
    const second = first + (allDay ? 24 : 1) * hour;
    await Promise.all([sync(), sync()]);
    clock.mockReturnValue(start + 1000);
    await sync(second, start + 1000);
    clock.mockReturnValue(start + 2000);
    await sync(first, start + 2000);
    await sync(first, start + 2000);
    const expected = (t: number) =>
      new Date(t).toISOString().slice(0, allDay ? 10 : 24);
    expect(writes).toEqual([
      expected(first),
      expected(second),
      expected(first),
    ]);
    expect(
      vi.mocked(saveMonthEvent).mock.calls.map(([, input]) => input.eventId),
    ).toEqual([undefined, "linked-event", "linked-event"]);
  });

  it.each([
    "ask",
    "off",
  ] as const)("rechecks a blocked task after the calendar preference changes from %s", async (mode) => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const { configure, writes, sync } = setupCalendarTask();
    await configure(mode);
    expect((await sync()).kind).toBe(
      mode === "ask" ? "needs-calendar" : "disabled",
    );
    expect(writes).toEqual([]);
    await configure("default");
    expect((await sync()).kind).toBe("created");
    await sync();
    expect(writes).toHaveLength(1);
  });

  it.each([
    "tasks.confirmed",
    "tasks.review",
    "tasks.calendar",
  ] as const)("isolates the failed chain on %s without suppressing the failure", async (trigger) => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task();
    readTasks([t]);
    const rule: Workflow = {
      id: "one",
      name: "First",
      enabled: true,
      filters: [],
      trigger,
      actions: [newAction("notes.create"), newAction("notes.create")],
    };
    await replaceRules("tasks", [
      rule,
      {
        ...rule,
        id: "two",
        name: "Next",
        actions: [newAction("tasks.create")],
      },
    ]);
    vi.mocked(appendWorkspaceItem).mockRejectedValueOnce(
      new Error("Unconfirmed"),
    );
    const dispatch =
      trigger === "tasks.calendar"
        ? taskReadyForCalendar(user, t.id, logger)
        : confirmTaskTitle(
            user,
            t.id,
            start,
            logger,
            true,
            trigger === "tasks.review" ? crypto.randomUUID() : undefined,
          );
    await expect(dispatch).rejects.toThrow();
    expect(
      vi.mocked(appendWorkspaceItem).mock.calls.map((call) => call[2]),
    ).toEqual(["notes", "tasks"]);
    expect((await readRuns(user)).map((r) => r.status).sort()).toEqual([
      "done",
      "failed",
    ]);
  });

  it.each([
    "tasks.confirmed",
    "tasks.review",
    "tasks.calendar",
    "tasks.conflict",
  ] as const)("preserves the editor result when a separate %s action fails", async (trigger) => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const { configure, first } = setupCalendarTask();
    await configure("default");
    const t = task(first);
    readTasks(trigger === "tasks.conflict" ? [t, { ...t, id: "other" }] : [t]);
    const { rules } = await getWorkflows(user, "tasks");
    const sibling: Workflow = {
      id: "separate",
      name: "Separate note",
      enabled: true,
      filters: [],
      trigger,
      actions: [newAction("notes.create")],
    };
    await replaceRules("tasks", [sibling, ...rules]);
    vi.mocked(appendWorkspaceItem).mockRejectedValueOnce(
      new Error("Not confirmed"),
    );
    if (trigger === "tasks.confirmed" || trigger === "tasks.review") {
      analysisAnswer();
      const result = await confirmTaskTitle(
        user,
        t.id,
        start,
        logger,
        true,
        trigger === "tasks.review" ? crypto.randomUUID() : undefined,
      );
      expect(result.analysis?.estimatedSeconds).toBe(900);
    } else {
      const result = await taskReadyForCalendar(user, t.id, logger);
      expect(result.kind).toBe(
        trigger === "tasks.calendar" ? "created" : "duplicate",
      );
      expect(saveMonthEvent).toHaveBeenCalledTimes(
        trigger === "tasks.calendar" ? 1 : 0,
      );
    }
    expect(
      (await readRuns(user)).find((run) => run.name === sibling.name)?.status,
    ).toBe("failed");
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
  });

  it("keeps a failed matching attempt visible alongside an independently completed task", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const { configure, sync, writes } = setupCalendarTask();
    await configure("default");
    const { rules } = await getWorkflows(user, "tasks");
    const condition: Workflow = {
      id: "conditional",
      name: "Check budget",
      enabled: true,
      filters: [],
      trigger: "tasks.calendar",
      prompt: "A discussion of the budget",
      promptSteps: ["match"],
      matchPolicy: "all",
      actions: [newAction("notes.create")],
    };
    await replaceRules("tasks", [condition, ...rules]);
    vi.mocked(actionCompletion).mockRejectedValueOnce(new Error("Offline"));
    expect((await sync()).kind).toBe("created");
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    expect(
      (await readRuns(user)).find((run) => run.name === condition.name)?.status,
    ).toBe("failed");
    answer({ results: [{ id: "0", ruleIds: [condition.id] }] });
    await sync();
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
    expect(writes).toHaveLength(1);
  });

  it("checks the saved rule again after the calendar scan, just before writing", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const { configure, sync, writes } = setupCalendarTask();
    await configure("default");
    const scan = vi.mocked(getCalendarMonth).getMockImplementation()!;
    vi.mocked(getCalendarMonth).mockImplementationOnce(async (...args) => {
      const book = await getWorkflows(user, "tasks");
      await replaceRules(
        "tasks",
        book.rules.map((r) =>
          r.trigger === "tasks.calendar" ? { ...r, enabled: false } : r,
        ),
      );
      return scan(...args);
    });
    expect((await sync()).kind).toBe("skipped");
    expect(getCalendarMonth).toHaveBeenCalledTimes(1);
    expect(writes).toEqual([]);
    expect(saveMonthEvent).not.toHaveBeenCalled();
  });

  const syncAction: RuleAction = {
    kind: "general.operation",
    approved: true,
    operation: {
      name: "tasks.syncCalendar",
      input: JSON.stringify({ taskId: "{itemId}" }),
    },
  };
  const syncRule: Workflow = {
    name: "Sync",
    id: "sync",
    enabled: true,
    trigger: "tasks.calendar",
    filters: [],
    actions: [syncAction],
  };
  it.each([
    "off",
    "ask",
  ] as const)("doesn't treat an unavailable calendar as a resolved conflict (%s)", async (mode) => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const { configure, sync } = setupCalendarTask();
    await configure(mode);
    await replaceRules("tasks", [
      {
        ...syncRule,
        actions: [
          {
            kind: "general.operation",
            approved: true,
            operation: {
              name: "tasks.resolveCalendar",
              input: JSON.stringify({
                taskId: "{itemId}",
                decision: "keep",
                hash: "0".repeat(64),
              }),
            },
          },
          newAction("notes.create"),
        ],
      },
    ]);
    expect((await sync()).kind).toBe(
      mode === "ask" ? "needs-calendar" : "disabled",
    );
    expect(saveMonthEvent).not.toHaveBeenCalled();
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    expect(await readRuns(user)).toMatchObject([{ status: "skipped" }]);
  });
  it.each([
    "off",
    "ask",
  ] as const)("stops dependent actions on a blocked app function (%s) and resumes once", async (mode) => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const { configure, writes, sync } = setupCalendarTask();
    await configure(mode);
    await replaceRules("tasks", [
      {
        ...syncRule,
        actions: [
          syncAction,
          {
            kind: "notes.create",
            title: "Calendar result",
            text: "{result.kind}",
          },
        ],
      },
    ]);
    expect((await sync()).kind).toBe(
      mode === "off" ? "disabled" : "needs-calendar",
    );
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    expect(await readRuns(user)).toMatchObject([{ status: "skipped" }]);
    await configure("default");
    expect((await sync()).kind).toBe("created");
    await sync();
    expect(writes).toHaveLength(1);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
    expect(appendWorkspaceItem).toHaveBeenCalledWith(
      user,
      expect.objectContaining({ notes: expect.stringContaining("created") }),
      "notes",
    );
  });

  it.each([
    "function",
    "action",
  ] as const)("uses the editable conflict listener through the %s", async (mode) => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const { configure, writes, first } = setupCalendarTask();
    await configure("default");
    const t = task(first);
    readTasks([t, { ...t, id: "other" }]);
    await replaceRules("tasks", [
      {
        ...syncRule,
        actions: [
          mode === "function" ? syncAction : { kind: "tasks.calendar" },
        ],
      },
      {
        ...syncRule,
        id: "review",
        name: "Review",
        trigger: "tasks.conflict",
        actions: [newAction("notes.create"), { kind: "tasks.duplicates" }],
      },
    ]);
    expect((await taskReadyForCalendar(user, t.id, logger)).kind).toBe(
      "duplicate",
    );
    await taskReadyForCalendar(user, t.id, logger);
    expect((await getTodoIntegration(user)).pending[t.id]).toBeDefined();
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
    expect(writes).toEqual([]);
  });

  it("resumes a deferred future calendar step the next day without replaying unrelated actions or backfilling old tasks", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const { configure, writes, sync } = setupCalendarTask();
    const cfg = await getWorkflows(user, "tasks");
    await saveWorkflowConfig(
      user,
      saveWorkflows.parse({
        ...cfg,
        domain: "tasks",
        rules: [
          {
            trigger: "tasks.calendar",
            enabled: true,
            id: "memo",
            name: "Record the check",
            filters: [],
            actions: [newAction("notes.create")],
          },
          ...cfg.rules,
        ],
      }),
    );
    await configure("ask");
    const due = start + 96 * hour;
    expect((await sync(due)).kind).toBe("needs-calendar");
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(start + 30 * hour);
    await configure("default");
    expect((await sync(due)).kind).toBe("created");
    await sync(due);
    const old = { ...task(due + hour), id: "never-processed" };
    readTasks([old]);
    await taskReadyForCalendar(user, old.id, logger);
    expect(writes).toHaveLength(1);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
  });

  it("retries a calendar lookup that failed before any write", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const { configure, writes, sync } = setupCalendarTask();
    await configure("default");
    vi.mocked(getCalendarMonth).mockRejectedValueOnce(
      new Error("Network unavailable"),
    );
    await expect(sync()).rejects.toThrow();
    expect(writes).toHaveLength(0);
    expect((await sync()).kind).toBe("created");
    await sync();
    expect(writes).toHaveLength(1);
    expect(getCalendarMonth).toHaveBeenCalledTimes(2);
  });

  it("reuses the saved analysis options when retrying the same title after an AI outage", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task();
    readTasks([t]);
    vi.mocked(actionCompletion).mockRejectedValueOnce(new Error("Offline"));
    const confirm = () => confirmTaskTitle(user, t.id, start, logger);
    await expect(confirm()).rejects.toThrow();
    analysisAnswer();
    expect(await confirm()).toMatchObject({
      analysis: { estimatedSeconds: 900 },
      manualOverrides: true,
    });
    await confirm();
    expect(actionCompletion).toHaveBeenCalledTimes(2);
    const requests = vi
      .mocked(actionCompletion)
      .mock.calls.map(
        ([, , request]) => JSON.parse(String(request.body)).messages[0].content,
      );
    expect(requests[1]).toEqual(requests[0]);
  });

  it("restores results for an analysis instruction after a committed note without duplicating the note", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task();
    readTasks([t]);
    const cfg = await getWorkflows(user, "tasks");
    const mixed = {
      id: "analysis-with-reference",
      name: "Use a saved reference",
      enabled: true,
      trigger: "tasks.analysis",
      filters: [],
      actions: [
        newAction("notes.create"),
        { kind: "tasks.instruction", text: "Refer to record {result.id}." },
      ],
    };
    await saveWorkflowConfig(
      user,
      saveWorkflows.parse({
        ...cfg,
        domain: "tasks",
        rules: [mixed, ...cfg.rules],
      }),
    );
    const confirm = () => confirmTaskTitle(user, t.id, start, logger);
    vi.mocked(actionCompletion).mockRejectedValueOnce(
      new Error("Model offline"),
    );
    await expect(confirm()).rejects.toThrow();
    analysisAnswer();
    expect((await confirm()).analysis?.estimatedSeconds).toBe(900);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
    const noteId = vi.mocked(appendWorkspaceItem).mock.calls[0][1].id;
    const instructions = vi
      .mocked(actionCompletion)
      .mock.calls.map(
        ([, , request]) => JSON.parse(String(request.body)).messages[0].content,
      );
    expect(instructions).toHaveLength(2);
    expect(instructions[0]).toContain(`Refer to record ${noteId}.`);
    expect(instructions[1]).toEqual(instructions[0]);
    const history = (await readRuns(user)).filter((r) => r.name === mixed.name);
    expect(history.map((r) => r.action).sort()).toEqual([
      "notes.create",
      "tasks.instruction",
    ]);
    expect(JSON.stringify(history)).not.toContain(noteId);
  });

  it("allows a calendar target lookup to recover before the first provider write", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const { configure, sync, writes } = setupCalendarTask();
    await configure("default");
    vi.mocked(getMonthWriteTarget).mockRejectedValueOnce(
      new Error("Cannot read calendar"),
    );
    await expect(sync()).rejects.toThrow();
    expect(saveMonthEvent).not.toHaveBeenCalled();
    expect((await sync()).kind).toBe("created");
    expect(writes).toHaveLength(1);
    expect(getMonthWriteTarget).toHaveBeenCalledTimes(2);
  });

  it("does not repeat a possibly successful task event write after a lost response", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const { configure, sync } = setupCalendarTask();
    await configure("default");
    vi.mocked(saveMonthEvent).mockRejectedValueOnce(new Error("Lost response"));
    await expect(sync()).rejects.toThrow();
    await expect(sync()).rejects.toThrow();
    expect(saveMonthEvent).toHaveBeenCalledTimes(1);
    expect((await getTodoIntegration(user)).links).toEqual({});
  });

  it("restores duplicate review when returning to a conflicting time", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const { configure, first } = setupCalendarTask();
    await configure("default");
    const t = task(first);
    const sync = (at: number) => {
      readTasks([
        { ...t, updatedAt: Date.now(), deadline: { at } },
        { ...task(at), id: "other" },
      ]);
      return taskReadyForCalendar(user, t.id, logger);
    };
    expect((await sync(first)).kind).toBe("duplicate");
    clock.mockReturnValue(start + 1000);
    expect((await sync(first + hour)).kind).toBe("duplicate");
    clock.mockReturnValue(start + 2000);
    expect((await sync(first)).kind).toBe("duplicate");
    const state = await getTodoIntegration(user);
    expect(state.pending[t.id].proposal.start).toBe(
      new Date(first).toISOString(),
    );
    expect(saveMonthEvent).not.toHaveBeenCalled();
  });

  it("migrates old urgency preferences at any position once and preserves activations and subsequent opt-outs", async () => {
    const cfg = await getWorkflows(user, "tasks");
    const setter = cfg.rules.find((r) => r.includePast)!;
    const listener = cfg.rules.find(
      (r) => r.timerId === setter.actions[0].timer?.id,
    )!;
    const actions = [
      newAction("tasks.remind"),
      newAction("tasks.urgent"),
      { ...newAction("tasks.urgent"), target: "other" },
      { ...newAction("tasks.urgent"), transform: { prompt: "Find a task" } },
    ];
    const file = workspaceFile(user, "tasks");
    const since = { [setter.id]: 100, [listener.id]: 200 };
    await writeEncryptedJson(file, {
      ...cfg,
      workflowVersion: 8,
      timerVersion: 1,
      since,
      rules: [setter, { ...listener, actions }],
    });
    const initial = await getWorkflows(user, "tasks");
    expect(initial.rules[1].actions.map((a) => a.runLate)).toEqual([
      undefined,
      true,
      undefined,
      undefined,
    ]);
    expect(initial.since).toEqual(since);
    expect(initial.revision).not.toBe(cfg.revision);
    expect(await getWorkflows(user, "tasks")).toEqual(initial);
    const saved = await replaceRules("tasks", [
      setter,
      { ...listener, actions: actions.slice(0, 2) },
    ]);
    const reopened = await getWorkflows(user, "tasks");
    expect(reopened.rules[1].actions).toEqual(actions.slice(0, 2));
    expect(reopened.revision).toBe(saved.revision);
  });

  it("reconciles overdue priority after a long shutdown without replaying expired alerts or unrelated actions", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task(start + 24 * hour);
    readTasks([t]);
    const cfg = await getWorkflows(user, "tasks");
    const overdue = cfg.rules.find((r) => r.includePast)!;
    const listener = cfg.rules.find(
      (r) => r.timerId === overdue.actions[0].timer?.id,
    )!;
    await saveWorkflowConfig(user, {
      domain: "tasks",
      ...cfg,
      rules: [
        ...cfg.rules,
        { ...listener, id: "stale-note", actions: [newAction("notes.create")] },
      ],
    });
    await check();
    expect(await taskSignals(user, [t])).toEqual([]);
    clock.mockReturnValue(start + 53 * hour);
    await check();
    await check();
    const signals = await taskSignals(user, [t], Date.now(), true);
    expect(
      signals.some((s) => s.kind === "urgent" && s.listener === listener.id),
    ).toBe(true);
    expect(signals.some((s) => s.kind === "remind")).toBe(false);
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    expect(
      (await readRuns(user)).filter((r) => r.name === listener.name),
    ).toHaveLength(1);
  });

  it.each([
    false,
    true,
  ])("delivers only explicitly enabled late actions independent of order (reversed %s)", async (reversed) => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task(start + 24 * hour);
    readTasks([t]);
    const cfg = await getWorkflows(user, "tasks");
    const setter = cfg.rules.find((r) => r.includePast)!;
    const listener = cfg.rules.find(
      (r) => r.timerId === setter.actions[0].timer?.id,
    )!;
    const steps = [
      newAction("tasks.urgent"),
      { ...newAction("notes.create"), runLate: true },
    ];
    await replaceRules("tasks", [
      setter,
      { ...listener, actions: reversed ? steps.toReversed() : steps },
    ]);
    await check();
    clock.mockReturnValue(start + 53 * hour);
    await check();
    await check();
    expect(vi.mocked(appendWorkspaceItem).mock.calls.map((c) => c[2])).toEqual([
      "notes",
    ]);
    expect(
      (await taskSignals(user, [t])).some((s) => s.kind === "urgent"),
    ).toBe(false);
  });

  it.each([
    false,
    true,
  ])("rechecks each timer action if its delivery window closes while generating text (reversed %s)", async (reversed) => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task(start + 24 * hour);
    readTasks([t]);
    const cfg = await getWorkflows(user, "tasks");
    const setter = cfg.rules.find((r) => r.includePast)!;
    const listener = cfg.rules.find(
      (r) => r.timerId === setter.actions[0].timer?.id,
    )!;
    await replaceRules("tasks", [
      setter,
      {
        ...listener,
        prompt: "Summarize this task",
        promptSteps: ["write"],
        actions: reversed
          ? [
              newAction("notes.create"),
              { ...newAction("tasks.urgent"), runLate: true },
            ]
          : [
              { ...newAction("tasks.urgent"), runLate: true },
              newAction("notes.create"),
            ],
      },
    ]);
    await check();
    clock.mockReturnValue(start + 48 * hour - 1000);
    vi.mocked(actionCompletion).mockImplementationOnce(async () => {
      clock.mockReturnValue(start + 48 * hour + 1000);
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({ title: "Reviewed", text: "Summary" }),
            },
          },
        ],
      });
    });
    await check();
    await check();
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    expect(
      (await taskSignals(user, [t])).some((signal) => signal.kind === "urgent"),
    ).toBe(true);
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    expect(
      (await readRuns(user)).filter((r) => r.action === "notes.create"),
    ).toMatchObject([
      {
        status: "skipped",
        detail: expect.stringContaining("24-hour delivery window"),
      },
    ]);
  });

  it("keeps a deadline-based Urgent signal when only the work estimate changes", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task(start + 24 * hour);
    readTasks([t]);
    const config = await getWorkflows(user, "tasks");
    const setter = config.rules.find((r) => r.includePast)!;
    const listener = config.rules.find(
      (r) => r.timerId === setter.actions[0].timer?.id,
    )!;
    await check();
    clock.mockReturnValue(start + 53 * hour);
    await check();
    const updated = { ...t, estimatedSeconds: 7200 };
    readTasks([updated]);
    const signals = await taskSignals(user, [updated]);
    expect(
      signals.some(
        (s) =>
          s.listener === listener.id &&
          s.kind === "urgent" &&
          (s.estimate === undefined || s.estimate === updated.estimatedSeconds),
      ),
    ).toBe(true);
  });

  it.each([
    "rescheduled",
    "completed",
    "disabled",
  ] as const)("does not apply stale priority when a task or rule was %s during shutdown", async (change) => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const original = task(start + 24 * hour);
    readTasks([original]);
    await check();
    clock.mockReturnValue(start + 53 * hour);
    const updated =
      change === "rescheduled"
        ? task(start + 96 * hour)
        : change === "completed"
          ? { ...original, completedAt: Date.now() }
          : original;
    readTasks([updated]);
    if (change === "disabled") {
      const cfg = await getWorkflows(user, "tasks");
      await saveWorkflowConfig(user, {
        domain: "tasks",
        ...cfg,
        rules: cfg.rules.map((r) =>
          r.actions.some((a) => a.kind === "tasks.urgent")
            ? { ...r, enabled: false }
            : r,
        ),
      });
    }
    await check();
    expect(await taskSignals(user, [updated])).toEqual([]);
    expect(
      (await readRuns(user)).some(
        (r) => r.action === "tasks.urgent" || r.action === "tasks.remind",
      ),
    ).toBe(false);
  });

  it("previews task prompt output without dispatching writes attached to the analysis trigger", async () => {
    const current = await getWorkflows(user, "tasks");
    const hook: Workflow = {
      ...blankWorkflow("tasks"),
      name: "On analysis",
      trigger: "tasks.analysis",
      actions: [newAction("notes.create")],
    };
    await replaceRules("tasks", [...current.rules, hook]);
    analysisAnswer();
    const result = await testRuleMatches(
      user,
      "tasks.confirmed",
      { title: "Test project", text: "Schedule next week" },
      true,
    );
    expect(
      result.previews.some((p) => p.output?.includes("estimatedSeconds")),
    ).toBe(true);
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    expect(saveTodoState).not.toHaveBeenCalled();
    expect(await readRuns(user)).toEqual([]);
  });

  it("does not treat another rule's task analysis as a successful run of this prompt", async () => {
    const t = task();
    const done = {
      ...t,
      aiState: "success",
      analysisHash: hash(`${t.title}\n${t.notes}`),
    };
    readTasks([done]);
    const prompt = "Estimate the time for the review section only";
    analysisAnswer();
    const output = await prepareTaskOutput(
      user,
      { id: "different-prompt", title: t.title, text: t.notes },
      prompt,
      logger,
      t.id,
      undefined,
      {
        kind: "tasks.analyze",
        transform: { prompt, format: "task", skipUnchanged: true },
      },
    );
    expect(output.result?.estimatedSeconds).toBe(900);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
  });

  it("passes a previous text result to task instructions in both preview and execution", async () => {
    const t = task();
    readTasks([t]);
    const initial = await getWorkflows(user, "tasks");
    const chain: Workflow = {
      ...blankWorkflow("tasks"),
      name: "Analysis context",
      trigger: "tasks.analysis",
      actions: [
        { kind: "general.show", text: "For {title}, prioritize morning hours" },
        { kind: "tasks.instruction", text: "{result.text}" },
      ],
    };
    await replaceRules("tasks", [...initial.rules, chain]);
    analysisAnswer();
    await testRuleMatches(
      user,
      "tasks.confirmed",
      { title: t.title, text: t.notes },
      true,
    );
    expect(await readRuns(user)).toEqual([]);
    expect(saveTodoState).not.toHaveBeenCalled();
    const instruction = "For Project review, prioritize morning hours";
    expect(String(vi.mocked(actionCompletion).mock.calls[0][2].body)).toContain(
      instruction,
    );
    analysisAnswer();
    await prepareTaskOutput(
      user,
      { id: "evaluation", title: t.title, text: t.notes },
      "Estimate time",
      logger,
    );
    expect(String(vi.mocked(actionCompletion).mock.calls[1][2].body)).toContain(
      instruction,
    );
  });

  it("uses the edited trigger, prompt and actions for every analysis step without relying on a default ID", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task();
    readTasks([t]);
    const initial = await getWorkflows(user, "tasks");
    const rules = initial.rules.map((r, i) => {
      const copy = { ...r, id: `user-${i}`, name: `User rule ${i}` };
      if (r.trigger === "tasks.confirmed")
        return { ...copy, prompt: "Keep only commitments made to Pat." };
      if (r.trigger === "tasks.review")
        return {
          ...copy,
          actions: [{ kind: "tasks.analyze" as const, replaceManual: false }],
        };
      if (r.actions[0].kind === "tasks.tomorrow")
        return { ...copy, actions: [{ ...r.actions[0], value: 3 }] };
      if (r.actions[0].kind === "tasks.estimate")
        return { ...copy, enabled: false };
      if (r.actions[0].kind === "tasks.instruction")
        return {
          ...copy,
          filters: [
            {
              field: "title" as const,
              operator: "contains" as const,
              value: "Never matches",
            },
          ],
          actions: [
            {
              kind: "tasks.instruction" as const,
              text: "EXCLUDED INSTRUCTION",
            },
          ],
        };
      return copy;
    });
    rules.unshift({
      ...rules[0],
      id: "added-step",
      enabled: true,
      name: "Personal instruction",
      trigger: "tasks.analysis",
      actions: [
        {
          kind: "tasks.instruction",
          text: "Use Shanghai local time for calls.",
        },
      ],
    });
    await saveWorkflowConfig(
      user,
      saveWorkflows.parse({ domain: "tasks", ...initial, rules }),
    );
    analysisAnswer();
    expect(await confirmTaskTitle(user, t.id, start, logger)).toMatchObject({
      analysis: { estimatedSeconds: null },
      manualOverrides: true,
    });
    const content = JSON.parse(
      String(vi.mocked(actionCompletion).mock.calls[0][2].body),
    ).messages[0].content;
    expect(content).toContain("Keep only commitments made to Pat.");
    expect(content).toContain("Use Shanghai local time for calls.");
    expect(content).toContain(
      "currently configured cutoff for this request is **03:00**",
    );
    expect(content).not.toContain("{{LATE_NIGHT_CUTOFF}}");
    expect(content).not.toContain("EXCLUDED INSTRUCTION");
    expect(content).not.toContain("estimate focused work conservatively");
    const { parameters } = JSON.parse(
      String(vi.mocked(actionCompletion).mock.calls[0][2].body),
    ).tools[0].function;
    expect(parameters.required).not.toContain("estimated_seconds");
    expect(parameters.properties).not.toHaveProperty("estimated_seconds");
    await confirmTaskTitle(user, t.id, start, logger);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    analysisAnswer();
    expect(
      await confirmTaskTitle(
        user,
        t.id,
        start,
        logger,
        true,
        crypto.randomUUID(),
      ),
    ).toMatchObject({ manualOverrides: true });
    expect(actionCompletion).toHaveBeenCalledTimes(2);
    expect(saveTodoState).not.toHaveBeenCalled();
  });
  it("can use task timing for a completion note without changing the completed task", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task();
    readTasks([t]);
    const config = await getWorkflows(user, "tasks");
    const rules = config.rules.map((r) =>
      r.trigger === "tasks.review"
        ? {
            ...r,
            trigger: "tasks.completed" as const,
            actions: [newAction("notes.create")],
          }
        : r,
    );
    await saveWorkflowConfig(
      user,
      saveWorkflows.parse({ domain: "tasks", ...config, rules }),
    );
    await check();
    const completedAt = start + 1000;
    clock.mockReturnValue(completedAt);
    const finished = { ...t, completedAt, updatedAt: completedAt };
    readTasks([finished]);
    analysisAnswer();
    await check();
    await check();
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
    expect(vi.mocked(appendWorkspaceItem).mock.calls[0][1].notes).toContain(
      '"estimatedSeconds":900',
    );
    expect(saveTodoState).not.toHaveBeenCalled();
  });
  it("can replace the Update task action with a note, and route the same task output elsewhere once", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task();
    readTasks([t]);
    const config = await getWorkflows(user, "tasks");
    const rules = config.rules.map((r) =>
      r.trigger === "tasks.review"
        ? {
            ...r,
            actions: [newAction("notes.create"), newAction("notes.create")],
          }
        : r,
    );
    const saved = await saveWorkflowConfig(
      user,
      saveWorkflows.parse({ domain: "tasks", ...config, rules }),
    );
    analysisAnswer();
    const request = crypto.randomUUID();
    expect(
      await confirmTaskTitle(user, t.id, start, logger, true, request),
    ).toMatchObject({ analysis: null });
    await confirmTaskTitle(user, t.id, start, logger, true, request);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(2);
    expect(vi.mocked(appendWorkspaceItem).mock.calls[0][1].notes).toContain(
      '"estimatedSeconds":900',
    );
    await saveWorkflowConfig(user, {
      domain: "tasks",
      ...saved,
      rules: rules.map((r) =>
        r.trigger === "tasks.review" ? { ...r, enabled: false } : r,
      ),
    });
    await confirmTaskTitle(
      user,
      t.id,
      start,
      logger,
      true,
      crypto.randomUUID(),
    );
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(2);
  });
  it.each([
    "review",
    "note",
    "disabled",
  ])("blocks duplicate writes and lets the conflict rule choose the outcome (%s)", async (mode) => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task();
    readTasks([t, { ...t, id: "another" }]);
    await updateTodoIntegration(user, async (state) => {
      state.defaultCalendar = {
        calendarId: "calendar",
        connectionId: "connection",
      };
      state.calendarMode = "default";
    });
    vi.mocked(getCalendarMonth).mockResolvedValue({
      calendars: [],
      events: [],
      warnings: [],
    } as Awaited<ReturnType<typeof getCalendarMonth>>);
    const config = await getWorkflows(user, "tasks");
    await saveWorkflowConfig(
      user,
      saveWorkflows.parse({
        domain: "tasks",
        ...config,
        rules: config.rules.map((r) =>
          r.trigger === "tasks.conflict"
            ? {
                ...r,
                id: "user-review",
                enabled: mode !== "disabled",
                actions:
                  mode === "note" ? [newAction("notes.create")] : r.actions,
              }
            : r,
        ),
      }),
    );
    const response = await taskReadyForCalendar(user, t.id, logger);
    expect(response.kind).toBe(mode === "review" ? "duplicate" : "skipped");
    const state = await getTodoIntegration(user);
    expect(Boolean(state.pending[t.id])).toBe(mode === "review");
    expect(state.links[t.id]).toBeUndefined();
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(mode === "note" ? 1 : 0);
    expect(getCalendarMonth).toHaveBeenCalledTimes(1);
  });
  it("groups a past deadline only through the editable deadline timer without a late reminder", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task(start - 4 * 24 * hour);
    readTasks([t]);
    await check();
    await check();
    const config = await getWorkflows(user, "tasks");
    const setter = config.rules.find((r) => r.includePast)!;
    const listener = config.rules.find(
      (r) => r.timerId === setter.actions[0].timer?.id,
    )!;
    expect(await taskSignals(user, [t])).toMatchObject([
      { kind: "urgent", listener: listener.id },
    ]);
    expect((await readRuns(user)).map((r) => r.action).sort()).toEqual([
      "general.timer",
      "tasks.urgent",
    ]);
    await saveWorkflowConfig(user, {
      domain: "tasks",
      ...config,
      rules: config.rules.map((r) =>
        r === listener ? { ...r, enabled: false } : r,
      ),
    });
    expect(await taskSignals(user, [t])).toEqual([]);
  });
  it("uses the timer listener filters and step dependencies to decide which phone alerts can be reserved", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task();
    readTasks([t]);
    await check();
    const initial = await getWorkflows(user, "tasks");
    const listener = initial.rules.find(
      (r) => r.actions[0].kind === "tasks.remind",
    )!;
    const variants = [
      {
        ...listener,
        id: "mismatch",
        filters: [{ field: "title", operator: "equals", value: "Other" }],
      },
      {
        ...listener,
        id: "ask-first",
        prompt: "Only if an important review",
        promptSteps: ["match"],
      },
      {
        ...listener,
        id: "depends",
        actions: [newAction("notes.create"), ...listener.actions],
      },
      {
        ...listener,
        id: "transformed",
        actions: [{ ...listener.actions[0], transform: { prompt: "Rewrite" } }],
      },
      {
        ...listener,
        id: "renamed",
        name: "Custom alert",
        filters: [{ field: "title", operator: "contains", value: "project" }],
      },
    ];
    await saveWorkflowConfig(
      user,
      saveWorkflows.parse({
        domain: "tasks",
        ...initial,
        rules: [...initial.rules.filter((r) => r !== listener), ...variants],
      }),
    );
    expect(await taskSignals(user, [t], start, true)).toMatchObject([
      { listener: "renamed", at: start + 14 * hour },
    ]);
    expect(actionCompletion).not.toHaveBeenCalled();
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
  });
  it.each([
    null,
    "priority",
  ])("does not re-evaluate repeated scans after a first-match decision (%s)", async (id) => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task();
    readTasks([t]);
    const initial = await getWorkflows(user, "tasks");
    const rule = {
      ...blankWorkflow("tasks"),
      id: "priority",
      name: "Priority",
      trigger: "tasks.scheduled",
      promptSteps: ["match"],
      matchPolicy: "first",
      prompt: "Only project reviews",
      actions: [newAction("notes.create")],
    };
    const config = await saveWorkflowConfig(
      user,
      saveWorkflows.parse({ domain: "tasks", ...initial, rules: [rule] }),
    );
    answer({ results: [{ id: "0", ruleIds: id ? [id] : [] }] });
    await check();
    await check();
    await check();
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(id ? 1 : 0);
    answer({ results: [{ id: "0", ruleIds: id ? [id] : [] }] });
    const preview = await testRuleMatches(user, "tasks.scheduled", {
      title: t.title,
      text: t.notes,
      start: new Date(t.deadline.at).toISOString(),
    });
    expect(preview.ruleId).toBe(id);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(id ? 1 : 0);
    expect(await planEvents(user, config, [])).toEqual([]);
  });
  it("uses replacement actions for live task events without invoking analysis or calendar creation", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start);
    const t = task();
    readTasks([t]);
    const config = await getWorkflows(user, "tasks");
    await saveWorkflowConfig(user, {
      domain: "tasks",
      ...config,
      rules: config.rules.map((r) =>
        r.trigger === "tasks.confirmed" || r.trigger === "tasks.calendar"
          ? {
              ...r,
              prompt: undefined,
              format: undefined,
              actions: [newAction("notes.create")],
            }
          : r,
      ),
    });
    expect(await confirmTaskTitle(user, t.id, start, logger, false)).toEqual({
      analysis: null,
      estimateOnly: false,
    });
    await taskReadyForCalendar(user, t.id, logger);
    await taskReadyForCalendar(user, t.id, logger);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(2);
    expect(actionCompletion).not.toHaveBeenCalled();
    expect(saveTodoState).not.toHaveBeenCalled();
  });
  it("rejects deleting an in-use timer or saving a circular chain, including through the server API", async () => {
    const config = await getWorkflows(user, "tasks");
    const setup = config.rules.find((r) => r.id === "timer-urgent")!;
    await expect(
      saveWorkflowConfig(user, {
        domain: "tasks",
        ...config,
        rules: config.rules.filter((r) => r.id !== setup.id),
      }),
    ).rejects.toThrow("needs a timer");
    await expect(
      saveWorkflowConfig(user, {
        domain: "tasks",
        ...config,
        rules: config.rules.map((r) =>
          r.id === setup.id
            ? { ...setup, trigger: "tasks.timer", timerId: setup.id }
            : r,
        ),
      }),
    ).rejects.toThrow("itself");
    expect(await getWorkflows(user, "tasks")).toEqual(config);
  });
});

async function replaceRules(domain: Domain, rules: Workflow[]) {
  const { revision } = await getWorkflows(user, domain);
  return saveWorkflowConfig(
    user,
    saveWorkflows.parse({
      domain,
      revision,
      enabled: true,
      rules,
    }),
  );
}

describe("grouped rule plans", () => {
  it("keeps step references stable across a skipped label, preview and retry", async () => {
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);
    const first: Workflow = {
      id: "first",
      name: "First",
      trigger: "notes.created",
      enabled: true,
      filters: [],
      actions: [
        {
          kind: "messages.label",
          target: "chat",
          label: "A",
          exclusiveGroup: "Status",
        },
      ],
    };
    const other: Workflow = {
      ...first,
      id: "other",
      actions: [
        { ...first.actions[0], label: "B" },
        { kind: "general.show", text: "Value from {title}" },
        { kind: "general.show", text: "Second = {steps.2.text}" },
        { kind: "general.show", text: "First = {steps.1.text}" },
        { kind: "general.show", text: "Cannot use {result}" },
      ],
    };
    const config = await replaceRules("notes", [first, other]);
    const event = {
      trigger: first.trigger,
      item: { id: "event", title: "Plan", text: "Example", time: now },
    };
    const check = await testRuleMatches(user, event.trigger, event.item, true);
    expect(check.previews.filter((p) => p.ruleId === other.id)).toEqual([
      expect.objectContaining({ index: 1, output: "Value from Plan" }),
      expect.objectContaining({ index: 2, output: "Second = Value from Plan" }),
    ]);
    const plan = await planEvents(user, config, [event], now);
    const keys = new Set(plan.map((s) => s.key));
    for (const steps of [
      plan,
      eligibleEvents(config, [event], now, { resume: (s) => keys.has(s.key) }),
    ]) {
      const pair = steps.filter((s) => s.ruleId === other.id);
      expect(pair.map((s) => s.pipeline?.index)).toEqual([1, 2]);
      expect(pair[0].pipeline).toMatchObject({ first: true, last: false });
      expect(pair[1].pipeline).toMatchObject({ first: false, last: true });
      expect(Object.hasOwn(pair[0].pipeline!.values, 0)).toBe(true);
      expect(pair[0].pipeline!.values[0]).toBeUndefined();
    }
  });
  it("competes only for the same label group on the same destination without dropping other actions", async () => {
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);
    const common: Workflow = {
      id: "a",
      name: "Primary",
      enabled: true,
      trigger: "messages.received",
      filters: [],
      actions: [
        { kind: "messages.label", label: "Waiting", exclusiveGroup: "Status" },
      ],
    };
    const book = await replaceRules("messages", [
      common,
      {
        ...common,
        id: "b",
        actions: [
          {
            kind: "messages.label",
            label: "Answered",
            target: "here",
            exclusiveGroup: "status",
          },
          {
            kind: "messages.label",
            label: "Urgent",
            exclusiveGroup: "Priority",
          },
          { kind: "messages.label", label: "Travel", exclusiveGroup: null },
          { kind: "general.show", text: "Independent {text}" },
        ],
      },
      {
        ...common,
        id: "c",
        actions: [
          {
            kind: "messages.label",
            label: "Answered",
            target: "elsewhere",
            exclusiveGroup: "State",
          },
          {
            kind: "messages.label",
            label: "Urgent",
            target: "another",
            exclusiveGroup: "priority",
          },
          {
            kind: "calendars.label",
            label: "Booked",
            target: "here",
            exclusiveGroup: "status",
          },
        ],
      },
    ]);
    const source = {
      trigger: common.trigger,
      item: {
        id: "message",
        chatId: "here",
        title: "Client",
        text: "message",
        time: now,
      },
    };
    for (const preview of [true, false, false]) {
      const plan = await planEvents(user, book, [source], now, preview);
      expect(plan.map((x) => x.action.label ?? x.action.kind)).toEqual([
        "Waiting",
        "Urgent",
        "Travel",
        "general.show",
        "Answered",
        "Urgent",
        "Booked",
      ]);
      if (!preview && !vi.mocked(assignRuleLabel).mock.calls.length) {
        const outcomes = [];
        for (const step of plan)
          outcomes.push(await executeAction(user, step, logger, book));
        expect(outcomes[3].draft?.text).toBe("Independent message");
        expect(assignRuleLabel).toHaveBeenCalledTimes(6);
      }
    }
    expect(actionCompletion).not.toHaveBeenCalled();
  });

  it("keeps preview, live planning and replay aligned when an All label competes with an unconditional label", async () => {
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);
    const simple: Workflow = {
      id: "ordinary",
      name: "First",
      trigger: "messages.received",
      filters: [],
      enabled: true,
      actions: [
        { kind: "messages.label", label: "Receipts" },
        { kind: "tasks.create", title: "Follow up", text: "{text}" },
      ],
    };
    const book = await replaceRules("messages", [
      simple,
      {
        ...simple,
        id: "solo",
        actions: [
          {
            kind: "messages.label",
            target: "same",
            label: "Only",
            exclusiveGroup: "All",
          },
        ],
      },
      {
        ...simple,
        id: "other",
        actions: [
          { kind: "messages.label", target: "different", label: "Elsewhere" },
        ],
      },
    ]);
    const event = {
      trigger: simple.trigger,
      item: {
        id: "evt",
        title: "Message",
        text: "Info",
        chatId: "same",
        itemId: "same",
        time: now,
      },
    };
    for (const preview of [true, false, false]) {
      const steps = await planEvents(user, book, [event], now, preview);
      expect(steps.map((s) => s.action.label ?? s.action.kind)).toEqual([
        "tasks.create",
        "Only",
        "Elsewhere",
      ]);
    }
  });
  it("retains a later direct label while applying independent labels from an in-flight sync", async () => {
    const time = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(time);
    const book = await replaceRules(
      "messages",
      ["Active", "Idle", "High", "Travel"].map(
        (label, i): Workflow => ({
          id: label,
          name: label,
          enabled: true,
          trigger: "messages.received",
          filters: [{ field: "title", operator: "contains", value: label }],
          matchPolicy: "all",
          actions: [
            {
              kind: "messages.label",
              label,
              exclusiveGroup: ["Status", "Status", "Priority", null][i],
            },
          ],
        }),
      ),
    );
    clock.mockReturnValue(time + 1000);
    await updateLabels(user, "messages", async (state) =>
      applyLabels(
        state,
        "one",
        ["Active"],
        labelGroups(book.rules, "messages", "one"),
        {},
      ),
    );
    const capture = async (at: number) => {
      clock.mockReturnValue(at + 2000);
      await dispatchSynced(
        user,
        "messages",
        book,
        [
          {
            item: {
              id: "one",
              title: "Idle High Travel",
              text: "Message",
              version: new Date(at).toISOString(),
            },
            observedAt: at,
          },
        ],
        logger,
      );
      return labelsForItem(await readLabels(user, "messages"), "one");
    };
    expect((await capture(time + 500)).sort()).toEqual([
      "Active",
      "High",
      "Travel",
    ]);
    expect((await capture(time + 4000)).sort()).toEqual([
      "High",
      "Idle",
      "Travel",
    ]);
  });

  it.each([
    "mail.received",
    "messages.received",
    "calendars.created",
    "tasks.created",
    "notes.created",
    "contacts.created",
    "agents.completed",
  ] as const)("orders independent groups in previews and deliveries for %s", async (trigger) => {
    const clock = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(clock);
    const rules = [
      "Status",
      "Priority",
      "Status",
      undefined,
      "Priority",
      undefined,
    ].map(
      (exclusiveGroup, i): Workflow => ({
        id: `test-${i}`,
        name: `Test ${i}`,
        trigger,
        enabled: true,
        filters: [],
        actions: [
          {
            kind: "messages.label",
            target: "room",
            label: `Group ${i}`,
            exclusiveGroup,
          },
          { ...newAction("notes.create"), requirePrevious: true },
        ],
      }),
    );
    const book = await replaceRules(triggerDomain(trigger), rules);
    const event = {
      trigger,
      item: { id: "input", text: "Synthetic", title: "Test", time: clock },
    };
    for (const preview of [true, false]) {
      const plan = await planEvents(user, book, [event], clock, preview);
      expect(plan.map((s) => [s.ruleId, s.action.kind])).toEqual(
        ["test-0", "test-1", "test-3", "test-5"].flatMap((id) => [
          [id, "messages.label"],
          [id, "notes.create"],
        ]),
      );
    }
    expect(actionCompletion).not.toHaveBeenCalled();
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
  });

  it("maintains separate destination memberships across rule books and rejects overlaps", async () => {
    const label: Workflow = {
      id: "high",
      name: "Dispatch",
      trigger: "messages.received",
      enabled: true,
      filters: [],
      exclusiveGroup: "Priority",
      actions: [{ kind: "messages.label", label: "High" }],
    };
    await replaceRules("messages", [label]);
    const other: Workflow = {
      ...label,
      id: "low",
      trigger: "notes.created",
      actions: [{ kind: "messages.label", target: "one", label: "Low" }],
    };
    await replaceRules("notes", [other]);
    const groups = async (id: string) =>
      labelGroups(await labelRulesFor(user, "messages"), "messages", id);
    expect(peersForLabel(await groups("one"), "High")).toEqual(["Low"]);
    expect(peersForLabel(await groups("two"), "High")).toEqual([]);
    expect(await savedGroupNames(user)).toEqual(["Priority"]);
    await expect(
      replaceRules("notes", [
        {
          ...other,
          exclusiveGroup: "Status",
          actions: [{ kind: "messages.label", target: "one", label: "High" }],
        },
      ]),
    ).rejects.toThrow("two exclusive groups");
    expect(peersForLabel(await groups("one"), "High")).toEqual(["Low"]);
    await replaceRules("notes", [{ ...other, exclusiveGroup: null }]);
    expect(peersForLabel(await groups("one"), "High")).toEqual([]);
  });

  it("keeps conflicting inferred label assignments paused until reviewed", async () => {
    const rule = prepareRuleSave<Workflow>({
      id: "both",
      name: "Review",
      trigger: "messages.received",
      enabled: true,
      filters: [],
      prompt: "Use only one category for important updates.",
      actions: [
        { kind: "messages.label", label: "Review" },
        { kind: "messages.label", label: "Updates" },
      ],
    });
    await replaceRules("messages", [rule]);
    answer({ intent: "match", exclusive: true });
    await checkRulePrompts(user, "messages", logger);
    const saved = (await getWorkflows(user, "messages")).rules[0];
    expect(saved.enabled).toBe(false);
    expect(saved.promptReview).toMatchObject({
      state: "unclear",
      question: expect.stringContaining("only one label"),
    });
    await checkRulePrompts(user, "messages", logger);
    expect(actionCompletion).toHaveBeenCalledTimes(1);

    // The user can correct the one conflicting label in Actions without
    // having to reword the prompt or change the other label.
    const fixed = prepareRuleSave(
      {
        ...saved,
        actions: [
          saved.actions[0],
          { ...saved.actions[1], exclusiveGroup: null },
        ],
      },
      saved,
    );
    expect(fixed.promptReview?.state).toBe("pending");
    await replaceRules("messages", [fixed]);
    answer({ intent: "match", exclusive: true });
    await checkRulePrompts(user, "messages", logger);
    const resolved = (await getWorkflows(user, "messages")).rules[0];
    expect(resolved.enabled).toBe(true);
    expect(resolved.promptReview).toBeUndefined();
    expect(resolved.actions[0].exclusiveGroup).toBeUndefined();
    expect(resolved.actions[1].exclusiveGroup).toBeNull();
    expect(resolved.matchPolicy).toBe("first");
  });
});

describe("saved rule execution across entry points", () => {
  it.each([
    ["proposal", "proposal"],
    ["", "Default text"],
  ])("previews the actual open-scheduler text with argument %s", async (argument, expected) => {
    const rule: Workflow = {
      id: "delayed",
      name: "Postpone",
      trigger: "messages.command",
      command: "/postpone",
      arguments: true,
      filters: [],
      enabled: true,
      actions: [{ kind: "messages.later", text: "Default text", minutes: 90 }],
    };
    const config = await replaceRules("messages", [rule]);
    const preview = await testRuleMatches(
      user,
      rule.trigger,
      {
        title: "Chat",
        chatId: "one",
        text: `/postpone ${argument}`.trim(),
        sourceText: "Thread text",
      },
      true,
    );
    const result = await runManualRule(
      user,
      {
        id: rule.id,
        domain: "messages",
        binding: "/postpone",
        requestId: crypto.randomUUID(),
        revision: config.revision,
        selection: { title: "Chat", chatId: "one", text: "Thread text" },
        argument,
      },
      logger,
    );
    expect(result.outputs[0]).toMatchObject({
      target: "one",
      minutes: 90,
      text: expected,
    });
    expect(preview.previews[0]?.output).toBe(result.outputs[0].text);
  });
  const command: Workflow = {
    id: "capture",
    enabled: true,
    name: "Capture",
    trigger: "notes.command",
    command: "/capture",
    filters: [],
    prompt: "Summarize the selected text.",
    promptSteps: ["write"],
    actions: [newAction("notes.create")],
  };
  const run = (domain: Domain, rule: Workflow, revision: string) =>
    runManualRule(
      user,
      {
        id: rule.id,
        domain,
        revision,
        binding: rule.command,
        requestId: crypto.randomUUID(),
        selection: { title: "Review", text: "Project", chatId: "sample" },
      },
      logger,
    );

  function duringPrompt(edit: () => Promise<unknown>) {
    vi.mocked(actionCompletion).mockImplementationOnce(async () => {
      await edit();
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({ title: "Review", text: "Edited text" }),
            },
          },
        ],
      });
    });
  }

  it.each(
    domains,
  )("stops an in-flight typed rule in %s when disabled", async (domain) => {
    const rule: Workflow = { ...command, trigger: `${domain}.command` };
    const book = await replaceRules(domain, [rule]);
    duringPrompt(() => replaceRules(domain, [{ ...rule, enabled: false }]));
    const result = await run(domain, rule, book.revision);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    expect(result.outputs).toHaveLength(0);
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    expect(await readRuns(user)).toMatchObject([{ status: "skipped" }]);
  });

  it("discards a prepared Messages draft when its rule is switched off", async () => {
    const book = await getWorkflows(user, "messages");
    const draft = book.rules.find((r) => r.command === "/draft")!;
    duringPrompt(() =>
      replaceRules(
        "messages",
        book.rules.map((r) =>
          r.id === draft.id ? { ...r, enabled: false } : r,
        ),
      ),
    );
    const result = await run("messages", draft, book.revision);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    expect(result.outputs).toHaveLength(0);
    expect(await readRuns(user)).toMatchObject([{ status: "skipped" }]);
  });

  it.each([
    "rename",
    "action",
  ] as const)("handles a same-clock %s edit during a hotkey", async (change) => {
    vi.spyOn(Date, "now").mockReturnValue(Date.now());
    const rule: Workflow = {
      ...command,
      trigger: "notes.hotkey",
      command: "Ctrl+Alt+K",
    };
    const book = await replaceRules("notes", [rule]);
    duringPrompt(() =>
      replaceRules("notes", [
        change === "rename"
          ? { ...rule, name: "Renamed" }
          : { ...rule, actions: [newAction("tasks.create")] },
      ]),
    );
    await run("notes", book.rules[0], book.revision);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(
      change === "rename" ? 1 : 0,
    );
  });

  it("tracks separate identical unchecked entries through reorder, check-off and re-add", async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const saved = {
      id: "one",
      title: "Trip",
      createdAt: now - 120_000,
      updatedAt: now - 60_000,
      notes: "",
    };
    vi.mocked(getTodoState).mockResolvedValue({
      revision: "r",
      tasks: [saved],
    });
    await primeSource(user, "notes", logger);
    const config = await replaceRules("notes", [
      {
        ...blankWorkflow("notes"),
        name: "Trip",
        trigger: "notes.checklist",
        actions: [newAction("tasks.create")],
      },
    ]);
    const line = "- [ ] Buy a ticket";
    const counts = [];
    for (const [index, notes] of [
      line,
      `${line}\n${line}`,
      `Trips\n${line}\n${line}`,
      `- [x] Buy a ticket\n${line}`,
      `${line}\n${line}`,
    ].entries()) {
      const updatedAt = now + (index + 1) * 60_000;
      clock.mockReturnValue(updatedAt + 25_000);
      vi.mocked(getTodoState).mockResolvedValue({
        revision: String(index),
        tasks: [{ ...saved, notes, updatedAt }],
      });
      await processObserved(
        user,
        new Map([["notes", config]]),
        [],
        logger,
        true,
      );
      counts.push(vi.mocked(appendWorkspaceItem).mock.calls.length);
    }
    expect(counts).toEqual([1, 2, 2, 2, 3]);
    expect(
      new Set(
        vi.mocked(appendWorkspaceItem).mock.calls.map(([, task]) => task.id),
      ).size,
    ).toBe(3);
  });
  it("recognizes a fresh checklist occurrence without replaying a busy note", async () => {
    const now = Date.UTC(2026, 11, 22);
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const row = {
      id: "one",
      title: "Project",
      notes: "",
      createdAt: now - 100_000,
      updatedAt: now - 60_000,
    };
    const line = "- [ ] Collect samples";
    const second = { ...row, id: "two", notes: line };
    vi.mocked(getTodoState).mockResolvedValue({
      tasks: [row, second],
      revision: "start",
    });
    await primeSource(user, "notes", logger);
    const book = await replaceRules("notes", [
      {
        id: "collect",
        name: "Collect",
        enabled: true,
        trigger: "notes.checklist",
        filters: [],
        actions: [{ kind: "tasks.create", title: "{text}", text: "{title}" }],
      },
    ]);
    const counts: number[] = [];
    for (const [index, notes] of [
      line,
      "- [x] Collect samples",
      "",
      line,
      `${line}\n- [ ] A new task`,
      `${line}\n- [ ] A new task`,
    ].entries()) {
      const updatedAt = now + (index + 1) * 60_000;
      clock.mockReturnValue(updatedAt + 25_000);
      vi.mocked(getTodoState).mockResolvedValue({
        revision: String(index),
        tasks: [
          { ...row, notes, updatedAt },
          { ...second, updatedAt: updatedAt + (index < 4 ? 24_000 : 0) },
        ],
      });
      await processObserved(user, new Map([["notes", book]]), [], logger, true);
      counts.push(vi.mocked(appendWorkspaceItem).mock.calls.length);
    }
    expect(counts).toEqual([1, 1, 1, 2, 3, 3]);
    const ids = vi
      .mocked(appendWorkspaceItem)
      .mock.calls.map(([, record]) => record.id);
    expect(new Set(ids).size).toBe(3);
  });
});

describe("sync actions and shared matching", () => {
  const now = Date.UTC(2026, 11, 22, 12);
  const row = { id: "source", version: "v1", title: "Review", text: "Budget" };
  const base: Workflow = {
    id: "follow-up",
    name: "Follow up",
    trigger: "messages.received",
    enabled: true,
    filters: [],
    actions: [newAction("notes.create")],
  };

  it.each([
    "messages",
    "calendars",
  ] as const)("reprojects %s labels without replaying a cross-tab write", async (domain) => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const label: RuleAction = { kind: `${domain}.label`, label: "Follow up" };
    const rule: Workflow = {
      ...base,
      trigger: domain === "messages" ? "messages.received" : "calendars.synced",
      matchPolicy: "all",
      actions: [...base.actions, label],
    };
    let book = await replaceRules(domain, [rule]);
    const sync = async (item: typeof row, time: number) =>
      (
        await dispatchSynced(
          user,
          domain,
          book,
          [{ item, metadata: { time } }],
          logger,
        )
      )?.get(item.id)?.labels;
    clock.mockReturnValue(now + 3000);
    expect(await sync({ ...row, id: "old" }, now - 5000)).toEqual([
      "Follow up",
    ]);
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    expect(await sync(row, now + 2000)).toEqual(["Follow up"]);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);

    clock.mockReturnValue(now + 86_405_000);
    const updated = { ...row, title: "Renamed" };
    expect(await sync(updated, now + 2000)).toEqual(["Follow up"]);
    book = await replaceRules(domain, [
      rule,
      {
        ...rule,
        id: "another",
        name: "Another",
        actions: [{ ...label, label: "Project" }],
      },
    ]);
    expect(await sync(updated, now + 2000)).toEqual(["Follow up", "Project"]);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
    expect(await sync({ ...updated, version: "v2" }, now + 86_404_000)).toEqual(
      ["Follow up", "Project"],
    );
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(2);
  });

  it("attributes pending and exhausted match retries only to the rules waiting for a decision", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const book = await replaceRules("messages", [
      { ...base, id: "other", name: "Independent" },
      {
        ...base,
        prompt: "A discussion about budgeting",
        promptSteps: ["match"],
        matchPolicy: "all",
      },
      {
        ...base,
        id: "reviews",
        name: "Review",
        matchPolicy: "all",
        prompt: "Items outside the supplied categories",
        promptSteps: ["match"],
      },
    ]);
    vi.mocked(actionCompletion).mockRejectedValue(new Error("Offline"));
    await enqueueObserved(user, "messages", book, [
      { trigger: base.trigger, item: { ...item, time: now } },
    ]);
    const tick = async () => {
      await drainObserved(user, "messages", book, logger);
      return deliveryIssues(user, "messages");
    };
    const pending = await tick();
    expect(pending.map((run) => [run.name, run.status])).toEqual([
      ["Follow up", "retrying"],
      ["Review", "retrying"],
    ]);
    for (let i = 1; i <= 5; i++) {
      clock.mockReturnValue(now + i * 3 * 3_600_000);
      await tick();
    }
    const failures = await deliveryIssues(user, "messages");
    expect(failures.map((run) => [run.name, run.status])).toEqual([
      ["Follow up", "failed"],
      ["Review", "failed"],
    ]);
    expect(failures.map((run) => run.id)).toEqual(pending.map((run) => run.id));
    expect(new Set(failures.map((run) => run.id)).size).toBe(2);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
  });

  it("isolates shared matching errors without assuming a category or repeating independent work", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const condition: Workflow = {
      ...base,
      prompt: "A discussion about budgeting",
      promptSteps: ["match"],
      matchPolicy: "all",
    };
    const book = await replaceRules("messages", [
      condition,
      {
        ...base,
        id: "reviews",
        name: "Review",
        matchPolicy: "all",
        prompt: "Items outside the supplied categories",
        promptSteps: ["match"],
      },
      {
        ...base,
        id: "other",
        name: "Independent",
        actions: [newAction("tasks.create")],
      },
    ]);
    vi.mocked(actionCompletion).mockRejectedValueOnce(new Error("Offline"));
    const tick = () => drainObserved(user, "messages", book, logger);
    await enqueueObserved(user, "messages", book, [
      { trigger: base.trigger, item: { ...item, time: now } },
    ]);
    await tick();
    expect(
      vi.mocked(appendWorkspaceItem).mock.calls.map((call) => call[2]),
    ).toEqual(["tasks"]);
    clock.mockReturnValue(now + 80_000);
    answer({ results: [{ id: "0", ruleIds: [base.id] }] });
    await tick();
    expect(
      vi.mocked(appendWorkspaceItem).mock.calls.map((call) => call[2]),
    ).toEqual(["tasks", "notes"]);
    expect((await readRuns(user)).map((r) => r.name).sort()).toEqual([
      "Follow up",
      "Independent",
    ]);
  });
});

describe("one order for conditions across prompt contexts", () => {
  const triggered: Workflow = {
    ...blankWorkflow("messages"),
    id: "budget",
    name: "Budget",
    matchPolicy: "first",
    enabled: true,
    trigger: "messages.received",
    filters: [],
    prompt: "When discussing a budget",
    promptSteps: ["match"],
    historyLimit: 5,
    actions: [
      { kind: "messages.label", label: "Budget", exclusiveGroup: "Topic" },
      { ...newAction("notes.create"), requirePrevious: true },
    ],
  };
  const laterExclusive: Workflow = {
    ...triggered,
    id: "otherwise",
    name: "Otherwise",
    prompt: undefined,
    promptSteps: undefined,
    historyLimit: undefined,
    matchPolicy: "first",
    actions: [
      { kind: "messages.label", label: "Otherwise", exclusiveGroup: "Topic" },
      { ...newAction("tasks.create"), requirePrevious: true },
    ],
  };
  const shared: Workflow = {
    ...triggered,
    id: "batch",
    name: "Classify",
    actions: [
      { kind: "messages.label", label: "Classified", exclusiveGroup: "Topic" },
      { ...newAction("notes.create"), requirePrevious: true },
    ],
    historyLimit: undefined,
    matchPolicy: "first",
  };
  it.each([
    true,
    false,
  ])("resolves history-aware conditions before a later exclusive rule when match is %s", async (matches) => {
    const book = await replaceRules("messages", [triggered, laterExclusive]);
    const event = {
      trigger: triggered.trigger,
      item: { ...item, time: Date.now() },
    };
    answer({ matches });
    await enqueueObserved(user, "messages", book, [event]);
    await drainObserved(user, "messages", book, logger);
    expect(vi.mocked(appendWorkspaceItem).mock.calls.map((c) => c[2])).toEqual([
      matches ? "notes" : "tasks",
    ]);
    expect(actionCompletion).toHaveBeenCalledTimes(1);
    expect(conversationContext).toHaveBeenCalledWith(user, "chat", {
      scope: "lines",
      historyLimit: 5,
      before: event.item.time,
    });
  });
  it("respects ordinary filters even when there is no AI prompt", async () => {
    const book = await replaceRules("messages", [
      {
        ...triggered,
        prompt: undefined,
        promptSteps: undefined,
        historyLimit: undefined,
        filters: [{ field: "sender", operator: "equals", value: "Alex" }],
      },
      laterExclusive,
    ]);
    const now = Date.now();
    const steps = await planEvents(
      user,
      book,
      ["Alex", "Lee"].map((sender) => ({
        trigger: triggered.trigger,
        item: { ...item, id: sender, sender, time: now },
      })),
      now,
    );
    expect(steps.map((s) => [s.ruleId, s.item.sender])).toEqual([
      ["budget", "Alex"],
      ["budget", "Alex"],
      ["otherwise", "Lee"],
      ["otherwise", "Lee"],
    ]);
    expect(actionCompletion).not.toHaveBeenCalled();
  });
  it("preserves an exclusive selection when adding linked context", async () => {
    const linked = updateEditorRule(
      { ...triggered, historyLimit: undefined, matchPolicy: "first" },
      { context: ["notes"] },
    );
    expect(linked.matchPolicy).toBe("first");
    const book = await replaceRules("messages", [
      linked,
      shared,
      laterExclusive,
    ]);
    const event = {
      trigger: triggered.trigger,
      item: { ...item, time: Date.now() },
    };
    answer({ results: [{ id: "0", ruleIds: [shared.id] }] });
    answer({ matches: true });
    const steps = await planEvents(user, book, [event]);
    expect(steps.map((s) => s.ruleId)).toEqual([triggered.id, triggered.id]);
    expect(
      (await planEvents(user, book, [event])).map((s) => s.ruleId),
    ).toEqual([triggered.id, triggered.id]);
    expect(actionCompletion).toHaveBeenCalledTimes(2);
  });
  it("holds a later exclusive match until earlier linked evidence is known, without recharging its successful call", async () => {
    const book = await replaceRules("messages", [
      { ...triggered, matchPolicy: "first" },
      shared,
      laterExclusive,
    ]);
    const event = {
      trigger: triggered.trigger,
      item: { ...item, time: Date.now() },
    };
    answer({ results: [{ id: "0", ruleIds: [shared.id] }] });
    vi.mocked(actionCompletion).mockRejectedValueOnce(new Error("offline"));
    const first = await planDelivery(user, book, [event]);
    expect(first.actions).toHaveLength(0);
    expect(first.unresolved.has(event)).toBe(true);
    answer({ matches: false });
    expect(
      (await planEvents(user, book, [event])).map((s) => s.ruleId),
    ).toEqual([shared.id, shared.id]);
    expect(actionCompletion).toHaveBeenCalledTimes(3);
  });
  it("never executes a later exclusive rule while a linked condition is unavailable", async () => {
    const book = await replaceRules("messages", [triggered, laterExclusive]);
    const event = {
      trigger: triggered.trigger,
      item: { ...item, time: Date.now() },
    };
    vi.mocked(actionCompletion).mockRejectedValueOnce(new Error("offline"));
    await enqueueObserved(user, "messages", book, [event]);
    await drainObserved(user, "messages", book, logger);
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    expect((await deliveryIssues(user, "messages")).map((r) => r.name)).toEqual(
      ["Budget", "Otherwise"],
    );
  });
  it("uses the same decisions in preview without changing live decisions or running writes", async () => {
    await replaceRules("messages", [triggered, laterExclusive]);
    answer({ matches: true });
    const result = await testRuleMatches(user, triggered.trigger, {
      title: "Review",
      text: "Budget",
      chatId: "chat",
    });
    expect(result.ruleIds).toEqual([triggered.id]);
    answer({ matches: false });
    const other = await testRuleMatches(user, triggered.trigger, {
      title: "Review",
      text: "Not about cost",
      chatId: "chat",
    });
    expect(other.ruleIds).toEqual([laterExclusive.id]);
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    expect(await readRuns(user)).toEqual([]);
  });
});

describe("read-only rule previews", () => {
  it("rejects stale test input before a newer rule can spend AI credits or use it", async () => {
    const old = await getWorkflows(user, "messages");
    await replaceRules(
      "messages",
      old.rules.map((r) => ({ ...r, name: `Edited ${r.name}` })),
    );
    await expect(
      testRuleMatches(
        user,
        "messages.command",
        { title: "Test", text: "/draft", sourceText: "Sample" },
        true,
        old.revision,
      ),
    ).rejects.toThrow(/automations changed/);
    expect(actionCompletion).not.toHaveBeenCalled();
    expect(await readRuns(user)).toEqual([]);
  });
  it("previews a typed rule with its argument and sample content, leaving the editor and history unchanged", async () => {
    answer({ title: "Friendly", text: "Thanks, see you then!" });
    const result = await testRuleMatches(
      user,
      "messages.command",
      {
        title: "Test",
        text: "/draft friendly",
        sourceText: "Are we still meeting tomorrow?",
      },
      true,
    );
    expect(result.ruleIds).toEqual([commandDefaults[2].id]);
    expect(result.previews).toMatchObject([
      { sample: 0, output: "Thanks, see you then!" },
    ]);
    expect(
      String(vi.mocked(actionCompletion).mock.calls[0][2]?.body),
    ).toContain("friendly");
    expect(
      String(vi.mocked(actionCompletion).mock.calls[0][2]?.body),
    ).toContain("Are we still meeting tomorrow?");
    expect(await readRuns(user)).toEqual([]);
  });
  it("previews generated text and a transformed action in order, with no writes", async () => {
    await replaceRules("notes", [
      {
        ...blankWorkflow("notes"),
        trigger: "notes.created",
        name: "Compose",
        prompt: "Summarize",
        promptSteps: ["write"],
        actions: [
          { kind: "general.show", text: "{text}" },
          {
            kind: "tasks.create",
            title: "{title}",
            text: "{text}",
            transform: { prompt: "Rephrase it" },
          },
        ],
      },
    ]);
    answer({ title: "First", text: "A summary" });
    answer({ title: "Second", text: "Rephrased" });
    const result = await testRuleMatches(
      user,
      "notes.created",
      { title: "Test", text: "Long text" },
      true,
    );
    expect(result.previews.map((p) => p.output)).toEqual([
      "A summary",
      "Rephrased",
    ]);
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    expect(await readRuns(user)).toEqual([]);
    expect(actionCompletion).toHaveBeenCalledTimes(2);
  });
  it("resolves pure step outputs but never writes or invents a provider result in preview", async () => {
    await replaceRules("notes", [
      {
        ...blankWorkflow("notes"),
        trigger: "notes.created",
        name: "Capture and link",
        actions: [
          { kind: "general.show", text: "Source {title}" },
          { kind: "tasks.create", title: "{result.text}", text: "{text}" },
          { kind: "general.show", text: "Created {result.id}" },
          { kind: "general.show", text: "Original = {steps.1.text}" },
          { kind: "general.show", text: "All = {steps}" },
        ],
      },
    ]);
    const result = await testRuleMatches(
      user,
      "notes.created",
      { title: "Trial", text: "Test data" },
      true,
    );
    expect(result.previews).toMatchObject([
      { index: 0, output: "Source Trial" },
      { index: 1, title: "Source Trial", output: "Test data" },
      { index: 2, needsResult: true },
      { index: 3, output: "Original = Source Trial" },
      { index: 4, needsResult: true },
    ]);
    expect(actionCompletion).not.toHaveBeenCalled();
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    expect(await readRuns(user)).toEqual([]);
  });

  it("evaluates each sample checklist line independently instead of matching on the whole note", async () => {
    const rule: Workflow = {
      ...blankWorkflow("notes"),
      id: "match",
      trigger: "notes.checklist",
      name: "Pick",
      matchPolicy: "all",
      prompt: "Select requests",
      promptSteps: ["match"],
      actions: [newAction("tasks.create")],
    };
    await replaceRules("notes", [rule]);
    answer({
      results: [
        { id: "0", ruleIds: [] },
        { id: "1", ruleIds: ["match"] },
      ],
    });
    const result = await testRuleMatches(
      user,
      "notes.checklist",
      { title: "Test", text: "- [ ] One\n- [x] Other\n- [ ] Two" },
      true,
    );
    expect(result.previews.map((p) => [p.ruleId, p.sample])).toEqual([
      ["match", 1],
    ]);
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    expect(await readRuns(user)).toEqual([]);
  });
  it.each([
    "/add",
    "/invite",
  ])("prepares the output for %s using only the supplied conversation", async (text) => {
    const result = await testRuleMatches(
      user,
      "messages.command",
      { title: "Test", text, sourceText: "Hi from Sam" },
      true,
    );
    expect(result.previews[0].output).toBeTruthy();
    expect(savePreparedContacts).not.toHaveBeenCalled();
    expect(saveMonthEvent).not.toHaveBeenCalled();
    expect(await readRuns(user)).toEqual([]);
  });
});

describe("editing the same rule book through the classification view", () => {
  it("preserves interleaved priorities, writing prompts and dependencies when changing a label", async () => {
    const [first, second] = (await getWorkflows(user, "messages")).rules;
    const chain: Workflow = {
      ...first,
      prompt: "If relevant, write a summary",
      promptSteps: ["match", "write"],
      historyLimit: 6,
      context: ["tasks"],
      filters: [{ field: "network", operator: "equals", value: "SMS" }],
      actions: [
        first.actions[0],
        { kind: "notes.create", title: "Summary", text: "{text}" },
        { kind: "tasks.create", title: "Review {steps.2.id}" },
      ],
    };
    await replaceRules("messages", [
      commandDefaults[0],
      chain,
      commandDefaults[1],
      second,
      commandDefaults[2],
    ]);
    const before = await getWorkflows(user, "messages");
    const config = await getLocalRules(user, "messages");
    const input = saveLocalRules.parse({
      ...config,
      domain: "messages",
      rules: config.rules.map((entry) =>
        entry.id === first.id ? { ...entry, label: "Projects" } : entry,
      ),
    });
    await setLocalRules(user, input);
    const after = await getWorkflows(user, "messages");
    expect(after.rules.map((r) => r.id)).toEqual(before.rules.map((r) => r.id));
    expect(after.rules.find((r) => r.id === chain.id)).toEqual({
      ...chain,
      actions: [
        { ...chain.actions[0], label: "Projects" },
        ...chain.actions.slice(1),
      ],
    });
    expect(after.rules.find((r) => r.id === second.id)).toEqual(second);
    expect(after.since[second.id]).toEqual(before.since[second.id]);
  });
  it("does not move a surviving rule across another workflow on delete or append", async () => {
    const [first, second] = (await getWorkflows(user, "messages")).rules;
    const outside: Workflow = {
      id: "independent",
      enabled: true,
      trigger: "messages.received",
      name: "When synced",
      filters: [],
      actions: [newAction("notes.create")],
    };
    await replaceRules("messages", [
      first,
      outside,
      second,
      commandDefaults[0],
    ]);
    const config = await getLocalRules(user, "messages");
    await setLocalRules(
      user,
      saveLocalRules.parse({
        ...config,
        domain: "messages",
        rules: [config.rules[1], { ...config.rules[0], id: "replacement" }],
      }),
    );
    const after = await getWorkflows(user, "messages");
    expect(after.rules.map((r) => r.id)).toEqual([
      outside.id,
      second.id,
      "replacement",
      commandDefaults[0].id,
    ]);
  });
  it("lets an existing action refer to its label without losing the first step on a round trip", async () => {
    const [first] = (await getWorkflows(user, "messages")).rules;
    const rule: Workflow = {
      ...first,
      actions: [
        first.actions[0],
        { kind: "notes.create", title: "Saved label", text: "{result}" },
      ],
    };
    await replaceRules("messages", [rule]);
    const config = await getLocalRules(user, "messages");
    await setLocalRules(
      user,
      saveLocalRules.parse({
        ...config,
        domain: "messages",
        rules: [{ ...config.rules[0], name: "Renamed" }],
      }),
    );
    expect((await getWorkflows(user, "messages")).rules).toEqual([
      { ...rule, name: "Renamed" },
    ]);
  });
  it("keeps rules with nine ordinary actions and supports a full book of labels", async () => {
    const [first] = (await getWorkflows(user, "messages")).rules;
    const entries = Array.from({ length: 51 }, (_, i) => ({
      ...first,
      id: `task-${i}`,
      actions: Array.from({ length: 9 }, () => newAction("notes.create")),
    }));
    await replaceRules("messages", entries);
    const config = await getLocalRules(user, "messages");
    const parsed = saveLocalRules.safeParse({ ...config, domain: "messages" });
    expect(parsed.success).toBe(true);
    await setLocalRules(user, parsed.data!);
    expect((await getWorkflows(user, "messages")).rules).toEqual(entries);
  });
});

describe("ordered sync results", () => {
  const now = Date.UTC(2026, 10, 14, 18);
  function prediction(
    id: string,
    revision: string,
    label: string,
    time: number,
  ): Observed {
    return {
      trigger: "messages.received",
      item: {
        id,
        itemId: "example",
        title: "Conversation",
        text: "Sample",
        time,
      },
      synced: { labels: [label], occurrence: id, revision, fingerprint: id },
    };
  }
  it.each([
    "messages",
    "calendars",
  ] as const)("maintains separate groups across successive %s observations, with or without a prompt", async (domain) => {
    const rules = [
      ["Waiting", "State"],
      ["Done", "State"],
      ["Urgent", "Priority"],
      ["Normal", "Priority"],
      ["Project"],
      ["Client"],
    ].map(
      ([label, exclusiveGroup]): Workflow => ({
        id: label,
        name: label,
        enabled: true,
        trigger:
          domain === "messages" ? "messages.received" : "calendars.synced",
        filters: [{ field: "title", operator: "contains", value: label }],
        exclusiveGroup,
        actions: [{ kind: `${domain}.label`, label }],
      }),
    );
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const book = await replaceRules(domain, rules);
    let time = now;
    const apply = async (title: string) => {
      time += 1000;
      clock.mockReturnValue(time);
      const item = {
        id: "multi",
        version: new Date(time).toISOString(),
        title,
        text: "Sample",
      };
      await dispatchSynced(
        user,
        domain,
        book,
        [{ item, observedAt: time, metadata: { time } }],
        logger,
      );
      return labelsForItem(await readLabels(user, domain), item.id);
    };
    expect(await apply("Waiting Done Urgent Normal Project")).toEqual([
      "Waiting",
      "Urgent",
      "Project",
    ]);
    expect(await apply("Done Client")).toEqual([
      "Done",
      "Client",
      "Urgent",
      "Project",
    ]);
    expect(await apply("Normal")).toEqual([
      "Normal",
      "Done",
      "Client",
      "Project",
    ]);
    expect(await apply("Unrelated")).toEqual([
      "Normal",
      "Done",
      "Client",
      "Project",
    ]);
    expect(actionCompletion).not.toHaveBeenCalled();
  });

  it("keeps the newest observation even when the earlier AI answer finished after both were queued", async () => {
    vi.spyOn(Date, "now").mockReturnValue(now + 2000);
    const { revision } = await getLocalRules(user, "messages");
    const old = prediction("a", revision, "Old", now);
    const fresh = prediction("b", revision, "New", now + 1000);
    await commitPredictions(user, "messages", [old]);
    await commitPredictions(user, "messages", [fresh]);
    await commitPredictions(user, "messages", [old]);
    const state = await readLabels(user, "messages");
    expect(state.results.example.labels).toEqual(["New"]);
    expect(state.history.map((entry) => entry.label)).toEqual(["New", "Old"]);
  });
  it.each([
    "messages",
    "calendars",
  ] as const)("ignores earlier %s snapshots arriving after a newer provider version", async (domain) => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const rules = ["Old", "New"].map(
      (label): Workflow => ({
        id: label,
        name: label,
        enabled: true,
        filters: [{ field: "title", operator: "equals", value: label }],
        trigger:
          domain === "messages" ? "messages.received" : "calendars.synced",
        matchPolicy: "all",
        actions: [
          { kind: `${domain}.label`, label },
          newAction("notes.create"),
        ],
      }),
    );
    const book = await replaceRules(domain, rules);
    const sync = (title: string, sourceTime: number) =>
      dispatchSynced(
        user,
        domain,
        book,
        [
          {
            item: {
              id: "example",
              version:
                domain === "messages"
                  ? new Date(sourceTime).toISOString()
                  : title,
              title,
              text: "Sample",
            },
            metadata: { time: sourceTime },
          },
        ],
        logger,
      );
    clock.mockReturnValue(now + 3000);
    await sync("New", now + 2000);
    clock.mockReturnValue(now + 5000);
    await sync("Old", now + 1000);
    const state = await readLabels(user, domain);
    expect(state.results.example.labels).toEqual(["New"]);
    expect(state.history).toHaveLength(1);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
  });
  it.each([
    "match",
    "write",
  ] as const)("drops a superseded snapshot while its %s prompt is in flight", async (phase) => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const book = await replaceRules("messages", [
      {
        id: "review",
        name: "Review",
        trigger: "messages.received",
        enabled: true,
        filters: [],
        ...(phase === "match" && { matchPolicy: "all" as const }),
        prompt:
          phase === "match" ? "Is this actionable?" : "Summarize this request",
        promptSteps: [phase],
        actions: [
          { kind: "messages.label", label: "Review" },
          newAction("tasks.create"),
        ],
      },
    ]);
    const sync = (title: string) =>
      dispatchSynced(
        user,
        "messages",
        book,
        [
          {
            item: {
              id: "example",
              title,
              text: "Request",
              version: new Date(Date.now()).toISOString(),
            },
            metadata: { time: Date.now() },
          },
        ],
        logger,
      );
    const output = (title: string) =>
      phase === "match"
        ? { results: [{ id: "0", ruleIds: ["review"] }] }
        : { title, text: "Summary" };
    vi.mocked(actionCompletion).mockImplementationOnce(async () => {
      clock.mockReturnValue(now + 2000);
      await sync("New");
      return Response.json({
        choices: [{ message: { content: JSON.stringify(output("Old")) } }],
      });
    });
    clock.mockReturnValue(now + 1000);
    await sync("Old");
    answer(output("New"));
    await drainObserved(user, "messages", book, logger, { syncOnly: true });
    expect(
      (await readLabels(user, "messages")).history.map((row) => row.title),
    ).toEqual(["New"]);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(vi.mocked(appendWorkspaceItem).mock.calls)).toContain(
      "New",
    );
  });
  it("cannot turn an implausible future timestamp into permission to write by waiting for a retry", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const book = await replaceRules("messages", [
      {
        id: "review",
        name: "Review",
        trigger: "messages.received",
        enabled: true,
        filters: [],
        matchPolicy: "all",
        prompt: "Is this actionable?",
        promptSteps: ["match"],
        actions: [
          { kind: "messages.label", label: "Review" },
          newAction("tasks.create"),
        ],
      },
    ]);
    const sync = (time: number) =>
      dispatchSynced(
        user,
        "messages",
        book,
        [
          {
            item: {
              id: "example",
              title: "Review",
              text: "Request",
              version: new Date(time).toISOString(),
            },
            metadata: { time },
          },
        ],
        logger,
      );
    vi.mocked(actionCompletion).mockRejectedValueOnce(new Error("offline"));
    await sync(now + 180_000);
    clock.mockReturnValue(now + 240_000);
    answer({ results: [{ id: "0", ruleIds: ["review"] }] });
    await drainObserved(user, "messages", book, logger, { syncOnly: true });
    expect((await readLabels(user, "messages")).results.example.labels).toEqual(
      ["Review"],
    );
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    answer({ results: [{ id: "0", ruleIds: ["review"] }] });
    await sync(now + 200_000);
    expect(appendWorkspaceItem).toHaveBeenCalledTimes(1);
  });
  it("keeps the first label and history aligned with the visible rule order after a partial retry", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const rules = ["10", "2"].map(
      (id, index): Workflow => ({
        id,
        name: index ? "Second" : "First",
        enabled: true,
        trigger: "messages.received",
        matchPolicy: "all",
        filters: [],
        prompt: "Check context",
        promptSteps: ["match"],
        historyLimit: index ? undefined : 3,
        actions: [
          { kind: "messages.label", label: index ? "Later" : "Earlier" },
        ],
      }),
    );
    const book = await replaceRules("messages", rules);
    clock.mockReturnValue(now + 1000);
    answer({ results: [{ id: "0", ruleIds: ["2"] }] });
    vi.mocked(actionCompletion).mockRejectedValueOnce(new Error("Offline"));
    await dispatchSynced(
      user,
      "messages",
      book,
      [
        {
          item: {
            id: "example",
            title: "Sample",
            text: "Sample",
            version: "v1",
          },
          metadata: { time: now + 1000 },
        },
      ],
      logger,
    );
    expect(
      (await readLabels(user, "messages")).results.example,
    ).toBeUndefined();
    clock.mockReturnValue(now + 62_000);
    answer({ matches: true });
    await drainObserved(user, "messages", book, logger, { syncOnly: true });
    const state = await readLabels(user, "messages");
    expect(state.results.example.labels).toEqual(["Earlier", "Later"]);
    expect(state.results.example.ruleIds).toEqual(["10", "2"]);
    expect(state.history[0].ruleName).toBe("First · Second");
    expect(actionCompletion).toHaveBeenCalledTimes(3);
    expect(await readRuns(user)).toHaveLength(2);
  });
});

describe("shared manual automations", () => {
  it("rechecks the active tab before handing a stale fallback request to AI", async () => {
    const shared = await getWorkflows(user, "all");
    const input = {
      domain: "all",
      origin: "messages",
      revision: shared.revision,
      id: shared.rules[0].id,
      requestId: crypto.randomUUID(),
      selection: { chatId: "one" },
      argument: "draft a response",
    } as const;
    await expect(runManualRule(user, input, logger)).rejects.toThrow(
      "more specific",
    );
    const custom = [{ ...commandDefaults[1], arguments: true }];
    await replaceRules("messages", custom);
    await expect(
      runManualRule(user, { ...input, argument: "invite Alex" }, logger),
    ).rejects.toThrow("more specific");
    expect(actionCompletion).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
  });
  it("installs the shared bindings only on first use, and respects editing and removal", async () => {
    const config = await getWorkflows(user, "all");
    expect(config.rules).toEqual(allDefaults);
    const rule = { ...config.rules[0], actions: [newAction("general.show")] };
    const next = await replaceRules("all", [rule]);
    const result = await runManualRule(
      user,
      {
        domain: "all",
        id: rule.id,
        origin: "notes",
        revision: next.revision,
        requestId: crypto.randomUUID(),
        argument: "my request",
      },
      logger,
    );
    expect(result.outputs).toEqual([
      expect.objectContaining({ action: "general.show", text: "my request" }),
    ]);
    await replaceRules("all", []);
    expect((await getWorkflows(user, "all")).rules).toEqual([]);
  });
  it("hands off one unmatched command once, without a persistent command draft or external send", async () => {
    const config = await getWorkflows(user, "all");
    const input = {
      domain: "all",
      origin: "messages",
      id: config.rules[0].id,
      revision: config.revision,
      requestId: crypto.randomUUID(),
      argument: 'invite "two" people',
      selection: { chatId: "one" },
    } as const;
    const first = await runManualRule(user, input, logger);
    expect(first.outputs).toEqual([
      expect.objectContaining({
        action: "general.chat",
        text: 'invite "two" people',
        target: "one",
      }),
    ]);
    expect((await runManualRule(user, input, logger)).outputs).toEqual([]);
    expect((await readRuns(user)).some((run) => run.draft)).toBe(false);
    expect(sendMessage).not.toHaveBeenCalled();
    await expect(
      runManualRule(user, { ...input, argument: " " }, logger),
    ).rejects.toThrow("trigger");
  });
  it.each([
    "tasks",
    "notes",
  ] as const)("saves only a deliberate selection to %s", async (destination) => {
    const config = await getWorkflows(user, "all");
    const rule = config.rules.find(
      (r) => r.actions[0].kind === `${destination}.create`,
    )!;
    const input = {
      domain: "all",
      origin: "mail",
      revision: config.revision,
      id: rule.id,
      requestId: crypto.randomUUID(),
      selection: {
        title: "Source",
        text: "entire email",
        input: "unrelated",
        selection: "Book a table\nfor two",
      },
    } as const;
    await expect(
      runManualRule(user, { ...input, selection: {} }, logger),
    ).rejects.toThrow("trigger");
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    await runManualRule(user, input, logger);
    expect(appendWorkspaceItem).toHaveBeenCalledWith(
      user,
      expect.objectContaining({
        notes: expect.stringContaining("Book a table\nfor two"),
      }),
      destination,
    );
    expect(
      JSON.stringify(vi.mocked(appendWorkspaceItem).mock.calls),
    ).not.toMatch(/entire email|unrelated/);
    expect(actionCompletion).not.toHaveBeenCalled();
  });
  it("previews a message without delivery, submits through the connected provider once and rejects stale approvals", async () => {
    const rule: Workflow = {
      ...allDefaults[1],
      actions: [
        {
          kind: "messages.send",
          target: "one",
          text: "Share {text}",
          approved: true,
        },
      ],
    };
    const config = await replaceRules("all", [rule]);
    const preview = await testRuleMatches(
      user,
      rule.trigger,
      { title: "Source", text: "book", selection: "book" },
      true,
    );
    expect(preview.previews[0]?.output).toContain("Share book");
    expect(sendMessage).not.toHaveBeenCalled();
    const input = {
      id: rule.id,
      domain: "all",
      origin: "notes",
      revision: config.revision,
      requestId: crypto.randomUUID(),
      selection: { selection: "book" },
    } as const;
    await runManualRule(user, input, logger);
    await runManualRule(user, input, logger);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith(user, {
      chatId: "one",
      requestId: expect.any(String),
      text: "Share book",
    });
    await replaceRules("all", []);
    await expect(
      runManualRule(user, { ...input, requestId: crypto.randomUUID() }, logger),
    ).rejects.toThrow("changed");
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });
});
