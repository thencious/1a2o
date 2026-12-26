import "server-only";
import { createScopedLogger } from "@/utils/logger";
import {
  getWorkflows,
  ownsWorkspace,
  hashId,
} from "@/utils/automation/workspace-store";
import { processObserved } from "@/utils/automation/observe";
import { taskSignals } from "./task-signals";
import { createHash } from "node:crypto";
import { safePublicFetch } from "@/utils/mcp/safe-fetch";
import { getTodoState } from "./storage";
import { updateTodoIntegration } from "./integration-store";

export async function runTodoReminders(userId: string, now = Date.now()) {
  // The phone worker can run before the desktop poll, especially at startup.
  // Reconcile the same durable timers before diffing reservations at ntfy.
  if (ownsWorkspace(userId)) {
    const config = await getWorkflows(userId, "tasks");
    if (config.enabled)
      await processObserved(
        userId,
        new Map([["tasks", config]]),
        [],
        createScopedLogger("task-timers"),
        true,
      );
  }
  return updateTodoIntegration(userId, async (state, checkpoint) => {
    const { tasks } = await getTodoState(userId);
    const signals = await taskSignals(userId, tasks, now, true);
    const jobs = new Map<
      string,
      {
        task: (typeof tasks)[number];
        time: (typeof signals)[number];
        signature: string;
      }
    >();
    for (const time of signals) {
      if (time.kind !== "remind") continue;
      const task = tasks.find((t) => t.id === time.taskId);
      if (!task) continue;
      const signature = createHash("sha256")
        .update(
          JSON.stringify([
            task.title,
            time.at,
            time.due,
            task.estimatedSeconds,
            state.ntfyTopic,
          ]),
        )
        .digest("hex");
      // Preserve an existing ntfy reservation through the upgrade. Different
      // alerts for one task need distinct delivery and cancellation keys.
      const id =
        state.reminders[task.id]?.signature === signature
          ? task.id
          : time.timerId
            ? hashId(time.alarmId ?? time.timerId, time.listener, task.id)
            : time.id;
      jobs.set(id, { task, time, signature });
    }
    let queued = 0,
      waiting = 0;
    const errors: string[] = [];
    async function send(
      topic: string,
      id: string,
      method: "POST" | "DELETE",
      at?: number,
      body?: string,
      savedToken?: string,
    ) {
      const headers: Record<string, string> = {};
      const token =
        savedToken ?? (topic === state.ntfyTopic ? state.ntfyToken : "");
      if (token) headers.Authorization = `Bearer ${token}`;
      if (method === "POST") {
        headers["Content-Type"] = "text/plain; charset=utf-8";
        headers.Title = "Time to start your task";
        headers.Priority = "4";
        headers.Click =
          state.taskUrl ||
          process.env.NEXT_PUBLIC_BASE_URL ||
          "http://localhost:3000";
        if (at! > now + 10_000) headers.Delay = String(Math.ceil(at! / 1000));
      }
      const response = await safePublicFetch(
        `${topic}/still-${encodeURIComponent(id)}`,
        { method, headers, body, signal: AbortSignal.timeout(12_000) },
      );
      if (!response.ok && !(method === "DELETE" && response.status === 404)) {
        await response.body?.cancel();
        throw new Error(
          `ntfy returned HTTP ${response.status}. Check the topic and access token.`,
        );
      }
      await response.body?.cancel();
    }
    for (const [id, job] of Object.entries(state.reminders)) {
      const signature = jobs.get(id)?.signature;
      // An elapsed reservation already notified the phone, even if the title
      // or estimate changed while the worker was asleep.
      if (job.state === "queued" && job.at <= now) job.state = "delivered";
      if (
        job.state === "queued" &&
        (job.signature !== signature || job.topic !== state.ntfyTopic)
      ) {
        try {
          if (job.at > now)
            await send(
              job.topic,
              id,
              "DELETE",
              undefined,
              undefined,
              job.token,
            );
          delete state.reminders[id];
          await checkpoint();
        } catch (error) {
          errors.push(
            error instanceof Error
              ? error.message
              : "Could not cancel a task reminder.",
          );
        }
      } else if (
        job.state === "delivered" &&
        !signature &&
        job.at < now - 86_400_000
      )
        delete state.reminders[id];
    }
    if (state.ntfyTopic)
      for (const [id, { task, time, signature }] of jobs) {
        const existing = state.reminders[id];
        if (
          existing?.signature === signature ||
          (existing?.state === "delivered" && existing.at === time.at)
        ) {
          queued++;
          continue;
        }
        if (existing?.state === "queued") {
          waiting++;
          continue;
        }
        if (time.at - now > 70 * 3_600_000) {
          waiting++;
          continue;
        }
        try {
          await send(
            state.ntfyTopic,
            id,
            "POST",
            time.at,
            [
              task.title,
              Number(task.estimatedSeconds) > 0 &&
                `Estimated work: ${Math.ceil(Number(task.estimatedSeconds) / 60)} min.`,
              time.due &&
                `Due ${new Date(time.due).toLocaleString("en-US", { timeZone: state.timezone })} (${state.timezone}).`,
            ]
              .filter(Boolean)
              .join("\n"),
          );
          state.reminders[id] = {
            topic: state.ntfyTopic,
            token: state.ntfyToken,
            at: time.at,
            signature,
            state: time.at > now ? "queued" : "delivered",
          };
          await checkpoint();
          queued++;
        } catch (error) {
          errors.push(
            error instanceof Error
              ? error.message
              : "Could not schedule a task reminder.",
          );
        }
      }
    state.ntfyStatus = { checkedAt: now, queued, waiting, errors };
    return {
      ...state.ntfyStatus,
      configured: Boolean(state.ntfyTopic),
      signals: signals.filter((s) => s.at <= now),
    };
  });
}
