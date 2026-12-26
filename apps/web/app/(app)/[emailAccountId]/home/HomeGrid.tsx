import {
  Activity,
  type PointerEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { panelNames, type PanelId } from "./home-layout";
import {
  clampSize,
  homeGeometry,
  type Divider,
  type HomeBounds,
} from "./home-resize";
import { PanelControls, type useHomeLayout } from "./HomeLayout";
import { HomeSection } from "./HomeSection";
import styles from "./home.module.css";

type Layout = ReturnType<typeof useHomeLayout>;
type Preview = { key: string; value: number } | null;

export function HomeGrid({
  layout,
  content,
  android,
}: {
  layout: Layout;
  content: Record<PanelId, ReactNode>;
  android: boolean;
}) {
  const [bounds, setBounds] = useState<HomeBounds>();
  const [preview, setPreview] = useState<Preview>(null);
  const { grid, visible, sizes } = layout;
  useLayoutEffect(() => {
    const viewport = grid.current?.parentElement;
    if (!viewport) return;
    function measure() {
      if (!viewport?.clientWidth || !viewport.clientHeight) return;
      const style = getComputedStyle(viewport);
      const gap = Number.parseFloat(style.paddingLeft);
      const width = viewport.clientWidth - 2 * gap;
      const height = viewport.clientHeight - gap;
      const mode = style
        .getPropertyValue("--home-mode")
        .trim() as HomeBounds["mode"];
      setBounds({ width, height, gap, mode });
      setPreview(null);
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [grid]);

  // Only the boxes rerender on pointer moves. Keep the panel contents and
  // the agent portal in their original positions in the React tree.
  const geometry =
    bounds &&
    homeGeometry(
      bounds,
      visible,
      preview ? { ...sizes, [preview.key]: preview.value } : sizes,
    );
  return (
    <div className={styles.viewport}>
      <div
        ref={grid}
        className={styles.grid}
        data-count={visible.length}
        data-android={android || undefined}
        style={{ height: geometry?.height }}
      >
        {geometry &&
          layout.available.map((id) => {
            const position = visible.indexOf(id);
            return (
              <HomeSection
                tab={id}
                key={id}
                name={panelNames[id]}
                position={position}
                box={geometry.boxes[position]}
              >
                <Activity mode={position < 0 ? "hidden" : "visible"}>
                  <PanelControls layout={layout} id={id} />
                  {content[id]}
                </Activity>
              </HomeSection>
            );
          })}
        {geometry?.dividers.map((divider) => (
          <ResizeHandle
            key={divider.key}
            divider={divider}
            layout={layout}
            active={preview?.key === divider.key}
            preview={setPreview}
          />
        ))}
        {!visible.length && (
          <button
            type="button"
            className={styles.restore}
            onClick={layout.reset}
          >
            Restore all panels
          </button>
        )}
      </div>
      <div
        className={styles.ghost}
        ref={layout.ghost}
        hidden
        aria-hidden="true"
      />
    </div>
  );
}

function ResizeHandle({
  divider,
  layout,
  active,
  preview,
}: {
  divider: Divider;
  layout: Layout;
  active: boolean;
  preview: (size: Preview) => void;
}) {
  const { key, vertical, value, scale, min, max, before, after } = divider;
  const name = (i: number) => panelNames[layout.visible[i]];
  const label =
    after === undefined
      ? `Resize ${name(before)}`
      : `Resize ${name(before)} and ${name(after)}`;
  const drag = useRef<{
    pointer: number;
    origin: number;
    start: number;
  } | null>(null);
  const position = (e: PointerEvent) => (vertical ? e.clientX : e.clientY);
  const size = (pixels: number) => clampSize(pixels, min, max) / scale;
  function cancel() {
    if (!drag.current) return;
    drag.current = null;
    preview(null);
  }

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={vertical ? "vertical" : "horizontal"}
      aria-valuemin={Math.round(min)}
      aria-valuemax={Math.round(max)}
      aria-valuenow={Math.round(value)}
      aria-valuetext={`${Math.round(value)} px`}
      title="Drag to resize · Double-click to reset"
      className={styles.divider}
      data-home-resize={key}
      data-active={active || undefined}
      style={divider.box}
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary) return;
        e.preventDefault();
        e.currentTarget.focus({ preventScroll: true });
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = {
          pointer: e.pointerId,
          origin: position(e),
          start: value,
        };
      }}
      onPointerMove={(e) => {
        const current = drag.current;
        if (!current || current.pointer !== e.pointerId) return;
        preview({
          key,
          value: size(current.start + position(e) - current.origin),
        });
      }}
      onPointerUp={(e) => {
        const current = drag.current;
        if (!current || current.pointer !== e.pointerId) return;
        const delta = position(e) - current.origin;
        cancel();
        if (delta) layout.resize(key, size(current.start + delta));
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onBlur={cancel}
      onDoubleClick={() => layout.resize(key, undefined)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          cancel();
          return;
        }
        if (drag.current) return;
        const step = e.shiftKey ? 48 : 12;
        const targets: Record<string, number> = {
          Home: min,
          End: max,
          [vertical ? "ArrowLeft" : "ArrowUp"]: value - step,
          [vertical ? "ArrowRight" : "ArrowDown"]: value + step,
        };
        if (!Object.hasOwn(targets, e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        layout.resize(key, size(targets[e.key]));
      }}
    />
  );
}
