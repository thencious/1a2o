import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { remoteAgents } from "../../apps/web/phone-agents/backend.mjs";
import { phoneDrafts } from "../../apps/web/phone-agents/drafts.mjs";
import { phoneControls } from "./controls.mjs";

function connection(t) {
  const sockets = [],
    events = [];
  const client = remoteAgents({
    notify: (status) => events.push(status),
    update: () => {},
    dial({ notify }) {
      const socket = {
        sent: [],
        receive: notify,
        request(m) {
          this.sent.push(m);
          return true;
        },
        close() {},
      };
      sockets.push(socket);
      return socket;
    },
  });
  t.after(() => client.close());
  const connect = () => {
    client.start({});
    const s = sockets.at(-1);
    s.receive({ type: "connected", workspace: 2 });
    return s;
  };
  return { connect, client, events };
}

test("a disconnected command never replays and late packets cannot replace the reconnected editor", async (t) => {
  const { client, connect, events } = connection(t);
  const id = randomUUID(),
    thread = randomUUID();
  const old = connect();
  const oldEditor = await client.attach(id, thread);
  old.receive({
    type: "output",
    stream: oldEditor.stream,
    value: { type: "ready" },
  });
  const sending = client.command({ op: "prepare" });
  const next = connect();
  await assert.rejects(sending, /Connection lost/);
  assert.equal(next.sent.length, 0);
  const fresh = await client.attach(id, thread);
  let seen = 0;
  fresh.onmessage = () => seen++;
  old.receive({
    type: "output",
    stream: fresh.stream,
    value: { type: "ready" },
  });
  old.receive({ type: "revoked" });
  next.receive({
    type: "output",
    stream: oldEditor.stream,
    value: { type: "ready" },
  });
  assert.equal(seen, 0);
  assert.equal(events.at(-1), "connected");
  next.receive({
    type: "output",
    stream: fresh.stream,
    value: { type: "ready" },
  });
  assert.equal(seen, 1);
  assert.throws(() => oldEditor.send({ type: "send" }));
  fresh.send({ type: "send", text: "first" });
  assert.equal(next.sent.at(-1).value.text, "first");
  next.receive({ type: "offline" });
  assert.throws(() => fresh.send({ type: "send" }));
});

test("closing a panel sends the exact conversation and schedule snapshot the phone saw", async (t) => {
  const { client, connect } = connection(t);
  const conn = connect(),
    id = randomUUID(),
    chat_id = randomUUID(),
    taskIds = [randomUUID(), randomUUID()];
  const reading = client.read("/api/user/agents");
  conn.receive({
    type: "reply",
    id: conn.sent.at(-1).id,
    result: { panels: [{ id, chat_id, taskIds }] },
  });
  await reading;
  const remove = client.command({ op: "remove", id });
  const request = conn.sent.at(-1);
  assert.deepEqual(request.input, {
    id,
    threadId: chat_id,
    op: "remove",
    confirmTasks: taskIds,
  });
  conn.receive({ type: "reply", id: request.id, result: { removed: true } });
  await remove;
});

test("a draft loaded from Android cannot overwrite a newer local edit or reappear after send", async () => {
  const sent = [],
    key = randomUUID(),
    second = randomUUID();
  const store = phoneDrafts({ [key]: "original", [second]: "other" }, (v) =>
    sent.push(v),
  );
  const old = store.loadComposer(key);
  const waiting = sent.at(-1);
  const other = store.loadComposer(second);
  store.received({ id: sent.at(-1).id, text: "" });
  assert.equal((await other).draft.text, "other");
  const record = (text) => ({
    version: 5,
    draft: { text, files: [] },
    queue: [],
    earlier: [],
  });
  await store.saveComposer(key, record("new"));
  store.received({ id: waiting.id, text: JSON.stringify(record("stale")) });
  assert.equal((await old).draft.text, "new");
  assert.equal((await store.loadComposer(key)).draft.text, "new");
  await Promise.all([
    store.saveComposer(key, record("sending")),
    store.saveComposer(key, record("")),
  ]);
  const saved = sent.filter((m) => m.type === "document");
  assert.deepEqual(
    saved.map((m) => JSON.parse(m.text).draft.text),
    ["new", ""],
  );
});

test("only open threads can query and consume their agent rule drafts", async (t) => {
  const target = randomUUID(),
    calls = [];
  const bridge = phoneControls({
    agents: {
      state: async () => ({ panels: [{ chat_id: target }] }),
      drafts: (...args) => {
        calls.push(args);
        return [];
      },
    },
    seen: new Set(),
    emit: () => {},
  });
  t.after(() => bridge.close());
  const read = (thread, change) =>
    bridge.request({ type: "drafts", id: randomUUID(), thread, change });
  await read(randomUUID());
  await read(target, { draftId: "no", dismiss: true });
  assert.deepEqual(calls, []);
  await read(target);
  const change = { draftId: "e".repeat(64), dismiss: false };
  await read(target, { ...change, action: "other" });
  assert.deepEqual(calls, [
    [target, undefined],
    [target, change],
  ]);
});

test("active panel revision checks send resource hashes only when files have changed", async (t) => {
  const { client, connect } = connection(t);
  const conn = connect();
  const state = { current: { id: "previous" }, have: ["a".repeat(64)] };
  const respond = async (result) => {
    const msg = conn.sent.at(-1);
    assert.equal(msg.type, "panelRelease");
    conn.receive({ type: "reply", id: msg.id, result });
    await Promise.resolve();
    return msg;
  };
  let result = client.panelVersion(state);
  assert.equal((await respond(null)).have, undefined);
  assert.equal(await result, null);
  assert.equal(conn.sent.length, 1);
  result = client.panelVersion(state);
  await respond({ id: "new" });
  assert.deepEqual(await result, { id: "new" });
  assert.equal(conn.sent.length, 2);
  result = client.panelUpdate(state);
  assert.deepEqual((await respond({ files: {} })).have, state.have);
  assert.deepEqual(await result, { files: {} });
});
