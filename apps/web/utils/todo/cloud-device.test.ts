import { beforeEach, afterEach, it, expect, vi } from "vitest";
const mocks = vi.hoisted(() => ({ connection: vi.fn(), fetch: vi.fn() }));
vi.mock("./cloud-sync", () => ({ getCloudSyncConnection: mocks.connection }));
import { getCloudDeviceConnection, revokeCloudDevice } from "./cloud-device";
const config = {
  url: "https://host.example",
  namespace: "example",
  key: "sample",
  token: "example",
  events: true,
};
beforeEach(() => {
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.fetch.mockReset().mockResolvedValue({ ok: true });
  mocks.connection.mockReset().mockResolvedValue(config);
});
afterEach(() => {
  vi.unstubAllGlobals();
});
it("shares a registration across editors, reissues on move and discards on disconnect", async () => {
  const get = () => getCloudDeviceConnection("owner", "primary");
  const [first, second] = await Promise.all([get(), get()]);
  expect(first).toEqual(second);
  expect(first?.events).toBe(true);
  expect(first?.token).not.toEqual(config.token);
  await get();
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
  mocks.connection.mockResolvedValue({
    ...config,
    url: "https://second.example",
    token: "different",
  });
  const changed = await get();
  expect(changed?.token).not.toBe(first?.token);
  expect(changed?.url).toBe("https://second.example");
  expect(mocks.fetch).toHaveBeenCalledTimes(2);
  await revokeCloudDevice("owner", "primary");
  expect(mocks.fetch.mock.calls[2][1].method).toBe("DELETE");
  mocks.fetch.mockResolvedValueOnce({ ok: false });
  await expect(get()).rejects.toThrow();
  await get();
  expect(mocks.fetch).toHaveBeenCalledTimes(5);
});
