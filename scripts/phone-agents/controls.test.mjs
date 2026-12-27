import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { phoneControls } from "./controls.mjs";
import { panelResumer } from "./saved.mjs";
import {
  splitFrames,
  assembleFrames,
} from "../../apps/web/utils/agents/phone/frames.mjs";

const panel = {
  id: randomUUID(),
  chat_id: randomUUID(),
  chat_title: "Planning",
  taskIds: [randomUUID()],
};
function setup(t) {
  const replies = [],
    commands = [],
    inputs = [];
  const socket = new EventEmitter();
  socket.readyState = 1;
  socket.close = () => {
    socket.readyState = 3;
    socket.emit("close");
  };
  socket.send = (data) => inputs.push(JSON.parse(data));
  const agents = {
    state: async () => ({ panels: [panel], tasks: [] }),
    metadata: async () => ({ chats: [] }),
    open: async (p) => {
      assert.equal(p.thread, panel.chat_id);
      return socket;
    },
    command: async (input) => {
      commands.push(input);
      return panel;
    },
  };
  const bridge = phoneControls({
    agents,
    seen: new Set(),
    emit: (m) => replies.push(m),
  });
  t.after(() => bridge.close());
  const run = (input) =>
    bridge.request({ type: "command", id: randomUUID(), input });
  return { bridge, agents, replies, commands, inputs, socket, run };
}

test("browsing is read-only, then the first submission waits for the exact live panel and is delivered once", async (t) => {
  const { bridge, agents, inputs, socket, replies } = setup(t);
  const history = new EventEmitter();
  const stream = randomUUID(),
    thread = panel.chat_id;
  history.readyState = 1;
  history.close = () => history.emit("close");
  const reads = [];
  history.send = (raw) => reads.push(JSON.parse(raw).type);
  let opens = 0;
  agents.state = async () => ({ panels: opens ? [panel] : [], tasks: [] });
  agents.openSaved = async (id) => {
    assert.equal(id, thread);
    return history;
  };
  agents.resumePanel = async (id) => {
    assert.equal(id, thread);
    opens++;
    return panel;
  };
  await bridge.request({
    type: "attach",
    stream,
    id: "saved:" + thread,
    thread,
  });
  const ready = JSON.stringify({ type: "ready", threadId: thread, turns: [] });
  history.emit("message", ready);
  const send = (value) => bridge.request({ type: "input", stream, value });
  await send({ type: "models", token: randomUUID() });
  await send({ type: "older", token: randomUUID(), cursor: "older" });
  assert.deepEqual(reads, ["models", "older"]);
  assert.equal(opens, 0);
  const prompt = { type: "send", token: randomUUID(), text: "Continue" };
  const pending = send(prompt);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(opens, 1);
  assert.equal(inputs.length, 0);
  socket.emit("message", ready);
  await pending;
  await send(prompt);
  assert.deepEqual(inputs, [prompt]);
  assert.equal(opens, 1);
  assert.equal(
    replies.some((r) => r.type === "ended"),
    false,
  );
});

test("a PC opening the thread switches a reading phone to the same live stream", async (t) => {
  const { bridge, agents, socket, replies } = setup(t);
  const stream = randomUUID(),
    thread = panel.chat_id;
  const history = new EventEmitter();
  let live = false,
    closed = false,
    opens = 0;
  history.close = () => {
    closed = true;
    history.emit("close");
  };
  agents.openSaved = async () => history;
  agents.state = async () => ({ panels: live ? [panel] : [], tasks: [] });
  agents.open = async ({ id, thread: target }) => {
    assert.equal(id, panel.id);
    assert.equal(target, thread);
    opens++;
    return socket;
  };
  await bridge.request({
    type: "attach",
    stream,
    id: "saved:" + thread,
    thread,
  });
  const ready = JSON.stringify({ type: "ready", threadId: thread, turns: [] });
  history.emit("message", ready);
  live = true;
  await bridge.request({ type: "state", id: randomUUID() });
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(closed);
  assert.equal(opens, 1);
  socket.emit("message", ready);
  socket.emit(
    "message",
    JSON.stringify({
      type: "event",
      event: { method: "turn/started", params: { threadId: thread } },
    }),
  );
  assert.equal(replies.at(-1).value.event.method, "turn/started");
  assert.equal(replies.at(-1).stream, stream);
  assert.ok(!replies.some((r) => r.type === "ended"));
});

test("an activation failure keeps the reader and never sends to a different conversation", async (t) => {
  const { bridge, agents, replies, inputs } = setup(t);
  const thread = panel.chat_id,
    stream = randomUUID();
  const reader = new EventEmitter();
  reader.close = () => reader.emit("close");
  agents.openSaved = async () => reader;
  agents.state = async () => ({ panels: [], tasks: [] });
  agents.resumePanel = async () => ({ ...panel, chat_id: randomUUID() });
  await bridge.request({
    type: "attach",
    stream,
    id: "saved:" + thread,
    thread,
  });
  reader.emit(
    "message",
    JSON.stringify({ type: "ready", threadId: thread, turns: [] }),
  );
  const token = randomUUID();
  await bridge.request({
    type: "input",
    stream,
    value: { type: "send", text: "Keep this draft", token },
  });
  assert.equal(replies.at(-1).value.token, token);
  assert.ok(replies.at(-1).value.error);
  assert.ok(!replies.some((r) => r.type === "ended"));
  assert.equal(inputs.length, 0);
});

