import { DurableObject } from "cloudflare:workers";

export { default } from "./index.mjs";

// One private deployment owns its documents. Subscribers are tagged only
// after the stateless Worker has checked the master or scoped device grant.
export class WorkspaceChanges extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(
      new globalThis.WebSocketRequestResponsePair(":ping", ":pong"),
    );
  }
  async fetch(request) {
    if (request.headers.get("Upgrade") === "websocket") {
      const grant = JSON.parse(request.headers.get("X-Access"));
      const tags = grant
        ? [`device:${grant.id}`, ...grant.docs.map((id) => `doc:${id}`)]
        : ["owner"];
      const [client, server] = Object.values(new globalThis.WebSocketPair());
      this.ctx.acceptWebSocket(server, tags);
      return new Response(null, {
        status: 101,
        webSocket: client,
        headers: { "Sec-WebSocket-Protocol": "onea2o.sync.v1" },
      });
    }
    const event = await request.json();
    if (event.revoke) {
      for (const socket of this.ctx.getWebSockets(`device:${event.revoke}`))
        socket.close(4003, "Access revoked");
    } else {
      const text = JSON.stringify({ doc: event.doc, rev: event.rev });
      for (const tag of ["owner", `doc:${event.doc}`]) {
        for (const socket of this.ctx.getWebSockets(tag)) {
          try {
            socket.send(text);
          } catch {
            /* A reconnect rechecks both heads. */
          }
        }
      }
    }
    return new Response(null, { status: 204 });
  }
  webSocketMessage(socket) {
    // Pings are answered by the runtime. Clients never publish updates here.
    socket.close(1008, "Read-only");
  }
  webSocketClose(socket, code) {
    // A received close frame already puts a hibernating socket in CLOSING.
    // Acknowledge it so a clean disconnect doesn't linger until TCP timeout.
    if (code !== 1006 && socket.readyState !== 3)
      socket.close(code === 1001 ? 1001 : 1000);
  }
  webSocketError(socket) {
    socket.close(1011, "Connection closed");
  }
}
