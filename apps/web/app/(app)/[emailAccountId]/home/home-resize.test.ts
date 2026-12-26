import { expect, it } from "vitest";
import { allPanels, readLayout, swapPanels, togglePanel } from "./home-layout";
import { type Box, homeGeometry, type HomeBounds } from "./home-resize";

const wide: HomeBounds = { width: 1324, height: 794, gap: 12, mode: "wide" };
const medium: HomeBounds = { width: 768, height: 820, gap: 10, mode: "medium" };
const phone: HomeBounds = { width: 360, height: 720, gap: 8, mode: "stack" };

it("reads older layouts and ignores invalid or out of range saved sizes", () => {
  expect(readLayout('{"order":["notes"]}').sizes).toEqual({});
  const { sizes } = readLayout(
    JSON.stringify({
      sizes: {
        "wide:6:x:0": 0.38,
        "medium:6:x:0": null,
        "medium:6:x:1": "0.9",
        "wide:3:x:0": 2,
        "stack:notes": 426,
        "stack:unknown": 400,
        unexpected: 1,
      },
    }),
  );
  expect(sizes).toEqual({ "wide:6:x:0": 0.38, "stack:notes": 426 });
});

it("shares widths by column, resizes heights independently and restores each arrangement", () => {
  const layout = readLayout(
    JSON.stringify({ sizes: { "wide:6:x:0": 0.4, "wide:6:y1:0": 0.5 } }),
  );
  const start = homeGeometry(wide, layout.order, {});
  const resized = homeGeometry(wide, layout.order, layout.sizes);
  expect(resized.boxes[0].width).toBe(520);
  expect(resized.boxes[1].width).toBe(520);
  expect(resized.boxes[2].height).toBe(391);
  expect(resized.boxes[3].height).toBe(391);
  expect(resized.boxes[0].height).toBe(start.boxes[0].height);
  expect(resized.boxes[4]).toEqual(start.boxes[4]);
  const restored = togglePanel(
    readLayout(JSON.stringify(togglePanel(layout, "notes"))),
    "notes",
  );
  expect(homeGeometry(wide, restored.order, restored.sizes)).toEqual(resized);
  const swapped = swapPanels(layout, "mail", "todo");
  expect(homeGeometry(wide, swapped.order, swapped.sizes).boxes).toEqual(
    resized.boxes,
  );
  expect(homeGeometry(medium, layout.order, layout.sizes)).toEqual(
    homeGeometry(medium, layout.order, {}),
  );
  const narrower = homeGeometry(
    { ...wide, width: 1224 },
    layout.order,
    layout.sizes,
  );
  expect(narrower.boxes[0].width).toBe(480);
});

it("lets each panel in the phone stack grow without shrinking the next one", () => {
  const original = homeGeometry(phone, allPanels, {});
  const next = homeGeometry(phone, allPanels, { "stack:messages": 480 });
  expect(next.boxes[1].height).toBe(480);
  expect(next.boxes[2].height).toBe(original.boxes[2].height);
  expect(next.height).toBe(original.height + 480 - original.boxes[1].height);
  expect(next.dividers.at(-1)?.key).toBe("stack:notes");
});

function overlaps(a: Box, b: Box) {
  return (
    Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left) >
      0.01 &&
    Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top) > 0.01
  );
}

it.each([
  wide,
  medium,
  phone,
])("tiles every $mode arrangement without holes or overlaps, including at the limits", (bounds) => {
  for (let count = 1; count <= 6; count++) {
    const visible = allPanels.slice(0, count);
    const original = homeGeometry(bounds, visible, {});
    const keys = original.dividers.map((d) => d.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const value of [0.001, 0.999, 0.4]) {
      const sizes = Object.fromEntries(keys.map((key) => [key, value]));
      const { boxes, dividers, height } = homeGeometry(bounds, visible, sizes);
      const all = [...boxes, ...dividers.map((d) => d.box)];
      expect(boxes).toHaveLength(count);
      expect(boxes.every((b) => b.height >= 131.99 && b.width >= 277.99)).toBe(
        true,
      );
      expect(
        all.every(
          (b) =>
            b.left >= 0 &&
            b.top >= 0 &&
            b.left + b.width <= bounds.width + 0.01 &&
            b.top + b.height <= height + 0.01,
        ),
      ).toBe(true);
      expect(
        all.some((a, i) => all.slice(i + 1).some((b) => overlaps(a, b))),
      ).toBe(false);
      expect(
        all.reduce((sum, rect) => sum + rect.width * rect.height, 0),
      ).toBeCloseTo(bounds.width * height);
    }
  }
});
