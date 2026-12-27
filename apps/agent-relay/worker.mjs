import { DurableObject } from "cloudflare:workers";

// The operator signs a distinct installation ID for each desktop. A phone
// presents only its own random relay ticket. Neither is a decryption key.
const bytes = new TextEncoder();
const protocol = "onea2o.agents.v1";
const path = /^\/v1\/([A-Za-z0-9_-]{43})\/(pc|phone|display)$/;
const hash = /^[a-f0-9]{64}$/;
const denied = () => new Response(null, { status: 403 });
async function channelId(request, env, tenant, side) {
  const [offered, ticket] =
    request.headers.get("Sec-WebSocket-Protocol")?.split(/,\s*/) ?? [];
  const mobile =
    offered === protocol &&
    ticket?.match(/^access\.([a-f0-9]{64})\.([A-Za-z0-9_-]{43})$/);
  const signature =
    side !== "phone"
      ? request.headers
          .get("Authorization")
          ?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]
      : mobile?.[1];
  if (!signature || !env.SIGNING_SECRET) return;
  const key = await crypto.subtle.importKey(
    "raw",
    bytes.encode(env.SIGNING_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const channel = request.headers.get("X-Device");
  if (side !== "phone" && !hash.test(channel)) return;
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    Uint8Array.from(signature.match(/../g), (pair) =>
      Number.parseInt(pair, 16),
    ),
    bytes.encode(
      side === "display" ? `display:${tenant}:${channel}` : `${side}:${tenant}`,
    ),
  );
  if (!valid) return;
  if (side !== "phone") return channel;
  const digest = await crypto.subtle.digest("SHA-256", bytes.encode(mobile[2]));
  return Array.from(new Uint8Array(digest), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const match = path.exec(url.pathname);
    if (!match || url.search) return denied();
    const display = match[2] === "display";
    if (
      display
        ? request.method !== "POST" ||
          request.headers.has("Origin") ||
          request.headers.has("Upgrade")
        : request.method !== "GET" ||
          request.headers.get("Upgrade")?.toLowerCase() !== "websocket"
    )
      return denied();
    if (
      url.protocol !== "https:" &&
      !["localhost", "127.0.0.1"].includes(url.hostname)
    )
      return denied();
    const [, tenant, side] = match;
    const channel = await channelId(request, env, tenant, side);
    if (!channel) return denied();
    const id = env.CHANNEL.idFromName(`${tenant}.${channel}`);
    if (display)
      return env.CHANNEL.get(id).fetch("https://channel/display", {
        method: "POST",
      });
    // No relay tickets or operator credentials enter the Durable Object.
    return env.CHANNEL.get(id).fetch(`https://channel/${side}`, {
      headers: { Upgrade: "websocket" },
    });
  },
};

// One socket for each endpoint. The PC can wait for a phone without an
// active isolate. No transcripts, offline queue or pairing database live here.
export class Channel extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(
      new globalThis.WebSocketRequestResponsePair(":ping", ":pong"),
    );
  }
  current(side) {
    return this.ctx
      .getWebSockets(side)
      .find((socket) => socket.readyState === 1);
  }
  fetch(request) {
    const side = new URL(request.url).pathname.slice(1);
    const pc = this.current("pc");
    // A display request has no WebSocket and cannot carry a payload, observe a
    // QR code, replace a phone, or act as either paired endpoint.
    if (side === "display") {
      if (!pc) return new Response(null, { status: 503 });
      if (!this.displayed || Date.now() - this.displayed > 5000) {
        this.displayed = Date.now();
        pc.send(":display");
      }
      return new Response(null, {
        status: 204,
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (side === "phone" && !pc) return new Response(null, { status: 503 });
    const previous = this.current("phone");
    previous?.close(4001, "Replaced");
    if (side === "pc") pc?.close(4001, "Replaced");
    const [client, server] = Object.values(new globalThis.WebSocketPair());
    this.ctx.acceptWebSocket(server, [side]);
    if (side === "phone") pc.send(":joined");
    const headers =
      side === "phone" ? { "Sec-WebSocket-Protocol": protocol } : {};
    return new Response(null, { status: 101, webSocket: client, headers });
  }
  webSocketMessage(socket, packet) {
    if (
      typeof packet !== "string" ||
      packet.length > 786_432 ||
      !/^[A-Za-z0-9_.-]+$/.test(packet)
    ) {
      socket.close(1008, "Invalid packet");
      return;
    }
    const side = this.ctx.getTags(socket)[0];
    if (socket !== this.current(side)) return;
    const peer = this.current(side === "pc" ? "phone" : "pc");
    if (peer) peer.send(packet);
  }
  webSocketClose(socket) {
    const side = this.ctx.getTags(socket)[0];
    if (socket.readyState === 2) socket.close(1000);
    const next = this.current(side);
    if (next && next !== socket) return;
    if (side === "pc") this.current("phone")?.close(4002, "Desktop offline");
    else this.current("pc")?.send(":left");
  }
  webSocketError(socket) {
    this.webSocketClose(socket);
  }
}
