import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ root: "", status: vi.fn() }));
vi.mock("@/utils/local-workspace", () => ({
  localWorkspaceRoot: () => mocks.root,
}));
vi.mock("./cloud-sync", () => ({ getCloudSyncStatus: mocks.status }));
import { streamSyncStatus } from "./sync-stream";

let abort: AbortController;
beforeEach(async () => {
  mocks.root = await mkdtemp(resolve(tmpdir(), "1a2o-stream-"));
  await mkdir(resolve(mocks.root, ".context/sync"), { recursive: true });
  abort = new AbortController();
  mocks.status.mockReset();
});
afterEach(async () => {
  abort.abort();
  await rm(mocks.root, { recursive: true, force: true });
});
const live = (revision: string) => ({
  enabled: true,
  live: true,
  running: true,
  origin: "https://private.example",
  workspaces: { tasks: { revision } },
  token: "must-not-appear",
});
it("publishes only status changes for the authenticated editor, then closes on abort", async () => {
  mocks.status.mockResolvedValue(live("first"));
  const response = streamSyncStatus("owner", abort.signal);
  expect(response.headers.get("Content-Type")).toContain("text/event-stream");
  const reader = response.body!.getReader();
  const read = async () =>
    new TextDecoder().decode((await reader.read()).value);
  const first = await read();
  expect(first).toContain('"revision":"first"');
  expect(first).not.toContain("must-not-appear");
  expect(mocks.status).toHaveBeenCalledWith("owner");
  const file = resolve(mocks.root, ".context/sync/status.json");
  await writeFile(file, "heartbeat");
  await vi.waitFor(() =>
    expect(mocks.status.mock.calls.length).toBeGreaterThan(1),
  );
  mocks.status.mockResolvedValue(live("changed"));
  await writeFile(file, "revision");
  expect(await read()).toContain('"revision":"changed"');
  abort.abort();
  expect((await reader.read()).done).toBe(true);
});
it("stops when the configuration belongs to another user", async () => {
  mocks.status.mockResolvedValue({ enabled: false });
  expect(
    (await streamSyncStatus("unrelated", abort.signal).body!.getReader().read())
      .done,
  ).toBe(true);
});
