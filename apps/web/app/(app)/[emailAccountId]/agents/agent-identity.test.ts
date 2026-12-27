import { expect, it } from "vitest";
import type {
  AgentPanel,
  AgentsState,
  AgentsMetadata,
} from "@/utils/agents/types";
import {
  lastAgentPanel,
  phoneAgentList,
  pickerAgents,
  withConversationName,
  resolveConversations,
} from "./agent-identity";

const panel = (id: string, chat_id: string): AgentPanel => ({
  id,
  chat_id,
  chat_title: "New Codex chat",
  cwd: "",
  model: "",
  effort: "Default",
  message: "",
  cwd_manual: false,
  taskId: null,
});
const state: AgentsState = {
  panels: [
    panel("p1", "one"),
    panel("p2", "one"),
    panel("p3", "two"),
    panel("p4", ""),
  ],
  tasks: [],
};
const catalog: AgentsMetadata = {
  chats: ["one", "two"].map((id) => ({
    id,
    title: `Cached ${id}`,
    cwd: "",
    model: "",
  })),
  levels: {},
  reset: null,
  resetError: "",
};

it("keeps the last focused panel across reordering and falls back to its conversation", () => {
  const last = { id: "p2", chat_id: "one" };
  expect(lastAgentPanel(state.panels.toReversed(), last, catalog)?.id).toBe(
    "p2",
  );
  expect(
    lastAgentPanel(
      state.panels.filter((p) => p.id !== "p2"),
      last,
      catalog,
    )?.id,
  ).toBe("p1");
});

it("chooses the latest completed conversation when the panel is gone", () => {
  const recent = {
    ...catalog,
    chats: catalog.chats.map((chat, i) => ({ ...chat, lastEndedAt: 40 + i })),
  };
  expect(
    lastAgentPanel(state.panels, { id: "gone", chat_id: "closed" }, recent)?.id,
  ).toBe("p3");
  expect(lastAgentPanel([])).toBeUndefined();
});

it("renames the conversation in every open panel and picker, even with older metadata", () => {
  const named = withConversationName(state, "one", "  A new title  ");
  const { data, metadata } = resolveConversations(named, catalog);
  expect(data?.panels.map((panel) => panel.chat_title)).toEqual([
    "A new title",
    "A new title",
    "Cached two",
    "New Codex chat",
  ]);
  expect(metadata?.chats.map((chat) => chat.title)).toEqual([
    "A new title",
    "Cached two",
  ]);
  expect(withConversationName(named, "one", "A new title")).toBe(named);
  expect(catalog.chats[0].title).toBe("Cached one");
});

it("resolves a name before the history catalog loads, and never guesses a name for a blank ID", () => {
  expect(withConversationName(state, "", "name")).toBe(state);
  const { data } = resolveConversations(
    { ...state, names: { one: "My chat" } },
    undefined,
  );
  expect(data?.panels.map((panel) => panel.chat_title)).toEqual([
    "My chat",
    "My chat",
    "New Codex chat",
    "New Codex chat",
  ]);
});

it("never transfers a name when another conversation takes over the panel", () => {
  const named = withConversationName(state, "one", "First");
  const { data } = resolveConversations(
    { ...named!, panels: [panel("p1", "two")] },
    catalog,
  );
  expect(data?.panels[0].chat_title).toBe("Cached two");
});

it("lists each saved and live agent once, including agents without open panels", () => {
  const live = panel("p5", "unsaved");
  const opened = [
    { ...state.panels[0], model: "live-model" },
    state.panels[1],
    state.panels[3],
    live,
  ];
  const list = pickerAgents(opened, catalog);
  expect(list.map((agent) => agent.id)).toEqual(["one", "two", "unsaved"]);
  expect(list[0]).toMatchObject({
    title: "Cached one",
    model: "live-model",
    panel: opened[0],
  });
  expect(list[1].panel).toBeUndefined();
  expect(list[2].panel).toBe(live);
  expect(pickerAgents([], catalog)).toHaveLength(2);
  expect(pickerAgents([], catalog, "one").map(({ id }) => id)).toEqual(["two"]);
  expect(pickerAgents(opened, catalog, "one")).toEqual(list);
});

