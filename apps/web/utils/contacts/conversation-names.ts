import type { ContactAccount } from "@/utils/beeper/contact-types";
import type { Account } from "@beeper/desktop-api/resources/accounts/accounts";

type NameIndex = Map<string, Set<string>>;

export function indexContactNames(
  accounts: ContactAccount[],
  verified = false,
) {
  const index: NameIndex = new Map();
  const add = (index: Map<string, Set<string>>, key: string, name: string) => {
    const values = index.get(key) ?? new Set<string>();
    values.add(name);
    index.set(key, values);
  };
  for (const account of accounts)
    for (const contact of account.contacts) {
      const name = contact.name.trim();
      if (!name || phoneKey(name) || name.includes("@")) continue;
      if (contact.id) add(index, `profile:${account.id}:${contact.id}`, name);
      for (const profile of contact.messagingProfiles ?? [])
        add(
          index,
          `profile:${profile.accountId}:${profile.participantId}`,
          name,
        );
      for (const phone of [
        contact.phoneNumber,
        ...(contact.phoneNumbers ?? []),
      ]) {
        const key = phone && phoneKey(phone);
        if (key) {
          add(index, key, name);
          if (verified) add(index, `account:${account.id}:${key}`, name);
        }
      }
      for (const email of [contact.email, ...(contact.emails ?? [])])
        if (email) {
          const key = `email:${email.trim().toLowerCase()}`;
          add(index, key, name);
          if (verified) add(index, `account:${account.id}:${key}`, name);
        }
    }
  return index;
}

/** Names are projections of contact identities, never a rewrite of provider chat IDs. */
export function conversationNameResolver(
  accounts: ContactAccount[] | NameIndex,
  accountIdentities: ContactAccount[] = [],
) {
  const names = Array.isArray(accounts)
    ? indexContactNames(accounts)
    : accounts;
  const verified = indexContactNames(accountIdentities, true);
  return (chat: {
    type: string;
    title: string;
    accountID: string;
    network?: string;
    participants?: {
      items: readonly {
        id: string;
        isSelf?: boolean;
        phoneNumber?: string;
        email?: string;
        username?: string;
      }[];
    };
  }) => {
    const title = messagingDisplayName(chat.title, chat.network);
    if (chat.type !== "single") return title;
    const identities = new Set<string>();
    const titlePhone = phoneKey(title);
    if (titlePhone) identities.add(titlePhone);
    if (title.includes("@"))
      identities.add(`email:${title.trim().toLowerCase()}`);
    for (const participant of chat.participants?.items ?? []) {
      if (participant.isSelf) continue;
      identities.add(`profile:${chat.accountID}:${participant.id}`);
      for (const phone of [participant.phoneNumber, participant.username]) {
        const key = phone && phoneKey(phone);
        if (key) identities.add(key);
      }
      if (participant.email)
        identities.add(`email:${participant.email.trim().toLowerCase()}`);
    }
    const accountCandidates = new Set(
      [...identities].flatMap((key) => [
        ...(verified.get(`account:${chat.accountID}:${key}`) ?? []),
      ]),
    );
    if (accountCandidates.size === 1)
      return messagingDisplayName([...accountCandidates][0], chat.network);
    const verifiedCandidates = new Set(
      [...identities].flatMap((key) => [...(verified.get(key) ?? [])]),
    );
    if (verifiedCandidates.size === 1)
      return messagingDisplayName([...verifiedCandidates][0], chat.network);
    const candidates = new Set(
      [...identities].flatMap((key) => [...(names.get(key) ?? [])]),
    );
    return candidates.size === 1
      ? messagingDisplayName([...candidates][0], chat.network)
      : title;
  };
}

export function messagingDisplayName(name: string, network?: string) {
  return network?.trim().toLowerCase() === "whatsapp"
    ? name.trimEnd().replace(/\s+\(WA\)$/, "")
    : name;
}
export function messagingAccountContacts(
  accounts: readonly Pick<Account, "accountID" | "network" | "user">[],
): ContactAccount[] {
  return accounts.flatMap((account) =>
    account.user?.fullName
      ? [
          {
            id: account.accountID,
            name: account.user.fullName,
            network: account.network ?? "Messaging",
            contacts: [
              {
                id: account.user.id,
                name: account.user.fullName,
                phoneNumber: account.user.phoneNumber,
                email: account.user.email,
              },
            ],
            pages: 1,
            fetchedAt: null,
          },
        ]
      : [],
  );
}
export function phoneKey(value: string) {
  if (!/^\+?[\d\s().-]+$/.test(value.trim())) return null;
  let digits = value.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  return digits.length >= 7 ? `phone:${digits}` : null;
}
