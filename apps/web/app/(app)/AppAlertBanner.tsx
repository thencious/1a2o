"use client";

import { AlertCircleIcon, XIcon } from "lucide-react";
import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/utils";

type Notice = {
  id: string;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  variant?: "error" | "warning" | "status";
};

const priority = { error: 0, warning: 1, status: 2 };
const empty: Notice[] = [];

function createBannerStore() {
  const sources = new Map<string, Notice>();
  const dismissed = new Set<string>();
  const listeners = new Set<() => void>();
  let visible = empty;
  function notify() {
    const active = new Map(
      Array.from(sources.values(), (notice) => [notice.id, notice]),
    );
    for (const id of dismissed) if (!active.has(id)) dismissed.delete(id);
    visible = Array.from(active.values())
      .filter(({ id }) => !dismissed.has(id))
      .sort(
        (a, b) =>
          priority[a.variant ?? "error"] - priority[b.variant ?? "error"],
      );
    for (const listener of listeners) listener();
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot: () => visible,
    publish(source: string, notice: Notice) {
      sources.set(source, notice);
      notify();
    },
    remove(source: string) {
      if (sources.delete(source)) notify();
    },
    dismiss(ids: string[]) {
      for (const id of ids) dismissed.add(id);
      notify();
    },
  };
}

const BannerContext = createContext<ReturnType<
  typeof createBannerStore
> | null>(null);

export function AppBannerProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createBannerStore);
  return (
    <BannerContext.Provider value={store}>{children}</BannerContext.Provider>
  );
}

// Each producer owns its notice lifetime. Only the shell renders the strip.
export function AppAlertBanner({
  id,
  title,
  description,
  action,
  variant,
}: Notice) {
  const store = useContext(BannerContext);
  const source = useId();
  useLayoutEffect(() => {
    store?.publish(source, { id, title, description, action, variant });
  }, [store, source, id, title, description, action, variant]);
  useLayoutEffect(() => () => store?.remove(source), [store, source]);
  return null;
}

export function AppBannerOutlet() {
  const store = useContext(BannerContext)!;
  const notices = useSyncExternalStore(
    store.subscribe,
    store.snapshot,
    () => empty,
  );
  const [open, setOpen] = useState(false);
  const [first] = notices;
  if (!first) return null;

  const multiple = notices.length > 1;
  const tone = first.variant ?? "error";
  return (
    <div
      role="region"
      aria-label="Workspace alerts"
      className={cn(
        "relative z-10 flex w-full min-w-0 shrink-0 items-center gap-2 border-b px-3 py-1 text-xs",
        tone === "error" &&
          "border-red-200 bg-red-50 text-red-950 dark:border-red-900 dark:bg-red-950 dark:text-red-100",
        tone === "warning" &&
          "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900/70 dark:bg-amber-950/45 dark:text-amber-200",
        tone === "status" &&
          "border-border bg-background text-muted-foreground",
      )}
    >
      <AlertCircleIcon className="size-4 shrink-0" aria-hidden="true" />
      <div
        role="status"
        className="min-w-0 flex-1 truncate"
        title={[
          first.title,
          typeof first.description === "string" && first.description,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <span className="font-medium">{first.title}</span>
        {!multiple && typeof first.description === "string" && (
          <> {first.description}</>
        )}
      </div>
      {!multiple && first.action && (
        <div className="flex shrink-0 items-center gap-1">{first.action}</div>
      )}
      {(multiple ||
        (first.description && typeof first.description !== "string")) && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="shrink-0 rounded-sm px-1 underline"
            >
              {multiple ? `View warnings (${notices.length})` : "Details"}
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            aria-label="Workspace warning details"
            className="max-h-[min(24rem,70dvh)] w-80 max-w-[calc(100vw-1rem)] overflow-y-auto p-0"
          >
            <ul className="divide-y">
              {notices.map((notice) => (
                <li
                  key={notice.id}
                  className="flex items-start gap-2 p-3 text-sm"
                >
                  <div
                    className="min-w-0 flex-1 break-words"
                    onClick={(event) => {
                      if (
                        event.target instanceof Element &&
                        event.target.closest("a[href]")
                      )
                        setOpen(false);
                    }}
                  >
                    <p className="font-medium">{notice.title}</p>
                    {notice.description && (
                      <div className="text-muted-foreground">
                        {notice.description}
                      </div>
                    )}
                    {notice.action && (
                      <div className="mt-1">{notice.action}</div>
                    )}
                  </div>
                  <AppBannerDismissButton
                    onClick={() => store.dismiss([notice.id])}
                  />
                </li>
              ))}
            </ul>
          </PopoverContent>
        </Popover>
      )}
      <AppBannerDismissButton
        onClick={() => {
          setOpen(false);
          store.dismiss(notices.map(({ id }) => id));
        }}
      />
    </div>
  );
}

export function AppBannerDismissButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Dismiss banner"
      title="Dismiss banner"
      onClick={onClick}
      className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm opacity-70 hover:bg-current/10 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-1"
    >
      <XIcon aria-hidden="true" className="size-3.5" />
    </button>
  );
}
