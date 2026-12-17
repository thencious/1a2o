// Synthetic data only. Run from apps/web with node --import tsx.
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, dirname } from "node:path";
import { resolveThreadActionTargets } from "../../apps/web/app/(app)/[emailAccountId]/mail/thread-list-behavior.ts";
import {
  getListThreadKey,
  indexMailRows,
} from "../../apps/web/app/(app)/[emailAccountId]/mail/types.ts";
import { conversationsWithDrafts } from "../../apps/web/utils/beeper/message-drafts.ts";
import {
  indexConversations,
  conversationCounts,
} from "../../apps/web/utils/messages/conversation-list.ts";
import { messageDisplayTime } from "../../apps/web/utils/messages/display-time.ts";
import {
  conversationNameResolver,
  indexContactNames,
} from "../../apps/web/utils/contacts/conversation-names.ts";
import { fileProjection } from "../../apps/web/utils/storage/file-projection.ts";
import { seal, unseal } from "../../apps/web/utils/todo/cloud-sync-core.mjs";

async function median(count, work, warmups = 0) {
  const samples = [];
  for (let i = -warmups; i < count; i++) {
    const start = performance.now();
    await work();
    if (i >= 0) samples.push(performance.now() - start);
  }
  return Number(
    samples.sort((a, b) => a - b)[Math.floor(count / 2)].toFixed(3),
  );
}

const threads = Array.from({ length: 500 }, (_, i) => ({
  id: `t${i}`,
  messages: [{ id: `m${i}` }],
}));
const listTargets = indexMailRows(threads, "a");
const selectionMs = await median(15, () => {
  for (const thread of threads) {
    const focusedKey = getListThreadKey(thread);
    const [hit] = resolveThreadActionTargets({
      focusedKey,
      listTargets,
      selectedKeys: [],
    });
    if (hit?.selection.threadId !== focusedKey)
      throw new Error("Unexpected selected thread");
  }
});

const conversations = Array.from({ length: 400 }, (_, i) => ({
  id: `c-${i}`,
  title: `Example ${i}`,
  preview: "Test message",
  account: "Demo",
  network: i % 2 ? "WhatsApp" : "SMS",
  time: new Date(Date.now() - i * 3600000).toISOString(),
}));
const drafts = { "c-2": { text: "Draft", updatedAt: Date.now() } };
const draftMs = await median(
  30,
  () => {
    const rows = conversationsWithDrafts(conversations, drafts);
    conversationCounts(indexConversations(rows), null, null);
    for (const item of rows) messageDisplayTime(item.time);
  },
  4,
);
const stable = conversationsWithDrafts(conversations, drafts).filter((row) =>
  conversations.includes(row),
).length;
assert.equal(stable, 399);

const folder = await mkdtemp(resolve(tmpdir(), "1a2o-contacts-"));
try {
  const key = Buffer.alloc(32, 1);
  const data = Array.from({ length: 2000 }, (_, i) => ({
    id: String(i),
    name: `Example ${i}`,
    phoneNumber: `202555${1000 + i}`,
    email: `contact${i}@example.test`,
  }));
  const files = await Promise.all(
    Array.from({ length: 4 }, async (_, i) => {
      const file = resolve(folder, `${i}.json`);
      await writeFile(
        file,
        seal(
          JSON.stringify({
            id: `accounts${i}`,
            contacts: data.slice(i * 500, i * 500 + 500),
          }),
          key,
          "v1:",
        ),
      );
      return file;
    }),
  );
  const chats = data.slice(-200).map((contact) => ({
    type: "single",
    title: contact.phoneNumber,
    accountID: "demo",
  }));
  let reads = 0;
  const lookup = fileProjection(async () => {
    reads++;
    return indexContactNames(
      await Promise.all(
        files.map(async (file) =>
          JSON.parse(unseal(await readFile(file, "utf8"), key, "v1:")),
        ),
      ),
    );
  });
  const contactsMs = await median(
    40,
    async () => {
      const resolver = conversationNameResolver(await lookup("owner", files));
      const names = chats.map(resolver);
      assert.equal(names[0], "Example 1800");
      assert.equal(names.at(-1), "Example 1999");
    },
    1,
  );
  assert.equal(reads, 1);
  console.log({ selectionMs, draftMs, stable, contactsMs, reads });
} finally {
  assert.equal(dirname(folder), resolve(tmpdir()));
  await rm(folder, { recursive: true });
}
