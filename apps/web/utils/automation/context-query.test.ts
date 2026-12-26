import { describe, expect, it } from "vitest";
import { contextForTrigger, contextQuery } from "./context-query";
import {
  domains,
  filterFields,
  supportsContextFilter,
  workflowSchema,
  ruleAction,
  type LinkedTab,
} from "./workspace";
import type { TriggerFilter } from "./trigger-logic";

const condition = (
  field: TriggerFilter["field"],
  value: string,
  join?: TriggerFilter["join"],
): TriggerFilter => ({ field, operator: "contains", value, join });

describe("shared linked context", () => {
  it.each(
    domains,
  )("stores %s filters at each prompt location and on an agent action", (tab) => {
    const context = [
      {
        tab,
        limit: 123,
        filters: [
          condition("title", "book"),
          condition("text", "draft", "andNot"),
          condition("title", "Hotel", "or"),
        ],
      },
    ];
    const action = ruleAction.parse({
      kind: "agents.draft",
      target: "thread",
      text: "Summarize",
      context,
      transform: { prompt: "Read more", context },
    });
    expect(action.context).toEqual(context);
    expect(action.transform?.context).toEqual(context);
    expect(
      workflowSchema.shape.context.parse(JSON.parse(JSON.stringify(context))),
    ).toEqual(context);
    const fields = Object.keys(filterFields);
    for (const field of fields) {
      const filter = { field, operator: "equals", value: "one" };
      const link = { tab, limit: 1, filters: [filter] };
      expect(
        workflowSchema.shape.context.safeParse([link]).success,
        field,
      ).toBe(supportsContextFilter(tab, field));
    }
  });

  it("retains bare tab names as previews, and rejects ambiguous, unsupported or invalid scope", () => {
    const schema = workflowSchema.shape.context;
    expect(schema.parse(["messages", "mail"])).toEqual(["messages", "mail"]);
    for (const spec of [
      ["mail", { tab: "mail", limit: 3 }],
      [{ tab: "mail", limit: 1, scope: "thread" }],
      [{ tab: "mail", limit: 0 }],
      [{ tab: "notes", limit: 1.5 }],
      [{ tab: "mail", limit: 2, mailboxId: "  " }],
      [{ tab: "tasks", limit: 2, mailboxId: "a" }],
      [{ tab: "notes", limit: 4, calendarDays: { past: 5, ahead: 7 } }],
      [{ tab: "calendars", limit: 3, calendarDays: { past: -1, ahead: 0 } }],
      [{ tab: "calendars", limit: 1, filters: [condition("text", " ")] }],
      [{ tab: "notes", limit: 1, filters: [condition("sender", "Alex")] }],
      [{ tab: "mail", limit: 1, filters: [condition("mailStage", "Live")] }],
    ])
      expect(schema.safeParse(spec).success).toBe(false);
  });

  it("intersects AND within a branch, unions OR and preserves uncertainty during prefiltering", () => {
    const query = contextQuery({
      tab: "mail",
      limit: 1,
      filters: [
        condition("account", "one"),
        condition("title", "Invoice", "and"),
        condition("text", "cancel", "andNot"),
        condition("account", "two", "or"),
        condition("sender", "Lin", "and"),
      ],
    });
    expect(query.possible({ account: "three" })).toBe(false);
    expect(query.possible({ account: "one" })).toBe(true);
    expect(
      query.matches({
        account: "one",
        title: "ＩＮＶＯＩＣＥ 123",
        text: "Open",
      }),
    ).toBe(true);
    expect(
      query.matches({ account: "one", title: "invoice", text: "Cancelled" }),
    ).toBe(false);
    expect(query.matches({ account: "two", sender: "lin" })).toBe(true);
    expect(query.matches({ account: "two", title: "invoice" })).toBe(false);
  });

  it("binds trigger references once and never broadens an exclusion whose value is unavailable", () => {
    const link: LinkedTab = {
      tab: "mail",
      limit: 2,
      filters: [
        condition("email", "{email}", "andNot"),
        condition("title", "{sender}", "or"),
      ],
    };
    const [bound] = contextForTrigger([link], {
      id: "1",
      title: "Unrelated",
      text: "",
      sender: "{title}",
    });
    const query = contextQuery(bound as LinkedTab);
    expect(
      query.matches({ title: "Unrelated", email: "other@example.org" }),
    ).toBe(false);
    expect(query.matches({ title: "{title}" })).toBe(true);
    expect(link.filters?.[1].value).toBe("{sender}");
    const [missing] = contextForTrigger([link], {
      id: "1",
      title: "",
      text: "",
    });
    expect(contextQuery(missing as LinkedTab).empty).toBe(true);
  });
  it("compares every profile including alternatives and missing metadata", () => {
    const query = contextQuery({
      tab: "contacts",
      limit: 2,
      filters: [
        { field: "email", operator: "equals", value: "a@b.org" },
        condition("network", "blocked", "andNot"),
      ],
    });
    expect(
      query.matches(
        {},
        { email: ["c@b.org", "A@B.ORG"], network: ["SMS", "Mail"] },
      ),
    ).toBe(true);
    expect(
      query.matches({}, { email: ["a@b.org"], network: ["SMS", "Blocked"] }),
    ).toBe(false);
    expect(query.matches({}, { email: ["a@b.org"], network: [] })).toBe(false);
  });
});
