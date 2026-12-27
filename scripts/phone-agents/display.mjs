import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
const require = createRequire(
  new URL("../../apps/web/package.json", import.meta.url),
);

export function showWindow(invitation, onShow) {
  return new Promise((resolveExit, reject) => {
    const child = spawn(
      process.env.LOCAL_AGENTS_PYTHON || "python",
      ["-u", resolve(import.meta.dirname, "pair-screen.py")],
      { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] },
    );
    const close = () => {
      if (!child.stdin.destroyed && !child.stdin.writableEnded)
        child.stdin.end();
    };
    const expiry = setTimeout(
      close,
      Math.max(1, invitation.expires - Date.now()),
    );
    child.on("error", (error) => {
      clearTimeout(expiry);
      reject(error);
    });
    child.on("exit", () => {
      clearTimeout(expiry);
      resolveExit();
    });
    child.stdout.once("data", () => onShow(close));
    child.stdin.on("error", () => {});
    require("qrcode")
      .toBuffer(invitation.link, { scale: 4, margin: 4 })
      .then((png) =>
        child.stdin.write(
          JSON.stringify({
            image: png.toString("base64"),
            expires: invitation.expires,
          }) + "\n",
        ),
      )
      .catch(() => {
        clearTimeout(expiry);
        close();
        reject(new Error("Code creation failed."));
      });
  });
}

// The phone can only request display. Pending manual invitations keep their
// original identity, expiry and cancellation semantics.
export function pairingDisplay(host, show = showWindow) {
  let running = false,
    visible = false,
    last = 0;
  async function open() {
    if (running || Date.now() - last < 5000) return;
    last = Date.now();
    running = true;
    let invite, watch;
    const current = () =>
      !!invite && host.status().invitation?.id === invite.id;
    try {
      invite = await host.invite({ reuse: true });
      const deadline = Date.now() + 15_000;
      while (
        current() &&
        !host.status().invitation.online &&
        Date.now() < deadline
      )
        await delay(150);
      if (!current() || !host.status().invitation.online) return;
      await show(invite, (close) => {
        visible = true;
        watch = setInterval(() => {
          if (!current()) close();
        }, 300);
      });
    } finally {
      clearInterval(watch);
      visible = false;
      if (current() && !invite.reused) host.cancelInvite(invite.id);
      running = false;
    }
  }
  return { open, visible: () => visible };
}
