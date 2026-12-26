import { expect, it, vi } from "vitest";
import {
  createTestLogger,
  getEmailAccount,
  getMockMessage,
} from "@/__tests__/helpers";
import { createMockEmailProvider } from "@/utils/__mocks__/email-provider";
import { actionCompletion } from "@/utils/ai-routing/dispatch";
import { planEvents } from "./events";
import { prepareInboxDelivery } from "./mail-intake";
import type { WorkflowConfig } from "./workspace-store";

vi.mock("server-only", () => ({}));
vi.mock("@/utils/ai-routing/dispatch", () => ({ actionCompletion: vi.fn() }));
vi.mock("@/utils/ai/choose-rule/match-rules", () => ({}));
vi.mock("@/utils/rule/classification-feedback", () => ({
  getClassificationFeedback: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/utils/prisma", () => ({ default: {} }));

it("keeps senders, direction and the current message intact from mail intake through a shared rule batch", async () => {
  const account = getEmailAccount({ email: "owner@example.org" });
  const client = "client@example.org";
  const provider = createMockEmailProvider();
  const timestamp = new Date();
  const labels = ["I owe a reply", "Waiting for a reply"];
  const ids = labels.map(() => crypto.randomUUID());
  const book: WorkflowConfig = {
    enabled: true,
    since: Object.fromEntries(ids.map((id) => [id, 0])),
    revision: "demo",
    rules: labels.map((label, index) => ({
      id: ids[index],
      name: label,
      enabled: true,
      trigger: "mail.inbox",
      mailboxId: account.id,
      filters: [],
      prompt: label,
      promptSteps: ["match"],
      matchPolicy: "first",
      actions: [{ kind: "mail.label", label }],
    })),
  };
  const events = [];
  for (const direction of ["Incoming", "Outgoing"] as const) {
    const incoming = direction === "Incoming";
    const from = incoming ? client : account.email;
    const to = incoming ? account.email : client;
    const message = getMockMessage({
      id: direction,
      from,
      to,
      threadId: direction,
      subject: "Quote request",
      textPlain: "Can you send a quote?",
      textHtml: "",
    });
    const prepared = await prepareInboxDelivery({
      delivery: { account, provider, message, direction, timestamp },
      book,
      records: [],
      history: [],
      preview: true,
      learning: false,
      logger: createTestLogger(),
    });
    expect(prepared?.event.evidence?.context).toMatchObject({
      mailbox: account.email,
      current: { from, to, subject: "Quote request" },
    });
    events.push(prepared!.event);
  }
  vi.mocked(actionCompletion).mockImplementationOnce(
    async (_owner, _url, options) => {
      const { messages } = JSON.parse(String(options.body));
      const { items, rules } = JSON.parse(messages[1].content);
      expect(items).toHaveLength(2);
      expect(items[0]).toMatchObject({
        direction: "Incoming",
        text: { current: { from: client, to: account.email } },
      });
      expect(items[1]).toMatchObject({
        direction: "Outgoing",
        text: { current: { from: account.email, to: client } },
      });
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                results: [
                  { id: items[1].id, ruleIds: [rules[1].id] },
                  { id: items[0].id, ruleIds: [rules[0].id] },
                ],
              }),
            },
          },
        ],
      });
    },
  );
  const steps = await planEvents(
    "sandbox",
    book,
    events,
    timestamp.getTime(),
    true,
  );
  expect(steps.map((s) => [s.item.direction, s.action.label])).toEqual([
    ["Incoming", labels[0]],
    ["Outgoing", labels[1]],
  ]);
  expect(actionCompletion).toHaveBeenCalledTimes(1);
});
