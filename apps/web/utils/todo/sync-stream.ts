import "server-only";
import { watch, type FSWatcher } from "node:fs";
import { resolve } from "node:path";
import { localWorkspaceRoot } from "@/utils/local-workspace";
import { getCloudSyncStatus } from "./cloud-sync";

// One PC service owns the cloud connection. The authenticated editor receives
// local revision notices only after the service reconciles them on disk.
export function streamSyncStatus(userId: string, signal: AbortSignal) {
  let dispose = () => {};
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let watcher: FSWatcher | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let last = "",
        closed = false,
        reading = false,
        dirty = false;
      const encoder = new TextEncoder();
      const heartbeat = setInterval(() => {
        if (!closed) {
          controller.enqueue(encoder.encode("event: alive\ndata: 1\n\n"));
          publish();
        }
      }, 20_000);
      // Re-authenticate regularly even when this tab remains open all day.
      const renew = setTimeout(() => dispose(), 10 * 60_000);
      dispose = () => {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        clearInterval(heartbeat);
        clearTimeout(renew);
        watcher?.close();
        signal.removeEventListener("abort", dispose);
        try {
          controller.close();
        } catch {
          /* Client cancelled the stream. */
        }
      };
      async function publish() {
        if (closed) return;
        if (reading) {
          dirty = true;
          return;
        }
        reading = true;
        try {
          do {
            dirty = false;
            const status = await getCloudSyncStatus(userId);
            if (closed) return;
            if (!status.enabled || !status.live) return dispose();
            const update = JSON.stringify({
              running: status.running,
              origin: status.origin,
              workspaces: status.workspaces,
            });
            if (update !== last) {
              last = update;
              controller.enqueue(encoder.encode(`data: ${update}\n\n`));
            }
          } while (dirty);
        } catch {
          dispose();
        } finally {
          reading = false;
        }
      }
      if (signal.aborted) return dispose();
      signal.addEventListener("abort", dispose, { once: true });
      try {
        watcher = watch(
          resolve(localWorkspaceRoot(), ".context/sync"),
          (_event, filename) => {
            if (
              filename &&
              filename !== "status.json" &&
              filename !== "config.enc"
            )
              return;
            clearTimeout(timer);
            timer = setTimeout(() => publish(), 60);
          },
        );
        watcher.on("error", dispose);
        publish();
      } catch {
        dispose();
      }
    },
    cancel() {
      dispose();
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "private, no-store, no-transform",
      "X-Accel-Buffering": "no",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
