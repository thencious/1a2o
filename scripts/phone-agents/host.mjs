import { createHash, randomUUID } from "node:crypto";
import { Agent } from "node:https";
import {
  createInvite,
  createSession,
  maxPacket,
  readEnrollment,
} from "../../apps/web/utils/agents/phone/protocol.mjs";
import { WebSocket } from "./local.mjs";
import { phoneChat } from "./chat.mjs";
import { phoneControls } from "./controls.mjs";
import {
  assembleFrames,
  splitFrames,
} from "../../apps/web/utils/agents/phone/frames.mjs";

const endpoint = (config, token) => ({
  url: `${config.url}/v1/${config.tenant}/pc`,
  headers: {
    Authorization: `Bearer ${config.signature}`,
    "X-Device": createHash("sha256").update(token).digest("hex"),
  },
});
function dial({ url, headers }) {
  return new WebSocket(url, {
    headers,
    agent: new Agent({ proxyEnv: process.env }),
    handshakeTimeout: 12_000,
    maxPayload: maxPacket,
    perMessageDeflate: false,
  });
}

// Validate an installation ticket with an empty channel before storing it.
export function probeRelay(config) {
  return new Promise((resolve, reject) => {
    const socket = dial(endpoint(config, randomUUID()));
    socket.on("error", () =>
      reject(new Error("The relay rejected the connection.")),
    );
    socket.on("open", () => {
      socket.close();
      resolve();
    });
    socket.on("close", () =>
      reject(new Error("The relay closed the connection.")),
    );
  });
}

// The desktop holds an outbound socket per authorized device. No Codex
// connections are opened until a phone selects a panel in an authenticated session.
function listen({ config, token, connect, join, display }) {
  let socket,
    peer,
    retry,
    closed = false,
    attempt = 0;
  function start() {
    if (closed) return;
    const ws = connect(endpoint(config, token));
    socket = ws;
    let heard = Date.now();
    const pulse = setInterval(() => {
      if (Date.now() - heard > 95_000) ws.terminate();
      else if (ws.readyState === 1) ws.send(":ping");
    }, 40_000);
    ws.on("open", () => {
      attempt = 0;
      heard = Date.now();
    });
    ws.on("error", () => ws.terminate());
    ws.on("close", () => {
      clearInterval(pulse);
      peer?.close();
      peer = null;
      if (!closed)
        retry = setTimeout(
          start,
          Math.min(30_000, 1000 * 2 ** attempt++) + Math.random() * 400,
        );
    });
    ws.on("message", (raw) => {
      if (closed) return;
      const packet = raw.toString();
      heard = Date.now();
      if (packet === ":pong") return;
      if (display) {
        if (packet === ":display") display();
        return;
      }
      if (packet === ":joined" || packet === ":left") {
        peer?.close();
        peer = null;
        if (packet === ":joined") {
          const current = join(
            (data) => {
              if (peer === current && ws.readyState === 1) ws.send(data);
            },
            () => {
              if (peer === current) ws.terminate();
            },
          );
          peer = current;
        }
        return;
      }
      peer?.read(packet);
    });
  }
  start();
  return {
    online: () => socket?.readyState === 1,
    active: () => !!peer?.active?.(),
    async revoke() {
      closed = true;
      clearTimeout(retry);
      await peer?.revoke?.();
    },
    close() {
      closed = true;
      clearTimeout(retry);
      peer?.close();
      peer = null;
      socket?.close(1000);
    },
  };
}

function session({ device, send, disconnect, agents, seen, onFirst }) {
  const secure = createSession("pc", device.key);
  let disposed = false,
    active = false,
    waiting = 0;
  const timeout = setTimeout(disconnect, 18_000);
  let sending = secure.hello().then(send).catch(disconnect);
  let reading = Promise.resolve();
  function emit(body) {
    if (disposed) return;
    sending = sending
      .then(async () => {
        for (const frame of splitFrames(body)) {
          if (disposed) return;
          send(await secure.send(frame));
        }
      })
      .catch(disconnect);
  }
  const assemble = assembleFrames(13 * 1024 * 1024);
  let chat, workspace;
  async function receive(packet) {
    if (disposed) return;
    const frame = await secure.receive(packet);
    if (disposed || !frame) return;
    const data = assemble(frame);
    if (!data) return;
    if (!active) {
      if (data.type !== "list") return disconnect();
      await onFirst();
      if (disposed) return;
      active = true;
      clearTimeout(timeout);
      workspace = data.workspace === 2 && device.controls === true;
      chat = (workspace ? phoneControls : phoneChat)({ agents, emit, seen });
      emit({ type: "connected", ...(workspace ? { workspace: 2 } : {}) });
      if (workspace) return;
    }
    if (data.type === "ping") {
      emit({ type: "pong" });
      if (!workspace) await chat.request({ type: "refresh" });
    } else await chat.request(data);
  }
  return {
    active: () => active,
    async revoke() {
      disposed = true;
      clearTimeout(timeout);
      chat?.close();
      if (active) {
        await sending;
        send(await secure.send({ type: "revoked" }));
      }
    },
    read(packet) {
      if (++waiting > (workspace ? 160 : 16)) return disconnect();
      reading = reading
        .then(() => receive(packet))
        .catch(disconnect)
        .finally(() => waiting--);
    },
    close() {
      disposed = true;
      clearTimeout(timeout);
      chat?.close();
    },
  };
}

