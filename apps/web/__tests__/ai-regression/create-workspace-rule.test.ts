import { describe, expect, test, vi } from "vitest";
import {
  localModelEnabled,
  localRuleCompletion,
} from "@/__tests__/fixtures/rule-library/local-model";
import { saveRuleBook } from "@/utils/actions/workspace-rules.validation";
import { matchTextRule } from "@/utils/automation/activation";
import { draftWorkspaceRule } from "@/utils/automation/draft-rule";
import { planEvents } from "@/utils/automation/events";
import { ruleRequests } from "@/utils/automation/examples";
import { inferPrompt } from "@/utils/automation/infer-prompt";
import { functionCatalog } from "@/utils/automation/operation-service";
import { preparePrompt } from "@/utils/automation/prepare";
import { promptScope } from "@/utils/automation/prompt-scope";
import { prepareRuleSave } from "@/utils/automation/prompt-review";
import { workflowValue } from "@/utils/automation/rule-editor";
import { timerGraphProblem } from "@/utils/automation/timers";
import {
  domains,
  expand,
  matchesEvent,
  type Domain,
  type RuleEvent,
  type Trigger,
} from "@/utils/automation/workspace";
import { createScopedLogger } from "@/utils/logger";

vi.mock("server-only", () => ({}));
vi.mock("@/utils/prisma", () => ({ default: {} }));
vi.mock("@/utils/ai-routing/dispatch", () => ({
  actionCompletion: (...args: Parameters<typeof localRuleCompletion>) =>
    localRuleCompletion(...args),
}));

const logger = createScopedLogger("rule-creation");
const account = "sandbox";
const now = Date.parse("2030-04-15T09:00:00Z");
const received = { mailboxId: account, direction: "Incoming" };
const contact = { email: "robin@example.org", sender: "Robin Adams" };

