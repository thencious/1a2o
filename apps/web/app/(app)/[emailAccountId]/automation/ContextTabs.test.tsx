/** @vitest-environment jsdom */
import React, { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { stubResizeObserver } from "@/__tests__/resize-observer";
import {
  type PromptSettings,
  workflowSchema,
} from "@/utils/automation/workspace";
import { PromptControls } from "./PromptControls";

vi.stubGlobal("React", React);
stubResizeObserver();
vi.mock("@/hooks/useAccounts", () => ({
  useAccounts: () => ({
    data: {
      emailAccounts: [
        { id: "a", email: "private@example.org" },
        { id: "b", email: "work@example.org" },
      ],
    },
  }),
}));
afterEach(cleanup);

function form(initial: PromptSettings = { scope: "thread", historyLimit: 8 }) {
  let stored = initial;
  function Editor() {
    const [settings, set] = useState(initial);
    return (
      <PromptControls
        source="messages"
        settings={settings}
        change={(patch) => {
          stored = { ...settings, ...patch };
          set(stored);
        }}
      />
    );
  }
  render(<Editor />);
  const more = screen.getByRole("button", { name: "More options for prompt" });
  fireEvent.click(more);
  return {
    more,
    settings: () => stored,
    links: () => workflowSchema.shape.context.parse(stored.context),
  };
}
const click = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const set = (name: string, value: string, index = 0) =>
  fireEvent.change(screen.getAllByLabelText(name)[index], {
    target: { value },
  });

it("keeps the source range independent of full record counts, mailbox and grouped filters", () => {
  const { more, links, settings } = form();
  click("Mail");
  const mail = within(screen.getByRole("group", { name: "Mail context" }));
  expect(mail.queryByRole("option", { name: /This |Current / })).toBeNull();
  set("Mail count", "2");
  set("Context mailbox", "b");
  click("Add Mail filter");
  set("Filter field", "title");
  expect(mail.getByRole("option", { name: "Subject" })).toBeTruthy();
  const input = mail.getByLabelText<HTMLInputElement>("Filter value");
  expect(
    Array.from(input.list?.options ?? [], (option) => option.value),
  ).toContain("{sender}");
  fireEvent.click(more);
  expect(more.getAttribute("aria-expanded")).toBe("true");
  set("Filter value", "Invoice");
  click("AND NOT");
  set("Filter field", "text", 1);
  set("Filter value", "void", 1);
  click("OR");
  set("Filter field", "sender", 2);
  set("Comparison", "equals", 2);
  set("Filter value", "{sender}", 2);
  click("Notes");
  set("Notes count", "207");
  click("Calendars");
  set("Days back", "0");
  set("Days ahead", "91");
  fireEvent.click(more);
  expect(more.getAttribute("aria-expanded")).toBe("false");
  expect(settings()).toMatchObject({ scope: "thread", historyLimit: 8 });
  expect(links()).toEqual([
    {
      tab: "mail",
      mailboxId: "b",
      limit: 2,
      filters: [
        { field: "title", operator: "contains", value: "Invoice" },
        { field: "text", operator: "contains", value: "void", join: "andNot" },
        { field: "sender", operator: "equals", value: "{sender}", join: "or" },
      ],
    },
    { tab: "notes", limit: 207 },
    { tab: "calendars", limit: 5, calendarDays: { past: 0, ahead: 91 } },
  ]);
  fireEvent.click(more);
  click("Remove Mail filter 1");
  expect(links()?.[0]).toMatchObject({
    filters: [
      { join: "andNot", field: "text" },
      { join: "or", field: "sender" },
    ],
  });
  click("Remove Notes context");
  expect(links()).toHaveLength(2);
});
it("leaves saved previews unchanged until explicitly upgraded and restores their edited settings", () => {
  const { links } = form({ context: ["mail"] });
  expect(links()).toEqual(["mail"]);
  expect(screen.queryByLabelText("Mail count")).toBeNull();
  click("Use full content");
  set("Mail count", "4");
  set("Context mailbox", "a");
  const saved = links();
  cleanup();
  form({ context: saved });
  expect(screen.getByLabelText<HTMLInputElement>("Mail count").value).toBe("4");
  expect(
    screen.getByLabelText<HTMLSelectElement>("Context mailbox").value,
  ).toBe("a");
  expect(saved).toEqual([{ tab: "mail", limit: 4, mailboxId: "a" }]);
});
