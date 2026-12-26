import { Check, GripVertical, Plus, RotateCcw, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  allPanels,
  panelNames,
  readLayout,
  swapPanels,
  togglePanel,
  type HomeLayout,
  type PanelId,
} from "./home-layout";
import styles from "./home.module.css";

export function useHomeLayout(userId: string, android: boolean) {
  const key = `1a2o:home:layout:${userId}`;
  const [layout, setLayout] = useState(() => {
    try {
      return readLayout(localStorage.getItem(key));
    } catch {
      return readLayout(null);
    }
  });
  const save = useCallback(
    (next: HomeLayout) => {
      setLayout(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {}
    },
    [key],
  );
  const swap = useCallback(
    (from: PanelId, to: PanelId) => save(swapPanels(layout, from, to)),
    [layout, save],
  );
  const toggle = (id: PanelId) => save(togglePanel(layout, id));
  const resize = (key: string, value: number | undefined) => {
    const sizes = { ...layout.sizes };
    if (value === undefined) delete sizes[key];
    else sizes[key] = value;
    save({ ...layout, sizes });
  };
  const available = allPanels.filter((panel) => !android || panel !== "agents");
  const visible = layout.order.filter(
    (id) => available.includes(id) && !layout.hidden.includes(id),
  );
  const drag = usePanelDrag(swap);

  function moveWithKeys(event: KeyboardEvent, id: PanelId) {
    const offsets: Record<string, number[]> = {
      ArrowRight: [1, 0],
      ArrowLeft: [-1, 0],
      ArrowDown: [0, 1],
      ArrowUp: [0, -1],
    };
    const delta = offsets[event.key];
    const parent = event.currentTarget.closest("[data-home-section]");
    if (!delta || !parent || !drag.grid.current) return;
    event.preventDefault();
    const box = parent.getBoundingClientRect();
    // Choose the closest panel in the requested direction in the current
    // responsive layout, including when there are gaps in the saved order.
    let best = Number.POSITIVE_INFINITY;
    let target: PanelId | undefined;
    for (const other of drag.grid.current.querySelectorAll<HTMLElement>(
      "[data-home-section]:not([hidden])",
    )) {
      const rect = other.getBoundingClientRect();
      const dx = rect.left + rect.width / 2 - box.left - box.width / 2;
      const dy = rect.top + rect.height / 2 - box.top - box.height / 2;
      const distance = dx * delta[0] + dy * delta[1];
      const sideways = Math.abs(dy * delta[0] + dx * delta[1]);
      if (distance > 0 && distance >= sideways && distance + sideways < best) {
        best = distance + sideways;
        target = other.dataset.homeSection as PanelId;
      }
    }
    if (target) swap(id, target);
  }

  return {
    ...drag,
    sizes: layout.sizes,
    resize,
    visible,
    available,
    toggle,
    moveWithKeys,
    reset: () => save(readLayout(null)),
  };
}

type Controls = ReturnType<typeof useHomeLayout>;

export function PanelMenu({ layout }: { layout: Controls }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          className={styles.add}
          type="button"
          aria-label="Add or remove panels"
          title="Add or remove panels"
        >
          <Plus size={17} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-48 p-1.5"
        aria-label="Home panels"
      >
        {layout.available.map((id) => (
          <button
            key={id}
            type="button"
            className={styles.menuItem}
            aria-pressed={layout.visible.includes(id)}
            onClick={() => layout.toggle(id)}
          >
            {panelNames[id]}
            {layout.visible.includes(id) && <Check size={14} />}
          </button>
        ))}
        <div className="my-1 border-t" />
        <button
          type="button"
          className={styles.menuItem}
          onClick={layout.reset}
        >
          Reset layout <RotateCcw size={13} />
        </button>
      </PopoverContent>
    </Popover>
  );
}

export function PanelControls({
  layout,
  id,
}: {
  layout: Controls;
  id: PanelId;
}) {
  return (
    <>
      <button
        type="button"
        data-home-grip=""
        aria-label={`Move ${panelNames[id]}`}
        title="Drag to move or use arrow keys"
        onKeyDown={(e) => layout.moveWithKeys(e, id)}
        className={styles.grip}
      >
        <GripVertical size={14} />
      </button>
      <button
        type="button"
        aria-label={`Close ${panelNames[id]}`}
        title="Hide from Home"
        onClick={() => layout.toggle(id)}
        className={styles.close}
      >
        <X size={14} />
      </button>
    </>
  );
}

// Pointer events cover touch and mouse. Bind to the DOM so the shared agent
// surface participates even though its React owner lives outside the grid.
function usePanelDrag(swap: (from: PanelId, to: PanelId) => void) {
  const grid = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = grid.current,
      label = ghost.current;
    if (!root || !label) return;
    let drag:
      | {
          pointer: number;
          x: number;
          y: number;
          panel: HTMLElement;
          from: PanelId;
          over?: HTMLElement;
          moving: boolean;
        }
      | undefined;
    let suppressClick = false;
    const clear = () => {
      if (!drag) return;
      delete drag.panel.dataset.moving;
      if (drag.over) delete drag.over.dataset.drop;
      label.hidden = true;
      drag = undefined;
    };
    const down = (e: PointerEvent) => {
      suppressClick = false;
      const node = e.target;
      if (
        e.button !== 0 ||
        !e.isPrimary ||
        !(node instanceof Element) ||
        !node.closest(
          "[data-home-grip],[data-home-header],[data-agent-panel] > header",
        ) ||
        node.closest(
          "input,textarea,select,button:not([data-home-grip],[data-agent-title]),[data-agent-options]",
        )
      )
        return;
      const panel = node.closest<HTMLElement>("[data-home-section]");
      if (!panel || !root.contains(panel)) return;
      clear();
      drag = {
        pointer: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        panel,
        from: panel.dataset.homeSection as PanelId,
        moving: false,
      };
    };
    const move = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.pointer) return;
      if (!drag.moving) {
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
        drag.moving = true;
        drag.panel.dataset.moving = "";
        label.textContent = panelNames[drag.from];
        label.hidden = false;
        root.setPointerCapture(e.pointerId);
      }
      label.style.transform = `translate3d(${e.clientX + 10}px,${e.clientY + 12}px,0)`;
      const hit = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest<HTMLElement>("[data-home-section]");
      if (drag.over) delete drag.over.dataset.drop;
      drag.over =
        hit && hit !== drag.panel && root.contains(hit) ? hit : undefined;
      if (drag.over) drag.over.dataset.drop = "";
    };
    const finish = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.pointer) return;
      const { moving, from, over } = drag;
      clear();
      if (!moving) return;
      suppressClick = true;
      if (over) swap(from, over.dataset.homeSection as PanelId);
    };
    const events = new AbortController();
    const opts = { capture: true, signal: events.signal };
    root.addEventListener("pointerdown", down, opts);
    root.addEventListener(
      "dragstart",
      (e) => {
        if (drag) e.preventDefault();
      },
      opts,
    );
    root.addEventListener(
      "click",
      (e) => {
        if (suppressClick && e.detail) {
          e.preventDefault();
          e.stopPropagation();
          suppressClick = false;
        }
      },
      opts,
    );
    window.addEventListener("pointermove", move, opts);
    window.addEventListener("pointerup", finish, opts);
    window.addEventListener("pointercancel", clear, opts);
    // A pointer down can blur an editor or menu button inside Home. Only
    // cancel the drag when the window itself loses focus.
    window.addEventListener("blur", clear, { signal: events.signal });
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") clear();
      },
      opts,
    );
    return () => {
      events.abort();
      clear();
    };
  }, [swap]);
  return { grid, ghost };
}
