import { connectPhone } from "../utils/agents/phone/client.mjs";

const root = "/api/user/agents";
const unavailable = "The PC is offline. Reconnect to continue.";
const delivery = "Connection lost. Check the agent before trying again.";
export function remoteAgents({ notify, update, dial = connectPhone }) {
  const calls = new Map();
  const panels = new Map();
  let connection,
    editor,
    online = false,
    generation = 0,
    attempt = 0;
  function index(state) {
    const changed =
      panels.size !== state.panels.length ||
      state.panels.some((p) => panels.get(p.id)?.chat_id !== p.chat_id);
    panels.clear();
    for (const p of state.panels) panels.set(p.id, p);
    if (changed) update(root + "/metadata");
    return state;
  }
  function stop(reason) {
    online = false;
    editor?.end(reason);
    for (const waiter of calls.values()) waiter.reject(new Error(delivery));
    calls.clear();
  }
  function receive(event) {
    switch (event.type) {
      case "connected":
        online = event.workspace === 2;
        if (!online) {
          connection?.close();
          notify("upgrade");
          return;
        }
        notify("connected", ++generation);
        if (generation > 1) {
          update(root);
          update(root + "/metadata");
        }
        break;
      case "revoked":
      case "offline":
        stop(unavailable);
        notify(event.type);
        break;
      case "unreachable":
        notify("unavailable");
        break;
      case "changed":
        notify("connected", generation);
        update(root, index(event.state));
        break;
      case "reply": {
        const job = calls.get(event.id);
        if (!job) break;
        if (event.error) job.reject(new Error(event.error));
        else job.resolve(event.result);
        break;
      }
      case "output":
        if (editor && event.stream === editor.stream) {
          if (event.value.type === "ready") editor.readyState = 1;
          editor.onmessage?.({ data: JSON.stringify(event.value) });
        }
        break;
      case "ended":
        if (editor && event.stream === editor.stream)
          editor.end("PC editor disconnected.");
        break;
    }
  }
  function rpc(type, params = {}) {
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      if (!online || !connection?.request({ type, id, ...params }))
        return reject(new Error(unavailable));
      const done = (fn) => (v) => {
        clearTimeout(timeout);
        calls.delete(id);
        fn(v);
      };
      const timeout = setTimeout(
        () => calls.get(id)?.reject(new Error(delivery)),
        type === "command" ? 95_000 : 20_000,
      );
      calls.set(id, { resolve: done(resolve), reject: done(reject) });
    });
  }
  return {
    start(device) {
      const own = ++attempt;
      connection?.close();
      if (connection) stop(unavailable);
      notify("connecting");
      connection = dial({
        device,
        workspace: 2,
        notify: (event) => {
          if (attempt === own) receive(event);
        },
      });
    },
    close() {
      attempt++;
      connection?.close();
      connection = null;
      stop(unavailable);
    },
    async panelUpdate({ current, have }) {
      const check = await rpc("panelRelease", { current });
      if (!check?.id) return null;
      return rpc("panelRelease", { current, have });
    },
    drafts(thread, change) {
      return rpc("drafts", { thread, change });
    },
    async resume(thread) {
      const panel = await rpc("resumePanel", { thread });
      panels.set(panel.id, panel);
      update(root);
      return panel;
    },
    async read(url) {
      if (url === root) return index(await rpc("state"));
      if (url === root + "/metadata") return rpc("metadata");
      throw new Error("Unknown Agents resource.");
    },
    async command(input) {
      const snapshot = panels.get(input.id);
      const result = await rpc("command", {
        input: {
          ...input,
          threadId: input.threadId || snapshot?.chat_id || undefined,
          ...(input.op === "remove"
            ? { confirmTasks: snapshot?.taskIds ?? [] }
            : {}),
        },
      });
      if (input.op === "remove") {
        panels.delete(input.id);
        update(root + "/metadata");
      }
      if (["prepare", "add", "new", "configure"].includes(input.op))
        panels.set(result.id, result);
      return result;
    },
    async attach(id, thread) {
      if (!online) throw new Error(unavailable);
      editor?.close();
      const stream = crypto.randomUUID();
      const socket = {
        stream,
        readyState: 0,
        close() {
          if (editor !== socket) return;
          connection?.request({ type: "leave", stream });
          socket.end("");
        },
        end(reason) {
          if (editor !== socket) return;
          editor = undefined;
          socket.readyState = 3;
          socket.onclose?.({ reason });
        },
        send(value) {
          if (
            editor !== socket ||
            !online ||
            socket.readyState !== 1 ||
            !connection?.request({ type: "input", stream, value })
          )
            throw new Error(unavailable);
        },
      };
      if (!connection?.request({ type: "attach", id, thread, stream }))
        throw new Error(unavailable);
      editor = socket;
      return socket;
    },
  };
}

let client;
export function installClient(remote) {
  client = remote;
}
export const readAgents = (url) => client.read(url);
export const command = (input) => client.command(input);
export const connectEditor = (id, thread) => client.attach(id, thread);
export const sendEditor = (socket, value) => socket.send(value);
export const agentDrafts = (thread, change) => client.drafts(thread, change);
export async function renameFromTerminal() {
  throw new Error("Wait for this agent to reconnect before renaming it.");
}
