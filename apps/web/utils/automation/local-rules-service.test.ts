import { assignRuleLabel, projection } from "./label-store";
import { synchronizedRule as expandCompact } from "./upgrade";
import { sameExecution as sameBehavior } from "./workspace-store";
import { matchLocalRules } from "./match-batch";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  files: new Map<string, string>(),
  tasks: [] as (() => Promise<void>)[],
}));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({
  after: (task: () => Promise<void>) => mocks.tasks.push(task),
}));
vi.mock("@/utils/error", () => ({ SafeError: class extends Error {} }));
vi.mock("@/utils/encryption", () => ({
  encryptToken: (text: string) => `v1:encrypted:${text}`,
  decryptToken: (text: string) => text.slice(13),
}));
vi.mock("node:fs", () => ({ existsSync: () => true }));
vi.mock("node:fs/promises", () => ({
  mkdir: vi.fn(async () => undefined),
  open: vi.fn(async () => ({
    writeFile: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  })),
  unlink: vi.fn(async (file: string) => {
    mocks.files.delete(file);
  }),
  readFile: vi.fn(async (file: string) => {
    if (!mocks.files.has(file))
      throw Object.assign(new Error("missing"), { code: "ENOENT" });
    return mocks.files.get(file);
  }),
  writeFile: vi.fn(async (file: string, text: string) => {
    mocks.files.set(file, text);
  }),
  rename: vi.fn(async (from: string, to: string) => {
    mocks.files.set(to, mocks.files.get(from)!);
    mocks.files.delete(from);
  }),
}));
vi.mock("@/utils/email/provider", () => ({ createEmailProvider: vi.fn() }));
vi.mock("@/utils/prisma", () => ({ default: {} }));
vi.mock("@/utils/messages/invite-service", () => ({
  prepareConversationInvite: vi.fn(),
}));
vi.mock("@/utils/messages/add-contacts-service", () => ({
  prepareContactDetails: vi.fn(),
  savePreparedContacts: vi.fn(),
}));
vi.mock("@/utils/beeper/service", () => ({ writableBeeperChat: vi.fn() }));
vi.mock("./context", () => ({
  conversationContext: vi.fn(),
  tabContext: vi.fn(),
}));
vi.mock("./mail-execution", () => ({ executeMailOperation: vi.fn() }));
vi.mock("./operation-service", () => ({ runAppFunction: vi.fn() }));
vi.mock("./task-action", () => ({ applyTaskAction: vi.fn() }));
vi.mock("./agent-command", () => ({
  commandText: vi.fn(),
  sendAgentCommand: vi.fn(),
}));
let service: typeof import("./local-rules-service");
const item = { id: "chat-a", title: "Example", text: "Project", version: "1" };
describe("label settings in the compact editor", () => {
  it("round-trips the head and all later choices independently, without replaying a migrated rule", () => {
    const book = expandCompact("messages", {
      id: "one",
      name: "Labels",
      enabled: true,
      condition: "Match travel.",
      action: "label",
      label: "New",
      matchPolicy: "all",
      steps: [
        { kind: "messages.label", label: "Travel" },
        { kind: "messages.label", label: "Open", exclusiveGroup: "State" },
      ],
    });
    const named = {
      ...book,
      actions: book.actions.map((a, i) =>
        i === 0 ? { ...a, labelGroup: "Personal", exclusiveGroup: null } : a,
      ),
    };
    const unchecked = projection(named);
    expect(unchecked.labelGroup).toBe("Personal");
    expect(expandCompact("messages", unchecked).actions).toEqual(named.actions);
    book.actions[0].exclusiveGroup = "Status";
    const view = projection(book);
    expect(view.exclusiveGroup).toBe("Status");
    expect(expandCompact("messages", view).actions).toEqual(book.actions);
    expect(
      sameBehavior(
        {
          ...book,
          exclusiveGroup: "Status",
          actions: [{ kind: "messages.label", label: "New" }],
        },
        { ...book, actions: book.actions.slice(0, 1) },
      ),
    ).toBe(true);
    expect(sameBehavior({ ...book, exclusiveGroup: "Status" }, book)).toBe(
      false,
    );
  });
});

