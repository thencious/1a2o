import "server-only";
import type { Account } from "@beeper/desktop-api/resources/accounts/accounts";
import {
  indexContactNames,
  conversationNameResolver,
  messagingAccountContacts,
} from "./conversation-names";
import { contactDirectory } from "./directory";
import { contactFiles } from "./files";
import { fileProjection } from "@/utils/storage/file-projection";

const namesForOwner = fileProjection(async (userId) => {
  const directory = await contactDirectory(userId);
  return indexContactNames(directory.accounts);
});

export async function loadConversationNames(
  userId: string,
  accountRequest: Promise<Account[]>,
) {
  const [accounts, names] = await Promise.all([
    accountRequest,
    namesForOwner(
      userId,
      Object.values(contactFiles).map((path) => path(userId)),
    ).catch(() => []),
  ]);
  return {
    accounts,
    displayName: conversationNameResolver(
      names,
      messagingAccountContacts(accounts),
    ),
  };
}
