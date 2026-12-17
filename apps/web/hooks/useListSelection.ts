import { useState, type MouseEvent } from "react";

export function useListSelection() {
  const [selectedIds, setSelectedIds] = useState(() => new Set<string>());

  function selectRow(
    id: string,
    focusedId: string | undefined,
    event: { ctrlKey: boolean; metaKey: boolean },
  ) {
    const additive = event.ctrlKey || event.metaKey;
    setSelectedIds((previous) => {
      if (!additive) return new Set([id]);
      const next = new Set(
        previous.size || !focusedId ? previous : [focusedId],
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
    rowProps(id: string, focusedId: string | undefined, open: () => void) {
      return {
        "aria-current": id === focusedId || undefined,
        "aria-pressed": selectedIds.has(id),
        onClick(event: MouseEvent<HTMLButtonElement>) {
          selectRow(id, focusedId, event);
          open();
        },
        onContextMenu: () => selectContextRow(id),
      };
    },
    clearSelection: () => setSelectedIds(new Set()),
  };
}
