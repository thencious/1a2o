import { actionCompletion } from "@/utils/ai-routing/dispatch";
import { addConversationContacts } from "@/utils/messages/add-contacts-service";
import { prepareConversationInvite } from "@/utils/messages/invite-service";
import {
  assignRuleLabel,
  getLocalRules,
  saveClassification,
  setLocalRules,
} from "./local-rules-service";
import {
  getTodoIntegration,
  saveTaskRules,
  updateTodoIntegration,
} from "@/utils/todo/integration-store";
import { taskPolicy } from "@/utils/todo/task-rules";
import {
  asClassifier,
  asPolicy,
  localValue,
  restorePolicy,
  switchTrigger,
  taskValue,
  workflowValue,
} from "./rule-editor";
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
  commandDefaults,
  saveWorkflows,
  type RuleAction,
  type RuleEvent,
} from "./workspace";
import { blankWorkflow } from "./examples";
import { executeAction, type Invocation } from "./execute";
import { applyClassification } from "./apply-classification";
import {
  eligibleEvents,
  snapshotEvents,
  primeSource,
  processObserved,
} from "./observe";
import {
  getWorkflows,
  hashId,
  saveWorkflowConfig,
  readRuns,
  takeDraft,
} from "./workspace-store";
import { runConfiguredCommand, commandConfig } from "./run-command";
import { sendAgentCommand } from "./agent-command";
import { generateConversationDraft } from "@/utils/messages/reply-draft";

