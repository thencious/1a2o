import { expect, it, vi } from "vitest";
import { createQueuedSqliteDriver } from "./driver";

it("reuses hot statements, discards failed ones and bounds retained SQLite resources", async () => {
  const finish = vi.fn();
  const prepare = vi.fn((sql: string) => ({
    execute: () => 1,
    query: () => {
      if (sql === "bad") throw new Error("bad query");
      return [];
    },
    close: finish,
  }));
  const close = vi.fn();
  const driver = createQueuedSqliteDriver({ prepare, close, exec: vi.fn() });
  await driver.write(async (tx) => {
    for (let i = 0; i < 200; i++)
      await tx.execute("update mail set read=1 where id=?", [i]);
    expect(prepare).toHaveBeenCalledTimes(1);
    await expect(tx.query("bad")).rejects.toThrow("bad query");
    await expect(tx.query("bad")).rejects.toThrow("bad query");
    expect(prepare).toHaveBeenCalledTimes(3);
    expect(finish).toHaveBeenCalledTimes(2);
    for (let i = 0; i < 256; i++) await tx.query(`select ${i}`);
    expect(finish.mock.calls.length).toBeGreaterThan(2);
  });
  await driver.close();
  await driver.close();
  expect(close).toHaveBeenCalledOnce();
  expect(finish).toHaveBeenCalledTimes(prepare.mock.calls.length);
});
