import { expect, it } from "vitest";
import { agentEndpoint } from "./agent-socket";

const ticket = "a".repeat(64);
const local = `ws://127.0.0.1:3011/terminal?ticket=${ticket}`;

it("keeps the desktop Chat and CLI connections independent of web restarts", () => {
  for (const origin of ["http://localhost:3000", "http://127.0.0.1:3000"]) {
    expect(agentEndpoint(local, origin).href).toBe(local);
  }
});

it("uses the app's own proxy outside the desktop loopback origin", () => {
  for (const origin of [
    "https://mail.example.com",
    "http://localhost.example.org:3000",
    "https://localhost:3000",
  ]) {
    const endpoint = agentEndpoint(local, origin);
    expect(endpoint.origin).toEqual(origin.replace(/^http/, "ws"));
    expect(endpoint.pathname).toBe("/api/local-agents-terminal");
    expect(endpoint.searchParams.get("ticket")).toBe(ticket);
  }
});

it("never follows an unexpected address or forwards a ticket to it", () => {
  for (const target of [
    local.replace("127.0.0.1", "example.org"),
    local.replace("3011", "3333"),
    local.replace("/terminal", "/other"),
  ]) {
    expect(agentEndpoint(target, "http://localhost:3000").origin).toBe(
      "ws://localhost:3000",
    );
  }
});
