import {
  mkdtemp,
  rename,
  rm,
  writeFile,
  readFile,
  unlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { fileProjection } from "./file-projection";

it("shares a derived index until a source is replaced, created, removed or owned by another user", async () => {
  const folder = await mkdtemp(join(tmpdir(), "workspace-index-"));
  try {
    const a = join(folder, "directory"),
      b = join(folder, "phone"),
      c = join(folder, "update");
    const sources = [a, b];
    const load = vi.fn(async (owner: string) => {
      const names = await Promise.all(
        sources.map((path) => readFile(path, "utf8").catch(() => "-")),
      );
      return `${owner}:${names.join("/")}`;
    });
    const lookup = fileProjection(load);
    await writeFile(a, "Alice");
    expect(
      await Promise.all([lookup("one", sources), lookup("one", sources)]),
    ).toEqual(["one:Alice/-", "one:Alice/-"]);
    expect(load).toHaveBeenCalledOnce();
    await writeFile(c, "Carol");
    await rename(c, a);
    expect(await lookup("one", sources)).toBe("one:Carol/-");
    await writeFile(b, "Jo");
    expect(await lookup("one", sources)).toBe("one:Carol/Jo");
    await unlink(b);
    expect(await lookup("one", sources)).toBe("one:Carol/-");
    expect(await lookup("two", sources)).toBe("two:Carol/-");
    expect(load).toHaveBeenCalledTimes(5);
    load.mockRejectedValueOnce(new Error("busy"));
    await expect(lookup("three", sources)).rejects.toThrow("busy");
    expect(await lookup("three", sources)).toBe("three:Carol/-");
  } finally {
    expect(dirname(folder)).toBe(resolve(tmpdir()));
    await rm(folder, { recursive: true, force: true });
  }
});
