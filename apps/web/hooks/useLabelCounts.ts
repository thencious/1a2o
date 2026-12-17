import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { MailboxCountsView } from "@inboxzero/mail-core/queries";
import { useOptionalMailClient } from "@inboxzero/mail-react/MailEngineProvider";
import {
  readSidebarCountPreview,
  saveSidebarCountPreview,
} from "@/utils/mail-engine/mailbox-preview-cache";
import { useHiddenDraftMessageIds } from "@/hooks/useHiddenDraftMessageIds";
import {
  mailboxCountTargets,
  type MailboxCountFolder,
  type MailboxCountTarget,
  type MailboxLabelCount,
} from "@/utils/mail-engine/label-count-targets";

const NO_LABELS: Array<{ id: string; name: string }> = [];
const NO_FOLDERS: MailboxCountFolder[] = [];
const EMPTY = new Map<string, MailboxLabelCount>();

/**
 * Unread/total counts per label or folder, derived from the same effective
 * mailbox queries as the lists. Keep the last confirmed counts across tab changes.
 */
export function useLabelCounts({
  emailAccountId,
  accountIds,
  labels,
  folders,
}: {
  emailAccountId: string;
  accountIds?: string[];
  labels: Array<{ id: string; name: string }>;
  folders: MailboxCountFolder[];
}) {
  const client = useOptionalMailClient();
  const accountKey = JSON.stringify(
    (accountIds ?? [emailAccountId]).filter(Boolean).sort(),
  );
  const resolvedAccountIds = useMemo<string[]>(
    () => JSON.parse(accountKey),
    [accountKey],
  );
  const resolvedLabels = labels.length > 0 ? labels : NO_LABELS;
  const resolvedFolders = folders.length > 0 ? folders : NO_FOLDERS;
  const hiddenDraftMessageIds = useHiddenDraftMessageIds(emailAccountId);
  const targets = useMemo(
    () =>
      mailboxCountTargets({
        labels: resolvedLabels,
        folders: resolvedFolders,
        hiddenDraftMessageIds,
      }),
    [resolvedFolders, resolvedLabels, hiddenDraftMessageIds],
  );
  // Route changes replace the sidebar. Seed its observer synchronously from
  // the last confirmed counts for this exact set of accounts.
  const store = useMemo(() => {
    const byId = new Map(targets.map((target) => [target.id, target]));
    let counts = labelCounts(byId, readSidebarCountPreview(resolvedAccountIds));
    return {
      getSnapshot: () => counts,
      subscribe(notify: () => void) {
        if (!client || !resolvedAccountIds.length) return () => {};
        const handle = client.observeMailboxCounts({
          accountIds: resolvedAccountIds,
          targets: targets.map(({ id, predicate }) => ({ id, predicate })),
        });
        const apply = () => {
          const { status, data } = handle.getSnapshot();
          if (status !== "ready" || !data?.counts.length) return;
          const next = labelCounts(byId, data);
          if (sameCounts(counts, next)) return;
          counts = next;
          saveSidebarCountPreview(resolvedAccountIds, {
            counts: data.counts.filter(
              (count) => byId.get(count.id)?.kind === "system",
            ),
          });
          notify();
        };
        const unsubscribe = handle.subscribe(apply);
        apply();
        return () => {
          unsubscribe();
          handle.close();
        };
      },
    };
  }, [client, resolvedAccountIds, targets]);
  const countsById = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    () => EMPTY,
  );

  const mutate = useCallback(async () => {
    if (resolvedAccountIds.length)
      await client?.requestSync(resolvedAccountIds);
  }, [client, resolvedAccountIds]);

  return { countsById, mutate };
}

function labelCounts(
  targetsById: Map<string, MailboxCountTarget>,
  view?: MailboxCountsView,
) {
  if (!view) return EMPTY;
  const result = new Map<string, MailboxLabelCount>();
  for (const count of view.counts) {
    const target = targetsById.get(count.id);
    if (!target) continue;
    result.set(count.id, {
      id: count.id,
      name: target.name,
      kind: target.kind,
      total: count.matchingConversations,
      unread: count.unreadConversations,
    });
  }
  return result;
}

function sameCounts(
  left: Map<string, MailboxLabelCount>,
  right: Map<string, MailboxLabelCount>,
) {
  if (left.size !== right.size) return false;
  for (const [id, count] of right) {
    const previous = left.get(id);
    if (
      !previous ||
      previous.total !== count.total ||
      previous.unread !== count.unread ||
      previous.kind !== count.kind ||
      previous.name !== count.name
    ) {
      return false;
    }
  }
  return true;
}