describe.runIf(localModelEnabled)("Create with AI", () => {
  test.each([
    ["all", ruleRequests.all, "all.highlight", "notes.create"],
    [
      "messages",
      "When I highlight text in Messages, add a button to turn that selection into a task.",
      "messages.highlight",
      "tasks.create",
    ],
    [
      "all",
      "Let me press Ctrl+Alt+Y anywhere to save selected text in a new note.",
      "all.hotkey",
      "notes.create",
    ],
    [
      "notes",
      "When I add a new note, create a task with the same title.",
      "notes.created",
      "tasks.create",
    ],
    [
      "tasks",
      "When a task is completed, save its contents in a new note.",
      "tasks.completed",
      "notes.create",
    ],
  ] as const)(
    "selects %s from the trigger for %s",
    async (domain, request, trigger, action) => {
      const rule = await review(domain, request);
      expect(rule.trigger).toBe(trigger);
      expect(rule.actions.map((step) => step.kind)).toEqual([action]);
    },
    100_000,
  );
  test("makes a five-minute cooldown part of New message without scheduling a second action", async () => {
    const rule = await review(
      "messages",
      'When a new message contains "pickup", label the conversation Pickup. Use a 5 minute cooldown per conversation.',
    );
    expect(rule.trigger).toBe("messages.received");
    expect(rule.cooldownMs).toBe(300_000);
    expect(rule.setup).toBeUndefined();
    expect(rule.actions).toMatchObject([
      { kind: "messages.label", label: "Pickup" },
    ]);
  }, 100_000);
  test.each(
    domains,
  )("infers %s from the request and prepares an editable rule that can run", async (domain) => {
    const rule = await review(domain, ruleRequests[domain]);
    const event = (
      id: string,
      title: string,
      text: string,
      extra: Partial<RuleEvent> = {},
    ) => ({ id, title, text, time: now, ...extra });
    switch (domain) {
      case "mail": {
        const good = event(
          "invoice",
          "April services",
          "Invoice A-773 is attached. Total due EUR 390. Please pay by Friday.",
          received,
        );
        await only(rule, "mail.inbox", good, [
          event("other", "Team lunch", "Lunch is in the kitchen.", received),
          { ...good, id: "different", mailboxId: "elsewhere" },
          { ...good, id: "sent", direction: "Outgoing" },
        ]);
        expect(rule.actions).toMatchObject([{ kind: "tasks.create" }]);
        break;
      }
      case "messages": {
        const message = { chatId: "chat", network: "SMS" };
        await only(
          rule,
          "messages.received",
          event(
            "price",
            "Robin",
            "How much would you charge to make 80 printed boxes? Please send pricing.",
            message,
          ),
          [
            event(
              "novel",
              "Kai",
              "I love this quote from the book, it made me laugh.",
              message,
            ),
          ],
        );
        expect(rule.actions).toMatchObject([
          { kind: "messages.label", label: "Sales" },
        ]);
        break;
      }
      case "calendars": {
        expect(rule.setup?.trigger).toBe("calendars.scheduled");
        expect(rule.setup?.actions).toMatchObject([
          {
            kind: "general.timer",
            timer: { anchor: "start", offset: -30, id: rule.timerId },
          },
        ]);
        const timing = {
          timerId: rule.timerId,
          start: "2030-04-15T09:30:00Z",
          timing: "Timed" as const,
        };
        await only(
          rule,
          "calendars.timer",
          event(
            "customer",
            "Client meeting",
            "Our client wants a project update.",
            timing,
          ),
          [
            event(
              "sport",
              "Basketball practice",
              "At the community court.",
              timing,
            ),
          ],
        );
        expect(rule.actions).toMatchObject([{ kind: "notes.create" }]);
        break;
      }
      case "tasks": {
        const done = event(
          "done",
          "Verify station T-43",
          "Order reference G-417",
        );
        await only(rule, "tasks.completed", done, []);
        expect(rule.actions).toMatchObject([{ kind: "notes.create" }]);
        expect(expand(rule.actions[0].title, done)).toContain(done.title);
        expect(expand(rule.actions[0].text, done)).toContain(done.text);
        break;
      }
      case "notes": {
        const line = event("line", "Weekly plan", "Test the BX-27 bracket");
        await only(rule, "notes.checklist", line, []);
        expect(rule.actions).toMatchObject([{ kind: "tasks.create" }]);
        expect(expand(rule.actions[0].title, line)).toContain("BX-27");
        break;
      }
      case "agents":
        await only(
          rule,
          "agents.waiting",
          event("wait", "Build", "Choose a material"),
          [],
        );
        expect(rule.actions).toMatchObject([
          { kind: "tasks.create", priority: "urgent" },
        ]);
        break;
      case "contacts": {
        const person = event(
          "new",
          "Robin Adams",
          "robin@example.org",
          contact,
        );
        await only(rule, "contacts.created", person, []);
        expect(rule.actions).toMatchObject([{ kind: "mail.draft" }]);
        const prepared = await preparePrompt(rule, person)?.(account, logger);
        expect(expand(rule.actions[0].recipient, prepared ?? person)).toBe(
          contact.email,
        );
        const body = expand(rule.actions[0].text, prepared ?? person);
        expect(body.length).toBeGreaterThan(12);
        expect(body).not.toMatch(/\{[\w.]+\}/);
        break;
      }
    }
  }, 150_000);

  test("keeps a named exclusive group distinct from the label", async () => {
    const draft = await review(
      "messages",
      'On a new message containing "ship now", label the conversation "Rush". Put this rule in the exclusive group "Dispatch priority".',
    );
    expect(draft.exclusiveGroup).toBeUndefined();
    expect(draft.actions).toContainEqual(
      expect.objectContaining({
        kind: "messages.label",
        label: "Rush",
        exclusiveGroup: "Dispatch priority",
      }),
    );
  });

  test("uses the All scope when only one label may remain", async () => {
    const rule = await review(
      "messages",
      'On a new message containing "test run", apply the label "Sandbox". It should be exclusive within the group "All" so that no other label remains, even from other groups.',
    );
    expect(promptScope("messages", rule)).toEqual({ scope: "item" });
    expect(rule.actions).toMatchObject([
      { kind: "messages.label", label: "Sandbox", exclusiveGroup: "All" },
    ]);
  });
  test("keeps a named group with exclusivity unchecked", async () => {
    const rule = await review(
      "messages",
      'On a new message containing "blueprints", label the conversation "Design" in the non-exclusive label group "Topics". Keep other labels in the same group.',
    );
    expect(rule.actions).toMatchObject([
      {
        kind: "messages.label",
        label: "Design",
        labelGroup: "Topics",
        exclusiveGroup: null,
      },
    ]);
  });

  test("chooses separate groups for two labels in a single new message rule", async () => {
    const rule = await review(
      "messages",
      'On each new message containing "arriving", apply two labels to this conversation. Label it "Booked" in the exclusive group "Stage", and "High" in the exclusive group "Priority".',
    );
    expect(rule.exclusiveGroup).toBeUndefined();
    expect(rule.actions).toMatchObject([
      { kind: "messages.label", label: "Booked", exclusiveGroup: "Stage" },
      { kind: "messages.label", label: "High", exclusiveGroup: "Priority" },
    ]);
  });

  test("keeps exclusions on both branches of a cross-tab rule", async () => {
    const rule = await review(
      "notes",
      'Create a task on a new or edited note when its title starts with "Plan" but does not contain "Archive".',
    );
    expect(rule.actions).toMatchObject([{ kind: "tasks.create" }]);
    for (const event of ["notes.created", "notes.changed"] as const) {
      for (const [title, expected] of [
        ["Plan 15", true],
        ["Plan Archive", false],
        ["Other", false],
      ] as const) {
        expect(matchesEvent(rule, event, { id: "x", title, text: "" })).toBe(
          expected,
        );
      }
    }
  }, 100_000);

  test.each([
    "Save the task's name and notes to a new note when I mark it done.",
    "Whenever I complete a task, copy its title and body to a note.",
    "Keep a note of completed tasks, including the title and all the details.",
    "Copy each finished task to Notes, preserving the title and description.",
    "Create a note titled after the task and containing its details on task completion.",
  ])("preserves a task's title and body without an extra prompt for %s", async (prompt) => {
    const rule = await review("tasks", prompt);
    const task = {
      id: "manual",
      title: "Assemble T8",
      text: "Part 99B needed",
      time: now,
    };
    expect(rule.prompt).toBeFalsy();
    await only(rule, "tasks.completed", task, []);
    expect(rule.actions).toMatchObject([{ kind: "notes.create" }]);
    const [note] = rule.actions;
    expect(expand(note.title, task)).toContain(task.title);
    expect(expand(note.text, task)).toContain(task.text);
  }, 100_000);

  test("keeps all-inbox scope for both directions and excludes closed cases", async () => {
    const rule = await review(
      "mail",
      'For all inboxes, star a received or sent email if its subject contains "[Case]" but does not contain "[Closed]".',
    );
    expect(rule.actions).toMatchObject([{ kind: "mail.star" }]);
    for (const event of ["mail.received", "mail.sent"] as const) {
      for (const mailboxId of [account, "other"]) {
        const item = {
          id: "m",
          mailboxId,
          title: "[Case] 57",
          text: "[Closed]",
        };
        expect(matchesEvent(rule, event, item)).toBe(true);
        expect(
          matchesEvent(rule, event, { ...item, title: "[Case] 57 [Closed]" }),
        ).toBe(false);
        expect(matchesEvent(rule, event, { ...item, title: "Unrelated" })).toBe(
          false,
        );
      }
    }
  }, 100_000);

  test("applies scope and exclusions to each subject alternative", async () => {
    const rule = await review(
      "mail",
      'For this inbox only, label new emails "Design" if the subject contains "Prototype" or "Sketch". Ignore any whose subject contains "Archived".',
    );
    expect(rule.actions).toMatchObject([
      { kind: "mail.label", label: "Design" },
    ]);
    for (const title of ["Sketch", "Prototype"]) {
      const good = { id: "new", title, text: "", time: now, ...received };
      await only(rule, "mail.inbox", good, [
        { ...good, id: "old", title: `${title} Archived` },
        { ...good, id: "different", mailboxId: "elsewhere" },
        { ...good, id: "sent", direction: "Outgoing" },
      ]);
    }
  }, 100_000);

  test.each([
    [
      "all",
      "/polish",
      "When I type /polish followed by text, make the text more polite and return it to the input without sending it.",
    ],
    [
      "notes",
      "/brief",
      "In Notes, when I type /brief followed by text, summarize it in one sentence and put the result back in the editor.",
    ],
  ] as const)(
    "returns the result of a %s command without sending it",
    async (domain, command, prompt) => {
      const rule = await review(domain, prompt);
      expect(rule.trigger).toBe(`${domain}.command`);
      const match = matchTextRule(`${command} Original words`, [rule]);
      expect(match?.argument).toBe("Original words");
      expect(rule.actions).toMatchObject([{ kind: "general.input" }]);
      expect(rule.promptSteps).toEqual(["write"]);
      expect(
        expand(rule.actions[0].text, {
          id: "rewrite",
          title: "",
          text: "Revised words",
          argument: match?.argument,
        }),
      ).toBe("Revised words");
    },
    100_000,
  );

  test("preserves a per-message exclusion and its source text", async () => {
    const rule = await review(
      "messages",
      'Whenever a new message contains "#todo" but not "#ignore", create a task with the message text.',
    );
    const line = {
      id: "new",
      title: "Jordan",
      text: "#todo pick up CX-47",
      time: now,
    };
    await only(rule, "messages.received", line, [
      { ...line, id: "skip", text: `${line.text} #ignore` },
      { ...line, id: "missing", text: "hi" },
    ]);
    expect(rule.actions).toMatchObject([{ kind: "tasks.create" }]);
    expect(expand(rule.actions[0].text, line)).toContain("CX-47");
  }, 100_000);

  test("tests the event title on both calendar creation and edits", async () => {
    const rule = await review(
      "calendars",
      'On a new calendar event or when an upcoming event changes, if its title starts with "Demo", save the event title and details in a note.',
    );
    for (const trigger of ["calendars.created", "calendars.changed"] as const) {
      const event = {
        id: "demo",
        title: "Demo day",
        text: "At C25",
        time: now,
      };
      await only(rule, trigger, event, [
        { ...event, id: "different", title: "Not Demo" },
      ]);
      expect(rule.actions).toMatchObject([{ kind: "notes.create" }]);
      const [note] = rule.actions;
      const written = `${expand(note.title, event)} ${expand(note.text, event)}`;
      expect(written).toContain(event.title);
      expect(written).toContain("C25");
    }
  }, 100_000);

  test.each([
    [
      "calendars",
      "Create a task to send the minutes 10 minutes after the end of every event.",
      "end",
      10,
      "tasks.create",
    ],
    [
      "tasks",
      "Remind me 45 minutes before a task's deadline.",
      "start",
      -45,
      "tasks.remind",
    ],
  ] as const)(
    "keeps timer direction and acts on every eligible %s item",
    async (domain, prompt, anchor, offset, kind) => {
      const rule = await review(domain, prompt);
      expect(rule.setup).toMatchObject({
        trigger: `${domain}.scheduled`,
        filters: [],
        actions: [
          {
            kind: "general.timer",
            timer: { id: rule.timerId, anchor, offset },
          },
        ],
      });
      expect(rule.trigger).toBe(`${domain}.timer`);
      expect(rule.filters).toEqual([]);
      expect(rule.prompt).toBeFalsy();
      expect(rule.actions).toMatchObject([{ kind }]);
      if (domain === "calendars") {
        const [action] = rule.actions;
        expect([action.title, action.text].join(" ")).toMatch(/minutes/i);
      }
    },
    100_000,
  );

  test("marks only new tasks with a specified title prefix urgent", async () => {
    const rule = await review(
      "tasks",
      'When I add a task whose title starts with "ASAP", mark that task urgent.',
    );
    const task = { id: "q", title: "ASAP Review", text: "", time: now };
    await only(rule, "tasks.created", task, [
      { ...task, id: "later", title: "Review ASAP" },
    ]);
    expect(rule.actions).toMatchObject([{ kind: "tasks.urgent" }]);
  }, 100_000);

  test.each([
    [
      "agents",
      "Save a note containing the title and output whenever an agent finishes a turn.",
      "agents.completed",
      "notes.create",
    ],
    [
      "agents",
      "When I press Ctrl+Alt+Y, create a task with the current agent's title and output.",
      "agents.hotkey",
      "tasks.create",
    ],
    [
      "contacts",
      "When I edit a contact, create a note with their name and email address.",
      "contacts.changed",
      "notes.create",
    ],
  ] as const)(
    "keeps source fields and the %s trigger for %s",
    async (domain, prompt, trigger, kind) => {
      const rule = await review(domain, prompt);
      expect(rule.trigger).toBe(trigger);
      if (trigger === "agents.hotkey") expect(rule.command).toBe("Ctrl+Alt+Y");
      expect(rule.actions).toMatchObject([{ kind }]);
      const [step] = rule.actions;
      const item = {
        id: "x",
        title: "Redstone",
        text: "Output 43",
        email: "sue@example.org",
      };
      const written = `${expand(step.title, item)} ${expand(step.text, item)}`;
      expect(written).toContain(item.title);
      expect(written).toContain(domain === "contacts" ? item.email : item.text);
    },
    100_000,
  );

  test.each([
    [
      "messages",
      "When I type /brief followed by optional instructions, summarize the last 12 messages in this conversation and return the summary to the input.",
      { scope: "lines", historyLimit: 12 },
    ],
    [
      "mail",
      "When I type /recap, summarize the last 6 emails in this thread and return the result to the input.",
      { scope: "emails", historyLimit: 6 },
    ],
    [
      "messages",
      "When I type /digest, summarize the last 250 lines in this conversation and put the summary back into the input.",
      { scope: "lines", historyLimit: 250 },
    ],
    [
      "messages",
      "When I type /outline, outline everything discussed using all messages in this thread and return the outline to the input.",
      { scope: "lines" },
    ],
    [
      "notes",
      "When I type /review, use the latest 4 notes in this tab to write a project recap into the input.",
      { scope: "tab", historyLimit: 4 },
    ],
    [
      "mail",
      "When I type /extract, use only this email to extract dates and put them back into the input.",
      { scope: "item" },
    ],
  ] as const)(
    "retains the requested context for %s — %s",
    async (domain, request, expected) => {
      const rule = await review(domain, request);
      expect(rule.trigger).toBe(`${domain}.command`);
      expect(rule.promptSteps).toContain("write");
      expect(promptScope(domain, rule)).toEqual(expected);
      expect(rule.actions[0].kind).toBe("general.input");
    },
    100_000,
  );

  test("requires both missing contact fields", async () => {
    const rule = await review(
      "contacts",
      "When a new contact has no email address and no phone number, create a task to ask for contact details.",
    );
    const missing = {
      id: "missing",
      title: "Robin",
      text: "",
      time: now,
      contactEmails: "None",
      contactPhones: "None",
    } as const;
    await only(rule, "contacts.created", missing, [
      { ...missing, id: "email", contactEmails: "One" },
      { ...missing, id: "phone", contactPhones: "Multiple" },
    ]);
    expect(rule.actions).toMatchObject([{ kind: "tasks.create" }]);
  }, 100_000);
});

