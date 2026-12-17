import "server-only";
import {
  cachedBeeperContacts,
  syncBeeperContacts,
} from "@/utils/beeper/contacts";
import { syncLinkedInContacts } from "@/utils/linkedin/contacts";
import { contactDirectory } from "./directory";
import { syncEmailContacts } from "./email-sync";

// Only opening Contacts can populate an empty cache. Name lookups in messages,
// notifications and rules are strictly local.
export function initializeContactDirectory(userId: string) {
  return contactDirectory(userId, {
    beeper: cachedBeeperContacts(userId).then(
      (saved) => saved ?? syncBeeperContacts(userId),
    ),
    email: syncEmailContacts(userId),
  });
}

export async function refreshContactSources(userId: string) {
  const results = await Promise.allSettled([
    syncEmailContacts(userId, true),
    syncBeeperContacts(userId),
    syncLinkedInContacts(userId, true),
  ]);
  return results.map((result) => ({
    refreshed: result.status === "fulfilled",
  }));
}
