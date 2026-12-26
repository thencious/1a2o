import { chatControlShortcut } from "@/utils/chatgpt/shortcuts";
import type {
  AgentPanel,
  AgentTask,
  AgentsMetadata,
} from "@/utils/agents/types";

export type ScheduledCall = {
  task: AgentTask;
  panel?: AgentPanel;
  title: string;
  index: number;
};

export function scheduleEntries(
  panels: AgentPanel[],
  tasks: AgentTask[],
  metadata?: AgentsMetadata,
) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const titles = new Map(metadata?.chats.map((chat) => [chat.id, chat.title]));
  const calls: ScheduledCall[] = [];
  const previews: ScheduledCall[] = [];
  for (const panel of panels) {
    let index = 0;
    for (const id of panel.taskIds ?? (panel.taskId ? [panel.taskId] : [])) {
      const task = byId.get(id);
      if (!task || task.status === "cancelled" || task.status === "sent")
        continue;
      byId.delete(id);
      // A CLI /resume changes the visible conversation, not a queued call's
      // recipient. Keep the host ID for edits without inheriting the new chat.
      const target =
        task.chat_id && task.chat_id !== panel.chat_id
          ? {
              ...panel,
              chat_id: task.chat_id,
              chat_title: task.chat_title || "Scheduled conversation",
              cwd: task.cwd || "",
              model: "",
              effort: "Default",
            }
          : panel;
      const call = {
        task,
        panel: target,
        title: titles.get(target.chat_id) || target.chat_title,
        index: index + 1,
      };
      if (isSchedulePreview(task)) {
        previews.push(call);
      } else {
        calls.push(call);
        index++;
      }
    }
  }
  // Keep live queue entries visible across panel recovery. Historical failures
  // and abandoned drafts without an owner are not upcoming calls.
  for (const task of byId.values()) {
    if (
      !isSchedulePreview(task) &&
      ["scheduled", "paused", "running", "resuming"].includes(task.status)
    )
      calls.push({
        task,
        title:
          titles.get(task.chat_id ?? "") ||
          task.chat_title ||
          "Unavailable agent",
        index: 1,
      });
  }
  return { calls, previews };
}

export function isSchedulePreview(task: AgentTask) {
  return !isDelivering(task) && !task.message?.trim();
}

export type ModelChoice = Pick<AgentPanel, "model" | "effort">;
type CallChoice = Pick<AgentTask, "model" | "effort" | "inherited">;

export function panelChoice(task: CallChoice, panel?: AgentPanel) {
  // Old panel records contain a historical model and "Default". A live
  // editor reports a complete pair. Fall back to the daemon as a pair too.
  if (panel?.model && panel.effort && panel.effort !== "Default")
    return { model: panel.model, effort: panel.effort };
  return task.inherited;
}

export function scheduleModel(
  task: CallChoice,
  panel?: AgentPanel,
  metadata?: AgentsMetadata,
) {
  const source = panelChoice(task, panel);
  const model = task.model || source?.model || "Panel model";
  const inherited = source?.effort;
  const supported = metadata?.levels[model];
  const compatible =
    inherited && (supported?.includes(inherited) ?? model === source?.model);
  const level = task.effort || "Default";
  const automatic = level === "Default";
  const fallback = metadata?.defaultEfforts?.[model];
  const effort = automatic
    ? compatible
      ? inherited
      : fallback || "Default"
    : level;
  const modelHint = !task.model && source?.model ? " (panel)" : "";
  const levelHint = !automatic
    ? ""
    : compatible
      ? " (panel)"
      : fallback
        ? " (model default)"
        : "";
  return {
    model,
    effort,
    title: `${model}${modelHint} · ${effort} thinking${levelHint}`,
  };
}

export type ScheduleStep = Parameters<typeof chatControlShortcut>[0];

export function stepScheduleChoice(
  event: ScheduleStep,
  task: CallChoice,
  panel?: AgentPanel,
  metadata?: AgentsMetadata,
): ModelChoice | undefined {
  const display = scheduleModel(task, panel, metadata);
  const shortcut = chatControlShortcut(event, {
    model: display.model,
    reasoningEffort: display.effort,
    models: Object.entries(metadata?.levels ?? {}).map(([id, levels]) => ({
      id,
      reasoningLevels: levels.map((effort) => ({ effort })),
    })),
  });
  if (!shortcut?.value) return;
  if (shortcut.mode === "reasoning")
    return { model: task.model ?? "", effort: shortcut.value };
  const supported = metadata?.levels[shortcut.value];
  return {
    model: shortcut.value,
    effort:
      task.effort && supported?.includes(task.effort) ? task.effort : "Default",
  };
}

export function isDelivering(task: AgentTask) {
  return task.status === "running" || task.status === "resuming";
}

export function byScheduleTime(task: AgentTask, metadata?: AgentsMetadata) {
  if (isDelivering(task)) return 0;
  if (task.status !== "scheduled") return Number.POSITIVE_INFINITY;
  if (typeof task.delay !== "string" && metadata?.weekly)
    return metadata.weekly.resetsAt - task.delay.windowHours * 3600;
  return task.due ?? Number.POSITIVE_INFINITY;
}

export function scheduleDate(seconds: number) {
  return new Date(seconds * 1000).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function remainingTime(task: AgentTask, now: number) {
  const seconds =
    task.status === "paused" ? task.remaining : (task.due ?? now) - now;
  const value = Math.max(0, Math.ceil(seconds));
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor(value / 60) % 60;
  // Above an hour the pair is hours:minutes, otherwise minutes:seconds.
  return (hours ? [hours, minutes] : [minutes, value % 60])
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

export function timingLabel(task: AgentTask) {
  if (typeof task.delay !== "string") return "Non-urgent";
  if (task.status === "paused") return `${remainingTime(task, 0)} left`;
  if (task.due) return scheduleDate(task.due);
  return "Set time";
}

export function scheduleStatus(task: AgentTask, metadata?: AgentsMetadata) {
  if (isDelivering(task)) return "Running";
  if (isSchedulePreview(task)) return "New task";
  if (task.status === "paused") return "Paused";
  if (task.status === "interrupted") return "Interrupted";
  if (task.status === "failed") return "Failed";
  if (task.status === "draft") return "Choose a time";
  if (typeof task.delay === "string") return "Scheduled";
  if (task.waitingFor === "invalid") return "Check timing";
  if (!metadata?.weekly || task.waitingFor === "limits")
    return "Waiting for usage";
  if (task.waitingFor === "window")
    return `Window opens ${scheduleDate(byScheduleTime(task, metadata))}`;
  if (task.waitingFor === "shortLimit") return "Waiting for five-hour reset";
  if (task.waitingFor === "allowance") return "Waiting for more allowance";
  return "Queued";
}

export function weeklySummary(metadata?: AgentsMetadata) {
  const weekly = metadata?.weekly;
  return weekly
    ? `${weekly.remainingPercent}% left · Resets ${scheduleDate(weekly.resetsAt)}`
    : "Waiting for weekly usage from Codex";
}
