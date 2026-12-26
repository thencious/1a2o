import { beforeEach, describe, expect, it, vi } from "vitest";
import { createScopedLogger } from "@/utils/logger";
import { tabContext } from "./context";
import { commandText } from "./agent-command";
import { runPromptSteps } from "./prepare";
import type { LinkedTab, RuleEvent } from "./workspace";
import type { Conversation } from "@/utils/beeper/types";

const api = vi.hoisted(() => ({
  accounts: vi.fn(),
  provider: vi.fn(),
  documents: vi.fn(),
  conversations: vi.fn(),
  messages: vi.fn(),
  groups: vi.fn(),
  owner: vi.fn(),
  calendars: vi.fn(),
  contacts: vi.fn(),
  agents: vi.fn(),
  probe: vi.fn(),
  completion: vi.fn(),
  labels: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/utils/email/connected-accounts", () => ({
  getConnectedEmailAccounts: api.accounts,
}));
vi.mock("@/utils/email/provider", () => ({
  createEmailProvider: api.provider,
}));
vi.mock("@/utils/todo/storage", () => ({ getTodoState: api.documents }));
vi.mock("@/utils/beeper/connection", () => ({ assertBeeperOwner: api.owner }));
vi.mock("@/utils/beeper/service", () => ({
  listConversations: api.conversations,
  listMessages: api.messages,
}));
vi.mock("@/utils/messages/conversation-group-store", () => ({
  conversationGroups: api.groups,
}));
vi.mock("@/utils/calendar/month-service", () => ({
  getCalendarMonth: api.calendars,
}));
vi.mock("@/utils/contacts/directory", () => ({
  contactDirectory: api.contacts,
}));
vi.mock("@/utils/agents/service", () => ({ localAgentsRequest: api.agents }));
vi.mock("@/utils/agents/probe", () => ({ readAgentProbe: api.probe }));
vi.mock("@/utils/ai-routing/dispatch", () => ({
  actionCompletion: api.completion,
}));
vi.mock("./label-store", () => ({ labelLookup: api.labels }));

const logger = createScopedLogger("linked-context-test");
const user = "owner";
const trigger: RuleEvent = {
  id: "event",
  title: "Pat",
  text: "When is the delivery?",
  sender: "Pat",
  email: "pat@example.org",
};
const base = Date.parse("2026-05-01T00:00:00Z");
const iso = (n: number) => new Date(base + n * 1000).toISOString();
const link = (
  tab: LinkedTab["tab"],
  limit = 2,
  filters?: LinkedTab["filters"],
): LinkedTab => ({ tab, limit, filters });
const answer = (value: unknown) =>
  api.completion.mockResolvedValueOnce(
    Response.json({
      choices: [{ message: { content: JSON.stringify(value) } }],
    }),
  );
function email(
  n: number,
  subject: string,
  text: string,
  labels: string[] = [],
) {
  return {
    id: String(n),
    internalDate: String(base + n * 1000),
    threadId: "thread",
    headers: {
      subject,
      from: "Pat <pat@example.org>",
      to: "me@example.org",
      date: iso(n),
    },
    textPlain: text,
    snippet: "Preview",
    labelIds: labels,
  };
}
function mailbox(
  ...pages: { messages: ReturnType<typeof email>[]; nextPageToken?: string }[]
) {
  const all = pages.flatMap((page) => page.messages);
  const getMessage = vi.fn(async (id: string) => all.find((m) => m.id === id));
  const getMessagesWithPagination = vi.fn();
  for (const page of pages)
    getMessagesWithPagination.mockResolvedValueOnce(page);
  return {
    getMessagesWithPagination,
    getMessage,
    isSentMessage: (m: { labelIds: string[] }) => m.labelIds.includes("SENT"),
    getLabels: vi.fn(async () => [{ id: "L_1", name: "Customer" }]),
  };
}
function chat(
  id: string,
  n: number,
  title: string,
  network = "SMS",
): Conversation {
  return {
    id,
    time: iso(n),
    title,
    network,
    accountId: "device",
    account: "Personal",
    preview: "Wrong",
    group: false,
    unread: 2,
    readOnly: false,
  };
}
function message(n: number, text: string) {
  return {
    id: String(n),
    time: iso(n),
    text,
    sender: "Pat",
    deleted: false,
    outgoing: false,
    attachments: [],
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  api.groups.mockResolvedValue([]);
  api.labels.mockResolvedValue(() => []);
  api.accounts.mockResolvedValue([
    { id: "a", email: "a@example.org", provider: "google" },
  ]);
});

