import type { ConversationView } from "@inboxzero/mail-core/ports/mail-store";
import type { QueryHandle, QuerySnapshot } from "@inboxzero/mail-core/queries";

type Page = {
  after: string | null;
  handle: QueryHandle<ConversationView>;
  unsubscribe: () => void;
};

const empty: QuerySnapshot<ConversationView> = {
  status: "loading",
  data: null,
  refreshing: false,
  revision: null,
  error: null,
};

// Each subscription stays within the engine's page limit. Keep loaded pages
// live so edits, drafts and newly hydrated bodies still reach earlier rows.
export function createConversationWindow(
  observe: ((after: string | null) => QueryHandle<ConversationView>) | null,
) {
  const pages: Page[] = [];
  const listeners = new Set<() => void>();
  let snapshot = empty;

  function closeFrom(index: number) {
    for (const page of pages.splice(index)) {
      page.unsubscribe();
      page.handle.close();
    }
  }

  function publish() {
    if (!pages.length) return;
    const first = pages[0].handle.getSnapshot();
    let tail = first;
    const views: ConversationView[] = [];
    let loading = false;
    for (const [index, page] of pages.entries()) {
      if (index && page.after !== tail.data?.nextPage) {
        // A live change moved the page boundary. Never splice a stale suffix
        // into a different prefix.
        closeFrom(index);
        break;
      }
      const current = page.handle.getSnapshot();
      if (!current.data) {
        loading = current.status === "loading";
        if (index && !loading) closeFrom(index);
        break;
      }
      views.push(current.data);
      tail = current;
    }
    if (views.length === 0) {
      snapshot = first;
    } else {
      const last = views[views.length - 1];
      const nextPage = pages
        .slice(0, views.length)
        .some((p) => p.after === last.nextPage)
        ? null
        : last.nextPage;
      snapshot = {
        ...tail,
        status: "ready",
        refreshing: loading || tail.refreshing,
        data:
          views.length === 1 && last.nextPage === nextPage
            ? last
            : {
                ...last,
                messages: Array.from(
                  new Map(
                    views.flatMap((view) =>
                      view.messages.map(
                        (message) => [message.key.messageId, message] as const,
                      ),
                    ),
                  ).values(),
                ),
                nextPage,
              },
      };
    }
    for (const listener of listeners) listener();
  }

  function open(after: string | null) {
    if (!observe) return;
    const handle = observe(after);
    const page: Page = { after, handle, unsubscribe: () => {} };
    pages.push(page);
    // Some handles notify synchronously on subscribe. Install the cleanup
    // before publish can close a failed or superseded page.
    let subscribed = false;
    page.unsubscribe = handle.subscribe(() => {
      if (subscribed) publish();
    });
    subscribed = true;
    publish();
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (!pages.length) open(null);
      return () => {
        listeners.delete(listener);
        if (listeners.size) return;
        closeFrom(0);
        snapshot = empty;
      };
    },
    loadMore() {
      const cursor = snapshot.data?.nextPage;
      if (
        !cursor ||
        snapshot.refreshing ||
        pages.some((page) => page.after === cursor)
      )
        return;
      open(cursor);
    },
  };
}
