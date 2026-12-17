import "server-only";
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
    const result = await update(await savedContacts(userId));
    await writeEncryptedJson(file, result.contacts);
    return result;
  });
}
