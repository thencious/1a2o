let database: Promise<IDBDatabase> | undefined;
function db() {
  if (!database)
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("1a2o-codex-composers", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("drafts");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => {
        database = undefined;
        reject(open.error);
      };
    });
  return database;
}
export async function loadComposer<T>(id: string): Promise<T | undefined> {
  const database = await db();
  return new Promise((resolve, reject) => {
    const read = database.transaction("drafts").objectStore("drafts").get(id);
    read.onsuccess = () => resolve(read.result);
    read.onerror = () => reject(read.error);
  });
}
export async function saveComposer(id: string, value: unknown) {
  const database = await db();
  return new Promise<void>((resolve, reject) => {
    const tx = database.transaction("drafts", "readwrite");
    if (value) tx.objectStore("drafts").put(value, id);
    else tx.objectStore("drafts").delete(id);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

// Reload can cancel an IndexedDB transaction. Keep only the pending text and
// attachment identifiers here, never a second copy of the files or conversation.
type PendingPrompt = {
  updatedAt: number;
  text: string;
  files: string[];
};
const promptKey = (id: string) => `1a2o:pending-agent-prompt:${id}`;
const stores = ["localStorage", "sessionStorage"] as const;

export function checkpointPrompt(id: string, prompt: PendingPrompt) {
  const value = JSON.stringify(prompt);
  for (const store of stores) {
    try {
      globalThis[store].setItem(promptKey(id), value);
      return true;
    } catch {
      // A full local cache can still leave room in this window's session.
    }
  }
  return false;
}

export function pendingPrompt(id: string, committedAt: number) {
  let latest: PendingPrompt | undefined;
  for (const store of stores) {
    try {
      const key = promptKey(id);
      const value = globalThis[store].getItem(key);
      if (!value) continue;
      const prompt: PendingPrompt = JSON.parse(value);
      if (
        !Number.isSafeInteger(prompt?.updatedAt) ||
        typeof prompt.text !== "string" ||
        !Array.isArray(prompt.files)
      )
        continue;
      // An older commit must never remove a newer keystroke.
      if (prompt.updatedAt <= committedAt) globalThis[store].removeItem(key);
      else if (!latest || prompt.updatedAt > latest.updatedAt) latest = prompt;
    } catch {
      // The main IndexedDB record is still usable when storage is blocked.
    }
  }
  return latest;
}

export function isCodexPromptHint(text: string) {
  // Windows terminal snapshots can lose the dim styling or wrap the hint.
  return /^askcodextodo(?:any|every)thing[.!…]?$/i.test(
    text.replace(/\s/g, ""),
  );
}

export async function terminalDraftSignature(text: string) {
  if (!text) return "";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export async function repairImportedHint(text: string, signature?: string) {
  if (!signature) return text;
  const lastLine = text.slice(text.lastIndexOf("\n") + 1);
  const candidate = isCodexPromptHint(text) ? text : lastLine;
  if (
    !isCodexPromptHint(candidate) ||
    (await terminalDraftSignature(candidate)) !== signature
  )
    return text;
  return text === candidate ? "" : text.slice(0, -candidate.length - 1);
}

// Version 2 joined a saved draft and a terminal snapshot with a newline.
// Use the recorded snapshot signature to recover that boundary. Only split
// repeated versions of the same text, and keep both versions recoverable.
export async function splitLegacyDraft(text: string, signature?: string) {
  if (!signature || !text.includes("\n")) return;
  const compact = text.replace(/\s/g, "");
  if (!compact.length) return;
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (!/\s/.test(text[i])) count++;
    if (2 * count > compact.length + 1) break;
    if (
      text[i] !== "\n" ||
      Math.abs(2 * count - compact.length) > 1 ||
      text[i + 1] === "\n"
    )
      continue;
    const before = compact.slice(0, count);
    const after = compact.slice(count);
    let left = 0;
    while (
      left < Math.min(before.length, after.length) &&
      before[left] === after[left]
    )
      left++;
    let right = 0;
    while (
      right < Math.min(before.length, after.length) - left &&
      before.at(-1 - right) === after.at(-1 - right)
    )
      right++;
    if (Math.max(before.length, after.length) - left - right > 1) continue;
    const latest = text.slice(i + 1);
    if ((await terminalDraftSignature(latest)) === signature)
      return { latest, earlier: text.slice(0, i) };
  }
}
