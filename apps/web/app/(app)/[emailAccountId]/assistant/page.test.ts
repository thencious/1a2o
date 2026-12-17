import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkUserOwnsEmailAccount } from "@/utils/email-account";
import AssistantPage from "./page";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";

// Exercise the server component inside its real retained-route wrapper.
function openAssistant() {
  return renderToReadableStream(
    createElement(AssistantPage, {
      params: Promise.resolve({ emailAccountId: "account-1" }),
    }),
    { onError: () => {} },
  );
}

vi.mock("@/utils/email-account", () => ({
  checkUserOwnsEmailAccount: vi.fn(),
}));
vi.mock("@/app/(app)/[emailAccountId]/PermissionsCheck", () => ({
  PermissionsCheck: () => null,
}));
vi.mock("@/providers/EmailLabelsProvider", () => ({
  EmailLabelsProvider: () => null,
}));
vi.mock("@/components/assistant-chat/chat", () => ({ Chat: () => null }));

describe("AssistantPage access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(checkUserOwnsEmailAccount).mockResolvedValue(undefined);
  });

  it("allows direct chat for a mailbox owned by the user", async () => {
    await expect(openAssistant()).resolves.toBeDefined();
    expect(checkUserOwnsEmailAccount).toHaveBeenCalledWith({
      emailAccountId: "account-1",
    });
  });

  it.each([
    "Not authenticated",
    "redirect:/no-access",
  ])("preserves the access denial: %s", async (message) => {
    vi.mocked(checkUserOwnsEmailAccount).mockRejectedValue(new Error(message));
    await expect(openAssistant()).rejects.toThrow(message);
  });
});
