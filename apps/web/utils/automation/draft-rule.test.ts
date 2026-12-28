import { beforeEach, expect, it, vi } from "vitest";
import { actionCompletion } from "@/utils/ai-routing/dispatch";
import { draftWorkspaceRule } from "./draft-rule";
import { prepareRuleSave } from "./prompt-review";
import type { RuleFunction } from "./operation-service";
import { workflowValue } from "./rule-editor";
import {
  actionNames,
  matchesEvent,
  automationDomains,
  domains,
  triggerDomain,
  triggerKeys,
  workflowSchema,
} from "./workspace";

vi.mock("server-only", () => ({}));
vi.mock("@/utils/ai-routing/dispatch", () => ({ actionCompletion: vi.fn() }));
const complete = vi.mocked(actionCompletion);
beforeEach(() => {
  complete.mockReset();
});

function answer(value: unknown) {
  complete.mockResolvedValueOnce(
    Response.json({
      choices: [{ message: { content: JSON.stringify(value) } }],
    }),
  );
}

it("keeps separate scopes for linked content and source history when creating a rule with AI", async () => {
  const context = [
    {
      tab: "mail",
      limit: 3,
      filters: [{ field: "title", operator: "contains", value: "invoice" }],
    },
    {
      tab: "notes",
      limit: 2,
      filters: [{ field: "title", operator: "equals", value: "{sender}" }],
    },
  ];
  answer({
    name: "Account check",
    trigger: "messages.command",
    command: "/check",
    prompt: "Summarize the documents.",
    scope: "thread",
    historyLimit: 12,
    context,
    actions: [{ kind: "general.input", text: "{text}" }],
  });
  const draft = await draftWorkspaceRule(
    "sample",
    "/check reads 12 lines and the most recent 3 invoice emails and 2 notes for that sender.",
  );
  expect(
    workflowSchema.parse(workflowValue(prepareRuleSave(draft))),
  ).toMatchObject({ context, scope: "thread", historyLimit: 12 });
});

it("saves a requested interval on the trigger without an extra timer step", async () => {
  answer({
    name: "Quotes",
    trigger: "messages.received",
    cooldownMs: 300_000,
    actions: [{ kind: "messages.label", label: "Quotes" }],
    filters: [{ field: "text", operator: "contains", value: "quote" }],
  });
  const draft = await draftWorkspaceRule(
    "sample",
    "Label messages containing quote, with a five minute cooldown.",
  );
  expect(workflowSchema.parse(draft)).toMatchObject({
    trigger: "messages.received",
    cooldownMs: 300_000,
    actions: [{ kind: "messages.label", label: "Quotes" }],
  });
  expect(draft.setup).toBeUndefined();
  expect(draft.prompt).toBeUndefined();
});
it("keeps independent group choices and links on individual AI-proposed actions", async () => {
  answer({
    name: "Bookings",
    trigger: "messages.received",
    filters: [{ field: "text", operator: "contains", value: "booked" }],
    actions: [
      {
        kind: "messages.label",
        label: "Arriving",
        exclusiveGroup: "Travel status",
      },
      { kind: "messages.label", label: "Hotel", exclusiveGroup: null },
      { kind: "general.show", text: "Itinerary", requirePrevious: true },
    ],
  });
  const draft = await draftWorkspaceRule(
    "sample",
    'For "booked" messages, use Arriving in group Travel status, add non-exclusive Hotel and display Itinerary if the second step ran.',
  );
  expect(draft.exclusiveGroup).toBeUndefined();
  expect(workflowSchema.parse(draft).actions).toMatchObject([
    { exclusiveGroup: "Travel status" },
    { exclusiveGroup: null },
    { requirePrevious: true },
  ]);
});
it("keeps an unchecked label group distinct from a sole-label request", async () => {
  for (const entry of [{ labelGroup: "Clients" }, { exclusiveGroup: "All" }]) {
    answer({
      name: "Decision",
      trigger: "messages.received",
      actions: [{ kind: "messages.label", label: "Chair", ...entry }],
    });
    const draft = await draftWorkspaceRule(
      "sample",
      "Apply the selected label for the supplied group.",
    );
    expect(workflowSchema.parse(draft).actions[0]).toMatchObject({
      kind: "messages.label",
      label: "Chair",
      exclusiveGroup: entry.exclusiveGroup ?? null,
      ...entry,
    });
  }
});

