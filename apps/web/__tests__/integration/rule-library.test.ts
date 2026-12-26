import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import { sampleEvent } from "@/__tests__/fixtures/rule-library/event";
import {
  scenarios,
  type Scenario,
} from "@/__tests__/fixtures/rule-library/scenarios";
import {
  manualRuleInput,
  saveRuleBook,
} from "@/utils/actions/workspace-rules.validation";
import { actionCompletion } from "@/utils/ai-routing/dispatch";
import { manualTrigger } from "@/utils/automation/activation";
import { planEvents } from "@/utils/automation/events";
import { executeAction } from "@/utils/automation/execute";
import { checkRulePrompts } from "@/utils/automation/infer-prompt";
import { read as readLabels } from "@/utils/automation/label-store";
import { copySample } from "@/utils/automation/library/sample";
import { runManualRule } from "@/utils/automation/manual";
import { prepareRuleSave } from "@/utils/automation/prompt-review";
import { workflowValue } from "@/utils/automation/rule-editor";
import {
  acknowledgeTimers,
  alarmEvent,
  pendingTimers,
} from "@/utils/automation/timer-queue";
import {
  domains,
  expand,
  type RuleAction,
  type RuleEvent,
} from "@/utils/automation/workspace";
import {
  getWorkflows,
  readRuns,
  saveWorkflowConfig,
  type Run,
  type WorkflowConfig,
} from "@/utils/automation/workspace-store";
import { createScopedLogger } from "@/utils/logger";
import type { TaskRule } from "@/utils/todo/task-rules";

const io = vi.hoisted(() => ({
  root: "",
  original: "",
  getState: vi.fn(),
  saveState: vi.fn(),
  append: vi.fn(),
  signal: vi.fn(),
  mail: vi.fn(async () => "APPLIED"),
  transcript: vi.fn(),
}));

// Isolate provider boundaries only. Save, review, dispatch, journaling, timer
// storage and result delivery use the same code as a rule made in the editor.
vi.mock("server-only", () => ({}));
vi.mock("@/utils/local-workspace", () => ({
  localWorkspaceRoot: () => io.root,
}));
vi.mock("@/utils/encryption", () => ({
  encryptToken: (value: string) =>
    `v1:${Buffer.from(value).toString("base64")}`,
  decryptToken: (value: string) =>
    Buffer.from(value.slice(3), "base64").toString(),
}));
vi.mock("@/utils/prisma", () => {
  type Row = { actionItems: { create: unknown } };
  const record = (data: Row) => ({
    ...data,
    actionItems: [data.actionItems.create],
  });
  return {
    default: {
      action: { findMany: async () => [] },
      executedRule: {
        create: async ({ data }: { data: Row }) => record(data),
        upsert: async ({ create }: { create: Row }) => record(create),
      },
    },
  };
});
vi.mock("@/utils/ai-routing/dispatch", () => ({ actionCompletion: vi.fn() }));
vi.mock("@/utils/automation/operation-service", () => ({
  runAppFunction: vi.fn(),
}));
vi.mock("@/utils/automation/structured-output", () => ({
  structuredOutput: vi.fn(),
}));
vi.mock("@/utils/automation/agent-command", () => ({
  commandText: vi.fn(),
  sendAgentCommand: vi.fn(),
}));
vi.mock("@/utils/contacts/save-details", () => ({
  contactDetails: {},
  saveContactDetails: vi.fn(),
}));
vi.mock("@/utils/messages/add-contacts-service", () => ({
  savePreparedContacts: vi.fn(),
}));
vi.mock("@/utils/automation/context", () => ({
  conversationContext: io.transcript,
  mailMatchHistory: async () => [
    {
      from: "before@example.org",
      date: "2030-04-14",
      content: "Earlier discussion",
    },
  ],
  tabContext: vi.fn(),
}));
vi.mock("@/utils/beeper/service", () => ({
  writableBeeperChat: async () => ({
    chat: { title: "Robin", network: "SMS" },
  }),
  listMessages: async () => ({
    items: [{ id: "first", time: "2030-04-15T08:50:00Z", text: io.original }],
  }),
}));
vi.mock("@/utils/automation/mail-target", () => ({
  ruleMailbox: async () => ({
    id: "sandbox",
    email: "inbox@example.org",
    account: { provider: "google" },
  }),
  mailboxProvider: async () => ({
    getMessage: async (id: string) => ({ id, threadId: "thread" }),
  }),
}));
vi.mock("@/utils/user/get", () => ({
  getEmailAccountForRuleExecution: vi.fn(),
}));
vi.mock("@/utils/reply-tracker/generate-draft", () => ({
  fetchMessagesAndGenerateDraftWithConfidenceThreshold: vi.fn(),
}));
vi.mock("@/utils/reply-tracker/handle-conversation-status", () => ({
  updateThreadTrackers: vi.fn(),
}));
vi.mock("@/utils/reply-tracker/label-helpers", () => ({
  removeConflictingThreadStatusLabels: vi.fn(),
  getLabelsFromDb: async () =>
    (await import("@/utils/reply-tracker/label-mapping")).replyLabelsFromRules(
      [],
    ),
}));
vi.mock("@/utils/ai/actions", () => ({ runIntegrationAction: vi.fn() }));
vi.mock("@/utils/ai/choose-rule/execute", () => ({ executeAct: io.mail }));
vi.mock("@/utils/premium/server", () => ({ checkHasAccess: vi.fn() }));
vi.mock("@/utils/integration-action.server", () => ({
  isIntegrationActionEnabledForUserId: vi.fn(),
}));
vi.mock("@/utils/todo/storage", () => ({
  appendWorkspaceItem: io.append,
  getTodoState: io.getState,
  saveTodoState: io.saveState,
}));
vi.mock("@/utils/todo/calendar-service", () => ({
  syncTodoCalendar: vi.fn(),
  queueCalendarReview: vi.fn(),
}));
vi.mock("@/utils/todo/task-signals", () => ({ signalTask: io.signal }));

