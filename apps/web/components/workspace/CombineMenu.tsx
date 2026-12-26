"use client";

import type { ReactNode } from "react";
import { ListChecks, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import type { useListSelection } from "@/hooks/useListSelection";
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

export function CombineToolbar({
  selection,
  label,
  disabled,
  onCombine,
  children,
}: {
  selection: ReturnType<typeof useListSelection>;
  label: string;
  disabled: boolean;
  onCombine: () => void;
  children: ReactNode;
}) {
  if (selection.selecting) {
    return (
      <>
        <Button
          data-mobile-back
          className="size-10 shrink-0"
          size="icon"
          variant="ghost"
          aria-label="Cancel selection"
          onClick={selection.toggleSelectionMode}
        >
          <X className="size-4" />
        </Button>
        <span aria-live="polite" className="flex-1 whitespace-nowrap text-sm">
          {selection.selectedIds.size}{" "}
          <span className="max-[360px]:sr-only">selected</span>
        </span>
        <Button
          size="sm"
          className="min-h-10 shrink-0 max-[360px]:px-2"
          disabled={disabled}
          onClick={onCombine}
        >
          {label}
        </Button>
      </>
    );
  }
  return (
    <>
      {children}
      <Button
        size="icon"
        variant="outline"
        className="size-10 shrink-0 rounded-lg [@media(hover:hover)_and_(min-width:768px)]:hidden"
        aria-label="Select multiple"
        onClick={selection.toggleSelectionMode}
      >
        <ListChecks className="size-4" />
      </Button>
    </>
  );
}

export function CombineDialog({
  open,
  onOpenChange,
  busy,
  title,
  description,
  error,
  children,
  actions,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  title: string;
  description: string;
  error: string;
  children?: ReactNode;
  actions: ReactNode;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent className="grid-cols-1 [overflow-wrap:anywhere] max-sm:w-[calc(100vw-1.5rem)] max-sm:rounded-xl max-sm:p-4 sm:max-w-2xl">
        <DialogTitle className="pr-6">{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        {children}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter className="min-w-0 gap-2 sm:flex-wrap sm:space-x-0 [&>button]:h-auto [&>button]:min-h-11 [&>button]:whitespace-normal">
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          {actions}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
