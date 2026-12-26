import { it, expect, vi } from "vitest";
import { updateSavedContacts } from "./local-store";
import {
  readEncryptedJson,
  writeEncryptedJson,
} from "@/utils/storage/encrypted-json";
vi.mock("server-only", () => ({}));
vi.mock("@/utils/storage/encrypted-json", () => ({
  readEncryptedJson: vi.fn(),
  writeEncryptedJson: vi.fn(),
}));
vi.mock("./files", () => ({
  contactFiles: { saved: () => "/fixture/contacts" },
}));
vi.mock("@/utils/storage/files.mjs", () => ({
  runInSequence: (_key: string, fn: () => unknown) => fn(),
}));

it("orders contact changes by actual edits and preserves timestamps on unrelated or repeated saves", async () => {
  vi.mocked(readEncryptedJson).mockResolvedValue([
    { id: "keep", name: "Alex", lastEditedAt: 1 },
    { id: "edit", name: "Lin", lastEditedAt: 2 },
  ]);
  const before = Date.now();
  const { contacts } = await updateSavedContacts("u", async (list) => {
    list[1].email = "lin@example.org";
    return { contacts: [...list, { id: "new", name: "Sam", lastEditedAt: 0 }] };
  });
  expect(contacts[0].lastEditedAt).toBe(1);
  expect(contacts[1].lastEditedAt).toBeGreaterThanOrEqual(before);
  expect(contacts[2].lastEditedAt).toBeGreaterThanOrEqual(before);
  expect(writeEncryptedJson).toHaveBeenCalledWith(
    "/fixture/contacts",
    contacts,
  );
});