it("shows the phone's entire catalog by last activity, preserving PC panel order", () => {
  const live = {
    ...panel("p1", "one"),
    preview: {
      prompt: "Latest",
      response: "Working…",
      working: true,
      at: 6500,
    },
  };
  const old = panel("p3", "old");
  const saved = {
    ...catalog,
    chats: [
      { ...catalog.chats[0], lastEndedAt: 4, updated_at: 8000 },
      {
        ...catalog.chats[1],
        lastEndedAt: 7,
        preview: {
          prompt: "Newest finished",
          response: "Done",
          working: false,
          at: 7000,
        },
      },
    ],
  };
  const panels = [old, live, panel("duplicate", "one")];
  const result = phoneAgentList(panels, saved);
  expect(result.map((p) => p.chat_id)).toEqual(["two", "one", "old"]);
  expect(pickerAgents(panels, saved).map((p) => p.id)).toEqual([
    "two",
    "one",
    "old",
  ]);
  expect(result[0]).toMatchObject({
    savedOnly: true,
    preview: { response: "Done" },
  });
  expect(result[1]).toMatchObject({ id: "p1", preview: live.preview });
  expect(panels.map((p) => p.id)).toEqual(["p3", "p1", "duplicate"]);
  expect(phoneAgentList([], saved)).toHaveLength(2);
  expect(phoneAgentList([panel("unbound", "")], undefined)[0].id).toBe(
    "unbound",
  );
});

it("ranks open and closed agents by the last turn end, without moving panels or the scheduler", () => {
  const saved = (id: string, lastEndedAt?: number) => ({
    ...catalog.chats[0],
    id,
    lastEndedAt,
  });
  const metadata = {
    ...catalog,
    chats: [
      saved("renamed", 10),
      saved("one", 20),
      saved("empty"),
      saved("closed", 40),
      saved("two", 30),
      saved("warming", 50),
    ],
  };
  const list = pickerAgents(state.panels, metadata, "warming");
  expect(list.map(({ id }) => id)).toEqual([
    "closed",
    "two",
    "one",
    "renamed",
    "empty",
  ]);
  expect(list[2].panel?.id).toBe("p1");
  expect(metadata.chats[0].id).toBe("renamed");
  expect(state.panels[0].chat_id).toBe("one");
  expect(
    pickerAgents(state.panels, metadata, "warming", "panels").map(
      ({ id }) => id,
    ),
  ).toEqual(["one", "two", "renamed", "empty", "closed"]);
});

it("uses agent labels while the catalog is loading and keeps internal IDs out of titles", () => {
  const fallback = pickerAgents([
    { ...panel("temporary", "id"), chat_title: "id" },
  ]);
  expect(fallback[0].title).toBe("Untitled agent");
  expect(pickerAgents([panel("temp", "new")])[0].title).toBe("New agent");
});

it("shows the current panel effort and the saved effort for closed agents", () => {
  const metadata = {
    ...catalog,
    chats: catalog.chats.map((chat) => ({
      ...chat,
      model: "saved",
      effort: "medium",
    })),
    defaultEfforts: { saved: "low" },
  };
  const open = { ...state.panels[0], model: "live", effort: "high" };
  const [first, second] = pickerAgents([open], metadata);
  expect(first).toMatchObject({ model: "live", effort: "high" });
  expect(second).toMatchObject({ model: "saved", effort: "medium" });
  expect(
    pickerAgents([{ ...open, model: "saved", effort: "Default" }], metadata)[0]
      .effort,
  ).toBe("medium");
  expect(
    pickerAgents([{ ...open, effort: "Default" }], metadata)[0].effort,
  ).toBeUndefined();
});
