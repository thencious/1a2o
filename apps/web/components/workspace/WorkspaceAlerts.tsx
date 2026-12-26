"use client";

import { ArrowUpRightIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import Link from "next/link";
import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { WorkspacePageContext } from "@/components/WorkspacePageContext";
import {
  useVisibleWorkspacePathname,
  useWorkspaceHref,
} from "@/components/WorkspaceRetention";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/utils";
import { workspaceTabName } from "@/utils/workspace/navigation";
import {
  createAlertStore,
  type ReportedNotice,
  type WorkspaceNotice,
} from "@/utils/workspace/alert-store";

const empty = createAlertStore();
const AlertContext = createContext<{
  store: ReturnType<typeof createAlertStore>;
  visible: RefObject<string>;
} | null>(null);

export function WorkspaceAlertsProvider({ children }: { children: ReactNode }) {
  const pathname = useVisibleWorkspacePathname();
  const visible = useRef(pathname);
  visible.current = pathname;
  const [context] = useState(() => ({ store: createAlertStore(), visible }));
  useLayoutEffect(() => {
    // React restores the returning page's live reports before this runs.
    if (pathname !== "/settings") context.store.clearPaused();
  }, [context, pathname]);
  return (
    <AlertContext.Provider value={context}>{children}</AlertContext.Provider>
  );
}

export function WorkspaceAlert({
  id,
  title,
  description,
  action,
  variant,
  requiresResolution,
}: WorkspaceNotice) {
  const context = useContext(AlertContext);
  const page = useContext(WorkspacePageContext);
  const source = useId();
  useLayoutEffect(() => {
    context?.store.publish(source, {
      id,
      title,
      description,
      action,
      variant,
      requiresResolution,
    });
  }, [
    context,
    source,
    id,
    title,
    description,
    action,
    variant,
    requiresResolution,
  ]);
  useLayoutEffect(
    () => () => {
      // A retained tab disconnects its effects on the way to Settings. Keep its
      // report there until the user returns, without keeping its retry closure.
      const paused =
        page &&
        page !== "/settings" &&
        context?.visible.current === "/settings";
      context?.store.remove(source, paused ? page : undefined);
    },
    [context, source, page],
  );
  return null;
}

function useAlerts() {
  const store = useContext(AlertContext)?.store ?? empty;
  const state = useSyncExternalStore(
    store.subscribe,
    store.snapshot,
    empty.snapshot,
  );
  return { ...state, dismiss: store.dismiss };
}

function warningCount(count: number) {
  return count === 1 ? "1 warning" : `${count} warnings`;
}

export function NavigationAlertDot() {
  const { active } = useAlerts();
  if (!active.length) return null;
  return (
    <span className="pointer-events-none absolute right-0.5 top-0.5 size-1.5 rounded-full bg-attention">
      <span className="sr-only">{warningCount(active.length)}</span>
    </span>
  );
}

export function WorkspaceAlerts({
  placement,
  onNavigate,
}: {
  placement: "sidebar" | "rail" | "sheet" | "floating";
  onNavigate?: () => void;
}) {
  const { active } = useAlerts();
  const [open, setOpen] = useState(false);
  const navigating = useRef(false);
  const first = active[0];
  if (!first && !open) return null;

  const floating = placement === "floating";
  const rail = placement === "rail";
  const count = active.length;
  const summary = warningCount(count);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Show ${summary}`}
          title={first ? `${summary} · ${first.title}` : "Warnings"}
          className={cn(
            "inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-semibold tabular-nums text-attention hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-sidebar-accent",
            rail && "w-6 flex-col gap-0 px-0 text-[10px] leading-3",
            floating && "fixed bottom-4 right-4 z-40 bg-popover shadow-md",
          )}
        >
          <TriangleAlertIcon
            aria-hidden="true"
            className={rail ? "size-3.5" : "size-4"}
          />
          <span aria-hidden="true">{count > 99 ? "99+" : count}</span>
          <span role="status" aria-atomic="true" className="sr-only">
            {first && `${summary}. ${first.title}`}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Workspace warnings"
        side={placement === "sheet" || floating ? "top" : "right"}
        align="end"
        sideOffset={10}
        collisionPadding={10}
        className="flex max-h-[min(28rem,var(--radix-popover-content-available-height))] w-[23rem] max-w-[calc(100vw-20px)] flex-col overflow-hidden rounded-xl border-border bg-popover p-0 text-popover-foreground shadow-lg dark:border-border dark:text-popover-foreground"
        onCloseAutoFocus={(event) => {
          // Let the destination keep focus. Escape still returns to the trigger.
          if (navigating.current) event.preventDefault();
        }}
        onOpenAutoFocus={(event) => {
          navigating.current = false;
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus({ preventScroll: true });
        }}
        onClick={(event) => {
          if (
            event.target instanceof Element &&
            event.target.closest("a[href], [data-warning-navigate]")
          ) {
            navigating.current = true;
            setOpen(false);
            onNavigate?.();
          }
        }}
      >
        <WorkspaceWarningDetails compact />
      </PopoverContent>
    </Popover>
  );
}

export function WorkspaceWarningDetails({
  compact = false,
}: {
  compact?: boolean;
}) {
  const { active, dismissed, dismiss } = useAlerts();
  const dismissible = active.filter((notice) => !notice.requiresResolution);
  if (!compact && !active.length && !dismissed.length) return null;
  return (
    <div
      id={compact ? undefined : "warnings"}
      className={compact ? "flex min-h-0 flex-col" : "space-y-3"}
    >
      <div
        className={cn(
          "flex shrink-0 items-center justify-between",
          compact && "border-b border-border px-4 py-3",
        )}
      >
        <h2 className="text-sm font-semibold">
          {compact ? (
            <Link
              href="/settings#warnings"
              className="inline-flex items-center gap-1 hover:underline"
              title="Open warnings in Settings"
            >
              Warnings{" "}
              <ArrowUpRightIcon aria-hidden="true" className="size-3.5" />
            </Link>
          ) : (
            "Warnings"
          )}
        </h2>
        {dismissible.length > 1 && (
          <button
            type="button"
            className="text-xs text-muted-foreground hover:text-foreground"
            onClick={() => dismiss(dismissible.map(({ id }) => id))}
          >
            {dismissible.length === active.length
              ? "Dismiss all"
              : "Dismiss others"}
          </button>
        )}
      </div>
      <div
        className={
          compact ? "min-h-0 overflow-y-auto overscroll-contain" : "space-y-6"
        }
      >
        {active.length > 0 && (
          <div
            data-slot={compact ? undefined : "item-group"}
            className={cn(!compact && "rounded-lg border")}
          >
            <AlertList notices={active} onDismiss={(id) => dismiss([id])} />
          </div>
        )}
        {compact && !active.length && (
          <p className="px-4 py-5 text-sm text-muted-foreground">
            {dismissed.length ? "No new warnings" : "No active warnings"}
          </p>
        )}
        {dismissed.length > 0 && (
          <details
            className={compact ? "border-t border-border" : "rounded-lg border"}
          >
            <summary className="cursor-pointer px-4 py-3 text-xs text-muted-foreground hover:text-foreground">
              Dismissed ({dismissed.length})
            </summary>
            <AlertList notices={dismissed} />
          </details>
        )}
      </div>
    </div>
  );
}

function ReturnToTab({ page }: { page: string }) {
  const href = useWorkspaceHref(page);
  const name = workspaceTabName(page) ?? "tab";
  return (
    <Link href={href} className="font-medium underline">
      Open {name}
    </Link>
  );
}

function AlertList({
  notices,
  onDismiss,
}: {
  notices: ReportedNotice[];
  onDismiss?: (id: string) => void;
}) {
  return (
    <ul className="divide-y divide-border">
      {notices.map((notice) => (
        <li
          key={notice.id}
          className="flex items-start gap-2.5 px-4 py-3 text-sm"
        >
          <TriangleAlertIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-attention"
          />
          <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <p className="font-medium">{notice.title}</p>
            {notice.description && (
              <div className="mt-1 text-xs leading-5 text-muted-foreground">
                {notice.description}
              </div>
            )}
            {(notice.returnTo || notice.action) && (
              <div className="mt-1.5 text-xs [&_a]:underline-offset-4 [&_button]:underline-offset-4 [&>div]:flex-wrap">
                {notice.returnTo ? (
                  <ReturnToTab page={notice.returnTo} />
                ) : (
                  notice.action
                )}
              </div>
            )}
          </div>
          {onDismiss && !notice.requiresResolution && (
            <DismissAlert onClick={() => onDismiss(notice.id)} />
          )}
        </li>
      ))}
    </ul>
  );
}
export function AlertRetry({
  onClick,
  disabled,
}: {
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="font-medium underline disabled:opacity-50"
      onClick={onClick}
      disabled={disabled}
    >
      Retry
    </button>
  );
}

export function DismissAlert({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Dismiss alert"
      title="Dismiss alert"
      onClick={onClick}
      className="-mr-1 -mt-1 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1"
    >
      <XIcon aria-hidden="true" className="size-3.5" />
    </button>
  );
}
