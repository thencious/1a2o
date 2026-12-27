// Shared by the desktop sync service and the standalone browser/Android editor.
// The connection carries invalidation hints only. The encrypted, authenticated
// document API is always the source of truth, including after reconnecting.
export const safetyInterval = 30 * 60_000;
export const syncProtocol = "onea2o.sync.v1";
export function changesURL(origin) {
  const url = new URL(origin);
  if (url.protocol !== "https:" || origin !== url.origin)
    throw new Error("Private sync requires a secure origin");
  return `wss://${url.host}/v1/changes`;
}

export function watchRevisions({
  connect,
  ready,
  change,
  revoked,
  offline,
  clock = Date.now,
}) {
  let current,
    timer,
    attempt = 0,
    stopped = false;

  function dispose() {
    const socket = current;
    current = undefined;
    clearTimeout(timer);
    try {
      socket?.close();
    } catch {
      /* Already closed. */
    }
  }

  function lost() {
    if (stopped) return;
    dispose();
    offline?.();
    const backoff = Math.min(300_000, 1000 * 2 ** Math.min(attempt++, 9));
    timer = setTimeout(open, backoff + Math.random() * 500);
  }

  function open() {
    if (stopped) return;
    dispose();
    let socket;
    try {
      current = socket = connect();
    } catch {
      lost();
      return;
    }

    // Detect a suspended laptop or a half-open connection without polling D1.
    // Hibernating Durable Objects can answer this heartbeat automatically.
    let heard = clock();
    function pulse() {
      if (socket !== current) return;
      if (clock() - heard > 100_000 || socket.readyState !== 1) return lost();
      try {
        socket.send(":ping");
      } catch {
        lost();
        return;
      }
      timer = setTimeout(pulse, 45_000);
    }
    timer = setTimeout(lost, 20_000);
    socket.addEventListener("open", () => {
      if (socket !== current) return;
      clearTimeout(timer);
      heard = clock();
      timer = setTimeout(pulse, 45_000);
      attempt = 0;
      ready();
    });
    socket.addEventListener("message", ({ data }) => {
      if (socket !== current) return;
      heard = clock();
      if (data === ":pong") return;
      if (typeof data !== "string" || data.length > 512) return;
      let hint;
      try {
        hint = JSON.parse(data);
      } catch {
        return;
      }
      if (
        /^[a-f0-9]{64}$/.test(hint?.doc) &&
        typeof hint.rev === "string" &&
        /^[\w-]{1,128}$/.test(hint.rev)
      )
        change(hint);
    });
    socket.addEventListener("error", () => {
      if (socket === current) lost();
    });
    socket.addEventListener("close", ({ code }) => {
      if (socket !== current) return;
      if (code !== 4003) return lost();
      stopped = true;
      dispose();
      revoked?.();
    });
  }

  open();
  return {
    reconnect: open,
    close() {
      stopped = true;
      dispose();
    },
  };
}
