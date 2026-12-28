import { ContextMenuItem } from "@/components/ui/context-menu";
import { moveItem } from "@/utils/workspace/item-order";

/** Long-press alternative to dragging, with the same ordering and persistence. */
export function MoveMenuItems({
  id,
  order,
  visible = order,
  onMove,
}: {
  id: string;
  order: string[];
  visible?: string[];
  onMove: (ids: string[]) => void;
}) {
  const index = visible.indexOf(id);
  if (index < 0 || visible.length < 2) return null;
  const item = (offset: number, label: string) => {
    const target = visible[index + offset];
    return (
      <ContextMenuItem
        className="min-h-11"
        disabled={!target}
        onSelect={() => onMove(moveItem(order, id, target))}
      >
        {label}
      </ContextMenuItem>
    );
  };
  return (
    <>
      {item(-1, "Move left")}
      {item(1, "Move right")}
    </>
  );
}
