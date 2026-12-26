"use client";
import {
  Activity,
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type ContextType,
} from "react";
import { observeWorkspaceDom } from "@/utils/workspace/observe-dom";
import { WorkspaceSessions } from "@/components/WorkspaceSessions";
import {
  AgentSurface,
  TaskSurface,
  NoteSurface,
} from "@/components/WorkspaceSurface";
import { WorkspacePageContext } from "@/components/WorkspacePageContext";
import {
  usePathname,
  useRouter,
  useSearchParams,
  useSelectedLayoutSegments,
} from "next/navigation";
import {
  PathnameContext,
  SearchParamsContext,
  PathParamsContext,
} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { LayoutRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import {
  EmailAccountSnapshotProvider,
  useAccount,
} from "@/providers/EmailAccountProvider";
import {
  rememberedWorkspaceHref,
  workspaceSection,
} from "@/utils/workspace/location";
import {
  restoreWorkspaceDom,
  type WorkspaceDomState,
} from "@/utils/workspace/dom-state";

type RouteSnapshot = {
  pathname: ReturnType<typeof usePathname>;
  account: ReturnType<typeof useAccount>;
  search: ContextType<typeof SearchParamsContext>;
  params: ContextType<typeof PathParamsContext>;
  layout: ContextType<typeof LayoutRouterContext>;
};
type Entry = { node: ReactNode; route: RouteSnapshot };
// These change at different rates. Registering a new route snapshot must
// not invalidate every navigation button or the hidden editor panels.
type Entries = ReadonlyMap<string, Entry>;
type Locations = ReadonlyMap<string, string>;
type Register = (key: string, entry: Entry) => void;
type Navigation = { activePathname: string; reveal: (href: string) => boolean };
const Pages = createContext<Entries | null>(null);
const RegisterPage = createContext<Register | null>(null);
const RememberedLocations = createContext<Locations | null>(null);
const VisibleWorkspace = createContext<Navigation | null>(null);

export function WorkspaceRetentionProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [entries, setEntries] = useState<Entries>(() => new Map());
  const mounted = useRef(entries);
  useLayoutEffect(() => {
    mounted.current = entries;
  }, [entries]);
  const pathname = usePathname();
  const segments = useSelectedLayoutSegments();
  const [serverAccount, serverTab] =
    segments?.filter((part) => !part.startsWith("(")) ?? [];
  const historyVisit =
    !!serverTab &&
    pathname.startsWith(`/${serverAccount}/`) &&
    pathname === workspaceSection(pathname) &&
    pathname !== `/${serverAccount}/${serverTab}`;
  const search = useSearchParams().toString();
  const href = pathname + (search ? `?${search}` : "");
  const section = workspaceSection(pathname);
  const [locations, setLocations] = useState<Locations>(
    () => new Map([[section, href]]),
  );
  const [pending, setPending] = useState<{ from: string; to: string } | null>(
    null,
  );
  if (pending && pending.from !== pathname) setPending(null);
  // Only optimistically reveal a mounted page. The router owns cold routes.
  const activePathname =
    pending?.from === pathname && entries.has(pending.to)
      ? pending.to
      : pathname;
  const reveal = useCallback(
    (href: string) => {
      const to = href.split(/[?#]/, 1)[0];
      setPending(to === pathname ? null : { from: pathname, to });
      const from = mounted.current.get(pathname)?.route;
      const target = mounted.current.get(to)?.route;
      const accountId = from?.params?.emailAccountId;
      const query = target?.search?.toString();
      // A return visit needs only a history entry. A second Next navigation
      // can replace the whole document if its route request expires or fails.
      if (
        target &&
        typeof accountId === "string" &&
        target.params?.emailAccountId === accountId &&
        to.startsWith(`/${accountId}/`) &&
        pathname === workspaceSection(pathname) &&
        to === workspaceSection(to) &&
        href === to + (query ? `?${query}` : "")
      ) {
        if (to !== pathname) window.history.pushState(null, "", href);
        return true;
      }
      return false;
    },
    [pathname],
  );
  const register = useCallback(
    (key: string, entry: Entry) => {
      setEntries((previous) => {
        const current = previous.get(key);
        // Native history updates pathname and search without replacing the
        // server route. Never register its children under a different tab.
        if (historyVisit) {
          if (!current) return previous;
          if (
            current.route.account === entry.route.account &&
            current.route.search === entry.route.search
          ) {
            return previous;
          }
          return new Map(previous).set(key, {
            ...current,
            route: {
              ...current.route,
              account: entry.route.account,
              search: entry.route.search,
            },
          });
        }
        return current?.node === entry.node &&
          current?.route.account === entry.route.account &&
          current?.route.search === entry.route.search &&
          current?.route.params === entry.route.params &&
          current?.route.layout === entry.route.layout
          ? previous
          : new Map(previous).set(key, entry);
      });
    },
    [historyVisit],
  );
  useLayoutEffect(() => {
    setLocations((previous) =>
      previous.get(section) === href
        ? previous
        : new Map(previous).set(section, href),
    );
  }, [section, href]);
  const navigation = useMemo(
    () => ({ activePathname, reveal }),
    [activePathname, reveal],
  );
  return (
    <RegisterPage.Provider value={register}>
      <VisibleWorkspace.Provider value={navigation}>
        <RememberedLocations.Provider value={locations}>
          <Pages.Provider value={entries}>
            {historyVisit && !entries.has(pathname) && (
              <RestoreMissingWorkspace href={href} />
            )}
            {children}
          </Pages.Provider>
        </RememberedLocations.Provider>
      </VisibleWorkspace.Provider>
    </RegisterPage.Provider>
  );
}
// After a manual refresh, Back can lead to an old history entry whose
// in-memory panel no longer exists. Ask Next for that route once.
function RestoreMissingWorkspace({ href }: { href: string }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(href, { scroll: false });
  }, [href, router]);
  return null;
}