it("carries a named group through a draft without letting a model choose hidden matching flags", async () => {
  answer({
    name: "Rush",
    trigger: "messages.received",
    exclusiveGroup: "Dispatch priority",
    matchPolicy: "first",
    filters: [{ field: "text", operator: "contains", value: "ship now" }],
    actions: [{ kind: "messages.label", label: "Rush" }],
  });
  const draft = await draftWorkspaceRule(
    "sample",
    'Label messages containing "ship now" as Rush in the exclusive group "Dispatch priority".',
  );
  expect(draft.exclusiveGroup).toBeUndefined();
  expect(draft.actions[0].exclusiveGroup).toBe("Dispatch priority");
  expect(draft.matchPolicy).toBeUndefined();
  expect(workflowSchema.parse(draft).actions[0].label).toBe("Rush");
});

it.each(
  automationDomains,
)("lets the model choose %s from the full trigger catalog in one call", async (domain) => {
  const trigger = triggerKeys.find((key) => triggerDomain(key) === domain)!;
  answer({
    name: "Save to Notes",
    trigger,
    actions: [{ kind: "notes.create" }],
  });
  const prompt = "Keep this in my notes";
  const draft = await draftWorkspaceRule("u1", prompt);
  expect(workflowSchema.parse(draft)).toMatchObject({
    trigger,
    name: "Save to Notes",
    filters: [],
    actions: [{ kind: "notes.create", title: "{title}", text: "{text}" }],
  });
  expect(complete).toHaveBeenCalledTimes(1);
  const [user, , init] = complete.mock.calls[0];
  expect(user).toBe("u1");
  expect(new Headers(init.headers).get("x-inbox-zero-feature")).toBe(
    "Prompt to rules",
  );
  const { messages } = JSON.parse(String(init.body));
  expect(JSON.parse(messages[1].content)).toEqual({ request: prompt });
  expect(messages[0].content).toContain(JSON.stringify(actionNames));
  for (const key of triggerKeys) expect(messages[0].content).toContain(key);
});

it.each([
  "messages",
  "calendars",
] as const)("opens semantic %s labels in the classification editor", async (domain) => {
  const trigger =
    domain === "messages" ? "messages.received" : "calendars.synced";
  answer({
    name: "Sales",
    trigger,
    prompt: "Quote requests",
    matchPolicy: "all",
    actions: [
      { kind: `${domain}.label`, label: "Sales" },
      { kind: "tasks.create" },
    ],
  });
  const draft = await draftWorkspaceRule(
    "u",
    "Label quote requests Sales and make a task.",
  );
  expect(workflowValue(draft)).toMatchObject({
    trigger,
    matchPolicy: "all",
    prompt: "Quote requests",
    actions: [
      { kind: `${domain}.label`, label: "Sales" },
      { kind: "tasks.create" },
    ],
  });
});

it("drafts two editable steps for timed actions and preserves subsequent filters", async () => {
  answer({
    name: "Reminder",
    trigger: "tasks.scheduled",
    schedule: { anchor: "start", offset: -20 },
    actions: [{ kind: "tasks.remind" }],
  });
  const policy = await draftWorkspaceRule(
    "u",
    "Remind me twenty minutes before deadlines",
  );
  expect(policy.setup?.actions[0].timer).toMatchObject({
    offset: -20,
    id: policy.timerId,
  });
  expect(policy.actions).toEqual([{ kind: "tasks.remind" }]);
  answer({
    name: "Brief",
    trigger: "tasks.scheduled",
    schedule: { anchor: "start", offset: -60 },
    filters: [{ field: "title", operator: "contains", value: "report" }],
    actions: [{ kind: "notes.create" }],
  });
  const draft = await draftWorkspaceRule(
    "u",
    "Prepare a note an hour before a report is due",
  );
  expect(draft.setup?.actions[0].timer).toMatchObject({
    offset: -60,
    id: draft.timerId,
  });
  expect(workflowSchema.parse(workflowValue(draft))).toMatchObject({
    trigger: "tasks.timer",
    filters: [{ value: "report" }],
  });
});

