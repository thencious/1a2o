import "server-only";
import type { MessageInviteResult } from "@/utils/messages/invite";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { z } from "zod";
import type { RuleSettings } from "./local-rules";
import type { TaskRule } from "@/utils/todo/task-rules";
import { encryptToken, decryptToken } from "@/utils/encryption";
import { SafeError } from "@/utils/error";
import { localWorkspaceRoot } from "@/utils/local-workspace";
import { atomicWrite, withFileLock } from "@/utils/todo/cloud-sync-core.mjs";
import {
  commandDefaults,
  canonicalBinding,
  type Domain,
  type RuleAction,
  type Workflow,
  type saveWorkflows,
} from "./workspace";

export function hashId(...parts: unknown[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}
export function ownsWorkspace(userId: string) {
  return Boolean(
    userId &&
      userId ===
        (process.env.LOCAL_BEEPER_OWNER_ID ||
          process.env.LOCAL_AGENTS_OWNER_ID),
  );
}
function file(userId: string, name: string) {
  if (!ownsWorkspace(userId))
    throw new SafeError("Only the local workspace owner can use these rules.");
  return resolve(
    localWorkspaceRoot(),
    ".context/automation",
    `${hashId(userId)}-${name}.enc`,
  );
}
async function read<T>(path: string, initial: T): Promise<T> {
  try {
    const data = decryptToken(await readFile(path, "utf8"));
    if (!data) throw new Error("Rule data is unavailable.");
    return JSON.parse(data);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return initial;
    throw error;
  }
}
async function write(path: string, data: unknown) {
  const sealed = encryptToken(JSON.stringify(data));
  if (!sealed) throw new Error("Rule encryption is unavailable.");
  await atomicWrite(path, sealed);
}
export type WorkflowConfig = {
  revision: string;
  enabled: boolean;
  rules: Workflow[];
  since: Record<string, number>;
};
type Definitions = {
  classification?: Pick<
    RuleSettings,
    "revision" | "enabled" | "rules" | "activeSince"
  >;
  policies?: { rulesRevision: string; taskRules: TaskRule[] };
};
export type WorkflowUpdate = z.infer<typeof saveWorkflows>;

// Definitions share a single commit across dispatchers. History, labels and
// calendar credentials stay in their own stores and never go to the editor.
export async function getRuleBook(userId: string, domain: Domain) {
  return read<WorkflowConfig & Definitions>(file(userId, domain), {
    revision: "initial",
    enabled: true,
    rules: domain === "messages" ? commandDefaults : [],
    since: {},
  });
}
function workflowConfig({
  revision,
  enabled,
  rules,
  since,
}: WorkflowConfig): WorkflowConfig {
  return { revision, enabled, rules, since };
}
export async function getWorkflows(userId: string, domain: Domain) {
  return workflowConfig(await getRuleBook(userId, domain));
}
export function activationTimes<T extends { id: string; enabled: boolean }>(
  current: { enabled: boolean; rules: T[] },
  previous: Record<string, number> | undefined,
  rules: T[],
) {
  const now = Date.now();
  const byId = new Map(current.rules.map((rule) => [rule.id, rule]));
  return Object.fromEntries(
    rules.map((rule) => {
      const old = byId.get(rule.id);
      return [
        rule.id,
        current.enabled &&
        old?.enabled &&
        JSON.stringify(old) === JSON.stringify(rule)
          ? (previous?.[rule.id] ?? now)
          : now,
      ];
    }),
  );
}
export async function updateRuleBook(
  userId: string,
  domain: Domain,
  input?: WorkflowUpdate,
  update?: (current: Definitions) => Promise<Definitions>,
) {
  const path = file(userId, domain);
  return withFileLock(path, async () => {
    const current = await getRuleBook(userId, domain);
    if (
      input &&
      (input.domain !== domain || current.revision !== input.revision)
    )
      throw new SafeError(
        "Rules changed in another window. Reload before saving.",
      );
    const next = { ...current, ...(await update?.(current)) };
    if (input) {
      next.revision = randomUUID();
      next.enabled = input.enabled;
      next.rules = input.rules.map(canonicalBinding);
      next.since = activationTimes(current, current.since, next.rules);
    }
    const native = next.classification?.rules ?? next.policies?.taskRules ?? [];
    const ids = new Set(native.map((rule) => rule.id));
    if (next.rules.some((rule) => ids.has(rule.id)))
      throw new SafeError(
        "A rule cannot have two active triggers. Reload before saving.",
      );
    await write(path, next);
    return workflowConfig(next);
  });
}
export function saveWorkflowConfig(userId: string, input: WorkflowUpdate) {
  return updateRuleBook(userId, input.domain, input);
}

export type Run = {
  id: string;
  source: Domain;
  name: string;
  title: string;
  action: RuleAction["kind"];
  at: number;
  status: "running" | "done" | "skipped" | "failed" | "draft" | "dismissed";
  detail?: string;
  draft?: {
    target: string;
    text: string;
    title?: string;
    start?: string;
    duration?: number;
    invite?: MessageInviteResult;
    minutes?: number;
    scheduleId?: string;
  };
};
type Journal = { runs: Run[]; seen: Record<string, number> };
async function journal<T>(userId: string, fn: (data: Journal) => T) {
  const path = file(userId, "activity");
  return withFileLock(path, async () => {
    const data = await read<Journal>(path, { runs: [], seen: {} });
    const result = fn(data);
    if (result === false) return result;
    let finished = 0;
    data.runs = data.runs.filter(
      (run) =>
        run.status === "draft" || run.status === "running" || ++finished <= 400,
    );
    if (Object.keys(data.seen).length > 20_000)
      data.seen = Object.fromEntries(
        Object.entries(data.seen)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 16_000),
      );
    await write(path, data);
    return result;
  });
}
export async function readRuns(userId: string) {
  return (await read<Journal>(file(userId, "activity"), { runs: [], seen: {} }))
    .runs;
}
export async function handledRuns(userId: string) {
  const journal = await read<Journal>(file(userId, "activity"), {
    runs: [],
    seen: {},
  });
  return new Set([
    ...Object.keys(journal.seen),
    ...journal.runs.map((run) => run.id),
  ]);
}
export function reserveRun(userId: string, run: Run) {
  return journal(userId, (data) => {
    if (data.seen[run.id] || data.runs.some((row) => row.id === run.id))
      return false;
    data.seen[run.id] = run.at;
    data.runs.unshift(run);
    return true;
  });
}
export function finishRun(
  userId: string,
  id: string,
  result: Pick<Run, "status" | "detail" | "draft">,
) {
  return journal(userId, (data) => {
    const run = data.runs.find((r) => r.id === id);
    if (!run) throw new SafeError("This rule result is no longer available.");
    if (run.status !== "running")
      throw new SafeError("This result has already been handled.");
    Object.assign(run, result);
    return true;
  });
}
export function takeDraft(
  userId: string,
  id: string,
  action: Run["action"],
  dismiss: boolean,
) {
  return journal(userId, (data) => {
    const run = data.runs.find(
      (r) => r.id === id && r.action === action && r.status === "draft",
    );
    if (!run?.draft)
      throw new SafeError("This draft has already been handled.");
    run.draft = undefined;
    run.status = dismiss ? "dismissed" : "done";
    run.detail = dismiss ? "Dismissed" : "Opened in editor";
    return { saved: true };
  });
}

type Snapshot = { at: number; items: Record<string, string> };
export async function compareSnapshot(
  userId: string,
  domain: Domain,
  items: Record<string, string>,
  complete = true,
) {
  const path = file(userId, `snapshot-${domain}`);
  return withFileLock(path, async () => {
    const old = await read<Snapshot>(path, { at: 0, items: {} });
    const entries = Object.entries(items);
    // Keep older identities through partial connector outages while bounding stale records.
    const retained = Object.entries(old.items).filter(
      ([key]) => !Object.hasOwn(items, key),
    );
    const next = complete
      ? items
      : Object.fromEntries([...retained.slice(-20_000), ...entries]);
    if (
      !old.at ||
      Object.keys(next).length !== Object.keys(old.items).length ||
      Object.keys(items).some((id) => old.items[id] !== items[id])
    ) {
      await write(path, { at: Date.now(), items: next });
    }
    return old;
  });
}
