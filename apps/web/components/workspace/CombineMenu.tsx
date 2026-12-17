"use client";

import type { ReactNode } from "react";
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
} from "@/components/ui/context-menu";

// The row updates selection before the context event reaches the list.
// One menu serves all rows, even when the directory spans thousands of people.
export function CombineMenu({
  children,
  label,
  disabled,
  onCombine,
}: {
  children: ReactNode;
  label: string;
  disabled: boolean;
  onCombine: () => void;
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div>{children}</div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem disabled={disabled} onSelect={onCombine}>
          {label}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
