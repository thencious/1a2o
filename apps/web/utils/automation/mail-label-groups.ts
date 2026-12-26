import "server-only";
import { withFileLock } from "@/utils/storage/files.mjs";
import {
  workspaceFile,
  hashId,
  labelRulesFor,
  type WorkflowConfig,
} from "./workspace-store";
import { internalDateToDate } from "@/utils/date";
import type { ParsedMessage } from "@/utils/types";
import type { EmailLabel, EmailProvider } from "@/utils/email/types";
import {
  labelGroups,
  isAllExclusive,
  labelKey,
  peersForLabel,
  type LabelGroups,
} from "./rule-labels";

export type MailLabel = { label: string; labelId?: string | null };

export async function mailLabelGroups(
  userId: string,
  mailboxId: string,
  book?: WorkflowConfig,
) {
  return labelGroups(
    await labelRulesFor(userId, "mail", book),
    "mail",
    mailboxId,
  );
}

// Use stable provider IDs (including renamed and hidden labels) when known.
// For user-created rules the saved name may be the only known identity.
export function mailLabelPeers(
  groups: LabelGroups,
  label: string,
  known: ReadonlyMap<string, string> = new Map(),
) {
  if (isAllExclusive(groups.get(labelKey(label)))) return "all" as const;
  const peers = peersForLabel(groups, label);
  if (!peers.length) return;
  return peers.map((name) => ({
    label: name,
    labelId: known.get(labelKey(name)),
  }));
}

export function knownLabelIds(
  records: readonly {
    actions: readonly {
      type: string;
      label?: string | null;
      labelId?: string | null;
    }[];
  }[],
) {
  const ids = new Map<string, string>();
  for (const rule of records)
    for (const action of rule.actions)
      if (action.type === "LABEL" && action.label && action.labelId)
        ids.set(labelKey(action.label), action.labelId);
  return ids;
}

export async function removeMailLabelPeers({
  provider,
  threadId,
  winner,
  peers,
  providerLabels,
}: {
  provider: EmailProvider;
  threadId: string;
  winner: MailLabel;
  peers: readonly MailLabel[] | "all";
  providerLabels?: EmailLabel[];
}) {
  if (!peers.length) return;
  const labels =
    providerLabels ?? (await provider.getLabels({ includeHidden: true }));
  const keep = labelKey(winner.label);
  const ids = new Set<string>();
  const consider = (entry: EmailLabel | null | undefined) => {
    // State such as Inbox, Trash and Unread is never a user label.
    if (
      entry?.id &&
      entry.type === "user" &&
      entry.id !== winner.labelId &&
      labelKey(entry.name) !== keep
    )
      ids.add(entry.id);
  };
  if (peers === "all") {
    // Include user labels added outside Rules. Remove the assignments from
    // this thread only. The mailbox's label definitions remain untouched.
    for (const entry of labels) consider(entry);
  } else {
    const byId = new Map(labels.map((value) => [value.id, value]));
    const byName = new Map(
      labels.map((value) => [labelKey(value.name), value]),
    );
    for (const peer of peers) {
      const key = labelKey(peer.label);
      if (key === keep || (peer.labelId && peer.labelId === winner.labelId))
        continue;
      const fromId =
        peer.labelId &&
        (byId.get(peer.labelId) ?? (await provider.getLabelById(peer.labelId)));
      const entry =
        fromId ||
        byName.get(key) ||
        (await provider.getLabelByName(peer.label));
      consider(entry);
    }
  }
  const removals = [...ids];
  for (let i = 0; i < removals.length; i += 100)
    await provider.removeThreadLabels(threadId, removals.slice(i, i + 100));
}

// Inbound, outbound, and historical deliveries can overlap. Serialize a
// whole add-and-remove pair for a thread, including across worker processes.
export function withMailLabelLock<T>(
  userId: string,
  mailboxId: string,
  threadId: string,
  apply: () => Promise<T>,
) {
  return withFileLock(
    workspaceFile(userId, `label-write-${hashId(mailboxId, threadId)}`),
    apply,
  );
}

export function hasNewerMail(
  message: ParsedMessage,
  history: readonly ParsedMessage[],
) {
  const time = (mail: ParsedMessage) =>
    internalDateToDate(mail.internalDate, { fallbackToNow: false }).getTime();
  const at = time(message);
  return history.some(
    (m) =>
      m.id !== message.id && m.threadId === message.threadId && time(m) > at,
  );
}
