import { describe, test, vi, type TestContext } from "vitest";
import {
  categoryEvents,
  categoryRules,
} from "@/__tests__/fixtures/rule-library/competing";
import { sampleEvent } from "@/__tests__/fixtures/rule-library/event";
import {
  scenarios,
  type Scenario,
} from "@/__tests__/fixtures/rule-library/scenarios";
import { uncheckedItems } from "@/utils/automation/checklist";
import { planEvents } from "@/utils/automation/events";
import { inferPrompt } from "@/utils/automation/infer-prompt";
import { copySample } from "@/utils/automation/library/sample";
import { preparePrompt } from "@/utils/automation/prepare";
import { workflowValue } from "@/utils/automation/rule-editor";
import {
  commandDefaults,
  domains,
  expand,
  type Workflow,
} from "@/utils/automation/workspace";
import { defaultTaskWorkflows } from "@/utils/automation/task-workflows";
import { createScopedLogger } from "@/utils/logger";

import {
  localRuleCompletion,
  localModelEnabled as active,
} from "@/__tests__/fixtures/rule-library/local-model";
const transcript = new Map<string, string>();
const logger = createScopedLogger("sample-rule-eval");
const now = Date.parse("2030-04-15T09:00:00.000Z");
vi.mock("server-only", () => ({}));
vi.mock("@/utils/ai-routing/dispatch", () => ({
  actionCompletion: (...args: Parameters<typeof localRuleCompletion>) =>
    localRuleCompletion(...args),
}));
vi.mock("@/utils/prisma", () => ({ default: {} }));
vi.mock("@/utils/automation/context", () => ({
  conversationContext: async (_user: string, chat: string) => [
    {
      time: "2030-04-15T08:50:00.000Z",
      speaker: "participant",
      name: "Robin",
      text: transcript.get(chat),
      attachments: [],
    },
  ],
  tabContext: vi.fn(),
}));
vi.mock("@/utils/automation/operation-service", () => ({
  runAppFunction: vi.fn(),
}));
vi.mock("@/utils/automation/mail-execution", () => ({
  executeMailOperation: vi.fn(),
}));
vi.mock("@/utils/automation/mail-target", () => ({
  ruleMailbox: vi.fn(),
  mailboxProvider: vi.fn(),
}));
vi.mock("@/utils/automation/structured-output", () => ({
  structuredOutput: vi.fn(),
}));
vi.mock("@/utils/automation/task-action", () => ({ applyTaskAction: vi.fn() }));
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
vi.mock("@/utils/beeper/service", () => ({ writableBeeperChat: vi.fn() }));
vi.mock("@/utils/todo/storage", () => ({
  appendWorkspaceItem: vi.fn(),
  getTodoState: vi.fn(),
  saveTodoState: vi.fn(),
}));

describe.runIf(active)("Sample rules with a local model", () => {
  for (const domain of domains) {
    describe(domain, async () => {
      for (const example of await scenarios(domain)) {
        if (!example.sample.prompt) continue;
        test.concurrent(`#${example.rank} ${example.name}`, async ({
          expect,
        }) => {
          await checkPrompt(example, expect);
        }, 180_000);
      }
    });
  }
});