export function useRevealWorkspace() {
  return useContext(VisibleWorkspace)?.reveal;
}
export function useWorkspacePrefetch() {
  const locations = useContext(RememberedLocations);
  return (href: string) =>
    locations?.get(workspaceSection(href.split(/[?#]/, 1)[0])) !== href;
}
export function useVisibleWorkspacePathname() {
  const pathname = usePathname();
  return useContext(VisibleWorkspace)?.activePathname ?? pathname;
}
export function useWorkspaceHref(href: string) {
  const locations = useContext(RememberedLocations);
  return locations ? rememberedWorkspaceHref(href, locations) : href;
}
export function useWorkspaceNavigation() {
  const locations = useContext(RememberedLocations);
  return useCallback(
    (href: string) =>
      locations ? rememberedWorkspaceHref(href, locations) : href,
    [locations],
  );
}
export function RetainedWorkspaceRoute({ children }: { children: ReactNode }) {
  const register = useContext(RegisterPage);
  return register ? (
    <RegisterWorkspaceRoute register={register}>
      {children}
    </RegisterWorkspaceRoute>
  ) : (
    children
  );
}

function RegisterWorkspaceRoute({
  register,
  children,
}: {
  register: Register;
  children: ReactNode;
}) {
  // A retained page can become visible before Next updates the outer account.
  // Capture the account with the route to avoid acting on the previous mailbox.
  const account = useAccount();
  const pathname = usePathname();
  const search = useContext(SearchParamsContext),
    params = useContext(PathParamsContext),
    layout = useContext(LayoutRouterContext);
  useLayoutEffect(() => {
    register(pathname, {
      node: children,
      route: { pathname, account, search, params, layout },
    });
  }, [register, pathname, account, children, search, params, layout]);
  return null;
}
export function WorkspaceRetentionOutlet({
  children,
}: {
  children: ReactNode;
}) {
  const entries = useContext(Pages);
  const activePathname = useContext(VisibleWorkspace)?.activePathname;
  if (!entries) return children;
  return (
    <AgentSurface.Provider>
      <TaskSurface.Provider>
        <NoteSurface.Provider>
          <div
            className="contents"
            style={
              activePathname && entries.has(activePathname)
                ? { display: "none" }
                : undefined
            }
          >
            {children}
          </div>
          {[...entries].map(([key, entry]) => (
            <WorkspacePanel
              key={key}
              entry={entry}
              active={key === activePathname}
            />
          ))}
        </NoteSurface.Provider>
      </TaskSurface.Provider>
    </AgentSurface.Provider>
  );
}
const WorkspacePanel = memo(function WorkspacePanel({
  entry,
  active,
}: {
  entry: Entry;
  active: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const state = useRef<WorkspaceDomState>({ scroll: new Map() });
  const visible = useRef(active);
  visible.current = active;
  const interaction = useRef(0);
  const previousActive = useRef(active),
    restoring = useRef(false);
  if (previousActive.current !== active) {
    previousActive.current = active;
    restoring.current = active;
  }
  useEffect(() => {
    if (!active || !root.current) return;
    return observeWorkspaceDom(
      root.current,
      state.current,
      () => restoring.current,
      () => {
        interaction.current++;
        restoring.current = false;
      },
    );
  }, [active]);
  useLayoutEffect(() => {
    if (!active) return;
    const version = interaction.current;
    return restoreWorkspaceDom(
      state.current,
      () => !visible.current || interaction.current !== version,
      () => {
        restoring.current = false;
      },
    );
  }, [active]);
  return (
    <div
      ref={root}
      data-workspace-page={entry.route.pathname}
      data-workspace-active={active ? "true" : "false"}
      className="contents"
      style={active ? undefined : { display: "none" }}
    >
      <WorkspacePageContext.Provider value={entry.route.pathname}>
        <PathnameContext.Provider value={entry.route.pathname}>
          <SearchParamsContext.Provider value={entry.route.search}>
            <PathParamsContext.Provider value={entry.route.params}>
              <LayoutRouterContext.Provider value={entry.route.layout}>
                <EmailAccountSnapshotProvider value={entry.route.account}>
                  <WorkspaceSessions>
                    <Activity mode={active ? "visible" : "hidden"}>
                      {entry.node}
                    </Activity>
                  </WorkspaceSessions>
                </EmailAccountSnapshotProvider>
              </LayoutRouterContext.Provider>
            </PathParamsContext.Provider>
          </SearchParamsContext.Provider>
        </PathnameContext.Provider>
      </WorkspacePageContext.Provider>
    </div>
  );
});
