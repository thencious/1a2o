import "server-only";
import { isDeepStrictEqual } from "node:util";
import { contactFiles } from "@/utils/contacts/files";
import {
  readEncryptedJson,
  writeEncryptedJson,
} from "@/utils/storage/encrypted-json";
import { runInSequence } from "@/utils/storage/files.mjs";
import type { BeeperContact } from "@/utils/beeper/contact-types";
import { normalizeContactIdentities } from "./identities";

export async function savedContacts(userId: string): Promise<BeeperContact[]> {
  const saved = await readEncryptedJson<BeeperContact[]>(
    contactFiles.saved(userId),
  );
  return saved?.map(normalizeContactIdentities) ?? [];
}

export async function updateSavedContacts<
  T extends { contacts: BeeperContact[] },
>(userId: string, update: (contacts: BeeperContact[]) => Promise<T>) {
  const file = contactFiles.saved(userId);
  return runInSequence(file, async () => {
    const current = await savedContacts(userId);
    const before = new Map(current.map((c) => [c.id, c]));
    // Some editors update their input in place. Keep the comparison copy
    // separate so a repeated /add does not promote an unchanged contact.
    const result = await update(structuredClone(current));
    const now = Date.now();
    for (const contact of result.contacts) {
      const prior = before.get(contact.id);
      if (!isDeepStrictEqual(prior, contact)) contact.lastEditedAt = now;
    }
    await writeEncryptedJson(file, result.contacts);
    return result;
  });
}
