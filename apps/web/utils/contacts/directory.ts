import "server-only";
import { cachedBeeperContacts } from "@/utils/beeper/contacts";
import { linkedInContactsStatus } from "@/utils/linkedin/contacts";
import { readEmailContactSnapshot } from "./email-store";
import type {
  ContactAccount,
  ContactsSnapshot,
} from "@/utils/beeper/contact-types";
import { savedContacts } from "./local-store";
import { localContactAccount } from "./conversation-extraction";
import { normalizeContactIdentities } from "./identities";

export async function contactDirectory(
  userId: string,
  sources?: {
    beeper: Promise<ContactsSnapshot | null>;
    email: Promise<ContactAccount[]>;
  },
): Promise<ContactsSnapshot> {
  const [beeper, linkedIn, email, saved] = await Promise.all([
    (sources?.beeper ?? cachedBeeperContacts(userId)).catch(() => null),
    linkedInContactsStatus(userId),
    sources?.email ??
      readEmailContactSnapshot(userId).then(
        (snapshot) => snapshot?.accounts ?? [],
      ),
    savedContacts(userId),
  ]);
  return {
    updatedAt:
      beeper?.updatedAt ?? linkedIn.lastSyncAt ?? new Date().toISOString(),
    accounts: [
      ...(beeper?.accounts ?? []),
      ...(linkedIn.account ? [linkedIn.account] : []),
      ...email,
      ...(saved.length ? [localContactAccount(saved)] : []),
    ].map((account) => ({
      ...account,
      contacts: account.contacts.map(normalizeContactIdentities),
    })),
  };
}
