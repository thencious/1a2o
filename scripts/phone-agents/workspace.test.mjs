import assert from "node:assert/strict";
import { test } from "node:test";
import { createWorkspace } from "../../apps/web/phone-agents/workspace.mjs";

const panel = { id: "panel-1", thread: "chat-1", title: "Design review" };
function screen(t) {
  let emit;
  const requests = [],
    saved = [];
  const dial = ({ notify }) => {
    emit = notify;
    return {
      close() {},
      request(m) {
        requests.push(m);
        return true;
      },
    };
  };
  const app = createWorkspace({ device: {} }, (m) => saved.push(m), dial);
  t.after(() => app.hide(true));
  app.start();
  emit({ type: "connected" });
  emit({ type: "panels", panels: [panel] });
  app.open(panel);
  emit({ type: "ready" });
  emit({ type: "history" });
  emit({ type: "loaded", more: true });
  return { app, saved, requests, send: (data) => emit(data) };
}
test("late acknowledgements clear only the matching draft", (t) => {
  const { app, saved, requests, send } = screen(t);
  app.edit("First");
  app.issue("send");
  app.edit("Second");
  send({ type: "accepted", id: requests.at(-1).id });
  assert.equal(app.snapshot().drafts[panel.thread], "Second");
  assert.equal(saved.at(-1).text, "Second");
  app.issue("send");
  send({ type: "accepted", id: requests.at(-1).id });
  assert.equal(saved.at(-1).text, "");
});

test("renaming updates the list and header without touching messages or their delivery", (t) => {
  const { app, requests, send } = screen(t);
  app.edit("An unsent draft");
  send({ type: "busy", working: true, canStop: true });
  app.issue("send");
  const delivery = requests.at(-1);
  app.edit("Next message");
  app.rename("New title");
  const rename = requests.at(-1);
  assert.equal(rename.type, "rename");
  assert.equal(rename.name, "New title");
  assert.equal(rename.thread, panel.thread);
  assert.equal(app.snapshot().panel.title, panel.title);
  send({ type: "accepted", thread: panel.thread, id: rename.id });
  assert.equal(app.snapshot().panel.title, "New title");
  assert.equal(app.snapshot().panels[0].title, "New title");
  assert.equal(app.snapshot().pending.id, delivery.id);
  send({ type: "accepted", id: delivery.id });
  assert.equal(app.snapshot().drafts[panel.thread], "Next message");
  app.rename("No");
  send({ type: "rejected", id: requests.at(-1).id });
  assert.equal(app.snapshot().panel.title, "New title");
  assert.match(app.snapshot().error, /rename/i);
  send({ type: "title", thread: panel.thread, title: "Edited on PC" });
  assert.equal(app.snapshot().panel.title, "Edited on PC");
  app.rename("Never replay this");
  const pending = requests.at(-1);
  send({type:"offline"});
  send({type:"accepted", id:pending.id});
  assert.equal(app.snapshot().panel.title, "Edited on PC");
  assert.equal(app.snapshot().renaming, null);
  assert.equal(app.snapshot().uncertain, false);
});
test("interrupted delivery never queues or replays, even after switching networks", (t) => {
  const { app, requests, send } = screen(t);
  app.edit("Keep offline");
  app.issue("send");
  send({ type: "offline" });
  app.issue("send");
  app.retry();
  send({ type: "connected" });
  send({ type: "panels", panels: [panel] });
  send({ type: "ready" });
  send({ type: "history" });
  send({ type: "loaded" });
  assert.equal(requests.filter((m) => m.type === "send").length, 1);
  assert.equal(app.snapshot().drafts[panel.thread], "Keep offline");
  assert.match(app.snapshot().error, /uncertain/);
});
test("switching panels keeps drafts independent and stale deltas out", (t) => {
  const { app, send, requests } = screen(t);
  app.edit("First panel");
  app.back();
  const next = { ...panel, id: "next", thread: "chat-2" };
  app.open(next);
  send({ type: "ready" });
  send({ type: "history" });
  send({ type: "loaded" });
  app.edit("Second panel");
  send({ type: "delta", thread: panel.thread, id: "wrong", text: "not here" });
  assert.deepEqual(app.snapshot().items, []);
  assert.deepEqual(app.snapshot().drafts, {
    "chat-1": "First panel",
    "chat-2": "Second panel",
  });
  send({ type: "panels", panels: [panel] });
  assert.equal(app.snapshot().panel, null);
  assert.equal(requests.at(-1).type, "list");
});
test("paging preserves current messages and the finished reply replaces streamed text once", (t) => {
  const { app, send } = screen(t);
  send({ type: "delta", id: "a", text: "Hel" });
  send({ type: "delta", id: "a", text: "lo" });
  const item = (text) => ({
    type: "item",
    message: { id: "a", role: "assistant", text },
  });
  send(item("Hello!"));
  send({ type: "delta", id: "a", text: "late" });
  app.earlier();
  send({ type: "history", older: true });
  send({ type: "item", message: { id: "b", role: "user", text: "Older" } });
  send(item("older copy"));
  send({ type: "loaded", more: false });
  assert.deepEqual(
    app.snapshot().items.map((m) => m.text),
    ["Older", "Hello!"],
  );
});
