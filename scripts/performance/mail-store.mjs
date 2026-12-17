import assert from "node:assert/strict";
import { createNodeSqliteDriver } from "../../packages/mail-sqlite/src/node-sqlite.ts";
import { createSqliteMailStore } from "../../packages/mail-sqlite/src/store.ts";
import { createWasmSqliteDriver } from "../../apps/web/utils/mail-engine/wasm-sqlite.ts";

const session = { accountId: "bench", generation: "g1" };
const inbox = {
  accountIds: [session.accountId],
  predicate: { kind: "role", role: "inbox" },
  order: "newest_first",
  pageSize: 50,
  after: null,
};
const messages = Array.from({ length: 200 }, (_, i) => {
  const id = `m${i}`;
  return {
    kind: "message_patch",
    key: { accountId: session.accountId, messageId: id },
    reference: {
      provider: "google",
      messageId: id,
      conversationId: `c${i}`,
      version: "1",
    },
    fields: {
      subject: `Agenda ${i}`,
      preview: "A short body",
      from: `Person ${i} <person${i}@example.org>`,
      to: ["reader@example.org"],
      cc: [],
      receivedAtMs: 1_740_000_000_000 + i,
      read: false,
      starred: false,
      folderId: "inbox",
      inboxSection: null,
      labelIds: ["INBOX"],
      categoryIds: [],
      roles: ["inbox"],
      hasAttachments: false,
    },
  };
});
async function bench(factory) {
  const driver = await factory();
  let statements = 0;
  function count(run) {
    return (work) =>
      run((tx) =>
        work(
          Object.fromEntries(
            ["exec", "query", "execute"].map((key) => [
              key,
              (...args) => {
                statements++;
                return tx[key](...args);
              },
            ]),
          ),
        ),
      );
  }
  const store = await createSqliteMailStore({
    close: () => driver.close(),
    read: count(driver.read),
    write: count(driver.write),
  });
  await store.ensureAccount({ ...session, provider: "google" });
  const measures = {};
  const stream = { streamId: "inbox", generation: session.generation };
  const patch = async (n, changes) => {
    const result = await store.applySyncPage({
      ownerId: "bench",
      page: {
        session,
        requestId: `p${n}`,
        from: { ...stream, checkpoint: n === 1 ? null : String(n - 1) },
        to: { ...stream, checkpoint: String(n) },
        changes,
        requiredHydration: [],
        roundComplete: true,
      },
    });
    assert.equal(result.status, "committed");
  };
  const measure = async (name, run) => {
    const t = performance.now();
    statements = 0;
    await run();
    measures[name] = [+(performance.now() - t).toFixed(2), statements];
  };
  try {
    await measure("insert", () => patch(1, messages));
    await measure("refresh", () =>
      patch(
        2,
        messages.map((m) => ({
          ...m,
          reference: { ...m.reference, version: "2" },
          fields: { read: true },
        })),
      ),
    );
    await measure("replay", () =>
      patch(
        3,
        messages.map((m) => ({
          ...m,
          reference: { ...m.reference, version: "2" },
          fields: { read: true },
        })),
      ),
    );
    await measure("view", async () => {
      for (let i = 0; i < 10; i++) {
        const result = await store.readMailboxView(inbox);
        assert.equal(result.view.counts.matchingConversations, messages.length);
      }
    });
  } finally {
    await store.close();
  }
  return measures;
}
for (const [label, factory] of [
  ["node", () => createNodeSqliteDriver()],
  ["wasm", () => createWasmSqliteDriver({ persist: false })],
]) {
  await bench(factory);
  const samples = [];
  for (let i = 0; i < 5; i++) samples.push(await bench(factory));
  const values = Object.fromEntries(
    Object.keys(samples[0]).map((key) => [
      key,
      [
        samples.map((run) => run[key][0]).sort((a, b) => a - b)[2],
        samples[0][key][1],
      ],
    ]),
  );
  console.log(label, JSON.stringify(values));
}
