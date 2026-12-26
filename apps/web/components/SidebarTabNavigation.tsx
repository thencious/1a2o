"use client";

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  persistPanelPreference,
  SIDEBAR_GROUP_COOKIES,
} from "@/utils/panel-preference";

type Group = keyof typeof SIDEBAR_GROUP_COOKIES;
type Groups = Record<Group, boolean>;

const SidebarGroups = createContext<{
  groups: Groups;
  toggleGroup: (group: Group) => void;
} | null>(null);

export function SidebarGroupsProvider({
  children,
  initialGroups = { mail: false, tools: false },
}: {
  children: ReactNode;
  initialGroups?: Groups;
}) {
  const [groups, setGroups] = useState(initialGroups);
  function toggleGroup(group: Group) {
    const expanded = !groups[group];
    setGroups({ ...groups, [group]: expanded });
    persistPanelPreference(SIDEBAR_GROUP_COOKIES[group], expanded);
  }
  return (
    <SidebarGroups.Provider value={{ groups, toggleGroup }}>
      {children}
    </SidebarGroups.Provider>
  );
}

export function useSidebarGroups() {
  const value = useContext(SidebarGroups);
  if (!value) throw new Error("SidebarGroupsProvider is missing.");
  return value;
}

const sectionSelector = "[data-section-navigation] [data-section-item]";
const overlaySelector =
  '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]';
const editorSelector =
  'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],.xterm';

function visibleSections() {
  return Array.from(
    document.querySelectorAll<HTMLElement>(sectionSelector),
  ).filter((row) => row.getClientRects().length > 0 && !row.closest("[inert]"));
}

function focusRow(row: HTMLElement) {
  row.focus({ preventScroll: true });
  row.scrollIntoView({ block: "nearest", inline: "nearest" });
}

export function SidebarTabNavigation() {
  useEffect(() => {
    // Mail replaces the sidebar on route changes. Keep the destination, not
    // a reference to a link that may have unmounted or changed its href.
    const workspace = document.body.dataset;
    let frame = 0;
    const leave = () => {
      if (!workspace.sidebarCursor) return;
      document.body.removeAttribute("data-sidebar-cursor");
      cancelAnimationFrame(frame);
    };
    const restoreFocus = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const row = visibleSections().find(
          (row) => row.dataset.sectionItem === workspace.sidebarCursor,
        );
        if (row && document.activeElement !== row) focusRow(row);
      });
    };
    const onFocus = (event: FocusEvent) => {
      if (!workspace.sidebarCursor || !(event.target instanceof Element))
        return;
      if (event.target.closest(overlaySelector)) return leave();
      // New pages may autofocus their first field after a keyboard switch.
      if (!event.target.closest(sectionSelector)) restoreFocus();
    };
    const onKey = (event: KeyboardEvent) => {
      const { key, target } = event;
      const cursor = workspace.sidebarCursor;
      if (!(target instanceof Element) || key === "Shift") return;
      const tab = key === "Tab";
      const arrow = key === "ArrowDown" || key === "ArrowUp";
      const enter = key === "Enter";
      if (!cursor && !tab && !enter) return;
      const focused = target.closest<HTMLElement>(sectionSelector);
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        target.closest(overlaySelector) ||
        (!tab && event.shiftKey)
      )
        return leave();
      if (!tab && !arrow && !enter) {
        if (cursor && key === "Escape") focused?.blur();
        return leave();
      }
      if (!cursor && !tab && !(enter && focused)) return;
      if (!cursor && target.closest(editorSelector)) return;
      const rows = visibleSections();
      if (!rows.length) return leave();
      let current = cursor
        ? rows.find((row) => row.dataset.sectionItem === cursor)
        : focused;
      if (enter && !current) return leave();
      event.preventDefault();
      event.stopPropagation();
      if (enter && current) {
        if (event.repeat) return;
        const toggle = current
          .closest("[data-tab-handle]")
          ?.querySelector<HTMLButtonElement>("[data-section-toggle]");
        if (toggle || current instanceof HTMLButtonElement) {
          workspace.sidebarCursor = current.dataset.sectionItem;
          focusRow(current);
          (toggle ?? current).click();
        } else {
          leave();
          current.click();
        }
        return;
      }
      current ??= rows.findLast(
        (row) => row.getAttribute("aria-current") === "page",
      );
      const step = event.shiftKey || key === "ArrowUp" ? -1 : 1;
      const index = current ? rows.indexOf(current) : step > 0 ? -1 : 0;
      const next = rows[(index + step + rows.length) % rows.length];
      workspace.sidebarCursor = next.dataset.sectionItem;
      focusRow(next);
      if (next instanceof HTMLAnchorElement) {
        next.click();
        restoreFocus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", leave, true);
    window.addEventListener("focusin", onFocus, true);
    window.addEventListener("blur", leave);
    return () => {
      leave();
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", leave, true);
      window.removeEventListener("focusin", onFocus, true);
      window.removeEventListener("blur", leave);
    };
  }, []);
  return null;
}
