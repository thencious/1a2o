import { useState, type MouseEvent } from "react";

export function useListSelection() {
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set<string>());

  function selectRow(
    id: string,
    focusedId: string | undefined,
    event: { ctrlKey: boolean; metaKey: boolean },
  ) {
    const additive = selecting || event.ctrlKey || event.metaKey;
    setSelectedIds((previous) => {
      if (!additive) return new Set([id]);
      const next = new Set(
        selecting || previous.size || !focusedId ? previous : [focusedId],
      );
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectContextRow(id: string) {
    setSelectedIds((previous) => (previous.has(id) ? previous : new Set([id])));
  }
  return {
    selectedIds,
    selecting,
    toggleSelectionMode() {
      setSelecting((active) => !active);
      setSelectedIds(new Set());
    },
    rowProps(id: string, focusedId: string | undefined, open: () => void) {
      return {
        "aria-current": id === focusedId || undefined,
        "aria-pressed": selectedIds.has(id),
        onClick(event: MouseEvent<HTMLButtonElement>) {
          selectRow(id, focusedId, event);
          if (!selecting) open();
        },
        onContextMenu: () => selectContextRow(id),
      };
    },
    clearSelection() {
      setSelecting(false);
      setSelectedIds(new Set());
    },
  };
}
