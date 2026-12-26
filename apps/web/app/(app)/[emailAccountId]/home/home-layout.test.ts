import { expect, it } from "vitest";
import { allPanels, readLayout, swapPanels, togglePanel } from "./home-layout";

it("restores a closed panel in its rearranged position without moving the others", () => {
  const initial = readLayout(null);
  const reordered = swapPanels(initial, "mail", "agents");
  const hidden = togglePanel(reordered, "agents");
  const restored = togglePanel(readLayout(JSON.stringify(hidden)), "agents");
  expect(hidden.hidden).toEqual(["agents"]);
  expect(restored.order[0]).toBe("agents");
  expect(restored.order[4]).toBe("mail");
  expect(restored).toEqual(reordered);
  expect(initial.order).toEqual(allPanels);
});
it("ignores unknown panels and corrupt storage and keeps newly available panels", () => {
  expect(readLayout("invalid")).toEqual(readLayout(null));
  const result = readLayout(
    JSON.stringify({
      order: ["notes", "notes", "removed"],
      hidden: ["removed", "mail", "mail"],
    }),
  );
  expect(result.order).toEqual([
    "notes",
    ...allPanels.filter((id) => id !== "notes"),
  ]);
  expect(result.hidden).toEqual(["mail"]);
});
