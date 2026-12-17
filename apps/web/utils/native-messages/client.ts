import "server-only";
import { escapeHtml } from "@/utils/string";
import { randomUUID } from "node:crypto";
import type { Account } from "@beeper/desktop-api/resources/accounts/accounts";
import type { User } from "@beeper/desktop-api/resources/shared";
import { SafeError } from "@/utils/error";
import {
  chat,
  message,
  self,
  visible,
  type MatrixEvent,
  type Room,
} from "./events";
import {
  matrixJSON,
  matrixFetch,
  networks,
  provision,
  readOptional,
  writePrivate,
} from "./host";
import { nativeAccountStatus, type NativeLogin } from "./account-state";
import { chatPage, localRoom, syncRooms } from "./sync";

const enc = encodeURIComponent;
const path = (room: string) => `/rooms/${enc(room)}`;
export async function localAccounts(): Promise<Account[]> {
  return (await localAccountHealth()).accounts;
}

export async function localAccountHealth(trackAvailability = false) {
  const catalog = await networks();
  const results = await Promise.all(
    Object.entries(catalog)
      .filter(([, v]) => v.port)
      .map(async ([key, net]) => {
        const network = { key, name: net.name };
        const marker = `${key}/linked.json`;
        const linked = trackAvailability
          ? (await readOptional<boolean>(marker).catch(() => false)) === true
          : false;
        try {
          const saved = await readOptional<{ phase: string }>(
            `${key}/install.json`,
          );
          if (saved?.phase !== "ready") {
            return { unavailable: linked ? network : null };
          }
          const { logins }: { logins?: NativeLogin[] } = await provision(
            key,
            "whoami",
            undefined,
            undefined,
            5000,
          );
          if (!logins?.length) {
            return { missingLogin: linked ? network : null };
          }
          if (trackAvailability && !linked)
            await writePrivate(marker, true).catch(() => undefined);
          const accounts = (logins ?? []).map(
            (l): Account => ({
              accountID: `${key}/${l.id}`,
              loginID: l.id,
              network: net.name,
              bridge: { id: key, type: key, provider: "local" },
              user: {
                id: l.id,
                fullName: l.profile?.name ?? l.name,
                username: l.profile?.username,
                phoneNumber: l.profile?.phone,
              },
              status: nativeAccountStatus(l),
            }),
          );
          return { accounts };
        } catch {
          return { unavailable: linked ? network : null };
        }
      }),
  );
  return {
    accounts: results.flatMap(({ accounts }) => accounts ?? []),
    unavailableNetworks: results.flatMap(({ unavailable }) =>
      unavailable ? [unavailable] : [],
    ),
    missingLogins: results.flatMap(({ missingLogin }) =>
      missingLogin ? [missingLogin] : [],
    ),
  };
}
async function contacts(account: string) {
  const slash = account.indexOf("/");
  const value = await provision(
    account.slice(0, slash),
    "contacts",
    undefined,
    account.slice(slash + 1),
  );
  const items: User[] = (value.contacts ?? []).map(
    (c: {
      id: string;
      mxid?: string;
      name?: string;
      identifiers?: string[];
    }) => ({
      id: c.mxid ?? c.id,
      fullName: c.name,
      email: c.identifiers?.find((s) => s.startsWith("mailto:"))?.slice(7),
      phoneNumber: c.identifiers?.find((s) => s.startsWith("tel:"))?.slice(4),
    }),
  );
  return { items, hasMore: false, oldestCursor: null };
}
async function event(room: Room, id: string): Promise<MatrixEvent> {
  const e: MatrixEvent = await matrixJSON(`${path(room.id)}/event/${enc(id)}`);
  if (e.event_id !== id)
    throw new SafeError("Message not found in this conversation.");
  return e;
}
async function sendEvent(
  room: string,
  type: string,
  body: object,
  transaction?: string,
): Promise<{ event_id: string }> {
  await localRoom(room);
  return matrixJSON(
    `${path(room)}/send/${enc(type)}/${enc(transaction || randomUUID())}`,
    "PUT",
    body,
  );
}
async function redact(room: string, id: string) {
  return matrixJSON(
    `${path(room)}/redact/${enc(id)}/${randomUUID()}`,
    "PUT",
    {},
  );
}
function uploadMeta(id: string): { url: string; name: string; mime: string } {
  const meta = JSON.parse(Buffer.from(id, "base64url").toString());
  if (
    typeof meta.url !== "string" ||
    !meta.url.startsWith("mxc://messaging.localhost/")
  )
    throw new SafeError("Invalid local attachment.");
  return meta;
}
function content(text = "", mentionIds: string[] = []) {
  let formatted = escapeHtml(text).replaceAll("\n", "<br>");
  for (const id of mentionIds) {
    const encoded = encodeURIComponent(id).replace(/^%40/, "@");
    const target = `https://matrix.to/#/${encoded}`;
    formatted = formatted.replace(
      /\[([^\]]+)\]\(([^)]+)\)/g,
      (match, label, href) =>
        href === target ? `<a href="${target}">${label}</a>` : match,
    );
  }
  return {
    msgtype: "m.text",
    body: text,
    ...(mentionIds.length
      ? {
          format: "org.matrix.custom.html",
          formatted_body: formatted,
          "m.mentions": { user_ids: mentionIds },
        }
      : {}),
  };
}
export const nativeClient = {
  accounts: { list: localAccounts, contacts: { list: contacts } },
  chats: {
    retrieve: async (id: string, _opts?: unknown) => chat(await localRoom(id)),
    list: (opts: { cursor?: string; limit?: number; direction?: string }) =>
      chatPage(opts.cursor, opts.limit),
    markRead: async (id: string) => {
      const r = await localRoom(id);
      if (r.latest)
        await matrixJSON(`${path(id)}/read_markers`, "POST", {
          "m.read": r.latest.event_id,
          "m.fully_read": r.latest.event_id,
        });
      r.unread = 0;
    },
    messages: {
      reactions: {
        add: (
          id: string,
          p: { chatID: string; reactionKey: string; transactionID: string },
        ) =>
          sendEvent(
            p.chatID,
            "m.reaction",
            {
              "m.relates_to": {
                rel_type: "m.annotation",
                event_id: id,
                key: p.reactionKey,
              },
            },
            p.transactionID,
          ),
        delete: async (
          key: string,
          p: { chatID: string; messageID: string },
        ) => {
          const r = await localRoom(p.chatID);
          const old = [...r.recent.values()].find(
            (e) =>
              e.type === "m.reaction" &&
              e.sender === self &&
              e.content["m.relates_to"]?.event_id === p.messageID &&
              e.content["m.relates_to"]?.key === key,
          );
          if (!old)
            throw new SafeError(
              "Refresh the conversation to load your reaction.",
            );
          await redact(p.chatID, old.event_id);
        },
      },
    },
  },
  messages: {
    list: async (id: string, p: { direction?: string; cursor?: string }) => {
      const r = await localRoom(id);
      const query = new URLSearchParams({
        dir: "b",
        limit: "60",
        ...(p.cursor ? { from: p.cursor } : {}),
      });
      const page: { chunk: MatrixEvent[]; end?: string } = await matrixJSON(
        `${path(id)}/messages?${query}`,
      );
      const recent = new Map(r.recent);
      for (const e of page.chunk)
        if (!recent.has(e.event_id)) recent.set(e.event_id, e);
      const pageRoom = { ...r, recent };
      const more = Boolean(
        page.chunk.length && page.end && page.end !== p.cursor,
      );
      return {
        items: page.chunk.filter(visible).map((e) => message(pageRoom, e)),
        oldestCursor: more ? page.end! : null,
        hasMore: more,
      };
    },
    retrieve: async (id: string, p: { chatID: string }) => {
      await syncRooms(true);
      const room = await localRoom(p.chatID);
      return message(room, await event(room, id));
    },
    delete: async (id: string, p: { chatID: string; forEveryone?: boolean }) =>
      redact((await localRoom(p.chatID)).id, id),
    update: async (
      id: string,
      p: { chatID: string; text: string },
      _opts?: unknown,
    ) => {
      const r = await localRoom(p.chatID),
        original = await event(r, id);
      const c = content(p.text);
      const edit = await sendEvent(p.chatID, "m.room.message", {
        ...c,
        body: `* ${p.text}`,
        "m.new_content": c,
        "m.relates_to": { rel_type: "m.replace", event_id: id },
      });
      r.recent.set(edit.event_id, await event(r, edit.event_id));
      return message(r, original);
    },
    send: async (
      id: string,
      p: {
        text?: string;
        replyToMessageID?: string;
        attachment?: { uploadID: string };
      },
      options?: { headers?: Record<string, string> },
    ) => {
      const ids = JSON.parse(
        options?.headers?.["X-1a2o-Mentions"] ?? "[]",
      ) as string[];
      const body: Record<string, unknown> = content(p.text, ids);
      if (p.attachment) {
        const m = uploadMeta(p.attachment.uploadID);
        Object.assign(body, {
          msgtype: m.mime.startsWith("image/")
            ? "m.image"
            : m.mime.startsWith("video/")
              ? "m.video"
              : m.mime.startsWith("audio/")
                ? "m.audio"
                : "m.file",
          body: p.text || m.name,
          filename: m.name,
          url: m.url,
          info: { mimetype: m.mime },
        });
      }
      if (p.replyToMessageID)
        body["m.relates_to"] = {
          "m.in_reply_to": { event_id: p.replyToMessageID },
        };
      const result = await sendEvent(
        id,
        "m.room.message",
        body,
        options?.headers?.["X-1a2o-Transaction"],
      );
      return { pendingMessageID: result.event_id, chatID: id };
    },
  },
  assets: {
    uploadBase64: async (p: {
      content: string;
      fileName: string;
      mimeType: string;
    }) => {
      const res = await matrixFetch(
        `/_matrix/media/v3/upload?filename=${enc(p.fileName)}`,
        {
          method: "POST",
          body: new Uint8Array(Buffer.from(p.content, "base64")),
          headers: { "Content-Type": p.mimeType },
        },
      );
      const { content_uri } = await res.json();
      return {
        uploadID: Buffer.from(
          JSON.stringify({
            url: content_uri,
            name: p.fileName,
            mime: p.mimeType,
          }),
        ).toString("base64url"),
        error: undefined,
      };
    },
    serve: (p: { url: string }, o: { headers: Record<string, string> }) => {
      const match = /^mxc:\/\/messaging\.localhost\/([\w-]+)$/.exec(p.url);
      if (!match)
        throw new SafeError("This media is unavailable on the local server.");
      return matrixFetch(
        "/_matrix/client/v1/media/download/messaging.localhost/" +
          enc(match[1]),
        o,
      );
    },
  },
};