describe("saved conversation rules", () => {
  it("retries a rejected batch once as two smaller batches with original IDs", async () => {
    const rules = (await service.getLocalRules("owner", "messages")).rules;
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error: { message: "Provider rejected batch" } }),
        { status: 400 },
      ),
    );
    const result = await matchLocalRules("messages", rules, [
      item,
      { ...item, id: "chat-b" },
    ]);
    expect([...result.keys()]).toEqual(["chat-a", "chat-b"]);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
  beforeEach(async () => {
    vi.resetModules();
    mocks.files.clear();
    mocks.tasks.length = 0;
    vi.stubEnv("LOCAL_BEEPER_OWNER_ID", "owner");
    vi.stubEnv("DEFAULT_LLMS", "openrouter:test:free");
    vi.stubEnv("OPENROUTER_API_KEY", "test-only");
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      results: [{ id: "0", ruleIds: ["business"] }],
                    }),
                  },
                },
              ],
            }),
            { status: 200 },
          ),
      ),
    );
    service = await import("./local-rules-service");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  it("applies overlapping and uncategorized labels only when selected and caches an empty match", async () => {
    const other = { ...item, id: "chat-two" };
    const unmatched = { ...item, id: "chat-three" };
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                results: [
                  { id: "0", ruleIds: ["casual", "business"] },
                  { id: "1", ruleIds: ["other"] },
                  { id: "2", ruleIds: [] },
                ],
              }),
            },
          },
        ],
      }),
    );
    await service.labelRuleItems("owner", "messages", [item, other, unmatched]);
    await mocks.tasks[0]();
    const labels = await service.labelRuleItems("owner", "messages", [
      item,
      other,
      unmatched,
    ]);
    expect(labels[item.id]).toEqual(["Business", "Casual"]);
    expect(labels[other.id]).toEqual(["Other"]);
    expect(labels[unmatched.id]).toEqual([]);
    expect(mocks.tasks).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("keeps same-event order and accumulates independent labels across subsequent assignments", async () => {
    await assignRuleLabel("owner", "messages", item.id, "A", "event");
    await assignRuleLabel("owner", "messages", item.id, "B", "event");
    await assignRuleLabel("owner", "messages", item.id, "A", "event");
    expect(await service.labelRuleItems("owner", "messages", [item])).toEqual({
      [item.id]: ["A", "B"],
    });
    await assignRuleLabel("owner", "messages", item.id, "C");
    expect(await service.labelRuleItems("owner", "messages", [item])).toEqual({
      [item.id]: ["C", "A", "B"],
    });
  });
  it("retains the explicit label and independent results of a pending prediction", async () => {
    await service.labelRuleItems("owner", "messages", [item]);
    await assignRuleLabel("owner", "messages", item.id, "Follow up");
    await mocks.tasks[0]();
    expect(
      (await service.labelRuleItems("owner", "messages", [item]))[item.id],
    ).toEqual(["Follow up", "Business"]);
    await assignRuleLabel("owner", "messages", item.id, "Done");
    expect(
      (await service.labelRuleItems("owner", "messages", [item]))[item.id],
    ).toEqual(["Done", "Follow up", "Business"]);
  });
  it("schedules one batch, saves labels, and never reclassifies unchanged conversations", async () => {
    await service.labelRuleItems("owner", "messages", [item]);
    await service.labelRuleItems("owner", "messages", [item]);
    expect(mocks.tasks).toHaveLength(1);
    await mocks.tasks[0]();
    expect(
      (await service.labelRuleItems("owner", "messages", [item]))[item.id],
    ).toEqual(["Business"]);
    expect(mocks.tasks).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(
      [...mocks.files.values()].every((text) =>
        text.startsWith("v1:encrypted:"),
      ),
    ).toBe(true);
  });
  it("discards queued predictions when their classifier moves to a manual trigger", async () => {
    const settings = await service.getLocalRules("owner", "messages");
    const [business, ...rest] = settings.rules;
    const apply = vi.fn();
    await service.labelRuleItems("owner", "messages", [item], undefined, apply);
    await service.saveClassification(
      "owner",
      {
        domain: "messages",
        revision: settings.revision,
        enabled: true,
        rules: rest,
      },
      {
        domain: "messages",
        revision: "initial",
        enabled: true,
        rules: [
          {
            id: business.id,
            enabled: true,
            name: business.name,
            trigger: "messages.command",
            command: "/work",
            filters: [],
            prompt: business.condition,
            promptSteps: ["match"],
            actions: [{ kind: "messages.label", label: business.label }],
          },
        ],
      },
    );
    await mocks.tasks[0]();
    expect(fetch).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
    expect((await service.getLocalRules("owner", "messages")).history).toEqual(
      [],
    );
  });
  it("preserves labels when paused and rejects a stale settings save", async () => {
    await service.labelRuleItems("owner", "messages", [item]);
    await mocks.tasks[0]();
    const settings = await service.getLocalRules("owner", "messages");
    await service.setLocalRules("owner", {
      domain: "messages",
      revision: settings.revision,
      enabled: false,
      rules: settings.rules,
    });
    expect(
      (
        await service.labelRuleItems("owner", "messages", [
          { ...item, version: "2" },
        ])
      )[item.id],
    ).toEqual(["Business"]);
    expect(mocks.tasks).toHaveLength(1);
    await expect(
      service.setLocalRules("owner", {
        domain: "messages",
        revision: settings.revision,
        enabled: true,
        rules: settings.rules,
      }),
    ).rejects.toThrow("another window");
  });
  it("changes the interval without relabeling unchanged chats or accepting stale edits", async () => {
    vi.useFakeTimers();
    const now = Date.parse("2026-12-25T21:10:00Z");
    vi.setSystemTime(now);
    await service.labelRuleItems("owner", "messages", [item]);
    await mocks.tasks[0]();
    const book = await service.getLocalRules("owner", "messages");
    const input = {
      domain: "messages" as const,
      enabled: true,
      revision: book.revision,
      rules: book.rules.map((r) => ({ ...r, cooldownMs: 1500 })),
    };
    await service.setLocalRules("owner", input);
    await expect(service.setLocalRules("owner", input)).rejects.toThrow(
      /another window/,
    );
    vi.setSystemTime(now + 1499);
    await service.labelRuleItems("owner", "messages", [
      { ...item, version: "2" },
    ]);
    expect(mocks.tasks).toHaveLength(1);
    vi.setSystemTime(now + 1500);
    await service.labelRuleItems("owner", "messages", [item]);
    expect(mocks.tasks).toHaveLength(1);
    await service.labelRuleItems("owner", "messages", [
      { ...item, version: "2" },
    ]);
    expect(mocks.tasks).toHaveLength(2);
    await mocks.tasks[1]();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("holds changed conversations for a rolling 24 hours across midnight and restarts", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-02T23:58:00Z"));
    await service.labelRuleItems("owner", "messages", [item]);
    await mocks.tasks[0]();
    vi.resetModules();
    service = await import("./local-rules-service");
    await service.labelRuleItems("owner", "messages", [
      { ...item, text: "Changed", version: "2" },
    ]);
    const settings = await service.getLocalRules("owner", "messages");
    await service.setLocalRules("owner", {
      domain: "messages",
      revision: settings.revision,
      enabled: true,
      rules: settings.rules,
    });
    await service.labelRuleItems("owner", "messages", [
      { ...item, version: "3" },
    ]);
    expect(mocks.tasks).toHaveLength(1);
    vi.setSystemTime(new Date("2026-11-03T00:00:00Z"));
    await service.labelRuleItems("owner", "messages", [
      { ...item, version: "3" },
    ]);
    expect(mocks.tasks).toHaveLength(1);
    vi.setSystemTime(new Date("2026-11-03T23:58:00Z"));
    await service.labelRuleItems("owner", "messages", [
      { ...item, version: "3" },
    ]);
    expect(mocks.tasks).toHaveLength(2);
    await mocks.tasks[1]();
    await service.labelRuleItems("owner", "messages", [
      { ...item, version: "4" },
    ]);
    expect(mocks.tasks).toHaveLength(2);
    vi.setSystemTime(new Date("2026-11-04T00:00:00Z"));
    await service.labelRuleItems("owner", "messages", [
      { ...item, version: "3" },
    ]);
    expect(mocks.tasks).toHaveLength(2);
  });
  it("classifies a new conversation while an existing one is on its daily cooldown", async () => {
    await service.labelRuleItems("owner", "messages", [item]);
    await mocks.tasks[0]();
    const context = vi.fn(async (_value: typeof item) => "Context");
    await service.labelRuleItems(
      "owner",
      "messages",
      [
        { ...item, version: "2" },
        { ...item, id: "new-chat" },
      ],
      context,
    );
    await mocks.tasks[1]();
    expect(context.mock.calls.map(([value]) => value.id)).toEqual(["new-chat"]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("does not repeatedly retry an existing conversation after a failed daily refresh", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-02T12:00:00Z"));
    await service.labelRuleItems("owner", "messages", [item]);
    await mocks.tasks[0]();
    vi.setSystemTime(new Date("2026-11-03T12:00:00Z"));
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response("busy", { status: 429 }),
    );
    await service.labelRuleItems("owner", "messages", [
      { ...item, version: "2" },
    ]);
    await mocks.tasks[1]();
    vi.setSystemTime(new Date("2026-11-03T13:00:00Z"));
    await service.labelRuleItems("owner", "messages", [
      { ...item, version: "3" },
    ]);
    expect(mocks.tasks).toHaveLength(2);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("does not expose the owner's labels to another user", async () => {
    await expect(
      service.getLocalRules("someone-else", "messages"),
    ).rejects.toThrow("owner");
    expect(
      await service.labelRuleItems("someone-else", "calendars", [item]),
    ).toEqual({});
    expect(mocks.tasks).toHaveLength(0);
  });
  it("retains pending work with a backoff after an upstream failure", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response("busy", { status: 429 }),
    );
    await service.labelRuleItems("owner", "messages", [item]);
    await mocks.tasks[0]();
    const state = await service.getLocalRules("owner", "messages");
    expect(state.retryAt).toBeGreaterThan(Date.now());
    expect(state.lastError).toContain("retry");
    await service.labelRuleItems("owner", "messages", [item]);
    expect(mocks.tasks).toHaveLength(1);
  });
});
