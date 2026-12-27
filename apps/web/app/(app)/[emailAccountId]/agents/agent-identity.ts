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

function activityTime(
  panel?: AgentPanel,
  chat?: AgentsMetadata["chats"][number],
) {
  return (
    panel?.preview?.at ??
    chat?.preview?.at ??
    (chat?.lastActivityAt ?? chat?.lastEndedAt ?? chat?.updated_at ?? 0) * 1000
  );
}

// The phone indexes conversations, not the desktop's draggable panel slots.
// A saved entry has no authority to change a panel until the PC resumes it.
export function phoneAgentList(
  panels: AgentPanel[],
  catalog?: AgentsMetadata,
): AgentPanel[] {
  const saved = new Map(catalog?.chats.map((chat) => [chat.id, chat]));
  const rows = new Map<string, AgentPanel>();
  for (const panel of panels) {
    const key = panel.chat_id || panel.id;
    if (!rows.has(key)) rows.set(key, panel);
  }
  for (const chat of saved.values()) {
    const live = rows.get(chat.id);
    if (live) {
      if (!live.preview && chat.preview)
        rows.set(chat.id, { ...live, preview: chat.preview });
      continue;
    }
    rows.set(chat.id, {
      id: `saved:${chat.id}`,
      savedOnly: true,
      chat_id: chat.id,
      chat_title: chat.title || "Untitled agent",
      cwd: chat.cwd,
      cwd_manual: false,
      model: chat.model,
      effort: chat.effort ?? "Default",
      taskId: null,
      message: "",
      preview: chat.preview,
    });
  }
  function activity(panel: AgentPanel) {
    return activityTime(panel, saved.get(panel.chat_id));
  }
  return [...rows.values()].sort((a, b) => activity(b) - activity(a));
}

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
  const catalog = new Map(chats.map((chat) => [chat.id, chat]));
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
  const ordered = [...ids];
  if (order === "recent") {
    const time = (id: string) => activityTime(active.get(id), catalog.get(id));
    ordered.sort((a, b) => time(b) - time(a));
  }
  return ordered.map((id) => {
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
