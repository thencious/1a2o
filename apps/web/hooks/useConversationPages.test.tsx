// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { SWRConfig } from "swr";
import { afterEach, expect, it, vi } from "vitest";
import { useConversationPages } from "./useConversationPages";

afterEach(() => vi.unstubAllGlobals());

it("keeps cached conversations visible through an outage and accepts fresh data after reconnect", async () => {
  const cache = new Map();
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <SWRConfig value={{ provider: () => cache, dedupingInterval: 0 }}>
        {children}
      </SWRConfig>
    );
  }
  const page = (preview: string) =>
    Response.json({ items: [{ id: "chat", preview }], hasMore: false });
  const fetch = vi.fn().mockResolvedValueOnce(page("Cached"));
  vi.stubGlobal("fetch", fetch);
  const view = renderHook(
    (enabled: boolean) => useConversationPages({ enabled }),
    { initialProps: true, wrapper },
  );
  await waitFor(() =>
    expect(view.result.current.conversations[0]?.preview).toBe("Cached"),
  );
  view.rerender(false);
  expect(view.result.current.conversations[0]?.preview).toBe("Cached");
  expect(fetch).toHaveBeenCalledOnce();
  fetch.mockResolvedValueOnce(page("Updated"));
  view.rerender(true);
  expect(view.result.current.conversations[0]?.preview).toBe("Cached");
  await waitFor(() =>
    expect(view.result.current.conversations[0]?.preview).toBe("Updated"),
  );
  view.unmount();
});
