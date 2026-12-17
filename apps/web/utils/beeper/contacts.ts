import "server-only";
import { contactFiles } from "@/utils/contacts/files";
import {
  readEncryptedJson,
  writeEncryptedJson,
} from "@/utils/storage/encrypted-json";
import { shareInFlight } from "@/utils/storage/operations";
import { SafeError } from "@/utils/error";
import { assertBeeperOwner, beeperInbox } from "./connection";
import { collectAccountContacts } from "./contact-pagination";
import type { ContactAccount, ContactsSnapshot } from "./contact-types";

export async function cachedBeeperContacts(
  userId: string,
): Promise<ContactsSnapshot | null> {
  assertBeeperOwner(userId);
  try {
    const value = await readEncryptedJson<{
      owner: string;
      snapshot: ContactsSnapshot;
    }>(contactFiles.beeper());
    return value?.owner === userId ? value.snapshot : null;
  } catch {
    throw new SafeError(
      "The saved contacts could not be read securely. Refresh contacts to rebuild the cache.",
    );
  }
}

export const syncBeeperContacts = shareInFlight(
  async (userId: string): Promise<ContactsSnapshot> => {
    assertBeeperOwner(userId);
    const { client } = await beeperInbox(userId);
    const previous = await cachedBeeperContacts(userId).catch(() => null);
    let accounts: Awaited<ReturnType<typeof client.accounts.list>>;
    try {
      accounts = await client.accounts.list();
    } catch {
      throw new SafeError(
        "Could not read messaging accounts. Open Beeper and check the connection in Messages settings.",
      );
    }
    const results: ContactAccount[] = [];
    for (const account of accounts) {
      const saved = previous?.accounts.find(
        (item) => item.id === account.accountID,
      );
      const base = {
        id: account.accountID,
        name: account.user.fullName || account.user.username || "Account",
        network: account.network || account.bridge.type,
      };
      try {
        const result = await collectAccountContacts((cursor) =>
          client.accounts.contacts.list(account.accountID, {
            limit: 200,
            direction: "before",
            cursor,
          }),
        );
        results.push({
          ...base,
          ...result,
          fetchedAt: new Date().toISOString(),
        });
      } catch {
        results.push({
          ...base,
          contacts: saved?.contacts ?? [],
          pages: saved?.pages ?? 0,
          fetchedAt: saved?.fetchedAt ?? null,
          error:
            "Could not finish reading this account's contacts. Any previously saved contacts are shown. Check Beeper, then refresh.",
        });
      }
    }
    const snapshot = { updatedAt: new Date().toISOString(), accounts: results };
    await writeEncryptedJson(contactFiles.beeper(), {
      owner: userId,
      snapshot,
    });
    return snapshot;
  },
  (userId) => userId,
);