it("keeps typed triggers and normalizes hotkeys for the conflict checker", async () => {
  answer({
    name: "Save",
    trigger: "messages.command",
    command: "/log",
    arguments: true,
    actions: [{ kind: "notes.create" }],
  });
  expect(await draftWorkspaceRule("u", "Save /log to notes")).toMatchObject({
    command: "/log",
    arguments: true,
  });
  answer({
    name: "Save",
    trigger: "notes.hotkey",
    command: "alt+ctrl+y",
    actions: [{ kind: "tasks.create" }],
  });
  expect(
    await draftWorkspaceRule("u", "Create a task with Ctrl+Alt+Y"),
  ).toMatchObject({ command: "Ctrl+Alt+Y" });
});

it("creates a fresh draft without accepting approvals, targets or invented addresses", async () => {
  answer({
    name: "Notify",
    id: "existing",
    nativeIndex: 3,
    enabled: false,
    trigger: "notes.changed",
    actions: [
      {
        kind: "mail.send",
        target: "mailbox-id",
        messageId: "id",
        approved: true,
        recipient: "test@example.com",
        bcc: "unrequested@example.com",
      },
      {
        kind: "agents.send",
        approved: true,
        target: "thread-id",
        text: "Prepare a summary",
      },
    ],
  });
  const draft = await draftWorkspaceRule(
    "u",
    "Send to test@example.com and ask an agent to summarize",
  );
  expect(draft.id).not.toBe("existing");
  expect(draft.nativeIndex).toBeUndefined();
  expect(draft.actions).toEqual([
    {
      kind: "mail.send",
      title: "{title}",
      text: "{text}",
      recipient: "test@example.com",
      approved: false,
    },
    {
      kind: "agents.send",
      approved: false,
      text: "Prepare a summary",
      context: [],
    },
  ]);
  expect(workflowSchema.safeParse(draft).success).toBe(false);
});

it.each([
  {
    trigger: "agents.run",
    command: "Alt+Shift+J",
    actions: [{ kind: "notes.create" }],
  },
  {
    trigger: "notes.changed",
    command: "/log",
    actions: [{ kind: "notes.create" }],
  },
  { trigger: "unknown.created", actions: [{ kind: "tasks.create" }] },
  {
    trigger: "notes.created",
    orTriggers: ["agents.waiting"],
    actions: [{ kind: "tasks.create" }],
  },
  { trigger: "agents.waiting", actions: [{ kind: "invented" }] },
  { trigger: "agents.completed", actions: [{ kind: "agents.send" }] },
  {
    trigger: "agents.run",
    filters: [{ field: "title", operator: "contains", value: "x" }],
    actions: [{ kind: "tasks.create" }],
  },
  { unsupported: true },
])("rejects invalid, mixed-source or looping proposals", async (result) => {
  answer({ name: "Bad proposal", ...result });
  await expect(draftWorkspaceRule("u", "test")).rejects.toThrow();
});

it("drafts a lookup followed by an editable result, sanitizing model-generated parameters", async () => {
  const lookup: RuleFunction = {
    name: "contacts.search",
    domain: "contacts",
    description: "Search contacts",
    writes: false,
    fields: ["query", "email"].map((key) => ({
      key,
      type: "string",
      required: false,
      default: undefined,
      description: undefined,
      options: undefined,
      format: undefined,
    })),
  };
  const proposal = {
    name: "Find a contact",
    trigger: "messages.command",
    command: "/whois",
    arguments: true,
    actions: [
      {
        kind: "general.operation",
        approved: true,
        operation: {
          name: "contacts.search",
          input: {
            query: "{argument}",
            email: "nobody@example.com",
            secret: "{text}",
            approved: true,
          },
        },
      },
      { kind: "general.input", text: "{result.items.0.name}" },
    ],
  };
  answer(proposal);
  const draft = await draftWorkspaceRule("u", "Find a contact by name", [
    lookup,
  ]);
  expect(draft.actions[0]).toMatchObject({
    approved: false,
    operation: { name: "contacts.search" },
  });
  expect(JSON.parse(draft.actions[0].operation!.input)).toEqual({
    query: "{argument}",
  });
  expect(draft.actions[1]).toMatchObject({
    kind: "general.input",
    text: "{result.items.0.name}",
  });
  expect(workflowSchema.safeParse(draft).success).toBe(false);
  draft.actions[0].approved = true;
  expect(workflowSchema.parse(draft).actions).toHaveLength(2);
  answer(proposal);
  await expect(draftWorkspaceRule("u", "Lookup", [])).rejects.toThrow(
    /unavailable/,
  );
});