const logger = createScopedLogger("sample-rules");
const instant = Date.parse("2030-04-15T09:00:00.000Z");
const prefix = join(tmpdir(), "sample-rules-");
const enabled = process.env.RUN_INTEGRATION_TESTS === "true";

describe.runIf(enabled)("Sample rules", () => {
  beforeAll(async () => {
    io.root = await mkdtemp(prefix);
  });
  afterAll(async () => {
    if (io.root.startsWith(prefix) && io.root.length > prefix.length)
      await rm(io.root, { recursive: true, force: true });
  });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"], now: instant });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });
  for (const domain of domains) {
    describe(domain, async () => {
      for (const scenario of await scenarios(domain)) {
        test(`#${scenario.rank} ${scenario.name}`, async () => {
          await exercise(scenario);
        }, 15_000);
      }
    });
  }
});

async function exercise(testCase: Scenario) {
  const { domain, sample, includes, except } = testCase;
  const user = randomUUID();
  vi.stubEnv("LOCAL_BEEPER_OWNER_ID", user);
  const event = { ...sample, trigger: testCase.source };
  const item = sampleEvent(event, "example", instant);
  const other = except && sampleEvent(event, "counterexample", instant, except);
  const generated = {
    title: "Generated subject",
    text: `Generated response · ${includes?.join(", ")}`,
  };
  io.original = item.text;
  io.transcript.mockResolvedValue([
    {
      time: "2030-04-15T08:50:00.000Z",
      speaker: "participant",
      name: "Robin",
      text: sample.example,
      attachments: [],
    },
  ]);
  io.getState.mockImplementation(async () => ({
    revision: "state",
    tasks: [
      {
        id: item.itemId,
        title: item.title,
        notes: item.text,
        completedAt: item.completedAt ?? null,
        estimatedSeconds: item.estimatedSeconds,
        ...(item.start && {
          deadline: { at: Date.parse(item.start), kind: "calendar" },
        }),
      },
    ],
  }));
  // Deterministic transport tests. The model evaluation separately checks whether
  // a real model can distinguish these two inputs and retain the required fact.
  mockCompletion(testCase, item, generated);
  const config = await saveExample(user, testCase);
  let runItem = item;
  let now = instant;
  const drafts: NonNullable<Run["draft"]>[] = [];
  const options: TaskRule[] = [];
  const entry = config.rules[0];
  if (manualTrigger(entry.trigger)) {
    const request = manualRuleInput.parse({
      domain,
      requestId: randomUUID(),
      id: entry.id,
      revision: config.revision,
      binding: sample.command,
      argument: sample.asArgument ? sample.example : "",
      selection: { ...item, text: sample.historyLimit ? "" : item.text },
    });
    const result = await runManualRule(user, request, logger);
    drafts.push(...result.outputs);
  } else if (sample.schedule) {
    const setup = await planEvents(
      user,
      config,
      [{ trigger: testCase.source, item }],
      instant,
    );
    expect(setup.map((s) => s.action.kind)).toEqual(["general.timer"]);
    await executeAction(user, setup[0], logger, config);
  }
  const rule = config.rules.at(-1)!;
  if (sample.schedule) {
    const event = await advanceToAlarm(user, testCase, config, item);
    runItem = event.item;
    now = Date.now();
  }
  if (!manualTrigger(rule.trigger)) {
    const trigger = sample.schedule ? rule.trigger : testCase.source;
    const events = [{ trigger, item: runItem }];
    if (other)
      events.unshift({
        trigger,
        item: { ...other, timerId: runItem.timerId, time: now },
      });
    const actions = await planEvents(user, config, events, now);
    expect(actions.map((s) => s.item.id)).toEqual(
      sample.actions.map(() => runItem.id),
    );
    expect(actions.map((s) => s.action)).toEqual(sample.actions);
    for (const step of actions) {
      if (trigger === "tasks.analysis") step.options = options;
      step.background = {};
      const result = await executeAction(user, step, logger, config);
      expect(result.status).toBe("done");
      if (result.draft) drafts.push(result.draft);
      expect((await executeAction(user, step, logger, config)).status).toBe(
        "duplicate",
      );
    }
  }
  const records = await readRuns(user);
  expect(records).toHaveLength(
    sample.actions.length + Number(!!sample.schedule),
  );
  expect(
    records.every((r) => r.status === "draft" || r.status === "done"),
  ).toBe(true);
  expect(drafts).toHaveLength(
    records.filter((r) => r.status === "draft").length,
  );
  const context = {
    ...runItem,
    now: new Date(now).toISOString(),
    sourceTitle: item.title,
    sourceText: item.sourceText ?? item.text,
    ...(includes && generated),
  };
  for (const action of sample.actions)
    await checkAction(user, action, context, drafts, options);
  expect(actionCompletion).toHaveBeenCalledTimes(sample.prompt ? 2 : 0);
  if (sample.historyLimit)
    expect(io.transcript).toHaveBeenCalledWith(user, item.chatId, {
      scope: "lines",
      historyLimit: sample.historyLimit,
      before: undefined,
    });
}