export function createHost({
  config,
  agents,
  save,
  devices = [],
  connect = dial,
  display,
}) {
  const phones = new Map();
  const scanner =
    display &&
    listen({ config, token: display.token, connect, display: display.show });
  let pending = null,
    saving = Promise.resolve(),
    closed = false;
  function persist() {
    const entries = Array.from(phones.values(), (p) => p.device);
    saving = saving.catch(() => {}).then(() => save(entries));
    return saving;
  }
  function remove(id) {
    const phone = phones.get(id);
    phones.delete(id);
    phone?.channel.close();
    clearTimeout(phone?.expiry);
  }
  function add(device) {
    const seen = new Set();
    const record = { device };
    phones.set(device.id, record);
    record.channel = listen({
      config,
      connect,
      token: device.token,
      join: (send, disconnect) =>
        session({
          device,
          agents,
          send,
          disconnect,
          seen,
          async onFirst() {
            if (!device.confirmed) {
              if (
                device.expires <= Date.now() ||
                phones.get(device.id) !== record
              )
                throw new Error("Expired");
              device.confirmed = true;
              try {
                await persist();
              } catch (error) {
                device.confirmed = false;
                throw error;
              }
              clearTimeout(record.expiry);
            }
          },
        }),
    });
    if (!device.confirmed)
      record.expiry = setTimeout(
        () => {
          remove(device.id);
          persist().catch(() => {});
        },
        Math.max(0, device.expires - Date.now()),
      );
  }
  for (const device of devices)
    if (device.confirmed || device.expires > Date.now()) add(device);

  function cancel() {
    pending?.listener.close();
    clearTimeout(pending?.timer);
    pending = null;
  }
  return {
    status() {
      return {
        configured: true,
        scanner: scanner?.online() ?? false,
        invitation: pending && {
          id: pending.id,
          online: pending.listener.online(),
        },
        devices: Array.from(phones.values(), (p) => ({
          id: p.device.id,
          name: p.device.name,
          created: p.device.created,
          confirmed: p.device.confirmed,
          controls: !!p.device.controls,
          online: p.channel.online(),
          active: p.channel.active(),
        })),
      };
    },
    async enableControls(id) {
      const record = phones.get(id);
      if (!record?.device.confirmed) throw new Error("Unknown phone");
      record.device.controls = true;
      try {
        await persist();
      } catch (error) {
        record.device.controls = false;
        throw error;
      }
    },
    cancelInvite(id) {
      if (pending?.id === id) cancel();
    },
    async invite({ reuse = false } = {}) {
      if (reuse && pending)
        return {
          id: pending.id,
          link: pending.info.link,
          expires: pending.info.expires,
          reused: true,
        };
      if (phones.size >= 8) throw new Error("Device limit reached");
      const info = await createInvite(config);
      if (closed) throw new Error("Host closed");
      if (reuse && pending)
        return {
          id: pending.id,
          link: pending.info.link,
          expires: pending.info.expires,
          reused: true,
        };
      const id = randomUUID();
      cancel();
      const offer = {
        id,
        info,
        timer: setTimeout(cancel, Math.max(1, info.expires - Date.now())),
      };
      pending = offer;
      offer.listener = listen({
        config,
        connect,
        token: info.token,
        join: (_send, disconnect) => {
          let disposed = false;
          return {
            read(packet) {
              if (disposed) return;
              disposed = true;
              readEnrollment(info, packet)
                .then(async (credentials) => {
                  if (closed || pending !== offer || info.expires <= Date.now())
                    return;
                  cancel();
                  add({
                    ...credentials,
                    id,
                    created: Date.now(),
                    expires: info.expires,
                    confirmed: false,
                    controls: true,
                  });
                  try {
                    await persist();
                  } catch {
                    remove(id);
                  }
                })
                .catch(disconnect);
            },
            close() {
              disposed = true;
            },
          };
        },
      });
      return { id, link: info.link, expires: info.expires };
    },
    async revoke(id) {
      if (id === pending?.id) cancel();
      try {
        await phones.get(id)?.channel.revoke();
      } finally {
        remove(id);
        await persist();
      }
    },
    close() {
      closed = true;
      scanner?.close();
      cancel();
      for (const id of phones.keys()) remove(id);
    },
  };
}
