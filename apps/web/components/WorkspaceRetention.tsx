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
import { WorkspacePageContext } from "@/components/WorkspacePageContext";
import { usePathname, useSearchParams } from "next/navigation";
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
type Navigation = { activePathname: string; reveal: (href: string) => void };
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
  const pathname = usePathname();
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
    },
    [pathname],
  );
  const register = useCallback((key: string, entry: Entry) => {
    setEntries((previous) =>
      previous.get(key)?.node === entry.node &&
      previous.get(key)?.route.account === entry.route.account &&
      previous.get(key)?.route.search === entry.route.search &&
      previous.get(key)?.route.params === entry.route.params &&
      previous.get(key)?.route.layout === entry.route.layout
        ? previous
        : new Map(previous).set(key, entry),
    );
  }, []);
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
          <Pages.Provider value={entries}>{children}</Pages.Provider>
        </RememberedLocations.Provider>
      </VisibleWorkspace.Provider>
    </RegisterPage.Provider>
  );
}
export function useRevealWorkspace() {
  return useContext(VisibleWorkspace)?.reveal;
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
    <>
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
    </>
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
                  <Activity mode={active ? "visible" : "hidden"}>
                    {entry.node}
                  </Activity>
                </EmailAccountSnapshotProvider>
              </LayoutRouterContext.Provider>
            </PathParamsContext.Provider>
          </SearchParamsContext.Provider>
        </PathnameContext.Provider>
      </WorkspacePageContext.Provider>
    </div>
  );
});
