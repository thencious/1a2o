import { it, expect, vi } from "vitest";
import { AgentPreloads } from "./agent-preload";
import type { AgentPanel } from "@/utils/agents/types";

const panel = (id: string): AgentPanel => ({
  id,
  chat_id: "",
  chat_title: "New agent",
  cwd: "",
  model: "",
  effort: "Default",
  message: "",
  cwd_manual: false,
  taskId: null,
  new_chat: true,
});
const existing = panel("existing");
const spare = panel("prepared");
const snapshot = { panels: [existing, spare], tasks: [] };
it("withholds an in-flight panel from a racing poll and commits it once with the live identity", async () => {
  const pool = new AgentPreloads();
  const host = Promise.withResolvers<AgentPanel>();
  const pending = pool.start(() => host.promise);
  const poll = pool.read(async () => snapshot);
  host.resolve(spare);
  expect((await poll).panels).toEqual([existing]);
  const live = { ...spare, chat_id: "fresh" };
  const after = pool.commit(pending, snapshot, live);
  expect(after.panels).toEqual([existing, live]);
  expect(await pool.read(async () => after)).toEqual(after);
});
it("discards a late reservation without exposing it in a later picker or stale poll", async () => {
  const pool = new AgentPreloads();
  const host = Promise.withResolvers<AgentPanel>();
  const first = pool.start(() => host.promise);
  const delayed = Promise.withResolvers<typeof snapshot>();
  const poll = pool.read(() => delayed.promise);
  const remove = vi.fn(async () => {});
  const discarding = pool.discard(first, remove);
  const next = panel("next");
  const second = pool.start(async () => next);
  host.resolve(spare);
  await discarding;
  delayed.resolve(snapshot);
  expect((await poll).panels).toEqual([existing]);
  expect(remove).toHaveBeenCalledExactlyOnceWith("prepared");
  const nextState = { panels: [existing, next], tasks: [] };
  expect((await pool.read(async () => nextState)).panels).toEqual([existing]);
  expect(
    pool.commit(second, { panels: [existing], tasks: [] }, next).panels,
  ).toEqual(nextState.panels);
});
it("a failed speculative start leaves the picker usable and is safe to dismiss", async () => {
  const pool = new AgentPreloads();
  const pending = pool.start(async () => {
    throw new Error("offline");
  });
  expect(await pending).toBeUndefined();
  const remove = vi.fn();
  await pool.discard(pending, remove);
  expect(remove).not.toHaveBeenCalled();
  expect(await pool.read(async () => snapshot)).toEqual(snapshot);
});
