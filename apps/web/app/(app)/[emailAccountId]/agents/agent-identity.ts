import type {
  AgentPanel,
  AgentsMetadata,
  AgentsState,
} from "@/utils/agents/types";

export function withConversationName(
  state: AgentsState | undefined,
  id: string,
  title: string,
) {
  const name = title.trim();
  if (!state || !id || !name || state.names?.[id] === name) return state;
  return { ...state, names: { ...state.names, [id]: name } };
}

// Both editor modes, the scheduler and the picker consume the same titles.
// A live Codex rename takes precedence over a still-cached history entry.
export function resolveConversations(
  state?: AgentsState,
  catalog?: AgentsMetadata,
) {
  const names = state?.names;
  const metadata =
    names && catalog
      ? {
          ...catalog,
          chats: catalog.chats.map((chat) =>
            names[chat.id] ? { ...chat, title: names[chat.id] } : chat,
          ),
        }
      : catalog;
  const titles = new Map(metadata?.chats.map((chat) => [chat.id, chat.title]));
  const data = state && {
    ...state,
    tasks: state.tasks.map((task) => {
      const name = task.chat_id && names?.[task.chat_id];
      return name && task.chat_title !== name
        ? { ...task, chat_title: name }
        : task;
    }),
    panels: state.panels.map((panel) => {
      const title =
        panel.chat_id && (names?.[panel.chat_id] || titles.get(panel.chat_id));
      return title && title !== panel.chat_title
        ? { ...panel, chat_title: title }
        : panel;
    }),
  };
  return { data, metadata };
}

export type PickerAgent = AgentsMetadata["chats"][number] & {
  panel?: AgentPanel;
  saved: boolean;
};

export type AgentPointer = Pick<AgentPanel, "id" | "chat_id">;

export function lastAgentPanel(
  panels: AgentPanel[],
  last?: AgentPointer,
  metadata?: AgentsMetadata,
) {
  const samePanel = panels.find((p) => p.id === last?.id);
  if (samePanel) return samePanel;
  const sameThread =
    last?.chat_id && panels.find((p) => p.chat_id === last.chat_id);
  if (sameThread) return sameThread;
  const ended = new Map(
    metadata?.chats.map((chat) => [chat.id, chat.lastEndedAt ?? 0]),
  );
  return panels.reduce<AgentPanel | undefined>(
    (latest, panel) =>
      !latest ||
      (ended.get(panel.chat_id) ?? 0) > (ended.get(latest.chat_id) ?? 0)
        ? panel
        : latest,
    undefined,
  );
}

// Keep the first panel as the target for a thread opened more than once.
// Only scheduling gives open panels priority over the conversation history.
export function pickerAgents(
  panels: AgentPanel[],
  metadata?: AgentsMetadata,
  preparingId?: string,
  order: "recent" | "panels" = "recent",
): PickerAgent[] {
  const chats = metadata?.chats ?? [];
  const ranked =
    order === "recent"
      ? [...chats].sort((a, b) => (b.lastEndedAt ?? 0) - (a.lastEndedAt ?? 0))
      : chats;
  const catalog = new Map(ranked.map((chat) => [chat.id, chat]));
  const active = new Map<string, AgentPanel>();
  for (const panel of panels) {
    if (panel.chat_id && !active.has(panel.chat_id))
      active.set(panel.chat_id, panel);
  }
  const ids = new Set(
    order === "recent"
      ? [...catalog.keys(), ...active.keys()]
      : [...active.keys(), ...catalog.keys()],
  );
  if (preparingId && !active.has(preparingId)) ids.delete(preparingId);
  return Array.from(ids, (id) => {
    const chat = catalog.get(id);
    const panel = active.get(id);
    const title = (chat?.title || panel?.chat_title || "").trim();
    const model = panel?.model || chat?.model || "";
    const liveEffort =
      panel?.model && panel.effort !== "Default" ? panel.effort : undefined;
    const savedEffort = chat?.model === model ? chat?.effort : undefined;
    return {
      id,
      panel,
      saved: !!chat,
      title:
        !title || title === id || title === "Untitled chat"
          ? "Untitled agent"
          : title === "New Codex chat"
            ? "New agent"
            : title,
      cwd: panel?.cwd || chat?.cwd || "",
      model,
      effort: liveEffort || savedEffort || metadata?.defaultEfforts?.[model],
    };
  });
}
