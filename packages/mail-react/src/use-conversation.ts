import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { ConversationKey } from "@inboxzero/mail-core/identities";
import type { QuerySnapshot } from "@inboxzero/mail-core/queries";
import type { ConversationView } from "@inboxzero/mail-core/ports/mail-store";
import { createConversationWindow } from "./conversation-window";
import { useMailClient, useOptionalMailClient } from "./MailEngineProvider";
import { useQuerySnapshot } from "./use-query-snapshot";

export function useConversation(
  key: ConversationKey | null,
  page: { after: string | null; pageSize: number },
): QuerySnapshot<ConversationView> {
  const client = useMailClient();
  const accountId = key?.accountId;
  const conversationId = key?.conversationId;
  const { after, pageSize } = page;
  const createHandle = useCallback(() => {
    if (!accountId || !conversationId) return emptyConversationHandle();
    return client.observeConversation(
      { accountId, conversationId },
      { after, pageSize },
    );
  }, [client, accountId, conversationId, after, pageSize]);
  return useQuerySnapshot(createHandle);
}

export function useConversationWindow(
  key: ConversationKey | null,
  pageSize: number,
) {
  const client = useOptionalMailClient();
  const accountId = key?.accountId;
  const conversationId = key?.conversationId;
  const store = useMemo(
    () =>
      createConversationWindow(
        client && accountId && conversationId
          ? (after) =>
              client.observeConversation(
                { accountId, conversationId },
                { after, pageSize },
              )
          : null,
      ),
    [client, accountId, conversationId, pageSize],
  );
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  return { snapshot, loadMore: store.loadMore };
}

function emptyConversationHandle() {
  const snapshot: QuerySnapshot<ConversationView> = {
    status: "ready",
    revision: null,
    data: null,
    refreshing: false,
    error: null,
  };
  return {
    getSnapshot: () => snapshot,
    subscribe: () => () => undefined,
    close: () => undefined,
  };
}