it("distinguishes a provider cutoff from a bad rule description without retrying or accepting partial actions", async () => {
  complete.mockResolvedValueOnce(
    Response.json({
      choices: [
        {
          finish_reason: "length",
          message: {
            content: JSON.stringify({
              name: "Partial",
              trigger: "notes.created",
              actions: [{ kind: "tasks.create" }],
            }),
          },
        },
      ],
    }),
  );
  await expect(draftWorkspaceRule("u", "Make a task")).rejects.toThrow(
    /length limit/,
  );
  expect(complete).toHaveBeenCalledTimes(1);
});
it("handles invalid responses and connection failures without retrying on its own", async () => {
  complete
    .mockResolvedValueOnce(new Response("not JSON"))
    .mockRejectedValueOnce(new Error("Network error"));
  await expect(draftWorkspaceRule("u", "Add followups")).rejects.toThrow(
    /automation/i,
  );
  await expect(draftWorkspaceRule("u", "Add followups")).rejects.toThrow(
    /AI settings/,
  );
  expect(complete).toHaveBeenCalledTimes(2);
});

it("keeps a sent email proposal scoped to one inbox or all inboxes", async () => {
  for (const scoped of [false, true]) {
    answer({
      name: "Log quotes",
      trigger: scoped ? "mail.inbox" : "mail.sent",
      filters: [
        ...(scoped
          ? [{ field: "direction", operator: "equals", value: "Outgoing" }]
          : []),
        { field: "title", operator: "contains", value: "quote" },
      ],
      actions: [{ kind: "tasks.create", title: "Follow up" }],
    });
    const draft = await draftWorkspaceRule(
      "user",
      scoped
        ? "Follow up after I send a quote in this inbox"
        : "Follow up after I send a quote from any inbox",
    );
    const rule = workflowSchema.parse({
      ...draft,
      ...(scoped && { mailboxId: "work" }),
    });
    const message = {
      id: "m",
      mailboxId: "work",
      title: "Price quote",
      text: "",
      direction: "Outgoing",
    };
    expect(
      matchesEvent(rule, scoped ? "mail.inbox" : "mail.sent", message),
    ).toBe(true);
    expect(
      matchesEvent(rule, scoped ? "mail.inbox" : "mail.received", {
        ...message,
        direction: "Incoming",
      }),
    ).toBe(false);
    expect(
      matchesEvent(rule, rule.trigger, { ...message, mailboxId: "other" }),
    ).toBe(!scoped);
  }
});
it("keeps each alternative in a mailbox proposal incoming by default without adding a model condition", async () => {
  answer({
    name: "Purchases",
    trigger: "mail.inbox",
    filters: [
      { field: "title", operator: "contains", value: "receipt" },
      { field: "title", operator: "contains", value: "invoice", join: "or" },
      {
        field: "text",
        operator: "contains",
        value: "canceled",
        join: "andNot",
      },
    ],
    actions: [{ kind: "mail.label", label: "Purchases" }],
  });
  const draft = await draftWorkspaceRule(
    "user",
    "Label incoming receipts, or invoices that were not canceled",
  );
  const saved = workflowSchema.parse({ ...draft, mailboxId: "work" });
  expect(saved.prompt).toBeUndefined();
  for (const title of ["receipt", "invoice"]) {
    const item = {
      id: "mail",
      title,
      text: "",
      direction: "Incoming",
      mailboxId: "work",
    };
    expect(matchesEvent(saved, saved.trigger, item)).toBe(true);
    expect(
      matchesEvent(saved, saved.trigger, { ...item, direction: "Outgoing" }),
    ).toBe(false);
    expect(
      matchesEvent(saved, saved.trigger, { ...item, text: "Canceled" }),
    ).toBe(title === "receipt");
  }
});
it("shares filters across alternative events without accepting mixed sources", async () => {
  const proposal = {
    name: "Log",
    trigger: "notes.created",
    orTriggers: ["notes.changed"],
    filters: [
      { field: "title", operator: "starts", value: "draft" },
      { field: "title", operator: "excludes", value: "old" },
    ],
    actions: [{ kind: "tasks.create" }],
  };
  answer(proposal);
  const rule = workflowSchema.parse(
    await draftWorkspaceRule(
      "user",
      "When I write or edit a note starting with draft, except old ones, make a task",
    ),
  );
  for (const event of ["notes.created", "notes.changed"] as const) {
    for (const [title, expected] of [
      ["draft", true],
      ["draft old", false],
      ["other", false],
    ] as const) {
      expect(matchesEvent(rule, event, { id: "1", title, text: "" })).toBe(
        expected,
      );
    }
  }
  answer({ ...proposal, orTriggers: ["mail.received"] });
  await expect(draftWorkspaceRule("user", "test")).rejects.toThrow();
});

