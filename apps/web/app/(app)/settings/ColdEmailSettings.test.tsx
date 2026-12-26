/** @vitest-environment jsdom */
import React from "react";
import { SWRConfig } from "swr";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ColdEmailSettings, MailRuleSettings } from "./ColdEmailSettings";

vi.stubGlobal("React", React);
const { save } = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("@/utils/actions/email-account-cookie", () => ({}));
vi.mock("@/components/Toast", () => ({ toastError: vi.fn() }));
vi.mock("@/providers/EmailAccountProvider", () => ({
  useAccount: () => ({ emailAccountId: "first" }),
}));
vi.mock("@/utils/actions/rule", () => ({ setColdEmailSettingAction: save }));
vi.mock("next-safe-action/hooks", () => ({
  useAction: (
    action: (input: unknown) => void,
    options: { onSettled: () => Promise<void> },
  ) => ({
    execute: async (input: unknown) => {
      action(input);
      await options.onSettled();
    },
    isPending: false,
  }),
}));
afterEach(() => {
  cleanup();
  save.mockReset();
});
function setup(present = true) {
  let record = present ? { enabled: true, archive: false } : null;
  const fetcher = async ([, id]: [string, string]) => {
    const value = id === "first" ? record : { enabled: false, archive: false };
    if (!value) return [];
    return [
      {
        id,
        systemType: "COLD_EMAIL",
        updatedAt: new Date(1000),
        enabled: value.enabled,
        actions: [
          { type: "LABEL" },
          ...(value.archive ? [{ type: "ARCHIVE" }] : []),
        ],
      },
    ];
  };
  save.mockImplementation(
    (id: string, input: { setting: string; enabled: boolean }) => {
      if (id !== "first") throw new Error("Unexpected mailbox");
      if (input.setting === "label")
        record = { enabled: input.enabled, archive: record?.archive ?? false };
      else if (record) record.archive = input.enabled;
    },
  );
  render(
    <SWRConfig
      value={{ provider: () => new Map(), fetcher, dedupingInterval: 0 }}
    >
      <MailRuleSettings emailAccountId="first" />
      <div data-testid="settings">
        <ColdEmailSettings emailAccountId="first" />
      </div>
      <div data-testid="other">
        <ColdEmailSettings emailAccountId="second" />
      </div>
    </SWRConfig>,
  );
}
it("links to the selected mailbox and mirrors both switches across both screens", async () => {
  setup();
  expect(
    screen.getByRole("link", { name: "Settings" }).getAttribute("href"),
  ).toBe("/settings?section=mail&mailAccount=first");
  const rules = within(screen.getByRole("region", { name: "Settings" }));
  const settings = within(screen.getByTestId("settings"));
  const other = within(screen.getByTestId("other"));
  const toggle = (view: typeof rules, name: string) =>
    view.getByRole("switch", { name });
  const label = "Detect cold email";
  const archive = "Archive cold email";
  await rules.findByRole("switch", { name: archive });
  expect(rules.getByText(label)).toBeTruthy();
  expect(settings.getByText(label)).toBeTruthy();
  fireEvent.click(toggle(rules, archive));
  await waitFor(() =>
    expect(toggle(settings, archive).getAttribute("aria-checked")).toBe("true"),
  );
  fireEvent.click(toggle(settings, label));
  await waitFor(() =>
    expect(toggle(rules, label).getAttribute("aria-checked")).toBe("false"),
  );
  expect(toggle(rules, archive).hasAttribute("disabled")).toBe(true);
  expect(toggle(rules, archive).getAttribute("aria-checked")).toBe("true");
  fireEvent.click(toggle(rules, label));
  await waitFor(() =>
    expect(toggle(settings, archive).hasAttribute("disabled")).toBe(false),
  );
  fireEvent.click(toggle(settings, archive));
  await waitFor(() =>
    expect(toggle(rules, archive).getAttribute("aria-checked")).toBe("false"),
  );
  expect(toggle(other, label).getAttribute("aria-checked")).toBe("false");
  expect(save).toHaveBeenCalledTimes(4);
  expect(save).toHaveBeenCalledWith("first", {
    ruleId: "first",
    updatedAt: new Date(1000),
    setting: "archive",
    enabled: true,
  });
});
it("starts a new mailbox with archiving off and enables only the requested label", async () => {
  setup(false);
  const settings = within(screen.getByTestId("settings"));
  const label = await settings.findByRole("switch", {
    name: "Detect cold email",
  });
  expect(label.getAttribute("aria-checked")).toBe("false");
  expect(
    settings
      .getByRole("switch", { name: "Archive cold email" })
      .hasAttribute("disabled"),
  ).toBe(true);
  fireEvent.click(label);
  expect(save).toHaveBeenCalledWith("first", {
    create: true,
    setting: "label",
    enabled: true,
  });
  await waitFor(() =>
    expect(
      settings
        .getByRole("switch", { name: "Archive cold email" })
        .hasAttribute("disabled"),
    ).toBe(false),
  );
});
