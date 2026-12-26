import { expect, it, vi } from "vitest";
import {
  mergeSavedItems,
  reconnectHistory,
  type Turn,
  savedItems,
  type ReadActivity,
} from "./conversation-history";

const item = (id: string, text = id) => ({ id, type: "agentMessage", text });

it("restores chronological order without duplicating a boundary item or replacing a live reply", async () => {
  const rpc = vi
    .fn<ReadActivity>()
    .mockResolvedValueOnce({
      data: [item("3"), item("2")],
      nextCursor: "older",
    })
    .mockResolvedValueOnce({ data: [item("2", "stale"), item("1")] });
  const saved = await savedItems(rpc, "turn", new AbortController().signal);
  expect(rpc).toHaveBeenLastCalledWith("turnItems", {
    turnId: "turn",
    cursor: "older",
  });
  const current = [item("1"), item("3", "live"), item("4")];
  expect(mergeSavedItems(saved, current)).toEqual([
    item("1"),
    item("2"),
    item("3", "live"),
    item("4"),
  ]);
});

it("stops paging when a panel closes mid-read", async () => {
  const controller = new AbortController();
  const rpc = vi
    .fn<ReadActivity>()
    .mockResolvedValue({ data: [item("1")], nextCursor: "more" });
  const request = savedItems(rpc, "closed", controller.signal);
  controller.abort();
  await expect(request).rejects.toMatchObject({ name: "AbortError" });
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("rejects a repeated cursor instead of looping on the same saved activity", async () => {
  const rpc = vi
    .fn<ReadActivity>()
    .mockResolvedValue({ data: [], nextCursor: "stuck" });
  await expect(
    savedItems(rpc, "empty", new AbortController().signal),
  ).rejects.toThrow("Repeated activity page");
  expect(rpc).toHaveBeenCalledTimes(2);
});

it("keeps loaded pages and completed details when a socket resumes with only summaries", () => {
  const older = { id: "older", items: [item("old")] };
  const full: Turn = {
    id: "seen",
    status: "completed",
    itemsView: "full",
    items: [
      item("a"),
      { id: "plot", type: "imageView", path: "chart.svg" },
      item("b"),
    ],
  };
  const summary: Turn = {
    ...full,
    itemsView: "summary",
    items: [item("a"), item("b")],
  };
  const fresh = { id: "new", items: [item("new")] };
  const history = reconnectHistory(
    { turns: [older, full], cursor: "last-loaded" },
    { turns: [summary, fresh], cursor: "first-page" },
  );
  expect(history.turns).toEqual([older, full, fresh]);
  expect(history.cursor).toBe("last-loaded");
});

it("refreshes interrupted live turns while keeping their last output visible", () => {
  const live: Turn = {
    id: "live",
    status: "inProgress",
    itemsView: "full",
    items: [
      item("reply", "Partial reply"),
      { id: "tool", type: "commandExecution" },
    ],
  };
  const summary: Turn = {
    id: "live",
    status: "completed",
    itemsView: "summary",
    items: [item("reply", "Finished reply")],
  };
  const { turns } = reconnectHistory({ turns: [live] }, { turns: [summary] });
  expect(turns[0]).toMatchObject({ ...summary, previousItems: live.items });
  expect(mergeSavedItems(turns[0].previousItems!, turns[0].items)).toEqual([
    item("reply", "Finished reply"),
    live.items[1],
  ]);
});

it("does not mix unrelated histories or resurrect removed turns", () => {
  const before = { id: "first", items: [item("a")] };
  const removed = { id: "removed", items: [item("b")] };
  const current = { id: "other", items: [item("c")] };
  expect(
    reconnectHistory({ turns: [before, removed] }, { turns: [current] }).turns,
  ).toEqual([current]);
  expect(
    reconnectHistory({ turns: [before, removed] }, { turns: [before] }).turns,
  ).toEqual([before]);
});