it("preserves common conditions for event-only objects and rejects malformed alternatives", async () => {
  const proposal = {
    name: "Calendar snapshot",
    trigger: "calendars.created",
    filters: [{ field: "title", operator: "starts", value: "Launch" }],
    actions: [{ kind: "notes.create" }],
  };
  answer({ ...proposal, orTriggers: [{ trigger: "calendars.changed" }] });
  const rule = workflowSchema.parse(
    await draftWorkspaceRule("user", "Copy launch events on creation or edits"),
  );
  expect(rule.orTriggers).toEqual([
    { trigger: "calendars.changed", filters: proposal.filters },
  ]);
  for (const event of ["calendars.created", "calendars.changed"] as const) {
    expect(
      matchesEvent(rule, event, { id: "1", title: "Other", text: "" }),
    ).toBe(false);
  }
  answer({
    ...proposal,
    orTriggers: [{ trigger: "calendars.changed", conditions: [] }],
  });
  await expect(
    draftWorkspaceRule("user", "Copy launch events"),
  ).rejects.toThrow();
});

it("uses the trigger to bind a cross-tab function, even with a conflicting model-supplied domain", async () => {
  const fn: RuleFunction = {
    name: "workspace.copy",
    domain: "tasks",
    description: "Copy a note or task",
    writes: true,
    fields: ["source", "id"].map((key) => ({
      key,
      type: "string",
      required: true,
      default: undefined,
      description: undefined,
      options: undefined,
      format: undefined,
    })),
  };
  answer({
    name: "Copy note",
    domain: "tasks",
    trigger: "notes.created",
    actions: [
      {
        kind: "general.operation",
        operation: { name: fn.name },
        approved: true,
      },
    ],
  });
  const draft = await draftWorkspaceRule(
    "owner",
    "Copy each new note to tasks",
    [fn],
  );
  expect(triggerDomain(draft.trigger)).toBe("notes");
  expect(JSON.parse(draft.actions[0].operation!.input)).toMatchObject({
    source: "notes",
    id: "{itemId}",
  });
  expect(draft.actions[0].approved).toBe(false);
});

it("keeps generated conditions inside their event boxes and defaults every mailbox box to incoming", async () => {
  const invoice = { field: "title", operator: "contains", value: "invoice" };
  const receipt = { ...invoice, value: "receipt" };
  for (const domain of ["notes", "mail"] as const) {
    const trigger = domain === "notes" ? "notes.created" : "mail.inbox";
    const other = domain === "notes" ? "notes.changed" : "mail.inbox";
    answer({
      name: "Track",
      trigger,
      filters: [invoice],
      orTriggers: [{ trigger: other, filters: [receipt] }],
      actions: [{ kind: "tasks.create" }],
    });
    const draft = await draftWorkspaceRule(
      "user",
      "Track invoices or receipts",
    );
    const saved = workflowSchema.parse({
      ...draft,
      ...(domain === "mail" && { mailboxId: "work" }),
    });
    const item = {
      id: "id",
      title: "receipt",
      text: "",
      direction: "Incoming",
      mailboxId: "work",
    };
    expect(saved.prompt).toBeUndefined();
    expect(matchesEvent(saved, other, item)).toBe(true);
    expect(matchesEvent(saved, trigger, item)).toBe(domain === "mail");
    if (domain === "mail")
      expect(
        matchesEvent(saved, other, { ...item, direction: "Outgoing" }),
      ).toBe(false);
  }
});

it("keeps only real fields in generated text while allowing user supplied literals", async () => {
  const proposal = {
    name: "Follow up",
    trigger: "contacts.created",
    actions: [
      {
        kind: "mail.draft",
        recipient: "{email}",
        title: "Checking in",
        text: "Hello {fullName}",
      },
    ],
  };
  answer(proposal);
  await expect(
    draftWorkspaceRule("owner", "Draft a personal greeting"),
  ).rejects.toThrow(/fullName/);
  answer(proposal);
  const supplied = await draftWorkspaceRule(
    "owner",
    'Use the literal template "Hello {fullName}" in a draft',
  );
  expect(supplied.actions[0].text).toBe("Hello {fullName}");
});

