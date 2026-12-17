// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type ReactNode, memo } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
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
} from "./WorkspaceRetention";

const session = vi.hoisted(() => ({ account: { emailAccountId: "a" } }));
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
  return <a href={useWorkspaceHref("/a/mail")}>Return</a>;
}

function Shell({ path, query = "" }: { path: string; query?: string }) {
  return (
    <PathnameContext.Provider value={path}>
      <SearchParamsContext.Provider value={new URLSearchParams(query)}>
        <WorkspaceRetentionProvider>
          <Navigation />
          <MailLink />
          <WorkspaceRetentionOutlet>
            <RetainedWorkspaceRoute>
              <input aria-label={path} />
            </RetainedWorkspaceRoute>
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
  session.account = { emailAccountId: "a" };
  rerender(<Shell path="/a/mail" />);
  expect(activeAccount()).toBe("a");
});
