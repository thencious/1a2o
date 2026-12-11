import { describe, expect, it } from "vitest";
import {
  moveItem,
  applySavedOrder,
  parseSavedOrder,
} from "@/utils/workspace/item-order";
describe("agent panel order", () => {
  it("keeps saved order through polling, omits removed panels and appends new ones", () => {
    const panels = [{ id: "a" }, { id: "b" }, { id: "new" }];
    expect(applySavedOrder(panels, ["removed", "b", "b", "a"])).toEqual([
      panels[1],
      panels[0],
      panels[2],
    ]);
    expect(panels.map((panel) => panel.id)).toEqual(["a", "b", "new"]);
  });
  it("moves in either direction, including between rows of four", () => {
    const ids = ["a", "b", "c", "d", "e"];
    expect(moveItem(ids, "a", "e")).toEqual(["b", "c", "d", "e", "a"]);
    expect(moveItem(ids, "e", "a")).toEqual(["e", "a", "b", "c", "d"]);
    expect(moveItem(ids, "missing", "a")).toBe(ids);
    expect(moveItem(ids, "a", "a")).toBe(ids);
  });
  it("restores saved orders and safely handles malformed storage", () => {
    expect(parseSavedOrder('["b","a","b"]')).toEqual(["b", "a"]);
    expect(parseSavedOrder("{bad")).toEqual([]);
    expect(parseSavedOrder('["a",3]')).toEqual([]);
  });
});