test("multiple devices share one resumed panel, including an already active PC panel", async () => {
  let added = 0;
  const panels = [];
  const resume = panelResumer({
    state: async () => ({ panels }),
    saved: async (id) => assert.equal(id, panel.chat_id),
    command: async (input) => {
      if (input.op === "add") {
        added++;
        return { id: panel.id };
      }
      assert.equal(input.settings.chat_id, panel.chat_id);
      panels.push(panel);
      return panel;
    },
  });
  const pair = await Promise.all([
    resume(panel.chat_id),
    resume(panel.chat_id),
  ]);
  assert.deepEqual(pair, [panel, panel]);
  assert.equal(await resume(panel.chat_id), panel);
  assert.equal(added, 1);
});

test("full controls route each scheduling change to one panel only, without replay on retry", async (t) => {
  const { bridge, commands, replies, run } = setup(t);
  const id = randomUUID();
  const input = {
    op: "timer",
    id: panel.id,
    threadId: panel.chat_id,
    append: true,
    delay: { kind: "weekly", windowHours: 24, minRemaining: 10 },
  };
  await bridge.request({ type: "command", id, input });
  await bridge.request({ type: "command", id, input });
  await run({
    ...input,
    delay: { kind: "weekly", windowHours: 0, minRemaining: 30 },
  });
  await run({ ...input, taskId: randomUUID() });
  await run({ ...input, threadId: randomUUID() });
  await run({ op: "connect", view: "app", id: panel.id });
  assert.deepEqual(commands, [input]);
  assert.equal(replies.filter((r) => r.type === "reply" && !r.error).length, 1);
  const taskId = panel.taskIds[0];
  for (const op of ["pause", "edit_schedule", "cancel"]) {
    await run({
      op,
      id: panel.id,
      threadId: panel.chat_id,
      taskId,
      ...(op === "edit_schedule" ? { settings: { message: "updated" } } : {}),
    });
    assert.equal(commands.at(-1).op, op);
  }
});

test("only the matching panel can be closed, with explicit cancellation of scheduled calls", async (t) => {
  const { run, commands, agents } = setup(t);
  const input = { op: "remove", id: panel.id, threadId: panel.chat_id };
  agents.state = async () => ({
    panels: [panel],
    tasks: [{ id: panel.taskIds[0], status: "paused" }],
  });
  await run({ ...input, threadId: randomUUID() });
  await run(input);
  assert.equal(commands.length, 0);
  await run({ ...input, confirmTasks: [...panel.taskIds] });
  assert.equal(commands[0].op, "remove");
  await run({ op: "prepare" });
  assert.equal(commands[1].op, "prepare");
});

test("a stale editor cannot target another thread or pass terminal frames and arbitrary server methods", async (t) => {
  const { bridge, socket, inputs, replies } = setup(t);
  const stream = randomUUID();
  await bridge.request({
    type: "attach",
    stream,
    id: panel.id,
    thread: panel.chat_id,
  });
  socket.emit(
    "message",
    JSON.stringify({ type: "ready", threadId: panel.chat_id, turns: [] }),
  );
  const input = (value) => bridge.request({ type: "input", stream, value });
  for (const type of [
    "packet",
    "restart",
    "input",
    "command",
    "resize",
    "socket",
    "shell",
  ])
    await input({ type, data: "x" });
  assert.equal(inputs.length, 0);
  const message = {
    type: "send",
    token: randomUUID(),
    text: '"keep this"',
    files: [],
  };
  await input({
    ...message,
    approvalPolicy: "never",
    cwd: "outside",
    threadId: randomUUID(),
  });
  await input(message);
  assert.deepEqual(inputs, [message]);
  assert.ok(replies.some((r) => r.type === "output" && r.stream === stream));
  await bridge.request({ type: "leave", stream });
  assert.equal(socket.readyState, 3);
  await input({ ...message, token: randomUUID() });
  assert.equal(inputs.length, 1);
});

test("encrypted transport fragments large transcripts and rejects mixed or oversized messages", () => {
  const message = { type: "output", data: '🙂\n"'.repeat(140000) };
  const parts = [...splitFrames(message)];
  assert.ok(parts.length > 1);
  const read = assembleFrames(2_000_000);
  for (const p of parts.slice(0, -1)) assert.equal(read(p), undefined);
  assert.deepEqual(read(parts.at(-1)), message);
  assert.throws(() => assembleFrames(50)(parts[0]));
  const second = assembleFrames(2_000_000);
  second(parts[0]);
  assert.throws(() => second({ type: "command" }));
});
