import { execFile, spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { childEnvironment } from "../local-agents/policy.mjs";
import { ControlError } from "./controls.mjs";
import { panelPreview } from "../../apps/web/utils/agents/saved-conversations.ts";

function agentEnvironment(env) {
  return {
    ...childEnvironment(env),
    LOCAL_AGENTS_TIMER_ROOT: env.LOCAL_AGENTS_TIMER_ROOT,
    LOCAL_AGENTS_CODEX_PATH:
      env.LOCAL_AGENTS_CODEX_PATH ||
      resolve(env.LOCALAPPDATA, "Programs/OpenAI/Codex/bin/codex.exe"),
  };
}

// Probe only unindexed rollouts. A catalog refresh reuses unchanged results,
// and neither a damaged rollout nor a busy daemon can block the list.
export function legacyPreviews(env) {
  const cached = new Map();
  return async (chats, previews) => {
    const missing = new Map();
    const ids = new Set(chats.map((c) => c.id));
    for (const id of cached.keys())
      if (!ids.has(id) || previews.has(id)) cached.delete(id);
    for (const { id, updated_at } of chats) {
      if (previews.has(id)) continue;
      const entry = cached.get(id);
      if (entry && entry.time === updated_at) previews.set(id, entry.preview);
      else missing.set(id, updated_at);
    }
    if (!missing.size) return;
    const rows = await new Promise((done) => {
      const child = execFile(
        env.LOCAL_AGENTS_PYTHON || "python",
        [resolve(import.meta.dirname, "../local-agents/context_probe.py")],
        {
          env: agentEnvironment(env),
          windowsHide: true,
          timeout: 4000,
          maxBuffer: 4 * 1024 * 1024,
        },
        (error, text) => {
          try {
            done(error ? [] : JSON.parse(text));
          } catch {
            done([]);
          }
        },
      );
      child.stdin.on("error", () => {});
      child.stdin.end(
        JSON.stringify(
          [...missing.keys()].map((id) => ({ id, preview: true })),
        ),
      );
    });
    for (const row of rows) {
      if (!row || !missing.has(row.id)) continue;
      const preview = panelPreview(row);
      previews.set(row.id, preview);
      if (!preview.working)
        cached.set(row.id, { time: missing.get(row.id), preview });
    }
  };
}

// A history reader has no panel, terminal, thread subscription or write RPCs.
// Reuse the Chat editor's pagination, attachment and model implementation.
export function historyReader(thread, env) {
  const child = spawn(
    env.LOCAL_AGENTS_PYTHON || "python",
    [
      "-u",
      resolve(import.meta.dirname, "../local-agents/conversation_bridge.py"),
      thread,
      "--history",
    ],
    {
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
      env: agentEnvironment(env),
    },
  );
  const reader = Object.assign(new EventEmitter(), {
    readyState: 1,
    send: (raw) => child.stdin.write(raw + "\n"),
    close() {
      if (reader.readyState !== 1) return;
      reader.readyState = 3;
      child.stdin.end();
      if (child.exitCode === null) setTimeout(() => child.kill(), 1500).unref();
      reader.emit("close");
    },
  });
  createInterface({ input: child.stdout }).on("line", (line) =>
    reader.emit("message", line),
  );
  child.once("close", reader.close);
  child.once("error", reader.close);
  child.stdin.on("error", reader.close);
  return reader;
}

// A phone and a second paired device may submit to the same saved thread at
// once. Reuse one PC panel and let Codex arbitrate the individual turns.
export function panelResumer({ state, command, saved }) {
  const pending = new Map();
  async function open(thread) {
    await saved(thread);
    const live = (await state()).panels.find((p) => p.chat_id === thread);
    if (live) return live;
    const added = await command({ op: "add" });
    try {
      const panel = await command({
        op: "configure",
        id: added.id,
        settings: { chat_id: thread },
      });
      if (panel.chat_id !== thread)
        throw new ControlError("The selected conversation changed.");
      return panel;
    } catch (error) {
      const unused = (await state().catch(() => null))?.panels.find(
        (p) => p.id === added.id,
      );
      if (
        unused &&
        !unused.chat_id &&
        !unused.taskId &&
        !unused.taskIds?.length
      )
        await command({ op: "remove", id: added.id }).catch(() => {});
      throw error;
    }
  }
  return (thread) => {
    if (!pending.has(thread))
      pending.set(
        thread,
        open(thread).finally(() => pending.delete(thread)),
      );
    return pending.get(thread);
  };
}
