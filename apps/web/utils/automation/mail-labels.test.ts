import { describe, it, expect, vi } from "vitest";
import { getMockMessage } from "@/__tests__/helpers";
import { mailObservations } from "./mail-event";
import {
  matchesEvent,
  triggers,
  workflowSchema,
  type Workflow,
  type RuleEvent,
} from "./workspace";
import { mailboxWorkflow } from "./mail-workflows";
import { ActionType, SystemType } from "@/generated/prisma/enums";
import type { RuleWithActions } from "@/utils/types";

vi.mock("server-only", () => ({}));

const sample: RuleEvent = {
  id: "a",
  title: "Receipt",
  text: "",
  labels: ["To Reply", "Accounts payable", "Travel"],
};
const check = {
  id: "match",
  name: "File",
  enabled: true,
  trigger: "mail.received",
  filters: [{ field: "labels", operator: "equals", value: "To Reply" }],
  actions: [{ kind: "mail.label", label: "Follow up" }],
} as const;
describe("mail labels are ordinary rule data", () => {
  it("emits just incoming or sent events without a separate status assessment", () => {
    const item = getMockMessage({ id: "m", threadId: "t" });
    const events = (dir: "Incoming" | "Outgoing") =>
      mailObservations(
        item,
        { id: "one", email: "work@example.com" },
        dir,
        3000,
      ).map((r) => r.trigger);
    expect(events("Incoming")).toEqual(["mail.received"]);
    expect(events("Outgoing")).toEqual(["mail.inbox", "mail.sent"]);
    expect(Object.keys(triggers)).not.toContain("mail.status");
    expect(
      workflowSchema.safeParse({
        ...check,
        trigger: "mail.status",
        filters: [],
      }).success,
    ).toBe(false);
    expect(
      workflowSchema.safeParse({
        ...check,
        filters: [],
        actions: [{ kind: "mail.label", label: "Flag", threadStatus: "FYI" }],
      }).success,
    ).toBe(false);
  });
  it.each([
    ["equals", "to REPLY", true],
    ["equals", "reply", false],
    ["equals", "travel", true],
    ["contains", "payable", true],
    ["starts", "To", true],
    ["ends", "travel", true],
    ["excludes", "payable", false],
    ["excludes", "outdoors", true],
    ["contains", "reply, Accounts", false],
  ] as const)("tests %s on individual labels with %s", (operator, value, hit) => {
    const rule = workflowSchema.parse({
      ...check,
      filters: [{ field: "labels", operator, value }],
    });
    expect(matchesEvent(rule, rule.trigger, sample)).toBe(hit);
    const negative: Workflow = {
      ...rule,
      filters: [{ ...rule.filters[0], join: "andNot" }],
    };
    expect(matchesEvent(negative, rule.trigger, sample)).toBe(!hit);
    expect(
      matchesEvent(negative, rule.trigger, { ...sample, labels: undefined }),
    ).toBe(false);
  });
  it("distinguishes a known empty list from unavailable metadata", () => {
    const negative = workflowSchema.parse({
      ...check,
      filters: [{ ...check.filters[0], join: "andNot" }],
    });
    expect(
      matchesEvent(negative, negative.trigger, { ...sample, labels: [] }),
    ).toBe(true);
    expect(
      matchesEvent(negative, negative.trigger, {
        ...sample,
        labels: undefined,
      }),
    ).toBe(false);
  });
  it("imports a renamed mailbox label with exactly the same action as any other category", () => {
    const rule = mailboxWorkflow({
      id: "tracked",
      name: "Next",
      emailAccountId: "account",
      enabled: true,
      automate: true,
      systemType: SystemType.TO_REPLY,
      instructions: "A request to reply",
      actions: [{ type: ActionType.LABEL, label: "Review" }],
    } as RuleWithActions);
    expect(rule?.actions).toEqual([{ kind: "mail.label", label: "Review" }]);
  });
});
