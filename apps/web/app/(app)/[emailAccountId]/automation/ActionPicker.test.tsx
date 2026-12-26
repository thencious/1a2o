/** @vitest-environment jsdom */
import { stubResizeObserver } from "@/__tests__/resize-observer";
import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { blankAction } from "@/utils/automation/examples";
import {
  actionsFor,
  actionGroups,
  type ActionGroup,
  domains,
  type Domain,
} from "@/utils/automation/workspace";
import { ActionPicker } from "./ActionPicker";

const availability = vi.hoisted(() => ({
  providers: ["google", "microsoft"],
  integrations: true,
}));

vi.mock("@/hooks/useAccounts", () => ({
  useAccounts: () => ({
    data: {
      emailAccounts: availability.providers.map((provider) => ({
        account: { provider },
      })),
    },
  }),
}));
vi.mock("@/hooks/useFeatureFlags", () => ({
  useIntegrationActionsEnabled: () => availability.integrations,
}));
vi.mock("@/env", () => ({
  env: {
    NEXT_PUBLIC_DELETE_EMAIL_ACTION_ENABLED: true,
    NEXT_PUBLIC_DIGEST_ENABLED: true,
    NEXT_PUBLIC_EMAIL_SEND_ENABLED: true,
    NEXT_PUBLIC_IS_RESEND_CONFIGURED: true,
    NEXT_PUBLIC_WEBHOOK_ACTION_ENABLED: true,
  },
}));

vi.stubGlobal("React", React);
stubResizeObserver();

afterEach(() => {
  cleanup();
  availability.providers = ["google", "microsoft"];
  availability.integrations = true;
});

function openPicker(source: Domain, value = blankAction(source).kind) {
  render(<ActionPicker source={source} value={value} onChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("combobox", { name: "Action type" }));
  return within(
    screen.getByRole("listbox", { name: "Destination tab" }),
  ).getAllByRole("option");
}

function values() {
  return Array.from(
    document.querySelectorAll<HTMLButtonElement>('button[data-col="actions"]'),
    (button) => button.value,
  );
}

describe("Shared action picker", () => {
  it.each(
    domains,
  )("shows every destination's complete menu from %s", (source) => {
    const tabs = openPicker(source);
    const groups = Object.keys(actionGroups) as ActionGroup[];
    expect(tabs.map((tab) => tab.getAttribute("value"))).toEqual(groups);
    for (const [i, tab] of tabs.entries()) {
      fireEvent.click(tab);
      expect(values(), groups[i]).toEqual(actionsFor(groups[i]));
    }
  });
  it("keeps an old selection readable without offering a disconnected integration or folder move to other rules", () => {
    availability.providers = ["google"];
    availability.integrations = false;
    openPicker("notes", "mail.move");
    const saved = values();
    expect(screen.getByRole("combobox").textContent).toContain(
      "Move to folder",
    );
    expect(saved).toContain("mail.archive");
    expect(saved).not.toContain("mail.move");
    expect(saved).not.toContain("mail.integration");
    cleanup();
    openPicker("mail");
    expect(values()).toEqual(saved);
  });
});
