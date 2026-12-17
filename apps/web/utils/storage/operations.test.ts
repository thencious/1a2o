import { describe, expect, it } from "vitest";
import { runInSequence } from "./files.mjs";
import { shareInFlight } from "./operations";

describe("overlapping workspace operations", () => {
  it("serializes writes to one file in order and continues after a failed write", async () => {
    const first = Promise.withResolvers<void>();
    const order: number[] = [];
    const a = runInSequence("file-A", async () => {
      order.push(1);
      await first.promise;
      throw new Error("could not save");
    });
    const b = runInSequence("file-A", async () => order.push(2));
    const c = runInSequence("file-A", async () => order.push(3));
    await runInSequence("file-B", async () => order.push(4));
    expect(order).toEqual([1, 4]);
    first.resolve();
    await expect(a).rejects.toThrow("could not save");
    await Promise.all([b, c]);
    expect(order).toEqual([1, 4, 2, 3]);
  });

  it("shares one read per key only until it settles, even if it failed", async () => {
    let runs = 0;
    const read = shareInFlight(
      async (key: string) => {
        runs++;
        if (key === "bad") throw new Error("bad read");
        return key;
      },
      (key) => key,
    );
    const a = read("user A");
    expect(await Promise.all([a, read("user A"), read("user B")])).toEqual([
      "user A",
      "user A",
      "user B",
    ]);
    expect(runs).toBe(2);
    await read("user A");
    await expect(read("bad")).rejects.toThrow("bad read");
    await expect(read("bad")).rejects.toThrow("bad read");
    expect(runs).toBe(5);
  });
});
