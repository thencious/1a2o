import { createRequire } from "node:module";
import { createHmac } from "node:crypto";
import { readThreadNames } from "../../apps/web/utils/agents/conversation-index.ts";
import {
  readPanelPreviews,
  readSavedConversations,
} from "../../apps/web/utils/agents/saved-conversations.ts";
import { publicPanels } from "./chat.mjs";
import { ControlError } from "./controls.mjs";
import { activePanel } from "./panel-release.mjs";
import { historyReader, legacyPreviews, panelResumer } from "./saved.mjs";

const require = createRequire(
  new URL("../../apps/web/package.json", import.meta.url),
);
export const { WebSocket } = require("ws");

export function desktopAgents(env = process.env) {
  if (
    env.LOCAL_AGENTS_ENABLED !== "true" ||
    !env.LOCAL_AGENTS_OWNER_ID ||
    !env.INTERNAL_API_KEY
  )
    throw new Error("Local Agents is not configured.");
  const origin = new URL(env.NEXT_PUBLIC_BASE_URL).origin;
  const fillPreviews = legacyPreviews(env);
  async function request(path, input) {
    const response = await fetch(`http://127.0.0.1:3011${path}`, {
      redirect: "error",
      method: input ? "POST" : "GET",
      body: input && JSON.stringify(input),
      headers: {
        authorization: `Bearer ${env.INTERNAL_API_KEY}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(input ? 50_000 : 15_000),
    });
    if (!response.ok) {
      const message = (await response.json().catch(() => ({}))).error;
      throw new ControlError(
        typeof message === "string"
          ? message.slice(0, 350)
          : "Could not reach Agents.",
      );
    }
    return response.json();
  }
  async function socket(input) {
    const { url } = await request("/command", input);
    const ticket = new URL(url);
    if (
      ticket.origin !== "ws://127.0.0.1:3011" ||
      ticket.pathname !== "/terminal"
    )
      throw new Error("Invalid local connection.");
    return new WebSocket(ticket, {
      origin,
      handshakeTimeout: 10_000,
      perMessageDeflate: false,
    });
  }
  async function state({ previews = false } = {}) {
    const { panels, tasks, schedulerError } = await request("/state");
    const current = tasks
      .filter((t) => !["sent", "cancelled"].includes(t.status))
      .map(visibleTask);
    const [names, snippets] = await Promise.all([
      readThreadNames(new Set([...panels, ...current].map((p) => p.chat_id))),
      previews
        ? readPanelPreviews(panels.map((p) => p.chat_id).filter(Boolean))
        : undefined,
    ]);
    return {
      panels: panels.map((panel) => ({
        ...visiblePanel(panel),
        preview: snippets?.get(panel.chat_id),
      })),
      tasks: current,
      names,
      schedulerError,
    };
  }
  // Fresh sessions are born in the same PC CLI as desktop panels. Only wait for
  // the confirmed session identity. Never send a byte of terminal I/O to Android.
  async function start(id) {
    await request("/command", { op: "new", id });
    const cli = await socket({ op: "connect", id });
    return new Promise((resolve, reject) => {
      const fail = () => finish();
      const timer = setTimeout(fail, 35_000);
      let done = false;
      function finish(panel) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        cli.close();
        if (panel) resolve(visiblePanel(panel));
        else
          reject(
            new ControlError(
              "The new agent did not start. Check Codex on your PC.",
            ),
          );
      }
      cli.on("error", fail);
      cli.on("close", fail);
      cli.on("message", (raw) => {
        const event = JSON.parse(raw.toString());
        if (
          event.type === "session" &&
          event.panel?.id === id &&
          event.panel.chat_id
        )
          finish(event.panel);
        else if (event.type === "exit" || event.type === "error") fail();
      });
    });
  }
  async function saved(thread) {
    const { chats } = await request("/metadata");
    const chat = chats.find((item) => item.id === thread);
    if (!chat)
      throw new ControlError(
        "That conversation is no longer in the PC history.",
      );
    return chat;
  }
  const agents = {
    state,
    async openSaved(thread) {
      await saved(thread);
      return historyReader(thread, env);
    },
    panelRelease: activePanel(),
    async drafts(thread, change) {
      const credential = createHmac("sha256", env.INTERNAL_API_KEY)
        .update("1a2o/phone-agent-drafts/v1")
        .digest("hex");
      const response = await fetch(
        "http://127.0.0.1:3000/api/user/agents/phone/drafts",
        {
          method: "POST",
          redirect: "error",
          cache: "no-store",
          headers: {
            authorization: "Bearer " + credential,
            "content-type": "application/json",
          },
          body: JSON.stringify({ thread, change }),
          signal: AbortSignal.timeout(6000),
        },
      );
      if (!response.ok) throw new ControlError("Could not load agent drafts.");
      return response.json();
    },
    async metadata() {
      const { chats, levels, defaultEfforts, reset, resetError, weekly } =
        await request("/metadata");
      const ids = chats.map((chat) => chat.id);
      const [names, details, previews] = await Promise.all([
        readThreadNames(ids),
        readSavedConversations(ids),
        readPanelPreviews(ids),
      ]);
      await fillPreviews(chats, previews);
      return {
        levels,
        defaultEfforts,
        reset,
        resetError,
        weekly,
        chats: chats.map(({ id, title, cwd, model, updated_at }) => ({
          id,
          title: names[id] || title,
          cwd,
          model,
          updated_at,
          preview: previews.get(id),
          ...details.get(id),
        })),
      };
    },
    async command(input) {
      if (input.op === "prepare") {
        const { id } = await request("/command", { op: "add" });
        try {
          return await start(id);
        } catch (error) {
          const { panels } = await state();
          const panel = panels.find((p) => p.id === id);
          if (panel && !panel.chat_id && !panel.taskIds?.length)
            await request("/command", { op: "remove", id }).catch(() => {});
          throw error;
        }
      }
      if (input.op === "new") return start(input.id);
      const result = await request("/command", input);
      if (input.op === "add" || input.op === "configure")
        return visiblePanel(result);
      if (input.op === "remove") return { removed: result.removed };
      return result && visibleTask(result);
    },
    async list() {
      const { panels } = await request("/state");
      return publicPanels(
        panels,
        await readThreadNames(panels.map((p) => p.chat_id)),
      );
    },
    async open({ id, thread }) {
      return socket({
        op: "connect",
        view: "app",
        id,
        threadId: thread,
      });
    },
  };
  return { ...agents, resumePanel: panelResumer({ ...agents, saved }) };
}

function visiblePanel({
  id,
  chat_id,
  chat_title,
  cwd,
  cwd_manual,
  model,
  effort,
  taskId,
  taskIds,
  new_chat,
}) {
  return {
    id,
    chat_id,
    chat_title,
    cwd,
    cwd_manual,
    model,
    effort,
    taskId,
    taskIds,
    new_chat,
    message: "",
  };
}
function visibleTask({
  id,
  chat_id,
  chat_title,
  cwd,
  model,
  effort,
  inherited,
  message,
  status,
  due,
  remaining,
  error,
  delay,
  waitingFor,
  default_timer,
  default_due,
}) {
  return {
    id,
    chat_id,
    chat_title,
    cwd,
    model,
    effort,
    inherited,
    message,
    status,
    due,
    remaining,
    error,
    delay,
    waitingFor,
    default_timer,
    default_due,
  };
}
