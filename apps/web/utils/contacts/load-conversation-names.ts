import "server-only";
import type { Account } from "@beeper/desktop-api/resources/accounts/accounts";
import {
  conversationNameResolver,
  messagingAccountContacts,
} from "./conversation-names";
import { contactDirectory } from "./directory";

export async function loadConversationNames(
  userId: string,
  accountRequest: Promise<Account[]>,
) {
  const [accounts, directory] = await Promise.all([
    accountRequest,
    contactDirectory(userId).catch(() => ({ accounts: [] })),
  ]);
  return {
    accounts,
    displayName: conversationNameResolver(
      directory.accounts,
      messagingAccountContacts(accounts),
    ),
  };
}