async function saveExample(
  user: string,
  { domain, sample, includes }: Scenario,
) {
  const current = await getWorkflows(user, domain);
  const draft = prepareRuleSave(copySample(sample, "sandbox"));
  await saveWorkflowConfig(
    user,
    saveRuleBook.parse({
      domain,
      enabled: true,
      revision: current.revision,
      rules: [...(draft.setup ? [draft.setup] : []), workflowValue(draft)],
    }),
  );
  if (sample.prompt) await checkRulePrompts(user, domain, logger);
  const config = await getWorkflows(user, domain);
  const rule = config.rules.at(-1)!;
  expect(rule.enabled).toBe(true);
  expect(rule.promptReview).toBeUndefined();
  expect(rule.promptSteps).toEqual(
    sample.prompt ? [includes ? "write" : "match"] : undefined,
  );
  return config;
}

async function advanceToAlarm(
  user: string,
  { domain, sample }: Scenario,
  config: WorkflowConfig,
  item: RuleEvent,
) {
  const spec = sample.schedule!;
  const rows = [{ item, completed: item.completedAt }];
  const [alarm, ...rest] = await pendingTimers(
    user,
    domain,
    config,
    rows,
    instant,
    false,
  );
  expect(alarm).toBeDefined();
  expect(rest).toEqual([]);
  expect((await readRuns(user)).map((run) => run.action)).toEqual([
    "general.timer",
  ]);
  const anchor =
    spec.anchor === "now" ? instant : Date.parse(item[spec.anchor]!);
  expect(alarm.at).toBe(
    anchor + spec.offset * 60_000 - (spec.estimate ? 45 * 60_000 : 0),
  );
  if (spec.anchor !== "now") {
    const changed = {
      ...item,
      [spec.anchor]: new Date(anchor + 60_000).toISOString(),
    };
    expect(
      await pendingTimers(
        user,
        domain,
        config,
        [{ item: changed }],
        instant,
        false,
      ),
    ).toEqual([]);
    if (domain === "tasks")
      expect(
        await pendingTimers(
          user,
          domain,
          config,
          [{ item, completed: instant }],
          instant,
          false,
        ),
      ).toEqual([]);
  }
  const event = alarmEvent(domain, alarm);
  expect(await planEvents(user, config, [event], alarm.at - 1)).toEqual([]);
  vi.setSystemTime(alarm.at);
  await acknowledgeTimers(user, domain, [alarm]);
  expect(
    await pendingTimers(user, domain, config, rows, alarm.at, false),
  ).toEqual([]);
  return event;
}

