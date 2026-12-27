import {
  createSession,
  enrollPhone,
  isKey,
  maxPacket,
  protocol,
  relayUrl,
} from "./protocol.mjs";
import { assembleFrames, splitFrames } from "./frames.mjs";

export function openSocket({ url, tenant, token, grant }) {
  if (!isKey(tenant) || !isKey(token) || !/^[a-f0-9]{64}$/.test(grant))
    throw new Error("Invalid device.");
  return new WebSocket(`${relayUrl(url)}/v1/${tenant}/phone`, [
    protocol,
    `access.${grant}.${token}`,
  ]);
}

// Save the new key locally before the PC can consume its one-use invitation.
// The invitation socket cannot carry prompts or retrieve conversations.
export async function pairPhone(info, name, save, connect = openSocket) {
  const { device, packet } = await enrollPhone(info, name);
  return new Promise((resolve, reject) => {
    let sent = false;
    const socket = connect(info);
    const timeout = setTimeout(() => socket.close(), 12_000);
    socket.onopen = async () => {
      try {
        await save(device);
        socket.send(packet);
        sent = true;
      } catch {
        socket.close();
      }
    };
    socket.onerror = () => socket.close();
    socket.onclose = () => {
      clearTimeout(timeout);
      if (sent) resolve(device);
      else
        reject(new Error("Open a new pairing code on the PC and try again."));
    };
  });
}

// One connection per visible screen. After a break, only a list request is
// replayed. The UI must explicitly reopen a still-matching panel.
export function connectPhone({
  device,
  notify,
  connect = openSocket,
  workspace = 1,
}) {
  let active,
    closed = false,
    attempt = 0,
    retry;
  function start() {
    if (closed) return;
    clearTimeout(retry);
    const secure = createSession("phone", device.key);
    const assemble = assembleFrames(40 * 1024 * 1024);
    const socket = connect(device);
    let opened = false,
      connected = false,
      last = Date.now(),
      sending = Promise.resolve(),
      reading = Promise.resolve();
    const pulse = setInterval(() => {
      if (Date.now() - last > 36_000) return socket.close();
      if (connected) write({ type: "ping" });
    }, 15_000);
    const handshake = setTimeout(() => socket.close(), 16_000);
    const current = {
      socket,
      send(data) {
        if (!connected || socket.readyState !== 1) return false;
        write(data);
        return true;
      },
    };
    active = current;
    function write(data) {
      sending = sending
        .then(async () => {
          for (const frame of splitFrames(data)) {
            if (active !== current || socket.readyState !== 1) return;
            socket.send(await secure.send(frame));
          }
        })
        .catch(() => socket.close());
    }
    socket.onopen = () => {
      sending = secure
        .hello()
        .then((packet) => socket.send(packet))
        .catch(() => socket.close());
    };
    socket.onmessage = (e) => {
      if (typeof e.data !== "string" || e.data.length > maxPacket)
        return socket.close();
      reading = reading
        .then(async () => {
          if (active !== current || closed) return;
          const frame = await secure.receive(e.data);
          if (active !== current || closed) return;
          last = Date.now();
          if (!frame) {
            if (opened) return socket.close();
            opened = true;
            write({ type: "list", workspace });
            return;
          }
          const data = assemble(frame);
          if (!data) return;
          if (data.type === "connected") {
            clearTimeout(handshake);
            connected = true;
            attempt = 0;
            notify(data);
          } else if (connected && data.type === "revoked") {
            closed = true;
            active = null;
            socket.close();
            notify(data);
          } else if (connected && data.type !== "pong") notify(data);
        })
        .catch(() => socket.close());
    };
    socket.onerror = () => socket.close();
    socket.onclose = async () => {
      clearInterval(pulse);
      clearTimeout(handshake);
      // An authenticated disconnect packet can still be decrypting at socket close.
      await reading;
      if (active !== current || closed) return;
      active = null;
      notify({ type: "offline" });
      retry = setTimeout(
        start,
        Math.min(20_000, 800 * 2 ** attempt++) + Math.random() * 300,
      );
    };
  }
  start();
  return {
    request(data) {
      return active?.send(data) ?? false;
    },
    retry() {
      if (closed) return;
      active?.socket.close();
      start();
    },
    close() {
      closed = true;
      clearTimeout(retry);
      active?.socket.close();
      active = null;
    },
  };
}