it("refuses to silently drop a delayed reminder's timing", async () => {
  answer({
    name: "Deadline warning",
    trigger: "tasks.scheduled",
    actions: [{ kind: "tasks.remind", minutes: 35 }],
  });
  await expect(
    draftWorkspaceRule("owner", "Warn me before the deadline"),
  ).rejects.toThrow(/timing|timer|delay/i);
});

it("does not accept conditions or instructions hidden inside unrecognized action fields", async () => {
  answer({
    name: "Summarize",
    trigger: "notes.created",
    actions: [{ kind: "tasks.create", prompt: "Summarize this note" }],
  });
  await expect(
    draftWorkspaceRule("owner", "Summarize the note into a task"),
  ).rejects.toThrow();
});

it.each(
  domains,
)("preserves explicit context choices on generated %s prompts and steps", async (domain) => {
  answer({
    name: "Annotate",
    trigger: `${domain}.command`,
    command: "review",
    arguments: true,
    scope: "tab",
    historyLimit: 6,
    context: ["contacts"],
    skipUnchanged: true,
    prompt: "Review this",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
        transform: { prompt: "Shorten it", scope: "item", context: ["tasks"] },
      },
    ],
  });
  const draft = await draftWorkspaceRule("user", "Review with context");
  expect(draft).toMatchObject({
    scope: "tab",
    historyLimit: 6,
    context: ["contacts"],
    skipUnchanged: true,
    arguments: true,
    actions: [
      {
        kind: "general.input",
        transform: { scope: "item", context: ["tasks"] },
      },
    ],
  });
});

it("keeps an explicit whole thread distinct from an omitted model choice", async () => {
  const output = {
    name: "Extract",
    trigger: "messages.command",
    command: "excerpt",
    prompt: "Extract",
    actions: [{ kind: "general.input", text: "{text}" }],
  };
  answer({ ...output, scope: "messages", historyLimit: "all" });
  const all = await draftWorkspaceRule("user", "All");
  expect(all.scope).toBe("thread");
  expect(all.historyLimit).toBeUndefined();
  answer(output);
  const normal = await draftWorkspaceRule("user", "Current");
  expect(normal.scope).toBeUndefined();
  answer({ ...output, scope: "item", historyLimit: 1 });
  const single = await draftWorkspaceRule("user", "Only this message");
  expect(single.scope).toBe("item");
  expect(single.historyLimit).toBeUndefined();
  answer({ ...output, scope: "tab", historyLimit: "all" });
  await expect(draftWorkspaceRule("user", "Invalid")).rejects.toThrow(/thread/);
});

it("reads full history for action prompts using the same settings as the main prompt", async () => {
  answer({
    name: "Compare",
    trigger: "messages.command",
    command: "/compare",
    actions: [
      {
        kind: "general.input",
        transform: {
          prompt: "Reconcile the comments",
          scope: "lines",
          historyLimit: "all",
        },
      },
    ],
  });
  const draft = await draftWorkspaceRule("user", "Compare");
  expect(draft.actions[0].transform).toEqual({
    prompt: "Reconcile the comments",
    scope: "thread",
  });
});

it("creates an All selection trigger and requires the user to choose and approve a message destination", async () => {
  answer({
    name: "Share selection",
    trigger: "all.highlight",
    actions: [{ kind: "messages.send", text: "Please check {text}" }],
  });
  const draft = await draftWorkspaceRule(
    "sample",
    "Add a button to send my highlighted text to someone.",
  );
  expect(draft.trigger).toBe("all.highlight");
  expect(draft.actions[0]).toMatchObject({
    kind: "messages.send",
    text: "Please check {text}",
    approved: false,
  });
  expect(draft.actions[0].target).toBeUndefined();
  expect(
    workflowSchema.safeParse(workflowValue(prepareRuleSave(draft))).success,
  ).toBe(false);
  draft.actions[0].target = "chat-id";
  draft.actions[0].approved = true;
  expect(
    workflowSchema.parse(workflowValue(prepareRuleSave(draft))).trigger,
  ).toBe("all.highlight");
});