function mockCompletion(
  { sample, includes, source }: Scenario,
  positive: RuleEvent,
  generated: { title: string; text: string },
) {
  vi.mocked(actionCompletion).mockImplementation(async (_user, _url, init) => {
    const input = JSON.parse(
      JSON.parse(String(init?.body)).messages[1].content,
    );
    const response = (value: unknown) =>
      Response.json({
        choices: [{ message: { content: JSON.stringify(value) } }],
      });
    if (input.trigger) {
      expect(input.prompt).toBe(sample.prompt);
      return response({
        intent: includes ? "write" : "match",
        exclusive: false,
      });
    }
    if (input.rules) {
      expect(input.rules).toEqual([
        { id: expect.any(String), condition: sample.prompt },
      ]);
      return response({
        results: input.items.map(
          ({
            id,
            title,
            text,
          }: {
            id: string;
            title: string;
            text:
              | string
              | {
                  current: { content: string };
                  previousNewestFirst: { content: string }[];
                };
          }) => {
            if (
              !sample.schedule &&
              (source === "mail.inbox" ||
                source === "mail.received" ||
                source === "mail.sent")
            ) {
              expect(text).toMatchObject({
                previousNewestFirst: [{ content: "Earlier discussion" }],
              });
            } else expect(typeof text).toBe("string");
            const body = typeof text === "string" ? text : text.current.content;
            return {
              id,
              ruleIds:
                title === positive.title && body === positive.text
                  ? [input.rules[0].id]
                  : [],
            };
          },
        ),
      });
    }
    expect(input.prompt).toBe(sample.prompt);
    expect(includes).toBeTruthy();
    return response(generated);
  });
}

async function checkAction(
  user: string,
  action: RuleAction,
  item: RuleEvent,
  drafts: NonNullable<Run["draft"]>[],
  options: TaskRule[],
) {
  const text = expand(action.text, item);
  const title =
    expand(action.title, item)
      .replace(/[\r\n]+/g, " ")
      .slice(0, 250) || item.title.slice(0, 250);
  const now = Date.now();
  const delay = (action.minutes ?? 0) * 60_000;
  switch (action.kind) {
    case "general.input":
    case "general.show":
      expect(text.trim()).toBeTruthy();
      expect(drafts[0]).toMatchObject({
        target: item.chatId ?? item.itemId,
        text,
      });
      break;
    case "tasks.create":
    case "notes.create": {
      const note = action.kind === "notes.create";
      expect(io.append).toHaveBeenCalledExactlyOnceWith(
        user,
        expect.objectContaining({
          title,
          notes: note ? `# ${title}\n\n${text}`.trimEnd() : text,
          ...(!note && { priority: action.priority ?? "important" }),
          ...(delay && {
            deadline: expect.objectContaining({ at: now + delay }),
          }),
        }),
        note ? "notes" : "tasks",
      );
      break;
    }
    case "notes.append":
      expect(io.saveState).toHaveBeenCalledExactlyOnceWith(
        user,
        "state",
        [
          expect.objectContaining({
            id: item.itemId,
            notes: `${io.original.trimEnd()}\n\n${text}`,
          }),
        ],
        "notes",
      );
      break;
    case "mail.label":
    case "mail.star":
    case "mail.draftReply": {
      const fields =
        action.kind === "mail.label"
          ? { type: "LABEL", label: action.label }
          : action.kind === "mail.star"
            ? { type: "STAR" }
            : { type: "DRAFT_EMAIL", content: text };
      expect(io.mail).toHaveBeenCalledWith(
        expect.objectContaining({
          executedRule: expect.objectContaining({
            messageId: item.itemId,
            emailAccountId: "sandbox",
            actionItems: [expect.objectContaining(fields)],
          }),
        }),
      );
      break;
    }
    case "messages.label":
    case "calendars.label": {
      const store = await readLabels(
        user,
        action.kind === "messages.label" ? "messages" : "calendars",
      );
      const address =
        action.kind === "messages.label" ? item.chatId : item.itemId;
      const key = createHash("sha256").update(address!).digest("hex");
      expect(store.assignedLabels).toEqual({ [key]: [action.label] });
      break;
    }
    case "tasks.remind":
    case "tasks.urgent":
      expect(io.signal).toHaveBeenCalledWith(
        user,
        expect.objectContaining({ id: item.itemId }),
        action.kind.split(".")[1],
        "tasks",
        expect.any(Object),
        expect.any(String),
      );
      break;
    case "tasks.instruction":
      expect(options).toEqual([
        expect.objectContaining({
          action: "instruction",
          enabled: true,
          condition: text,
        }),
      ]);
      break;
    case "calendars.event":
      expect(drafts[0]).toMatchObject({
        target: "calendar",
        title,
        text,
        duration: action.duration ?? 30,
        start: new Date(
          (item.start ? Date.parse(item.start) : now) + delay,
        ).toISOString(),
      });
      break;
    case "messages.later":
      expect(drafts[0]).toMatchObject({
        target: item.chatId,
        minutes: action.minutes,
        text,
        scheduleId: expect.any(String),
      });
      break;
    default:
      throw new Error(`Missing assertion for ${action.kind}`);
  }
}