async function review(domain: Domain, prompt: string) {
  const draft = await draftWorkspaceRule(
    account,
    prompt,
    functionCatalog(account, logger),
  );
  // Only supply the choices that the user owns. Never repair generated input.
  if (draft.trigger === "mail.inbox") draft.mailboxId = account;
  for (const action of draft.actions)
    if (action.kind === "mail.draft") action.target = account;
  const rule = prepareRuleSave(draft);
  const rows = [...(rule.setup ? [rule.setup] : []), workflowValue(rule)];
  const input = { domain, enabled: true, revision: "test", rules: rows };
  expect(timerGraphProblem(rows)).toBeUndefined();
  saveRuleBook.parse(input);
  if (rule.prompt) {
    const intent = await inferPrompt(account, rule);
    if (!("steps" in intent))
      throw new Error("The generated rule could not be activated");
    rule.enabled = true;
    rule.promptReview = undefined;
    rule.promptSteps = intent.steps;
    rule.matchPolicy = intent.matchPolicy;
  }
  saveRuleBook.parse({
    ...input,
    rules: [...rows.slice(0, -1), workflowValue(rule)],
  });
  return rule;
}

async function only(
  rule: Awaited<ReturnType<typeof review>>,
  trigger: Trigger,
  match: RuleEvent,
  other: RuleEvent[],
) {
  const config = {
    enabled: true,
    revision: "fixture",
    rules: [workflowValue(rule)],
    since: { [rule.id]: now - 1000 },
  };
  const planned = await planEvents(
    account,
    config,
    [...other, match].map((item) => ({ trigger, item })),
    now,
    true,
  );
  expect(planned.map((step) => step.item.id)).toEqual([match.id]);
}
