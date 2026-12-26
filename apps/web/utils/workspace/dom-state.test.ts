// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  captureWorkspaceFocus,
  restoreWorkspaceDom,
  type WorkspaceDomState,
} from "./dom-state";
import { observeWorkspaceDom } from "./observe-dom";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function workspace() {
  const root = document.createElement("section");
  root.dataset.workspacePage = "/tasks";
  document.body.append(root);
  const state: WorkspaceDomState = { root, scroll: new Map() };
  return { root, state };
}

it("restores both conversation panes before the first frame is painted", () => {
  const { root, state } = workspace();
  const list = document.createElement("div");
  const thread = document.createElement("div");
  root.append(list, thread);
  state.scroll.set(list, { x: 0, y: 610 });
  state.scroll.set(thread, { x: 0, y: 560 });
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  restoreWorkspaceDom(state, () => false);
  expect(list.scrollTop).toBe(610);
  expect(thread.scrollTop).toBe(560);
});

it("tracks the latest selection without searching the whole workspace on every keystroke", () => {
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  const { root, state } = workspace();
  const field = document.createElement("textarea");
  field.name = "draft";
  root.append(field);
  const interact = vi.fn();
  const dispose = observeWorkspaceDom(root, state, () => false, interact);
  const queries = vi.spyOn(root, "querySelectorAll");
  try {
    field.focus();
    for (const character of "Read and follow up") {
      field.dispatchEvent(
        new KeyboardEvent("keydown", { key: character, bubbles: true }),
      );
      field.value += character;
      document.dispatchEvent(new Event("selectionchange"));
    }
    field.setSelectionRange(1, 8, "backward");
    document.dispatchEvent(new Event("selectionchange"));
    expect(interact).toHaveBeenCalledTimes(field.value.length);
    expect(state.focus?.selection).toEqual({
      start: 1,
      end: 8,
      direction: "backward",
    });
    expect(queries.mock.calls.length).toBeLessThanOrEqual(1);
    const replacement = field.cloneNode() as HTMLTextAreaElement;
    replacement.value = field.value;
    field.replaceWith(replacement);
    vi.spyOn(replacement, "getClientRects").mockReturnValue({
      length: 1,
    } as DOMRectList);
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => {
      run(0);
      return 1;
    });
    restoreWorkspaceDom(state, () => false);
    expect(document.activeElement).toBe(replacement);
    expect(replacement.selectionStart).toBe(1);
    expect(replacement.selectionEnd).toBe(8);
    expect(replacement.selectionDirection).toBe("backward");
  } finally {
    dispose();
  }
});

it("preserves the last editor selection while navigating past a workspace with the keyboard", () => {
  const { root, state } = workspace();
  const draft = document.createElement("textarea");
  draft.value = "Unsent";
  const sidebar = document.createElement("nav");
  sidebar.dataset.sectionNavigation = "";
  const tools = document.createElement("button");
  sidebar.append(tools);
  root.append(draft, sidebar);
  vi.spyOn(draft, "getClientRects").mockReturnValue({
    length: 1,
  } as DOMRectList);
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => {
    run(0);
    return 1;
  });
  draft.setSelectionRange(1, 4);
  captureWorkspaceFocus(state, draft);
  tools.focus();
  captureWorkspaceFocus(state, tools);
  document.body.dataset.sidebarCursor = "tools";
  try {
    restoreWorkspaceDom(state, () => false);
    expect(document.activeElement).toBe(tools);
  } finally {
    document.body.removeAttribute("data-sidebar-cursor");
  }
  restoreWorkspaceDom(state, () => false);
  expect(document.activeElement).toBe(draft);
  expect([draft.selectionStart, draft.selectionEnd]).toEqual([1, 4]);
});

it("keeps backwards rich selections across markup and collapsed cursors", () => {
  const { root, state } = workspace();
  const target = document.createElement("div");
  Object.defineProperty(target, "isContentEditable", { value: true });
  target.innerHTML = "<b>hello</b> world";
  root.append(target);
  const selection = document.getSelection()!;
  selection.setBaseAndExtent(
    target.lastChild!,
    3,
    target.firstChild!.firstChild!,
    2,
  );
  captureWorkspaceFocus(state, target);
  expect(state.focus?.textSelection).toEqual({
    start: 2,
    end: 8,
    backward: true,
  });
  selection.collapse(target.lastChild!, 4);
  captureWorkspaceFocus(state, target);
  expect(state.focus?.textSelection).toMatchObject({ start: 9, end: 9 });
  selection.removeAllRanges();
});

it("leaves live scroll positions to their owner without losing ordinary workspace scroll", () => {
  const { root, state } = workspace();
  const container = document.createElement("div");
  const terminal = document.createElement("div");
  const viewport = document.createElement("div");
  terminal.dataset.workspaceScroll = "managed";
  terminal.append(viewport);
  container.append(terminal);
  root.append(container);
  const dispose = observeWorkspaceDom(root, state, () => false, vi.fn());
  try {
    for (const node of [container, terminal, viewport]) {
      node.scrollTop = 130;
      node.dispatchEvent(new Event("scroll"));
    }
    expect(state.scroll.get(container)).toEqual({ x: 0, y: 130 });
    expect(state.scroll.has(terminal)).toBe(false);
    expect(state.scroll.has(viewport)).toBe(false);
  } finally {
    dispose();
  }
});
