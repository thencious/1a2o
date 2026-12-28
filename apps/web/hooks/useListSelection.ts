import { useState, type MouseEvent } from "react";
import { useRowSelectionGesture } from "@/hooks/useRowSelectionGesture";

function toggle(ids: Set<string>, id: string) {
  const next = new Set(ids);
  if (!next.delete(id)) next.add(id);
  return next;
}

function emptySelection() {
  return { ids: new Set<string>(), selecting: false };
}

export function useListSelection() {
  const [{ ids, selecting }, setSelection] = useState(emptySelection);
  const rowGesture = useRowSelectionGesture();

  function toggleTouch(id: string) {
    setSelection((previous) => {
      // A desktop preview isn't part of a fresh long-press selection.
      const ids = previous.selecting ? toggle(previous.ids, id) : new Set([id]);
      return { ids, selecting: ids.size > 0 };
    });
  }

  return {
    selectedIds: ids,
    selecting,
    rowProps(id: string, focusedId: string | undefined, open: () => void) {
      return {
        ...rowGesture(
          () => toggleTouch(id),
          selecting,
          () => {
            if (!ids.has(id))
              setSelection({ ids: new Set([id]), selecting: false });
          },
        ),
        "aria-current": id === focusedId || undefined,
        "aria-pressed": ids.has(id),
        "data-row-selected": selecting && ids.has(id) ? "" : undefined,
        onClick(event: MouseEvent<HTMLButtonElement>) {
          if (selecting) return toggleTouch(id);
          const additive = event.ctrlKey || event.metaKey;
          const previous = ids.size || !focusedId ? ids : new Set([focusedId]);
          setSelection({
            ids: additive ? toggle(previous, id) : new Set([id]),
            selecting: false,
          });
          open();
        },
      };
    },
    clearSelection() {
      setSelection(emptySelection());
    },
  };
}