describe.runIf(active)("Rule intent with a local model", () => {
  const base: Workflow = {
    id: "intent",
    enabled: true,
    name: "Intent",
    trigger: "messages.received",
    filters: [],
    actions: [{ kind: "messages.label", label: "Request" }],
  };
  const write = {
    ...base,
    actions: [{ kind: "general.input" as const, text: "{text}" }],
  };
  for (const rule of [...commandDefaults, ...defaultTaskWorkflows()]) {
    if (!rule.prompt) continue;
    test.concurrent(`keeps the configured prompt intent for ${rule.name}`, async ({
      expect,
    }) => {
      expect(await inferPrompt("sandbox", rule)).toEqual({
        steps: rule.promptSteps,
      });
    }, 30_000);
  }
  test.concurrent("distinguishes eligibility from content selection and exclusive choice", async ({
    expect,
  }) => {
    for (const [rule, prompt, expected] of [
      [
        base,
        "A delivery notice with a tracking code.",
        { steps: ["match"], matchPolicy: "all" },
      ],
      [
        base,
        "Pick only one matching category from the rules for this conversation. This one covers registrations.",
        { steps: ["match"], matchPolicy: "first" },
      ],
      [
        base,
        "A personal contact who fits none of the other categories.",
        { steps: ["match"], matchPolicy: "all" },
      ],
      [
        write,
        "Extract a table of the open questions. Ignore anything that has already been answered.",
        { steps: ["write"] },
      ],
      [
        write,
        "When the sender requests directions, write one sentence asking where they are starting from.",
        { steps: ["match", "write"], matchPolicy: "all" },
      ],
      [
        write,
        "When there is no question, do not respond. Otherwise write a short reply.",
        { steps: ["match", "write"], matchPolicy: "all" },
      ],
    ] as const) {
      expect
        .soft(await inferPrompt("sandbox", { ...rule, prompt }), prompt)
        .toEqual(expected);
    }
  }, 90_000);
  test.concurrent("checks the whole instruction even when the action could use the original input", async ({
    expect,
  }) => {
    const note: Workflow = {
      ...base,
      actions: [{ kind: "notes.create", text: "{text}" }],
    };
    for (const [prompt, steps] of [
      ["Pedidos de facturas de proveedores", ["match"]],
      ["Make a concise outline of the discussion.", ["write"]],
      [
        "Only if the sender wants a demo, prepare a short agenda.",
        ["match", "write"],
      ],
      [
        "Write an apology only if the package arrived late.",
        ["match", "write"],
      ],
      [
        "On messages from our accountant, extract the invoice numbers.",
        ["match", "write"],
      ],
    ] as const) {
      expect
        .soft(await inferPrompt("sandbox", { ...note, prompt }), prompt)
        .toEqual(
          steps[0] === "match" ? { steps, matchPolicy: "all" } : { steps },
        );
    }
    for (const prompt of [
      "When the message mentions",
      "Whenever the subject contains…",
    ]) {
      expect
        .soft(await inferPrompt("sandbox", { ...note, prompt }), prompt)
        .toMatchObject({ state: "unclear" });
    }
  }, 90_000);
  for (const kind of [
    "general.input",
    "tasks.create",
    "notes.create",
  ] as const) {
    test.concurrent(`asks for an actual criterion or content goal before using ${kind}`, async ({
      expect,
    }) => {
      const draft: Workflow = { ...write, actions: [{ kind, text: "{text}" }] };
      for (const prompt of [
        "Handle this automatically.",
        "Do the usual thing.",
      ]) {
        expect
          .soft(await inferPrompt("sandbox", { ...draft, prompt }), prompt)
          .toMatchObject({ state: "unclear" });
      }
    }, 30_000);
  }
  test.concurrent("asks before activating unclear or contradictory instructions", async ({
    expect,
  }) => {
    for (const prompt of [
      "Do the usual thing.",
      "Match every email and also never match any email.",
    ]) {
      expect
        .soft(await inferPrompt("sandbox", { ...base, prompt }), prompt)
        .toMatchObject({ state: "unclear" });
    }
  }, 30_000);
});

