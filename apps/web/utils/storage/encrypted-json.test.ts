import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readEncryptedJson, writeEncryptedJson } from "./encrypted-json";
import { atomicWrite } from "./files.mjs";

vi.mock("@/utils/encryption", () => ({
  encryptToken: (value: string) =>
    `v1:${Buffer.from(value).toString("base64")}`,
  decryptToken: (value: string) =>
    value.startsWith("v1:")
      ? Buffer.from(value.slice(3), "base64").toString()
      : value,
}));

let base: string;
beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "workspace-files-"));
});

afterEach(async () => {
  expect(dirname(base)).toBe(resolve(tmpdir()));
  await rm(base, { recursive: true, force: true });
});

it("distinguishes absent, invalid, legacy and encrypted files", async () => {
  const path = join(base, "snapshot.json");
  expect(await readEncryptedJson(path)).toBeUndefined();
  await writeFile(path, '{"text":"legacy"}');
  await expect(readEncryptedJson(path)).rejects.toThrow("encrypted");
  expect(await readEncryptedJson(path, { allowLegacy: true })).toEqual({
    text: "legacy",
  });
  await writeEncryptedJson(path, { text: "private" });
  expect(await readFile(path, "utf8")).not.toContain("private");
  expect(await readEncryptedJson(path)).toEqual({ text: "private" });
  await writeFile(path, "v1:bnVsbA==");
  await expect(readEncryptedJson(path)).rejects.toThrow("snapshot");
  await writeFile(path, "v1:broken");
  await expect(readEncryptedJson(path)).rejects.toThrow();
});

it("removes temporary files after a failed replacement", async () => {
  const destination = join(base, "directory");
  await mkdir(destination);
  await expect(
    atomicWrite(destination, "cannot overwrite directory"),
  ).rejects.toThrow();
  expect(await readdir(base)).toEqual(["directory"]);
});
