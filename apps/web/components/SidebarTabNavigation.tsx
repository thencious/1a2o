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

export function SidebarTabNavigation() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey
      )
        return;
      if (event.key !== "Tab" && event.key !== "Enter") return;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (
        target.closest(
          'input,textarea,select,[contenteditable]:not([contenteditable="false"]),.xterm,[role="dialog"],[role="menu"]',
        )
      )
        return;
      const sections = Array.from(
        document.querySelectorAll<HTMLElement>(
          "[data-section-navigation] a, [data-section-group]",
        ),
      ).filter((element) => element.getClientRects().length > 0);
      if (!sections.length) return;
      if (event.key === "Enter") {
        const group = target.closest<HTMLElement>("[data-section-group]");
        if (!group) return;
        event.preventDefault();
        event.stopPropagation();
        if (group.getAttribute("aria-expanded") !== "true") group.click();
        requestAnimationFrame(() => {
          const navigation = Array.from(
            document.querySelectorAll<HTMLElement>("[data-section-navigation]"),
          ).find(
            (element) =>
              element.getAttribute("aria-label")?.toLowerCase() ===
                group.dataset.sectionGroup &&
              element.getClientRects().length > 0,
          );
          activate(navigation?.querySelector<HTMLElement>("a"));
        });
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      let index =
        document.activeElement instanceof HTMLElement
          ? sections.indexOf(document.activeElement)
          : -1;
      if (index < 0)
        index = sections.findIndex(
          (element) =>
            element instanceof HTMLAnchorElement &&
            new URL(element.href).pathname === window.location.pathname,
        );
      const step = event.shiftKey ? -1 : 1;
      const next =
        index < 0
          ? event.shiftKey
            ? sections.length - 1
            : 0
          : (index + step + sections.length) % sections.length;
      activate(sections[next]);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);
  return null;
}

function activate(element: HTMLElement | null | undefined) {
  if (!element) return;
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: "nearest" });
  if (element instanceof HTMLAnchorElement) element.click();
}
