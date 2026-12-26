import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { phoneChat, publicPanels } from "./chat.mjs";

const row = {
  id: randomUUID(),
  chat_id: randomUUID(),
  chat_title: "Design",
  message: "scheduler secret",
  cwd: "sensitive folder",
  model: "pc-default",
};
const panel = { id: row.id, thread: row.chat_id, title: "Design" };
function setup(t) {
  const events = [],
    commands = [];
  const socket = new EventEmitter();
  socket.send = (m) => commands.push(JSON.parse(m));
  socket.close = () => socket.emit("close");
  const agents = { list: async () => [panel], open: async () => socket };
  const chat = phoneChat({ agents, emit: (event) => events.push(event) });
  t.after(() => chat.close());
  const incoming = (msg) => socket.emit("message", JSON.stringify(msg));
  const open = async () => {
    await chat.request({ type: "open", ...panel });
    incoming({
      type: "ready",
      threadId: panel.thread,
      turns: [],
      model: "model",
      cwd: row.cwd,
    });
  };
  return { chat, commands, events, agents, open, incoming, socket };
}

test("only confirmed open conversations with no scheduler, paths or draft fields appear", () => {
  assert.deepEqual(publicPanels([row, { id: "no", chat_id: "" }], {}), [panel]);
  assert.equal(
    publicPanels([row], { [row.chat_id]: "Updated" })[0].title,
    "Updated",
  );
});

test("a rename targets only the open conversation and never steers a running turn", async (t) => {
  const { chat, commands, events, open, incoming, agents } = setup(t);
  await open();
  incoming({
    type: "event",
    event: { method: "turn/started", params: { turn: { id: "live" } } },
  });
  const rename = {
    type: "rename", thread: panel.thread, id: randomUUID(),
    name: "  Design 冬  ", text: "ignored", turnId: "ignored",
  };
  await chat.request({ ...rename, thread: "former-chat" });
  for (const name of ["  ", "x".repeat(201), "two\nlines", 7])
    await chat.request({ ...rename, id: randomUUID(), name });
  assert.deepEqual(commands, []);
  await chat.request(rename);
  await chat.request(rename);
  assert.deepEqual(commands, [{ type: "rename", token: rename.id, name: "Design 冬" }]);
  incoming({type: "result", action: "rename", token: rename.id, result: {}});
  assert.equal(events.at(-1).type, "accepted");
  incoming({type:"event",event:{method:"thread/name/updated",params:{threadId:panel.thread,threadName:"Desktop edit"}}});
  assert.deepEqual(events.at(-1),{type:"title",thread:panel.thread,title:"Desktop edit"});
  agents.list = async () => [];
  await chat.request({ ...rename, id: randomUUID() });
  assert.equal(commands.length, 1);
  assert.equal(events.at(-1).type, "gone");
});

test("never forward raw Codex operations or arbitrary files, settings, answers or stale chat IDs", async (t) => {
  const { chat, commands, events, open } = setup(t);
  await open();
  for (const type of [
    "artifact",
    "files",
    "restart",
    "configure",
    "answer",
    "command",
    "packet",
    "stop",
    "older",
  ])
    await chat.request({
      type,
      thread: panel.thread,
      path: "sensitive",
      turnId: "fake",
      cursor: "fake",
    });
  await chat.request({
    type: "send",
    thread: "former-chat",
    text: "wrong tab",
    id: randomUUID(),
  });
  assert.deepEqual(commands, []);
  const id = randomUUID();
  const message = {
    type: "send",
    id,
    thread: panel.thread,
    text: '"exact"',
    approvalPolicy: "never",
    model: "unapproved",
    files: [{}],
  };
  await chat.request(message);
  await chat.request(message);
  assert.deepEqual(commands, [{ type: "send", text: '"exact"', token: id }]);
  assert.doesNotMatch(JSON.stringify(events), /sensitive|never|unapproved/);
});

test("only the current turn can receive steering and interrupts, and closed panels lose access", async (t) => {
  const { chat, agents, events, commands, open, incoming } = setup(t);
  await open();
  incoming({
    type: "event",
    event: {
      method: "turn/started",
      params: { turn: { id: "live", status: "inProgress", items: [] } },
    },
  });
  const id = randomUUID();
  await chat.request({
    type: "send",
    id,
    thread: panel.thread,
    text: "direction",
    turnId: "wrong",
  });
  assert.deepEqual(commands[0], {
    type: "steer",
    token: id,
    text: "direction",
    turnId: "live",
  });
  incoming({
    type: "result",
    token: id,
    action: "steer",
    result: { turnId: "live" },
  });
  assert.equal(events.at(-1).type, "accepted");
  await chat.request({ type: "stop", id: randomUUID(), thread: panel.thread });
  assert.equal(commands[1].turnId, "live");
  agents.list = async () => [];
  await chat.request({
    type: "send",
    id: randomUUID(),
    thread: panel.thread,
    text: "stale",
  });
  assert.equal(commands.length, 2);
  assert.ok(events.some((e) => e.type === "gone"));
});

test("model and thinking controls accept only the PC catalog for the current connection", async (t) => {
  const { chat, open, commands, incoming } = setup(t);
  await open();
  await chat.request({ type: "models", thread: panel.thread });
  incoming({
    type: "result",
    action: "models",
    token: commands[0].token,
    result: {
      data: [
        {
          model: "one",
          supportedReasoningEfforts: [{ reasoningEffort: "high" }],
        },
      ],
    },
  });
  await chat.request({
    type: "send",
    id: randomUUID(),
    text: "One",
    thread: panel.thread,
    model: "one",
    effort: "high",
  });
  await chat.request({
    type: "send",
    id: randomUUID(),
    text: "Two",
    thread: panel.thread,
    model: "one",
    effort: "arbitrary",
  });
  assert.equal(commands[1].model, "one");
  assert.equal(commands[1].effort, "high");
  assert.equal(commands[2].effort, undefined);
});

test("history and events exclude tools, hidden reasoning, approval payloads and raw cursors", async (t) => {
  const { chat, events, incoming, commands } = setup(t);
  await chat.request({ type: "open", ...panel });
  incoming({
    type: "ready",
    threadId: panel.thread,
    cursor: "sensitive",
    cwd: "sensitive",
    turns: [
      {
        id: "first",
        status: "completed",
        items: [
          {
            type: "userMessage",
            id: "q",
            content: [
              { type: "text", text: "Hello" },
              { type: "localImage", path: "sensitive" },
            ],
          },
          { type: "reasoning", id: "secret", text: "sensitive" },
          { type: "commandExecution", id: "cmd", command: "sensitive" },
          { type: "agentMessage", id: "a", text: "World" },
        ],
      },
    ],
  });
  incoming({
    type: "event",
    event: {
      method: "item/commandExecution/requestApproval",
      id: 5,
      params: { command: "sensitive" },
    },
  });
  const encoded = JSON.stringify(events);
  assert.match(encoded, /Hello/);
  assert.match(encoded, /World/);
  assert.doesNotMatch(encoded, /sensitive/);
  await chat.request({ type: "older", thread: panel.thread, cursor: "attack" });
  assert.equal(commands[0].cursor, "sensitive");
});
