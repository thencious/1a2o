"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { SidebarTrigger } from "@/components/ui/sidebar";

export function AppSidebarHeader({
  collapsed,
  hideToggle = false,
}: {
  collapsed: boolean;
  hideToggle?: boolean;
}) {
  if (hideToggle) return null;
  const Icon = collapsed ? ChevronRight : ChevronLeft;
  const label = collapsed ? "Expand sidebar" : "Collapse sidebar";
  return (
    <div
      className={
        collapsed
          ? "flex shrink-0 justify-center pb-0.5"
          : "relative flex min-h-[var(--desktop-traffic-lights-height,0px)] shrink-0 justify-end pb-0.5"
      }
    >
      <SidebarTrigger
        name="left-sidebar"
        data-desktop-mac-titlebar-toggle
        className="h-6 w-7"
        aria-expanded={!collapsed}
        aria-label={label}
        title={label}
      >
        <Icon className="size-4" aria-hidden="true" />
      </SidebarTrigger>
    </div>
  );
}
