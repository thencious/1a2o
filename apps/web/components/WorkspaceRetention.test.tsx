// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type ReactNode, memo } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  PathParamsContext,
  PathnameContext,
  SearchParamsContext,
} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import {
  RetainedWorkspaceRoute,
  WorkspaceRetentionOutlet,
  WorkspaceRetentionProvider,
  useRevealWorkspace,
  useVisibleWorkspacePathname,
  useWorkspaceHref,
  useWorkspacePrefetch,
} from "./WorkspaceRetention";

const session = vi.hoisted(() => ({ account: { emailAccountId: "a" } }));
const routing = vi.hoisted(() => ({
  segments: [] as string[],
  router: { replace: vi.fn() },
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useSelectedLayoutSegments: () => routing.segments,
  useRouter: () => routing.router,
}));
vi.mock("@/providers/EmailAccountProvider", () => ({
  EmailAccountSnapshotProvider: ({
    children,
    value,
  }: {
    children: ReactNode;
    value: { emailAccountId: string };
  }) => <div data-account={value.emailAccountId}>{children}</div>,
  useAccount: () => session.account,
}));

afterEach(() => {
  cleanup();
  session.account = { emailAccountId: "a" };
  routing.segments = [];
  routing.router.replace.mockClear();
  window.history.replaceState(null, "", "/");
});

const rendered = vi.fn();
const Navigation = memo(function Navigation() {
  const pathname = useVisibleWorkspacePathname();
  const reveal = useRevealWorkspace();
  rendered(pathname);
  return (
    <button type="button" onClick={() => reveal?.("/a/mail?thread=2")}>
      {pathname}
    </button>
  );
});

function MailLink() {
  const href = useWorkspaceHref("/a/mail");
  const shouldPrefetch = useWorkspacePrefetch();
  return (
    <a href={href} data-prefetch={shouldPrefetch(href)}>
      Return
    </a>
  );
}

function Shell({ path, query = "" }: { path: string; query?: string }) {
  return (
    <PathnameContext.Provider value={path}>
      <SearchParamsContext.Provider value={new URLSearchParams(query)}>
        <WorkspaceRetentionProvider>
          <Navigation />
          <MailLink />
          <WorkspaceRetentionOutlet>
            <PathParamsContext.Provider
              value={{ emailAccountId: path.split("/")[1] }}
            >
              <RetainedWorkspaceRoute>
                <input
                  aria-label={
                    routing.segments.length
                      ? `/${routing.segments.join("/")}`
                      : path
                  }
                />
              </RetainedWorkspaceRoute>
            </PathParamsContext.Provider>
          </WorkspaceRetentionOutlet>
        </WorkspaceRetentionProvider>
      </SearchParamsContext.Provider>
    </PathnameContext.Provider>
  );
}

it("updates the remembered thread without refreshing path-only navigation", () => {
  const { rerender } = render(<Shell path="/a/mail" query="thread=1" />);
  rendered.mockClear();
  for (let i = 2; i <= 11; i++) {
    rerender(<Shell path="/a/mail" query={`thread=${i}`} />);
  }
  expect(screen.getByRole("link").getAttribute("href")).toBe(
    "/a/mail?thread=11",
  );
  expect(rendered).not.toHaveBeenCalled();
});

it("reveals the retained panel before route data arrives and keeps its unsent input", () => {
  const { rerender } = render(<Shell path="/a/mail" query="thread=2" />);
  const input = screen.getByRole<HTMLInputElement>("textbox");
  fireEvent.change(input, { target: { value: "still editing" } });
  rerender(<Shell path="/a/notes" />);
  expect(screen.getByRole("textbox").getAttribute("aria-label")).toBe(
    "/a/notes",
  );
  fireEvent.click(screen.getByRole("button"));
  expect(screen.getByRole("textbox")).toBe(input);
  expect(input.value).toBe("still editing");
  rerender(<Shell path="/a/mail" query="thread=2" />);
  expect(screen.getByRole("textbox")).toBe(input);
  expect(input.value).toBe("still editing");
});

it("returns through history without re-registering the previous tab over cached content", () => {
  routing.segments = ["a", "mail"];
  const view = render(<Shell path="/a/mail" query="thread=2" />);
  const mail = screen.getByRole<HTMLInputElement>("textbox");
  fireEvent.change(mail, { target: { value: "Unsent reply" } });
  routing.segments = ["a", "notes"];
  view.rerender(<Shell path="/a/notes" />);
  expect(screen.getByRole("link").getAttribute("data-prefetch")).toBe("false");
  fireEvent.click(screen.getByRole("button"));
  expect(window.location.pathname + window.location.search).toBe(
    "/a/mail?thread=2",
  );
  // Next updates the URL but the previous server tree stays mounted.
  view.rerender(<Shell path="/a/mail" query="thread=2" />);
  expect(screen.getByRole("textbox", { name: "/a/mail" })).toBe(mail);
  expect(mail.value).toBe("Unsent reply");
  expect(routing.router.replace).not.toHaveBeenCalled();
});

it("loads a history entry lost to a manual reload without displaying the wrong workspace", () => {
  routing.segments = ["a", "notes"];
  const view = render(<Shell path="/a/mail" query="thread=2" />);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(routing.router.replace).toHaveBeenCalledWith("/a/mail?thread=2", {
    scroll: false,
  });
  routing.segments = ["a", "mail"];
  view.rerender(<Shell path="/a/mail" query="thread=2" />);
  expect(screen.getByRole("textbox").getAttribute("aria-label")).toBe(
    "/a/mail",
  );
});

it("leaves an unvisited query to the router", () => {
  const view = render(<Shell path="/a/mail" query="thread=1" />);
  view.rerender(<Shell path="/a/notes" />);
  fireEvent.click(screen.getByRole("button"));
  expect(window.location.pathname).toBe("/");
});

it("keeps a retained mailbox bound to its own account during an optimistic switch", () => {
  const activeAccount = () =>
    screen
      .getByRole("textbox")
      .closest("[data-account]")
      ?.getAttribute("data-account");
  const { rerender } = render(<Shell path="/a/mail" />);
  expect(activeAccount()).toBe("a");
  session.account = { emailAccountId: "b" };
  rerender(<Shell path="/b/messages" />);
  expect(activeAccount()).toBe("b");
  fireEvent.click(screen.getByRole("button"));
  expect(activeAccount()).toBe("a");
  expect(window.location.pathname).toBe("/");
  session.account = { emailAccountId: "a" };
  rerender(<Shell path="/a/mail" />);
  expect(activeAccount()).toBe("a");
});