describe.runIf(active)(
  "Competing default categories with a local model",
  () => {
    for (const domain of ["mail", "messages"] as const) {
      test(`selects the same ${domain} labels individually and in either order`, async ({
        expect,
      }) => {
        const rules = categoryRules(domain);
        const config = {
          enabled: true,
          revision: "demo",
          rules,
          since: Object.fromEntries(rules.map((r) => [r.id, 0])),
        };
        const samples = categoryEvents(domain, now);
        expect(rules).toHaveLength(samples.length);
        for (const batch of [
          samples,
          [...samples].reverse(),
          ...samples.map((s) => [s]),
        ]) {
          const planned = await planEvents(
            "sandbox",
            config,
            batch.map((s) => s.event),
            now,
            true,
          );
          for (const { label, event } of batch) {
            const actual = planned
              .filter(
                (s) =>
                  s.item.id === event.item.id &&
                  s.action.kind.endsWith(".label"),
              )
              .map((s) => s.action.label);
            expect
              .soft(actual, `${event.item.title} · ${batch.length} item(s)`)
              .toEqual([label]);
          }
        }
      }, 180_000);
    }
  },
);

async function checkPrompt(
  {
    sample,
    source,
    domain,
    includes,
    except,
    rank,
    checklist,
    interval,
    redact,
  }: Scenario,
  expect: TestContext["expect"],
) {
  const rule: Workflow = workflowValue(copySample(sample, "sandbox"));
  const inferred = await inferPrompt("sandbox", rule);
  expect(inferred).toEqual(
    includes ? { steps: ["write"] } : { steps: ["match"], matchPolicy: "all" },
  );
  if (!("steps" in inferred)) throw new Error("Missing intent");
  rule.promptSteps = inferred.steps;
  const event = { ...sample, trigger: source };
  const positive = sampleEvent(event, "positive", now);
  if (rule.timerId) positive.timerId = rule.timerId;
  if (includes) {
    if (sample.historyLimit) {
      expect(domain).toBe("messages");
      positive.chatId = String(rank);
      positive.text = "";
      positive.argument = "";
      transcript.set(positive.chatId, sample.example);
    }
    const generate = preparePrompt(rule, positive);
    const result = await generate?.("sandbox", logger);
    expect(result).toBeTruthy();
    if (!result) throw new Error("Missing generated result");
    // Check facts in both the generated content and its destination. A
    // template which copies the input cannot pass for an accurate summary.
    const body = expand(rule.actions[0].text, result);
    const written = [result.title, result.text].join("\n");
    for (const fact of includes) {
      expect.soft(written.toLowerCase()).toContain(fact.toLowerCase());
      expect.soft(body.toLowerCase()).toContain(fact.toLowerCase());
    }
    if (checklist) {
      expect(uncheckedItems(body).length).toBeGreaterThanOrEqual(checklist);
    }
    if (interval) {
      const ranges = Array.from(
        body.matchAll(
          /\b(\d{1,2})(?::00)?\s*(?:[-–—…]|\p{L}{1,5})\s*(\d{1,2})(?::00)?\b/gu,
        ),
        ([, from, to]) => [Number(from), Number(to)],
      );
      expect(ranges).toContainEqual(interval);
    }
    if (redact) {
      expect(
        [body, expand(rule.actions[0].title, result)].join("\n"),
      ).not.toMatch(/[\w.+-]+@[\w.-]+\.[\p{L}]{2,}/u);
    }
    return;
  }
  expect(except).toBeTruthy();
  rule.matchPolicy = inferred.matchPolicy;
  const negative = sampleEvent(event, "negative", now, except);
  if (rule.timerId) negative.timerId = rule.timerId;
  const config = {
    enabled: true,
    revision: "test",
    rules: [rule],
    since: { [rule.id]: now - 60_000 },
  };
  const expected = rule.actions.map(() => positive.id);
  // A lone delivery and either ordering in a batch must produce the same result.
  for (const items of [
    [positive, negative],
    [negative, positive],
    [positive],
    [negative],
  ]) {
    const hits = await planEvents(
      "sandbox",
      config,
      items.map((item) => ({
        trigger: sample.schedule ? rule.trigger : source,
        item,
      })),
      now,
      true,
    );
    expect
      .soft(
        hits.map((h) => h.item.id),
        items.map((i) => i.id).join(","),
      )
      .toEqual(items.includes(positive) ? expected : []);
  }
}
