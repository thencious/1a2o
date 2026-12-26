export const localAgentSocket = "ws://127.0.0.1:3011/terminal";

// The local agent host outlives each web build. Keep its single-use ticket
// on loopback only when the page itself runs on the same computer.
export function agentEndpoint(url: string, origin: string) {
  const issued = new URL(url);
  const desktop =
    origin === "http://localhost:3000" || origin === "http://127.0.0.1:3000";
  if (desktop && url.startsWith(`${localAgentSocket}?`)) return issued;

  const proxy = new URL("/api/local-agents-terminal", origin);
  proxy.protocol = proxy.protocol === "https:" ? "wss:" : "ws:";
  proxy.search = issued.search;
  return proxy;
}