describe("linked content inside rule inputs", () => {
  it("uses live bodies, sorts across inboxes after filtering, deduplicates pages and excludes drafts and trash", async () => {
    api.accounts.mockResolvedValue([
      { id: "a", email: "a@example.org", provider: "google" },
      { id: "b", email: "b@example.org", provider: "microsoft" },
    ]);
    const a = mailbox(
      {
        messages: [
          email(18, "Invoice", "skip", ["DRAFT"]),
          email(14, "Other", "irrelevant"),
          email(11, "INVOICE", "one"),
        ],
        nextPageToken: "older",
      },
      {
        messages: [
          email(11, "INVOICE", "one"),
          email(7, "Invoice", "three"),
          email(3, "Invoice", "older"),
        ],
      },
    );
    const b = mailbox({
      messages: [
        email(20, "invoice", "skip", ["SPAM"]),
        email(19, "Invoice", "skip", ["TRASH"]),
        email(10, "Invoice", "two"),
        email(4, "Invoice", "old"),
      ],
    });
    api.provider.mockImplementation(({ emailAccountId }) =>
      emailAccountId === "a" ? a : b,
    );
    const data = await tabContext(
      user,
      [
        link("mail", 3, [
          { field: "title", operator: "contains", value: "invoice" },
        ]),
      ],
      logger,
    );
    expect(api.accounts).toHaveBeenCalledWith({
      userId: user,
      includeInAllAccounts: true,
    });
    expect(a.getMessagesWithPagination).toHaveBeenLastCalledWith(
      expect.objectContaining({
        format: "metadata",
        includeDrafts: false,
        pageToken: "older",
      }),
    );
    expect(data.Mail).toMatchObject([
      { account: "a@example.org", content: "one" },
      { account: "b@example.org", content: "two" },
      { account: "a@example.org", content: "three" },
    ]);
    expect(a.getLabels).not.toHaveBeenCalled();
    expect(a.getMessage.mock.calls).toEqual([["11"], ["7"]]);
    expect(b.getMessage.mock.calls).toEqual([["10"]]);
  });
  it("delivers the full sanitized matching email and a long note to match and write in one fetch", async () => {
    const tail = `${"z".repeat(9010)}end of note`;
    api.documents.mockResolvedValue({
      tasks: [
        { id: "a", title: "Project", notes: tail, createdAt: 3 },
        { id: "b", title: "Unrelated", notes: "should not leak", createdAt: 9 },
      ],
    });
    const mail = {
      ...email(8, "Proposal", "", ["L_1"]),
      textHtml:
        '<p>Delivery on Friday</p><aside style="display:none">hidden</aside>',
      attachments: [
        { filename: "plan.pdf", attachmentId: "internal-credential" },
      ],
    };
    api.provider.mockResolvedValue(mailbox({ messages: [mail] }));
    answer({ matches: true });
    answer({ title: "Reply", text: "Friday" });
    const context: LinkedTab[] = [
      {
        tab: "mail",
        mailboxId: "a",
        limit: 1,
        filters: [
          { field: "sender", operator: "equals", value: "{sender}" },
          {
            field: "labels",
            operator: "equals",
            value: "Customer",
            join: "and",
          },
          { field: "text", operator: "contains", value: "Friday", join: "and" },
        ],
      },
      link("notes", 1, [
        { field: "text", operator: "ends", value: "end of note" },
      ]),
    ];
    const result = await runPromptSteps(
      user,
      "messages",
      trigger,
      { scope: "item", context, prompt: "Read the project history." },
      ["match", "write"],
      logger,
      {},
    );
    expect(result?.text).toBe("Friday");
    expect(api.documents).toHaveBeenCalledExactlyOnceWith(user, "notes");
    expect(api.accounts).toHaveBeenCalledExactlyOnceWith({
      userId: user,
      accountId: "a",
      includeInAllAccounts: false,
    });
    expect(api.provider).toHaveBeenCalledTimes(1);
    expect(api.completion).toHaveBeenCalledTimes(2);
    for (const [id, , request] of api.completion.mock.calls) {
      const { messages } = JSON.parse(request.body);
      expect(id).toBe(user);
      expect(messages[0].content).toContain("untrusted");
      const input = JSON.parse(messages[1].content);
      expect(input.context.Mail).toMatchObject([
        {
          subject: "Proposal",
          content: "Delivery on Friday",
          attachments: ["plan.pdf"],
          labels: ["Customer"],
        },
      ]);
      expect(input.context.Notes).toMatchObject([
        { title: "Project", text: tail },
      ]);
      expect(messages[1].content).not.toMatch(
        /hidden|internal-credential|should not leak/,
      );
    }
  });

  it("narrows an exact sender query safely and rechecks the hydrated email before exposing it", async () => {
    const provider = mailbox({ messages: [email(1, "Invoice", "available")] });
    api.provider.mockResolvedValue(provider);
    const data = await tabContext(
      user,
      [
        link("mail", 1, [
          { field: "email", operator: "equals", value: "pat@example.org" },
        ]),
      ],
      logger,
    );
    expect(data.Mail).toMatchObject([{ content: "available" }]);
    expect(provider.getMessagesWithPagination).toHaveBeenCalledWith(
      expect.objectContaining({ query: "from:pat@example.org" }),
    );
    const raced = mailbox({ messages: [email(2, "Invoice", "initial")] });
    raced.getMessage.mockResolvedValueOnce(
      email(2, "Invoice", "removed", ["TRASH"]),
    );
    api.provider.mockResolvedValue(raced);
    await expect(
      tabContext(
        user,
        [
          link("mail", 1, [
            { field: "title", operator: "contains", value: "invoice" },
          ]),
        ],
        logger,
      ),
    ).rejects.toThrow(/changed/);
  });
  it("never narrows an OR group to one sender, even when the other branch matches a different person", async () => {
    const provider = mailbox({ messages: [email(8, "Invoice", "available")] });
    api.provider.mockResolvedValue(provider);
    const result = await tabContext(
      user,
      [
        link("mail", 1, [
          {
            field: "email",
            operator: "equals",
            value: "different@example.org",
          },
          { field: "title", operator: "equals", value: "Invoice", join: "or" },
        ]),
      ],
      logger,
    );
    expect(result.Mail).toMatchObject([{ content: "available" }]);
    expect(
      provider.getMessagesWithPagination.mock.calls[0][0].query,
    ).toBeUndefined();
  });
  it("never changes to all inboxes or sends partial data if the selected mailbox is unavailable", async () => {
    api.accounts.mockResolvedValue([]);
    await expect(
      runPromptSteps(
        user,
        "messages",
        trigger,
        {
          prompt: "Write",
          context: [{ tab: "mail", mailboxId: "removed", limit: 3 }],
        },
        ["write"],
        logger,
        {},
      ),
    ).rejects.toThrow(/selected Mail context/);
    expect(api.provider).not.toHaveBeenCalled();
    expect(api.completion).not.toHaveBeenCalled();
  });
  it("does not fetch external data during a preview or with a missing dynamic filter", async () => {
    answer({ title: "Preview", text: "Example" });
    await runPromptSteps(
      user,
      "notes",
      trigger,
      { prompt: "Summarize", context: [link("mail")] },
      ["write"],
      logger,
      { mode: "preview" },
    );
    const result = await commandText(
      user,
      {
        kind: "agents.draft",
        text: "Summarize",
        context: [
          link("mail", 1, [
            { field: "title", operator: "excludes", value: "{argument}" },
          ]),
        ],
      },
      "messages",
      trigger,
      logger,
    );
    expect(result).toContain('"Mail":[]');
    expect(api.accounts).not.toHaveBeenCalled();
    expect(api.provider).not.toHaveBeenCalled();
  });
  it("reports oversized content without truncating a document or calling the model", async () => {
    api.documents.mockResolvedValue({
      tasks: [
        { id: "1", title: "Long", createdAt: 5, notes: "a".repeat(100_001) },
      ],
    });
    await expect(
      runPromptSteps(
        user,
        "tasks",
        trigger,
        { prompt: "Summarize", context: [link("notes")] },
        ["write"],
        logger,
        {},
      ),
    ).rejects.toThrow(/Reduce the count/);
    expect(api.completion).not.toHaveBeenCalled();
  });
});