const fixture = vi.hoisted(() => ({ root: "" }));
vi.mock("./local-rules-service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./local-rules-service")>()),
  assignRuleLabel: vi.fn(),
}));
vi.mock("@/utils/messages/invite-service", () => ({
  prepareConversationInvite: vi.fn(async () => ({
    kind: "email_request",
    text: "What email should I use?",
  })),
}));
vi.mock("@/utils/messages/add-contacts-service", () => ({
  addConversationContacts: vi.fn(async () => ({ created: 1, updated: 2 })),
}));
vi.mock("@/utils/ai-routing/dispatch", () => ({ actionCompletion: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/utils/local-workspace", () => ({
  localWorkspaceRoot: () => fixture.root,
}));
vi.mock("@/utils/encryption", () => ({
  encryptToken: (value: string) => Buffer.from(value).toString("base64"),
  decryptToken: (value: string) => Buffer.from(value, "base64").toString(),
}));
vi.mock("@/utils/email/provider", () => ({ createEmailProvider: vi.fn() }));
vi.mock("@/utils/prisma", () => ({ default: {} }));
vi.mock("@/utils/calendar/month-service", () => ({
  getCalendarMonth: vi.fn(),
}));
vi.mock("@/utils/contacts/directory", () => ({ contactDirectory: vi.fn() }));
vi.mock("@/utils/contacts/save-details", () => ({
  contactDetails: {},
  saveContactDetails: vi.fn(),
}));
vi.mock("@/utils/beeper/service", () => ({
  writableBeeperChat: vi.fn(async () => ({ chat: { title: "Selected chat" } })),
  listMessages: vi.fn(async () => ({
    items: [{ text: "Client project", time: "2026-12-14T10:00:00Z" }],
  })),
}));
vi.mock("@/utils/messages/reply-draft", () => ({
  generateConversationDraft: vi.fn(async () => ({ text: "Ready for review" })),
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
  vi.stubEnv("LOCAL_BEEPER_OWNER_ID", user);
  fixture.root = await mkdtemp(join(tmpdir(), "workspace-rules-test-"));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  if (
    dirname(fixture.root) === tmpdir() &&
    basename(fixture.root).startsWith("workspace-rules-test-")
  )
    await rm(fixture.root, { recursive: true, force: true });
});

describe("saved commands", () => {
  it("loads the owner's new command configuration, rejects stale writes and does not fall back to a disabled action", async () => {
    expect((await getWorkflows(user, "messages")).rules).toEqual(
      commandDefaults,
    );
    const next = saveWorkflows.parse({
      domain: "messages",
      revision: "initial",
      enabled: true,
      rules: commandDefaults.map((r) =>
        r.command === "/draft"
          ? {
              ...r,
              command: "/write",
              actions: [
                { kind: "messages.reply", text: "One sentence.", limit: 7 },
              ],
            }
          : { ...r, enabled: false },
      ),
    });
    await saveWorkflowConfig(user, next);
    await expect(saveWorkflowConfig(user, next)).rejects.toThrow(
      /another window/,
    );
    const run = vi.fn(async (options: RuleAction) => options.limit);
    await expect(
      runConfiguredCommand(user, "/write", "messages.reply", run),
    ).resolves.toBe(7);
    await expect(
      runConfiguredCommand(user, "/draft", "messages.reply", run),
    ).rejects.toThrow();
    await expect(
      runConfiguredCommand(user, "/later", "messages.later", run),
    ).rejects.toThrow();
    await expect(
      commandConfig(user, "/write", "contacts.extract"),
    ).rejects.toThrow();
    expect(run).toHaveBeenCalledTimes(1);
    expect((await readRuns(user))[0]).toMatchObject({
      status: "done",
      title: "/write",
    });
    await expect(
      commandConfig("another-user", "/write", "messages.reply"),
    ).rejects.toThrow();
  });
});

describe("event delivery", () => {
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
        { ...newAction("messages.reply"), target: "reply" },
        { ...newAction("calendars.invite"), target: "meeting" },
        { ...newAction("messages.later"), target: "later", minutes: 75 },
        { ...newAction("contacts.extract"), target: "new-contact" },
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
      selection: { chatId: "source" },
    };
    await runManualRule(user, input, logger);
    await runManualRule(user, input, logger);
    expect(generateConversationDraft).toHaveBeenCalledTimes(1);
    expect(generateConversationDraft).toHaveBeenCalledWith(
      user,
      "reply",
      input.argument,
      expect.objectContaining({ limit: 50 }),
    );
    expect(prepareConversationInvite).toHaveBeenCalledWith(
      user,
      "meeting",
      "America/Los_Angeles",
      expect.objectContaining({ limit: 50 }),
    );
    expect(addConversationContacts).toHaveBeenCalledTimes(1);
    expect(addConversationContacts).toHaveBeenCalledWith(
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
    ).toMatchObject({ kind: "email_request" });
    expect(runs.find((r) => r.action === "messages.reply")?.draft?.target).toBe(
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
    const input = invoke(newAction("tasks.followup"));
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
    await executeAction(user, invoke(newAction("messages.reply")), logger);
    const [run] = await readRuns(user);
    expect(generateConversationDraft).toHaveBeenCalledWith(
      user,
      "chat",
      "",
      expect.objectContaining({ limit: 50 }),
    );
    expect(run).toMatchObject({
      status: "draft",
      draft: { target: "chat", text: "Ready for review" },
    });
    await expect(
      takeDraft(user, run.id, "agents.draft", false),
    ).rejects.toThrow();
    await takeDraft(user, run.id, "messages.reply", false);
    await expect(
      takeDraft(user, run.id, "messages.reply", false),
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
    for (const time of [now - 4000, Number.NaN, now + 200_000])
      await applyClassification(
        user,
        "messages",
        rule,
        row,
        now - 2000,
        { time },
        logger,
      );
    expect(appendWorkspaceItem).not.toHaveBeenCalled();
    await applyClassification(
      user,
      "messages",
      rule,
      row,
      now - 2000,
      { time: now },
      logger,
    );
    await applyClassification(
      user,
      "messages",
      rule,
      row,
      now - 2000,
      { time: now },
      logger,
    );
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
  it("applies the lead time once, never before activation or when paused", () => {
    const now = Date.now();
    const rule = {
      ...blankWorkflow("calendars"),
      name: "Agenda",
      trigger: "calendars.starts" as const,
      minutes: 30,
      actions: [newAction("notes.create"), newAction("tasks.followup")],
    };
    const config = {
      revision: "1",
      enabled: true,
      rules: [rule],
      since: { [rule.id]: now - 10 },
    };
    const events = snapshotEvents(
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

describe("trigger to prompt to action", () => {
  function answer(result: unknown) {
    vi.mocked(actionCompletion).mockResolvedValueOnce(
      Response.json({
        choices: [{ message: { content: JSON.stringify(result) } }],
      }),
    );
  }
  it.each([
    "messages.command",
    "messages.hotkey",
  ] as const)("retargets an existing classifier to %s, applies its label exactly once and restores its priority", async (trigger) => {
    const local = await getLocalRules(user, "messages");
    const old = asClassifier("messages", local.rules[0], 0);
    const command = trigger === "messages.command" ? "/work" : "Ctrl+Alt+Y";
    const moved = workflowValue({ ...switchTrigger(old, trigger), command });
    const input = saveRuleBook.parse({
      domain: "messages",
      enabled: true,
      revision: "initial",
      rules: [...commandDefaults, moved],
      native: {
        domain: "messages",
        enabled: true,
        revision: local.revision,
        rules: local.rules.slice(1),
      },
    });
    const { native, ...workflows } = input;
    if (!native || native.domain === "tasks")
      throw new Error("Expected classification settings");
    const updated = await saveClassification(user, native, workflows);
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
    const original = switchTrigger(updated.rules.at(-1)!, "messages.received");
    const returned = {
      ...native,
      revision: stored.revision,
      rules: [localValue(original), ...stored.rules],
    };
    await saveClassification(user, returned, {
      ...workflows,
      revision: updated.revision,
      rules: commandDefaults,
    });
    expect((await getLocalRules(user, "messages")).rules).toEqual(local.rules);
    expect((await getWorkflows(user, "messages")).rules).toEqual(
      commandDefaults,
    );
    await expect(runManualRule(user, attempt, logger)).rejects.toThrow(
      /changed/,
    );
  });
  it("rejects stale edits on either side of a trigger change without a partial write", async () => {
    const original = await getLocalRules(user, "messages");
    const before = await getWorkflows(user, "messages");
    const first = asClassifier("messages", original.rules[0], 0);
    const moved = workflowValue({
      ...switchTrigger(first, "messages.command"),
      command: "assign",
    });
    const changes = {
      domain: "messages" as const,
      enabled: true,
      revision: original.revision,
      rules: original.rules.slice(1),
    };
    const workflows = {
      domain: "messages" as const,
      ...before,
      rules: [...before.rules, moved],
    };
    await setLocalRules(user, { ...changes, rules: original.rules });
    await expect(saveClassification(user, changes, workflows)).rejects.toThrow(
      /another window/,
    );
    expect(await getWorkflows(user, "messages")).toEqual(before);
    const current = await getLocalRules(user, "messages");
    const valid = { ...changes, revision: current.revision };
    await expect(
      saveClassification(user, valid, { ...workflows, revision: "old" }),
    ).rejects.toThrow(/another window/);
    await expect(
      saveClassification(user, { ...valid, rules: original.rules }, workflows),
    ).rejects.toThrow(/two active triggers/);
    expect(await getLocalRules(user, "messages")).toEqual(current);
    expect(await getWorkflows(user, "messages")).toEqual(before);
    expect(
      saveRuleBook.safeParse({
        ...workflows,
        native: { ...changes, domain: "calendars" },
      }).success,
    ).toBe(false);
  });
  it("moves a saved cutoff to a task command and back while keeping calendar preferences separate", async () => {
    const initial = await getTodoIntegration(user);
    const rules = initial.taskRules.map((r) =>
      r.action === "tomorrow" ? { ...r, value: 4 } : r,
    );
    await updateTodoIntegration(user, async (state) => {
      state.taskRules = rules;
      state.rulesRevision = "existing";
      state.defaultCalendar = {
        connectionId: "account",
        calendarId: "calendar",
      };
    });
    const index = rules.findIndex((r) => r.action === "tomorrow");
    const original = asPolicy(rules[index], index);
    const converted = workflowValue({
      ...switchTrigger(original, "tasks.command"),
      command: "late",
    });
    const result = await saveTaskRules(
      user,
      { revision: "existing", rules: rules.filter((_, i) => i !== index) },
      {
        domain: "tasks",
        enabled: true,
        rules: [converted],
        revision: "initial",
      },
    );
    const moved = await getTodoIntegration(user);
    expect(taskPolicy(moved.taskRules).lateNightHour).toBe(0);
    expect(moved.defaultCalendar?.calendarId).toBe("calendar");
    const config = await getWorkflows(user, "tasks");
    expect(result.config).toEqual(config);
    expect(config.rules[0].actions[0]).toMatchObject({
      kind: "tasks.tomorrow",
      value: 4,
    });
    expect(config.rules[0].prompt).toBeUndefined();
    const restored = [...moved.taskRules];
    restored.splice(index, 0, taskValue(restorePolicy(config.rules[0])));
    await saveTaskRules(
      user,
      { revision: moved.rulesRevision, rules: restored },
      { domain: "tasks", ...config, rules: [] },
    );
    expect((await getTodoIntegration(user)).taskRules).toEqual(rules);
    expect((await getWorkflows(user, "tasks")).rules).toEqual([]);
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
            promptMode: "write",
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
          { ...commandDefaults[3], command: "send in an hour" },
        ],
      }),
    );
    expect(
      (await commandConfig(user, "Ctrl+Alt+J", "messages.reply")).action.limit,
    ).toBe(50);
    expect(
      (await commandConfig(user, "send in an hour", "messages.later")).action
        .minutes,
    ).toBe(60);
    await expect(
      commandConfig(user, "/draft", "messages.reply"),
    ).rejects.toThrow();
  });
  it("checks conditions once after filters, skips non-matches and refuses unexpected model fields", async () => {
    const now = Date.now(),
      base = {
        ...blankWorkflow("mail"),
        name: "Review",
        prompt: "Only proposals",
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
