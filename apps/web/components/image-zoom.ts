export type Point = { x: number; y: number };
export type View = Point & { scale: number };
type Bounds = {
  width: number;
  height: number;
  imageWidth: number;
  imageHeight: number;
};

export const fitImage: View = { x: 0, y: 0, scale: 1 };

// Coordinates are relative to the center of the viewport. A drag moves
// the anchor, a pinch both moves it and changes the distance between fingers.
export function transformImage(
  view: View,
  bounds: Bounds,
  from: Point,
  to: Point,
  factor: number,
): View {
  const scale = Math.max(1, view.scale * factor);
  if (scale === 1) return fitImage;
  if (!Number.isFinite(scale) || factor <= 0) return view;
  const x = to.x + (view.x - from.x) * (scale / view.scale);
  const y = to.y + (view.y - from.y) * (scale / view.scale);
  const maxX = Math.max(0, (bounds.imageWidth * scale - bounds.width) / 2);
  const maxY = Math.max(0, (bounds.imageHeight * scale - bounds.height) / 2);
  if (![x, y, maxX, maxY].every(Number.isFinite)) return view;
  return {
    scale,
    x: maxX ? Math.max(-maxX, Math.min(maxX, x)) : 0,
    y: maxY ? Math.max(-maxY, Math.min(maxY, y)) : 0,
  };
}

export function gesture(points: Iterable<Point>) {
  const [first, second] = points;
  if (!second) return { center: first, distance: 0 };
  return {
    center: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
    distance: Math.hypot(first.x - second.x, first.y - second.y),
  };
}

export function wheelFactor(delta: number, mode: number, pinch: boolean) {
  const pixels = delta * (mode === 1 ? 16 : mode === 2 ? 240 : 1);
  // Normalize individual spikes without putting a ceiling on magnification.
  const step = -pixels * (pinch ? 0.01 : 0.002);
  return Math.exp(Math.max(-1, Math.min(1, step)));
}
