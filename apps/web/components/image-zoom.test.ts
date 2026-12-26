import { describe, expect, it } from "vitest";
import { fitImage, gesture, transformImage, wheelFactor } from "./image-zoom";

const bounds = { width: 800, height: 500, imageWidth: 800, imageHeight: 500 };
const center = { x: 0, y: 0 };

describe("image zoom", () => {
  it("keeps the pixel under the mouse fixed through repeated wheel zooms", () => {
    const point = { x: 120, y: -64 };
    let view = fitImage;
    for (let i = 0; i < 60; i++) {
      view = transformImage(
        view,
        bounds,
        point,
        point,
        wheelFactor(-100, 0, false),
      );
    }
    expect(view.scale).toBeGreaterThan(100_000);
    expect((point.x - view.x) / view.scale).toBeCloseTo(point.x);
    expect((point.y - view.y) / view.scale).toBeCloseTo(point.y);
    for (let i = 0; i < 61; i++)
      view = transformImage(
        view,
        bounds,
        point,
        point,
        wheelFactor(100, 0, false),
      );
    expect(view).toEqual(fitImage);
  });
  it("moves a pinched point with the midpoint and pans after lifting one finger", () => {
    const start = gesture([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]);
    const end = gesture([
      { x: -20, y: 25 },
      { x: 180, y: 25 },
    ]);
    const zoom = transformImage(
      fitImage,
      bounds,
      start.center,
      end.center,
      end.distance / start.distance,
    );
    expect(zoom).toEqual({ scale: 2, x: -20, y: 25 });
    const remaining = gesture([{ x: 180, y: 25 }]);
    expect(
      transformImage(zoom, bounds, remaining.center, { x: 185, y: 30 }, 1),
    ).toEqual({ scale: 2, x: -15, y: 30 });
  });
  it("doesn't drift into the blank margins of a tall photo", () => {
    const view = transformImage(
      fitImage,
      { ...bounds, imageWidth: 200 },
      center,
      { x: 900, y: 900 },
      2,
    );
    expect(view).toEqual({ scale: 2, x: 0, y: 250 });
    expect(transformImage(view, bounds, center, center, 0.1)).toEqual(fitImage);
  });
  it("handles trackpad, pixel, line and page deltas in both directions", () => {
    expect(wheelFactor(-2, 1, false)).toBeCloseTo(wheelFactor(-32, 0, false));
    for (const mode of [0, 1, 2]) {
      const step = wheelFactor(-2, mode, true);
      expect(step).toBeGreaterThan(1);
      expect(step * wheelFactor(2, mode, true)).toBeCloseTo(1);
    }
  });
});
