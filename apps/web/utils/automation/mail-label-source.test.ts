import { describe, expect, it, vi } from "vitest";
import { mailLabelReader } from "./mail-labels";
import { mailObservations } from "./mail-event";
import { getMockMessage } from "@/__tests__/helpers";
import { type Workflow, matchesEvent, expand } from "./workspace";

vi.mock("server-only", () => ({}));
const rule: Workflow = {
  id: "r",
  name: "Billing",
  enabled: true,
  trigger: "mail.received",
  filters: [{ field: "labels", operator: "equals", value: "Billing" }],
  actions: [{ kind: "mail.star" }],
};
const labels = [
  { id: "Label_23", name: "Billing", type: "user" },
  { id: "category-42", name: "To Reply", type: "user" },
];
describe("mail label sources", () => {
  it("decodes names once for a whole poll and carries them through inbox, sent and template paths", async () => {
    const getLabels = vi.fn(async () => labels);
    const read = mailLabelReader({ getLabels }, [rule], "one");
    const mail = getMockMessage({
      labelIds: ["Label_23", "INBOX", "category-42", "To Reply"],
    });
    const [a, b] = await Promise.all([
      read(mail),
      read({ labelIds: ["category-42", "Marketing"] }),
    ]);
    expect(a).toEqual(["Billing", "INBOX", "To Reply"]);
    expect(b).toEqual(["To Reply", "Marketing"]);
    expect(getLabels).toHaveBeenCalledExactlyOnceWith({ includeHidden: true });
    const account = { id: "one", email: "me@example.test" };
    const [event] = mailObservations(mail, account, "Incoming", 500, a);
    expect(matchesEvent(rule, event.trigger, event.item)).toBe(true);
    expect(expand("Labels — {labels}", event.item)).toBe(
      "Labels — Billing, INBOX, To Reply",
    );
    for (const e of mailObservations(mail, account, "Outgoing", 500, b))
      expect(e.item.labels).toEqual(b);
  });
  it("doesn't read the provider for unrelated, disabled, empty or missing labels", async () => {
    const getLabels = vi.fn(async () => labels);
    const readers = [
      undefined,
      [],
      [{ ...rule, enabled: false }],
      [{ ...rule, mailboxId: "another" }],
      [{ ...rule, filters: [] }],
    ];
    for (const list of readers) {
      const read = mailLabelReader({ getLabels }, list, "one");
      expect(await read({ labelIds: ["Label_23"] })).toBeUndefined();
    }
    const read = mailLabelReader({ getLabels }, [rule], "one");
    expect(await read({ labelIds: [] })).toEqual([]);
    expect(await read({})).toBeUndefined();
    expect(getLabels).not.toHaveBeenCalled();
  });
  it("reads independent labels for each account, including conditions in an OR branch and templates", async () => {
    const shared: Workflow = {
      ...rule,
      filters: [{ field: "title", operator: "equals", value: "Hi" }],
      orTriggers: [{ trigger: "mail.sent", filters: rule.filters }],
    };
    const getLabels = vi
      .fn()
      .mockResolvedValueOnce(labels)
      .mockResolvedValueOnce([{ ...labels[0], name: "Sales" }]);
    const a = mailLabelReader({ getLabels }, [shared], "one");
    const b = mailLabelReader(
      { getLabels },
      [
        {
          ...rule,
          filters: [],
          actions: [{ kind: "notes.create", title: "{labels}" }],
        },
      ],
      "two",
    );
    const item = { labelIds: ["Label_23"] };
    expect(await a(item)).toEqual(["Billing"]);
    expect(await b(item)).toEqual(["Sales"]);
    expect(await a(item)).toEqual(["Billing"]);
    expect(getLabels).toHaveBeenCalledTimes(2);
  });
  it("retries the lookup on a new poll instead of treating failure as an empty list", async () => {
    const getLabels = vi
      .fn()
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce(labels);
    const poll = () =>
      mailLabelReader({ getLabels }, [rule], "one")({ labelIds: ["Label_23"] });
    await expect(poll()).rejects.toThrow("Offline");
    expect(await poll()).toEqual(["Billing"]);
  });
});
