// @vitest-environment jsdom

import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MailEngineRuntime } from "./MailEngineHost";

const mocks = vi.hoisted(() => ({
  account: { emailAccountId: "account-1", provider: "" },
  desktopIpc: false,
  status: {
    data: {
      emailAccounts: [] as {
        id: string;
        account: { disconnectedAt: string | null };
      }[],
    },
    error: undefined as Error | undefined,
  },
  retainAccounts: vi.fn().mockResolvedValue(undefined),
  requestSync: vi.fn().mockResolvedValue(undefined),
  createBrowserMailEngine: vi.fn(),
  startDesktopIpcMailClient: vi.fn(),
  close: vi.fn(),
}));

vi.mock("next/navigation", () => ({ usePathname: () => "/account-1/mail" }));
vi.mock("@/providers/EmailAccountProvider", () => ({
  useAccount: () => mocks.account,
}));
vi.mock("@/env", () => ({ env: {} }));
vi.mock("@/utils/mail-engine/create-browser-engine", () => ({
  createBrowserMailEngine: mocks.createBrowserMailEngine,
}));
vi.mock("@/utils/mail-engine/desktop-ipc", () => ({
  hasDesktopMailEngineIpc: () => mocks.desktopIpc,
  startDesktopIpcMailClient: mocks.startDesktopIpcMailClient,
}));
vi.mock("@/utils/mail-engine/worker-protocol", () => ({
  browserMailEngineCapabilities: () => ({
    worker: true,
    locks: true,
    opfs: true,
  }),
}));
vi.mock("@/hooks/useAccounts", () => ({
  useAccounts: () => mocks.status,
}));
vi.mock("@/utils/mail-engine/follow-mailbox-changes", () => ({
  followMailboxChanges: () => () => {},
}));

describe("mail engine account lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.account = { emailAccountId: "account-1", provider: "" };
    mocks.desktopIpc = false;
    mocks.status = { data: { emailAccounts: [] }, error: undefined };
    mocks.close.mockResolvedValue(undefined);
    mocks.createBrowserMailEngine.mockImplementation(async () => ({
      close: mocks.close,
      retainAccounts: mocks.retainAccounts,
      requestSync: mocks.requestSync,
    }));
    mocks.startDesktopIpcMailClient.mockResolvedValue(undefined);
    vi.stubGlobal("BroadcastChannel", undefined);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("never prunes mail on an empty or failed account read and syncs a reconnected mailbox", async () => {
    mocks.account.provider = "google";
    const shell = () => <MailEngineRuntime>{null}</MailEngineRuntime>;
    const view = render(shell());
    await waitFor(() =>
      expect(mocks.createBrowserMailEngine).toHaveBeenCalledOnce(),
    );
    expect(mocks.retainAccounts).not.toHaveBeenCalled();
    const account = {
      id: "account-2",
      account: { disconnectedAt: "2025-01-01" },
    };
    mocks.status = {
      data: { emailAccounts: [account] },
      error: new Error("offline"),
    };
    view.rerender(shell());
    expect(mocks.retainAccounts).not.toHaveBeenCalled();
    mocks.status = { data: { emailAccounts: [account] }, error: undefined };
    view.rerender(shell());
    expect(mocks.retainAccounts).toHaveBeenCalledWith([
      "account-1",
      "account-2",
    ]);
    mocks.status = {
      data: {
        emailAccounts: [{ ...account, account: { disconnectedAt: null } }],
      },
      error: undefined,
    };
    view.rerender(shell());
    expect(mocks.requestSync).toHaveBeenCalledWith(["account-2"]);
    expect(mocks.createBrowserMailEngine).toHaveBeenCalledOnce();
  });

  it.each([
    false,
    true,
  ])("starts exactly once after the provider resolves (desktop: %s)", async (desktop) => {
    mocks.desktopIpc = desktop;
    const start = desktop
      ? mocks.startDesktopIpcMailClient
      : mocks.createBrowserMailEngine;
    const view = render(<MailEngineRuntime>{null}</MailEngineRuntime>);
    await act(async () => {});
    expect(start).not.toHaveBeenCalled();

    mocks.account = { emailAccountId: "account-1", provider: "google" };
    view.rerender(<MailEngineRuntime>{null}</MailEngineRuntime>);
    await waitFor(() => expect(start).toHaveBeenCalledOnce());
    view.rerender(<MailEngineRuntime>{null}</MailEngineRuntime>);
    expect(start).toHaveBeenCalledOnce();
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: "account-1", provider: "google" }),
    );
    expect(mocks.close).not.toHaveBeenCalled();
  });

  it.each([
    "google",
    "microsoft",
  ])("closes the old browser engine and starts the switched %s account", async (provider) => {
    mocks.account.provider = "google";
    const view = render(<MailEngineRuntime>{null}</MailEngineRuntime>);
    await waitFor(() =>
      expect(mocks.createBrowserMailEngine).toHaveBeenCalledOnce(),
    );

    mocks.account = { emailAccountId: "account-2", provider };
    view.rerender(<MailEngineRuntime>{null}</MailEngineRuntime>);
    await waitFor(() =>
      expect(mocks.createBrowserMailEngine).toHaveBeenCalledTimes(2),
    );
    expect(mocks.close).toHaveBeenCalledOnce();
    expect(mocks.createBrowserMailEngine).toHaveBeenLastCalledWith(
      expect.objectContaining({ accountId: "account-2", provider }),
    );
  });
});
