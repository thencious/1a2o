// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { NEXT_ACTION_NOT_FOUND_HEADER } from "next/dist/client/components/app-router-headers";
import { toast } from "sonner";
import { installStaleDeploymentReload } from "./stale-deployment";

vi.mock("sonner", () => ({ toast: { info: vi.fn(), error: vi.fn() } }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("stale action response", () => {
  it.each([
    "visible",
    "hidden",
  ] as const)("waits for an explicit reload when the window is %s", async (visibility) => {
    const response = new Response("Action not found", {
      status: 404,
      headers: { [NEXT_ACTION_NOT_FOUND_HEADER]: "1" },
    });
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(visibility);
    const reload = vi.fn();
    vi.stubGlobal("window", {
      fetch: vi.fn().mockResolvedValue(response),
      location: { reload },
    });
    installStaleDeploymentReload();
    expect(await window.fetch("/action")).toBe(response);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(reload).not.toHaveBeenCalled();
    const action = vi.mocked(toast.error).mock.calls[0][1]?.action;
    if (!action || typeof action !== "object" || !("onClick" in action))
      throw new Error("Missing reload action");
    expect(action.label).toBe("Reload");
    action.onClick({} as React.MouseEvent<HTMLButtonElement>);
    expect(reload).toHaveBeenCalledOnce();
  });
  it("leaves ordinary responses alone", async () => {
    const response = new Response("ok");
    const reload = vi.fn();
    vi.stubGlobal("window", {
      fetch: vi.fn().mockResolvedValue(response),
      location: { reload },
    });
    installStaleDeploymentReload();
    expect(await window.fetch("/action")).toBe(response);
    expect(reload).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});
