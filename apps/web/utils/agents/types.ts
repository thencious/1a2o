import type { WeeklyDelay } from "@/utils/actions/agents.validation";

export type AgentPreview = {
  prompt: string;
  response: string;
  working: boolean;
  /** Last actual turn or message activity in Unix milliseconds. */
  at?: number;
};

export type AgentPanel = {
  id: string;
  chat_id: string;
  chat_title: string;
  cwd: string;
  model: string;
  effort: string;
  message: string;
  cwd_manual: boolean;
  taskId: string | null;
  taskIds?: string[];
  new_chat?: boolean;
  preview?: AgentPreview;
  savedOnly?: boolean;
};
export type AgentTask = {
  chat_id?: string;
  chat_title?: string;
  cwd?: string;
  message?: string;
  model?: string;
  effort?: string;
  inherited?: { model?: string | null; effort?: string | null };
  id: string;
  status: string;
  due: number | null;
  remaining: number;
  error: string;
  delay: string | WeeklyDelay;
  waitingFor?:
    | "invalid"
    | "limits"
    | "window"
    | "allowance"
    | "shortLimit"
    | null;
  default_timer: boolean;
  default_due: number | null;
};
export type AgentsState = {
  names?: Record<string, string>;
  panels: AgentPanel[];
  tasks: AgentTask[];
  schedulerError?: string;
};
export type AgentsMetadata = {
  chats: {
    id: string;
    title: string;
    cwd: string;
    model: string;
    effort?: string;
    lastEndedAt?: number;
    lastActivityAt?: number;
    updated_at?: number;
    preview?: AgentPreview;
  }[];
  levels: Record<string, string[]>;
  defaultEfforts?: Record<string, string>;
  reset: { resets_at: number; send_at: number; used_percent: number } | null;
  resetError: string;
  weekly?: {
    resetsAt: number;
    remainingPercent: number;
    limitedUntil: number | null;
  } | null;
};
