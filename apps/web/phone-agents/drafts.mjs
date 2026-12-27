// Text and attachments stay in the app's Keystore-backed storage. The older
// phone editor stored plain draft text under the same conversation ID.
export function phoneDrafts(initial, native) {
  const records = new Map(),
    pending = new Map(),
    files = new WeakMap();
  const waiting = new Map();
  function get(thread) {
    return new Promise((resolve, reject) => {
      const id = crypto.randomUUID();
      const timeout = setTimeout(() => {
        waiting.delete(id);
        reject(new Error("Draft read timed out."));
      }, 10_000);
      waiting.set(id, (value) => {
        clearTimeout(timeout);
        resolve(value);
      });
      native({ type: "readDocument", thread, id });
    });
  }
  async function encode(draft) {
    return {
      ...draft,
      files: await Promise.all(
        draft.files.map(async (item) => {
          if (!item.file) return item;
          const file = item.file;
          if (!files.has(file))
            files.set(
              file,
              new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result.split(",")[1]);
                reader.onerror = () => reject(reader.error);
                reader.readAsDataURL(file);
              }),
            );
          return {
            ...item,
            file: {
              name: file.name,
              type: file.type,
              lastModified: file.lastModified,
              data: await files.get(file),
            },
          };
        }),
      ),
    };
  }
  function decode(draft) {
    return {
      ...draft,
      files: draft.files.map((item) => {
        if (!item.file) return item;
        const { name, type, lastModified, data } = item.file;
        const binary = atob(data);
        const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
        const file = new File([bytes], name, { type, lastModified });
        files.set(file, Promise.resolve(data));
        return { ...item, file };
      }),
    };
  }
  return {
    received({ id, text }) {
      waiting.get(id)?.(text);
      waiting.delete(id);
    },
    async loadComposer(thread) {
      if (records.has(thread)) return records.get(thread);
      const text = await get(thread);
      if (records.has(thread)) return records.get(thread);
      if (!text) {
        const old = initial?.[thread];
        return old
          ? {
              version: 5,
              draft: { text: old, files: [] },
              queue: [],
              earlier: [],
              chatEdited: true,
            }
          : undefined;
      }
      const saved = JSON.parse(text);
      const value = {
        ...saved,
        draft: decode(saved.draft),
        queue: saved.queue.map(decode),
      };
      records.set(thread, value);
      return value;
    },
    async saveComposer(thread, value) {
      records.set(thread, value);
      const draft = await encode(value.draft);
      const queue = await Promise.all(value.queue.map(encode));
      if (records.get(thread) !== value) return;
      const text = JSON.stringify({ ...value, draft, queue });
      if (text.length > 24 * 1024 * 1024)
        throw new Error("Draft is too large.");
      native({ type: "document", thread, text });
    },
    checkpointPrompt(thread, value) {
      pending.set(thread, value);
      return true;
    },
    pendingPrompt(thread, updatedAt) {
      const value = pending.get(thread);
      if (value && value.updatedAt > updatedAt) return value;
      pending.delete(thread);
    },
  };
}
