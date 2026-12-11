import { describe, expect, it, vi } from "vitest";
import { join } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";

const mocks = vi.hoisted(() => ({ root: "", accounts: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({
  env: { LOCAL_BEEPER_ENABLED: "true", LOCAL_BEEPER_OWNER_ID: "owner" },
}));
vi.mock("@/utils/local-workspace", () => ({
  localWorkspaceRoot: () => mocks.root,
}));
vi.mock("@/utils/encryption", () => ({
  encryptToken: () => "v1:fixture",
  decryptToken: () => "fixture",
}));
vi.mock("@beeper/desktop-api", () => ({
  default: class {
    accounts = { list: mocks.accounts };
  },
}));
import { beeperConnection, connectBeeper } from "./connection";
import {
  nativePreferences,
  saveNativePreferences,
} from "@/utils/native-messages/host";

describe("adding Beeper to a direct inbox", () => {
  it("keeps existing accounts visible on first link and preserves the selected view on token renewal", async () => {
    mocks.root = await mkdtemp(join(tmpdir(), "1a2o-connection-"));
    try {
      const direct = {
        owner: "owner",
        backend: "native" as const,
        groups: ["existing-dm"],
      };
      await saveNativePreferences(direct);
      mocks.accounts.mockRejectedValueOnce(new Error("offline"));
      await expect(connectBeeper("owner", "invalid")).rejects.toThrow(
        "Could not connect",
      );
      expect(await nativePreferences()).toEqual(direct);
      expect(await beeperConnection("owner")).toBeNull();

      mocks.accounts.mockResolvedValue([]);
      await connectBeeper("owner", "new");
      expect(await nativePreferences()).toEqual({
        ...direct,
        backend: "mixed",
      });
      expect((await beeperConnection("owner"))?.owner).toBe("owner");

      await saveNativePreferences(direct);
      await connectBeeper("owner", "replacement");
      expect(await nativePreferences()).toEqual(direct);
    } finally {
      await rm(mocks.root, { recursive: true, force: true });
    }
  });
});
