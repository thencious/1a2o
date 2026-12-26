import type { PanelId, PanelSizes } from "./home-layout";

export type HomeBounds = {
  width: number;
  height: number;
  gap: number;
  mode: "wide" | "medium" | "stack";
};

export type Box = { left: number; top: number; width: number; height: number };
export type Divider = {
  key: string;
  box: Box;
  vertical: boolean;
  before: number;
  after?: number;
  min: number;
  max: number;
  value: number;
  scale: number;
};

type Tile =
  | number
  | {
      axis: "x" | "y0" | "y1" | "y2";
      children: Tile[];
      cuts: number[];
    };

function columns(children: Tile[], cuts = [0.5]): Tile {
  return { axis: "x", children, cuts };
}
function rows(axis: "y0" | "y1" | "y2", children: Tile[], cuts = [0.5]): Tile {
  return { axis, children, cuts };
}

// Leaves are slots, not component owners. Swapping two panels never remounts
// their editors or agent sessions. Cuts are fractions of space excluding gaps.
function structure(count: number, medium: boolean): Tile {
  const thirds = [1 / 3.2, 2.35 / 3.2];
  switch (count) {
    case 6:
      return medium
        ? columns([
            rows("y0", [0, 2, 3], thirds),
            rows("y1", [1, 4, 5], thirds),
          ])
        : columns(
            [
              rows("y0", [0, 1]),
              rows("y1", [2, 3], [0.61]),
              rows("y2", [4, 5], [0.61]),
            ],
            [1.06 / 3.1, 1.98 / 3.1],
          );
    case 5:
      return medium
        ? rows(
            "y2",
            [
              columns([
                rows("y0", [0, 2], [1 / 2.35]),
                rows("y1", [1, 3], [1 / 2.35]),
              ]),
              4,
            ],
            [2.35 / 3.2],
          )
        : columns([rows("y0", [0, 1]), 2, rows("y2", [3, 4])], [1 / 3, 2 / 3]);
    case 4:
      return columns([rows("y0", [0, 1]), rows("y1", [2, 3])]);
    case 3:
      return medium
        ? rows("y2", [columns([0, 1]), 2])
        : columns([0, 1, 2], [1 / 3, 2 / 3]);
    case 2:
      return columns([0, 1]);
    default:
      return 0;
  }
}

function slot(tile: Tile, last = false): number {
  if (typeof tile === "number") return tile;
  return slot(tile.children[last ? tile.children.length - 1 : 0], last);
}

function minHeight(id: PanelId) {
  if (id === "agents") return 195;
  if (id === "calendars") return 170;
  return 132;
}

function minimum(
  tile: Tile,
  vertical: boolean,
  visible: PanelId[],
  gap: number,
): number {
  if (typeof tile === "number")
    return vertical ? 278 : minHeight(visible[tile]);
  const sizes = tile.children.map((child) =>
    minimum(child, vertical, visible, gap),
  );
  if (vertical !== (tile.axis === "x")) return Math.max(...sizes);
  return sizes.reduce((sum, size) => sum + size + gap, -gap);
}

export function clampSize(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

export function homeGeometry(
  { width, height, gap, mode }: HomeBounds,
  visible: PanelId[],
  sizes: PanelSizes,
) {
  const boxes: Box[] = [];
  const dividers: Divider[] = [];
  const count = visible.length;
  if (count === 0) return { boxes, dividers, height };
  if (mode === "stack" && count > 1) {
    let top = 0;
    for (const [index, id] of visible.entries()) {
      const key = `stack:${id}`;
      const tall = id === "calendars" || id === "agents";
      const initial = tall
        ? clampSize(height * 0.62, 360, 550)
        : clampSize(height * 0.4, 240, 350);
      const min = minHeight(id);
      const max = Math.max(760, height);
      const value = clampSize(sizes[key] ?? initial, min, max);
      boxes.push({ left: 0, top, width, height: value });
      top += value;
      dividers.push({
        key,
        box: { left: 0, top, width, height: gap },
        vertical: false,
        before: index,
        min,
        max,
        value,
        scale: 1,
      });
      top += gap;
    }
    return { boxes, dividers, height: top };
  }

  const tree = structure(count, mode === "medium");
  const baseline =
    mode === "stack"
      ? 0
      : mode === "medium" && count >= 5
        ? 570
        : count === 6
          ? 495
          : 455;
  const fullHeight = Math.max(
    height,
    baseline,
    minimum(tree, false, visible, gap),
  );
  function place(tile: Tile, box: Box) {
    if (typeof tile === "number") {
      boxes[tile] = box;
      return;
    }
    const { axis, children, cuts } = tile;
    const vertical = axis === "x";
    const scale = (vertical ? box.width : box.height) - cuts.length * gap;
    const mins = children.map((child) =>
      minimum(child, vertical, visible, gap),
    );
    const key = (index: number) => `${mode}:${count}:${axis}:${index}`;
    const stops = [0];
    for (const [i, fraction] of cuts.entries()) {
      // Reserve every subsequent minimum, including across a window resize.
      const max = scale - mins.slice(i + 1).reduce((sum, min) => sum + min, 0);
      stops.push(
        clampSize((sizes[key(i)] ?? fraction) * scale, stops[i] + mins[i], max),
      );
    }
    stops.push(scale);
    for (const [i, child] of children.entries()) {
      const start = stops[i] + i * gap;
      const end = stops[i + 1] + i * gap;
      place(
        child,
        vertical
          ? { ...box, left: box.left + start, width: end - start }
          : { ...box, top: box.top + start, height: end - start },
      );
      if (i === cuts.length) continue;
      dividers.push({
        key: key(i),
        box: vertical
          ? { ...box, left: box.left + end, width: gap }
          : { ...box, top: box.top + end, height: gap },
        vertical,
        before: slot(child, true),
        after: slot(children[i + 1]),
        min: stops[i] + mins[i],
        max: stops[i + 2] - mins[i + 1],
        value: stops[i + 1],
        scale,
      });
    }
  }
  place(tree, { left: 0, top: 0, width, height: fullHeight });
  return { boxes, dividers, height: fullHeight };
}