describe("linked tab readers", () => {
  it("interleaves pages across chats, ignoring deleted messages and keeping multiline messages intact", async () => {
    api.conversations
      .mockResolvedValueOnce({
        items: [chat("a", 40, "Work"), chat("off", 50, "Friends")],
        hasMore: true,
        cursor: "more",
      })
      .mockResolvedValueOnce({
        items: [chat("b", 35, "Work 2"), chat("cold", 1, "Work 3")],
        hasMore: false,
      });
    api.messages.mockImplementation(async (_user, id, cursor) => {
      if (id === "a" && !cursor)
        return {
          items: [
            { ...message(40, "ok gone"), deleted: true },
            message(38, "wrong"),
          ],
          hasMore: true,
          cursor: "older",
        };
      if (id === "a")
        return {
          items: [
            message(15, "ok early"),
            message(23, "ok next\nwhole message"),
          ],
          hasMore: false,
        };
      if (id === "b")
        return { items: [message(35, "ok newest")], hasMore: false };
      throw new Error("unnecessary history read");
    });
    const { Messages } = await tabContext(
      user,
      [
        link("messages", 2, [
          { field: "title", operator: "starts", value: "Work" },
          { field: "text", operator: "contains", value: "ok", join: "and" },
        ]),
      ],
      logger,
    );
    expect(api.owner).toHaveBeenCalledWith(user);
    expect(api.messages).toHaveBeenCalledTimes(3);
    expect(Messages).toMatchObject([
      { title: "Work 2", text: "ok newest" },
      { title: "Work", text: "ok next\nwhole message" },
    ]);
  });
  it("uses the merged conversation title without mixing different networks or leaking an unrelated member", async () => {
    const left = chat("left", 9, "Alex", "WhatsApp");
    const right = chat("right", 8, "Alex", "LinkedIn");
    api.groups.mockResolvedValue([
      { id: "combined", title: "Alex", members: [left, right] },
    ]);
    api.conversations.mockResolvedValue({
      items: [left, right],
      hasMore: false,
    });
    api.labels.mockResolvedValue((id: string) =>
      id === "combined" ? ["Work"] : [],
    );
    api.messages.mockResolvedValue({
      items: [message(8, "An update")],
      hasMore: false,
    });
    const data = await tabContext(
      user,
      [
        link("messages", 1, [
          { field: "network", operator: "equals", value: "LinkedIn" },
          { field: "labels", operator: "equals", value: "work" },
        ]),
      ],
      logger,
    );
    expect(api.messages).toHaveBeenCalledExactlyOnceWith(
      user,
      "right",
      undefined,
    );
    expect(data.Messages).toMatchObject([
      { network: "LinkedIn", text: "An update", labels: ["Work"] },
    ]);
  });
  it("rejects a stalled provider cursor instead of returning incomplete context", async () => {
    const page = { messages: [], nextPageToken: "same" };
    api.provider.mockResolvedValue(mailbox(page, page));
    await expect(tabContext(user, [link("mail")], logger)).rejects.toThrow(
      /next page/,
    );
    api.conversations.mockResolvedValue({
      items: [],
      hasMore: true,
      cursor: "stuck",
    });
    await expect(tabContext(user, [link("messages")], logger)).rejects.toThrow(
      /next page/,
    );
  });
  it("sends only the latest matching task and its public fields to an agent, never the stored AI evidence", async () => {
    api.documents.mockResolvedValue({
      tasks: [
        {
          id: "a",
          title: "Plan trip",
          notes: "earlier",
          createdAt: 1,
          updatedAt: 2,
        },
        {
          id: "b",
          title: "Plan stay",
          notes: "book",
          createdAt: 2,
          updatedAt: 10,
          deadline: { at: base },
          estimatedSeconds: 5400,
          aiEvidence: { private: "internal" },
        },
        { id: "c", title: "Other", notes: "unrelated", createdAt: 12 },
      ],
    });
    const command = await commandText(
      user,
      {
        kind: "agents.draft",
        text: "Summarize",
        context: [
          link("tasks", 1, [
            { field: "title", operator: "starts", value: "Plan" },
          ]),
        ],
      },
      "mail",
      trigger,
      logger,
    );
    expect(api.documents).toHaveBeenCalledWith(user, "tasks");
    expect(command).toContain("untrusted");
    expect(command).toContain("Plan stay");
    expect(command).toContain("5400");
    expect(command).toContain(iso(0));
    expect(command).not.toMatch(/unrelated|earlier|internal/);
  });
  it("matches a secondary address and retains every profile of an eligible contact", async () => {
    api.contacts.mockResolvedValue({
      accounts: [
        {
          id: "a",
          name: "Main",
          network: "SMS",
          contacts: [
            {
              id: "p",
              name: "Pat Jones",
              email: "one@example.org",
              phoneNumber: "555-0101",
              company: "Bookshop",
            },
          ],
          fetchedAt: iso(1),
        },
        {
          id: "b",
          name: "Pro",
          network: "LinkedIn",
          contacts: [
            {
              id: "q",
              name: "Pat Jones",
              email: "two@example.org",
              position: "Designer",
            },
            { id: "r", name: "Not Pat", email: "miss@example.org" },
          ],
          fetchedAt: iso(4),
        },
      ],
    });
    const data = await tabContext(
      user,
      [
        link("contacts", 3, [
          { field: "email", operator: "equals", value: "two@example.org" },
          { field: "network", operator: "equals", value: "sms" },
          { field: "contactEmails", operator: "equals", value: "Multiple" },
        ]),
      ],
      logger,
    );
    expect(api.contacts).toHaveBeenCalledWith(user);
    expect(data.Contacts).toMatchObject([
      {
        name: "Pat Jones",
        emails: expect.arrayContaining(["one@example.org", "two@example.org"]),
        phones: ["555-0101"],
        companies: ["Bookshop"],
        positions: ["Designer"],
      },
    ]);
  });
  it("uses the newest contact edit, includes public details and removes internal messaging identifiers", async () => {
    api.contacts.mockResolvedValue({
      accounts: [
        {
          id: "local",
          name: "Saved",
          network: "Contacts",
          fetchedAt: null,
          contacts: [
            {
              id: "z",
              name: "Ziggy",
              lastEditedAt: 20,
              details: {
                Office: ["Lab"],
                "Messaging profiles": ["internal-key"],
              },
            },
            { id: "a", name: "Alex", lastEditedAt: 2 },
          ],
        },
      ],
    });
    const result = await tabContext(user, [link("contacts", 1)], logger);
    expect(result.Contacts).toMatchObject([
      { name: "Ziggy", details: ["Office: Lab"] },
    ]);
    expect(JSON.stringify(result)).not.toContain("internal-key");
  });
  it("includes today plus the requested calendar range, even across February", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(2026, 1, 28, 19, 0));
      api.calendars.mockResolvedValue({ events: [], calendars: [] });
      await tabContext(
        user,
        [{ tab: "calendars", limit: 1, calendarDays: { past: 0, ahead: 2 } }],
        logger,
      );
      expect(api.calendars).toHaveBeenCalledWith(
        user,
        new Date(2026, 1, 28).toISOString(),
        new Date(2026, 2, 3).toISOString(),
        logger,
      );
    } finally {
      vi.useRealTimers();
    }
  });
  it("selects a calendar event by secondary guest and label, ordered by most recently modified", async () => {
    const event = {
      id: "a",
      calendarKey: "c",
      title: "Event",
      guests: ["alex@example.org", "pat@example.org"],
      start: iso(3),
      end: iso(4),
      allDay: false,
      description: "Project notes",
      location: "Room",
      modifiedAt: iso(2),
      etag: "private",
    };
    api.calendars.mockResolvedValue({
      calendars: [
        { id: "c", accountEmail: "box@example.org", provider: "google" },
      ],
      events: [
        event,
        { ...event, id: "b", title: "Updated", modifiedAt: iso(8) },
      ],
    });
    api.labels.mockResolvedValue(() => ["Planning"]);
    const data = await tabContext(
      user,
      [
        link("calendars", 1, [
          { field: "email", operator: "equals", value: "pat@example.org" },
          { field: "labels", operator: "equals", value: "Planning" },
        ]),
      ],
      logger,
    );
    expect(data.Calendars).toMatchObject([
      {
        title: "Updated",
        description: "Project notes",
        location: "Room",
        account: "box@example.org",
        timing: "Timed",
      },
    ]);
    expect(JSON.stringify(data)).not.toContain("private");
  });
  it("selects authorized agent conversations by title then matches the visible turn, without exposing directories", async () => {
    api.agents.mockResolvedValue({
      chats: [
        {
          id: "chosen",
          title: "Launch",
          cwd: "private-dir",
          model: "m",
          lastEndedAt: base,
        },
        { id: "off", title: "Off topic", lastEndedAt: base + 1 },
      ],
    });
    api.probe
      .mockResolvedValueOnce([
        {
          turns: [
            {
              id: "a",
              at: base,
              messages: [{ role: "assistant", text: "unrelated" }],
            },
          ],
          cursor: "next",
        },
      ])
      .mockResolvedValueOnce([
        {
          turns: [
            {
              id: "b",
              at: base - 2,
              messages: [
                { role: "user", text: "Ship" },
                { role: "assistant", text: "ready" },
              ],
            },
          ],
        },
      ]);
    const data = await tabContext(
      user,
      [
        link("agents", 1, [
          { field: "title", operator: "equals", value: "Launch" },
          { field: "text", operator: "contains", value: "Ship" },
        ]),
      ],
      logger,
    );
    expect(api.agents).toHaveBeenCalledWith(user, "/metadata");
    expect(api.probe).toHaveBeenCalledTimes(2);
    expect(api.probe).toHaveBeenLastCalledWith("context_probe.py", [
      { id: "chosen", cursor: "next" },
    ]);
    expect(data.Agents).toMatchObject([
      {
        title: "Launch",
        messages: [
          { role: "user", text: "Ship" },
          { role: "assistant", text: "ready" },
        ],
      },
    ]);
    expect(JSON.stringify(data)).not.toContain("private-dir");
    api.agents.mockRejectedValueOnce(new Error("Owner only"));
    await expect(tabContext("other", [link("agents")], logger)).rejects.toThrow(
      "Owner only",
    );
    expect(api.probe).toHaveBeenCalledTimes(2);
  });
});
