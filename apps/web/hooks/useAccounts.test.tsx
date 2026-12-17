// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import { swrFetcher } from "@/providers/swr-fetcher";
import { EMAIL_ACCOUNTS_KEY, useAccounts } from "./useAccounts";

vi.mock("@/providers/swr-fetcher", () => ({ swrFetcher: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("shared account list", () => {
  it("joins a concurrent read and refreshes both subscribers after reconnection", async () => {
    const initial = Promise.withResolvers<unknown>();
    const request = vi.mocked(swrFetcher);
    request.mockReturnValueOnce(initial.promise);
    const { result } = renderHook(
      () => ({
        sidebar: useAccounts(),
        warnings: useAccounts(true, true),
      }),
      { wrapper: AccountsCache },
    );
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(EMAIL_ACCOUNTS_KEY);

    const disconnected = {
      emailAccounts: [
        { id: "first", account: { disconnectedAt: "2026-11-16T00:00:00Z" } },
      ],
    };
    initial.resolve(disconnected);
    await waitFor(() => {
      expect(result.current.sidebar.data).toEqual(disconnected);
      expect(result.current.warnings.data).toBe(result.current.sidebar.data);
    });

    const connected = {
      emailAccounts: [{ id: "first", account: { disconnectedAt: null } }],
    };
    request.mockResolvedValueOnce(connected);
    await act(async () => {
      await result.current.warnings.mutate();
    });
    expect(request).toHaveBeenCalledTimes(2);
    expect(result.current.sidebar.data).toEqual(connected);
    expect(result.current.warnings.data).toBe(result.current.sidebar.data);
  });

  it("does not read mailbox data for a disabled subscriber", () => {
    renderHook(() => useAccounts(false, true), { wrapper: AccountsCache });
    expect(swrFetcher).not.toHaveBeenCalled();
  });
});

function AccountsCache({ children }: { children: ReactNode }) {
  return (
    <SWRConfig value={{ provider: () => new Map() }}>{children}</SWRConfig>
  );
}
