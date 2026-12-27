import { consolidateTaskDefaults } from "./upgrade-task-defaults";
import { upgradeMailLabels } from "./upgrade-mail-labels";
import {
  conflictingLabelGroup,
  isLabelAction,
  withLabelChoices,
  labelGroupNames,
  type LabelDomain,
} from "./rule-labels";
import { scopeKey, stepConversation } from "./prompt-scope";
import { seedMessageCooldowns } from "./cooldown-store";
import { listensForSync } from "./trigger-logic";
import "server-only";
import { isDeepStrictEqual } from "node:util";
import prisma from "@/utils/prisma";
import type { RuleWithActions } from "@/utils/types";
import {
  groupImportedRules,
  importMailboxRules,
  mailboxCandidates,
  mailboxWorkflow,
  type MailOrigins,
} from "./mail-workflows";
import { automationRuleScope } from "@/utils/rule/scope";
import { decodeWorkspaceAction, workspaceIntegration } from "./mail-action";
import {
  baseTaskWorkflows,
  completeTaskWorkflows,
  orderInitialTaskWorkflows,
} from "./task-workflows";
import { readFile } from "node:fs/promises";
import { timerGraphProblem, type TimerSpec } from "./timers";
import {
  synchronizedRule,
  upgradePrompt,
  upgradeMatchingPrompt,
  upgradeLateDelivery,
  upgradeMessageTrigger,
  upgradeRule,
  upgradeTiming,
  taskWorkflows,
} from "./upgrade";
import type { MessageInviteResult } from "@/utils/messages/invite";
import { createHash, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import type { z } from "zod";
import { defaultRules, type RuleSettings } from "./local-rules";
import { recoveryWindow } from "./delivery-window";
import { defaultTaskPreferences, type TaskRule } from "@/utils/todo/task-rules";
import {
  readEncryptedJson,
  writeEncryptedJson,
  userDataFile,
} from "@/utils/storage/encrypted-json";
import { SafeError } from "@/utils/error";
import { localWorkspaceRoot } from "@/utils/local-workspace";
import { withFileLock } from "@/utils/storage/files.mjs";
import {
  allDefaults,
  commandDefaults,
  automationDomains,
  canonicalBinding,
  triggerDomain,
  type Domain,
  type RuleAction,
  type Workflow,
  type RuleEvent,
  type saveWorkflows,
} from "./workspace";

const workflowVersion = 10;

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
export function workspaceFile(userId: string, name: string) {
  if (!ownsWorkspace(userId))
    throw new SafeError(
      "Only the local workspace owner can use these automations.",
    );
  return resolve(
    localWorkspaceRoot(),
    ".context/automation",
    `${hashId(userId)}-${name}.enc`,
  );
}
async function read<T>(path: string, initial: T): Promise<T> {
  return (await readEncryptedJson<T>(path, { allowLegacy: true })) ?? initial;
}
export type WorkflowConfig = {
  revision: string;
  enabled: boolean;
  rules: Workflow[];
  since: Record<string, number>;
  syncRevision?: string;
  syncPaused?: boolean;
  mailboxTimers?: TimerSpec[];
  mailOrigins?: MailOrigins;
  sentFrom?: number;
};
type Definitions = {
  timerVersion?: number;
  workflowVersion?: number;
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
  const loaded = await loadRuleBook(userId, domain);
  if (!loaded.upgraded) return loaded.book;
  // The legacy preferences file is also updated by reminder delivery. Commit
  // the split before that writer can replace it with the reduced preferences.
  const path = workspaceFile(userId, domain);
  return withFileLock(path, () => readLockedBook(userId, domain, path));
}

async function readLockedBook(userId: string, domain: Domain, path: string) {
  const { book, upgraded, replacements, migrateCooldowns } = await loadRuleBook(
    userId,
    domain,
  );
  if (replacements) {
    // Make the journal safe for the new IDs before exposing them. Replaying
    // this step after an interrupted book write must have no further effect.
    await journal(userId, (data, readOnly) => {
      if (!upgradeTaskRuns(data, replacements)) readOnly();
    });
  }
  if (migrateCooldowns?.length) {
    const old = await read<Partial<RuleSettings>>(
      userDataFile("automation", userId, "-messages"),
      {},
    );
    if (old.results)
      await seedMessageCooldowns(userId, migrateCooldowns, old.results);
  }
  if (upgraded) await writeEncryptedJson(path, book);
  return book;
}
async function loadRuleBook(userId: string, domain: Domain) {
  const book = await read<WorkflowConfig & Definitions>(
    workspaceFile(userId, domain),
    {
      revision: "initial",
      enabled: true,
      rules:
        domain === "all"
          ? allDefaults
          : domain === "messages"
            ? commandDefaults
            : [],
      since: {},
    },
  );
  const upgradeSavedPrompts =
    !!book.workflowVersion && book.workflowVersion < 3;
  const rules = !book.workflowVersion
    ? book.rules.map(upgradeRule).flatMap(upgradeTiming)
    : upgradeSavedPrompts
      ? book.rules.map((rule) => upgradePrompt(domain, rule))
      : book.rules;
  const upgradeTaskOrder =
    domain === "tasks" && !!book.workflowVersion && book.workflowVersion < 4;
  let upgraded =
    upgradeTaskOrder ||
    upgradeSavedPrompts ||
    (!book.workflowVersion && book.rules.length > 0) ||
    (!book.timerVersion &&
      (domain === "tasks" || rules.length !== book.rules.length)) ||
    (!book.workflowVersion &&
      (domain === "messages" || domain === "calendars" || domain === "tasks"));
  if (
    !book.workflowVersion &&
    (domain === "messages" || domain === "calendars")
  ) {
    const old =
      book.classification ??
      (await read<Partial<RuleSettings>>(
        userDataFile("automation", userId, `-${domain}`),
        {},
      ));
    const previous = old.rules ?? defaultRules(domain);
    const ids = new Set(rules.map((rule) => rule.id));
    const migrated = previous
      .filter((rule) => !ids.has(rule.id))
      .map((rule) => synchronizedRule(domain, rule, true));
    rules.unshift(...migrated);
    for (const rule of migrated)
      book.since[rule.id] = old.activeSince?.[rule.id] ?? 0;
    book.syncRevision = old.revision ?? "initial";
    book.syncPaused = old.enabled === false;
    book.classification = undefined;
    book.workflowVersion = 1;
  }
  if (domain === "tasks" && !book.workflowVersion) {
    const legacy =
      book.policies ??
      (await read<Partial<NonNullable<Definitions["policies"]>>>(
        userDataFile("todo", userId, "-integration"),
        {},
      ));
    const prior = legacy.taskRules;
    if (!book.timerVersion)
      rules.unshift(...(prior ? taskWorkflows(prior) : baseTaskWorkflows()));
    const guide = await readFile(
      resolve(process.cwd(), "public/open-todo-zero/TIME-PICKING.md"),
      "utf8",
    ).catch(() => "");
    const workflows = completeTaskWorkflows(
      rules,
      prior ?? defaultTaskPreferences(),
      guide,
    );
    rules.splice(0, rules.length, ...workflows);
    book.policies = undefined;
    book.workflowVersion = 1;
  }
  if (upgradeTaskOrder) {
    const ordered = orderInitialTaskWorkflows(rules);
    if (ordered !== rules) {
      rules.splice(0, rules.length, ...ordered);
      book.revision = randomUUID();
    }
  }
  const version = book.workflowVersion ?? 0;
  if (version < 6 && rules.length) {
    const migrated = rules.map((rule) => {
      const prompts = version < 5 ? upgradeMatchingPrompt(rule) : rule;
      return upgradeMailLabels(prompts, rules);
    });
    if (migrated.some((rule, i) => rule !== rules[i])) {
      rules.splice(0, rules.length, ...migrated);
      book.revision = randomUUID();
      upgraded = true;
    }
    if (domain === "mail") upgraded = true;
  }
  const upgradeTasks = domain === "tasks" && version < 7;
  const merged = upgradeTasks
    ? consolidateTaskDefaults(rules, book.since)
    : undefined;
  if (upgradeTasks) {
    if (merged) {
      rules.splice(0, rules.length, ...merged.rules);
      book.since = merged.since;
      book.revision = randomUUID();
    }
    upgraded = true;
  }
  if (domain === "mail" && version < 8 && book.mailOrigins) {
    const grouped = groupImportedRules(rules, book.mailOrigins);
    if (grouped.some((r, i) => r !== rules[i])) {
      rules.splice(0, rules.length, ...grouped);
      book.revision = randomUUID();
    }
    upgraded = true;
  }
  if (domain === "tasks" && version < 9) {
    const migrated = rules.map(upgradeLateDelivery);
    if (migrated.some((rule, i) => rule !== rules[i])) {
      rules.splice(0, rules.length, ...migrated);
      book.revision = randomUUID();
    }
    upgraded = true;
  }
  let migrateCooldowns: Workflow[] | undefined;
  if (domain === "messages" && version < 10) {
    const migrated = rules.map(upgradeMessageTrigger);
    migrateCooldowns = migrated.filter(
      (rule, i) => rule.cooldownMs && (version < 2 || rule !== rules[i]),
    );
    if (migrated.some((rule, index) => rule !== rules[index])) {
      rules.splice(0, rules.length, ...migrated);
      book.revision = randomUUID();
    }
    upgraded = true;
  }
  if (upgraded) book.workflowVersion = workflowVersion;
  const since = { ...book.since };
  for (const r of rules) since[r.id] ??= 0;
  return {
    book: { ...book, rules, since, timerVersion: 1 },
    upgraded,
    migrateCooldowns,
    replacements: merged?.replacements,
  };
}
function workflowConfig({
  mailOrigins,
  sentFrom,
  revision,
  enabled,
  rules,
  since,
  syncRevision,
  syncPaused,
}: WorkflowConfig & Definitions): WorkflowConfig {
  return {
    revision,
    enabled,
    rules,
    since,
    ...(mailOrigins && { mailOrigins, sentFrom }),
    ...(syncRevision && { syncRevision, syncPaused }),
  };
}
async function mailboxTimers(userId: string, origins?: MailOrigins) {
  const rows = await prisma.action.findMany({
    where: {
      emailAccount: { userId },
      rule: {
        enabled: true,
        ...(origins && { id: { notIn: Object.keys(origins) } }),
      },
      integrationName: workspaceIntegration,
      integrationToolName: "general.timer",
    },
    select: {
      integrationName: true,
      integrationToolName: true,
      integrationArgs: true,
    },
  });
  return rows.flatMap((row) => {
    const timer = decodeWorkspaceAction(row)?.timer;
    return timer ? [timer] : [];
  });
}

// Explicit targets let any tab label another tab's items. Read the saved
// definitions once per write batch, without initializing the other tabs or
// running their importers. A label's group travels with the destination.
async function groupedRules(
  userId: string,
  replacement?: { domain: Domain; rules: Workflow[] },
) {
  const books = await Promise.all(
    automationDomains.map(async (source) => {
      if (source === replacement?.domain) return replacement.rules;
      const book = await read<Partial<WorkflowConfig & Definitions>>(
        workspaceFile(userId, source),
        {},
      );
      if (!book.rules?.length) return [];
      return source === "mail" &&
        (book.workflowVersion ?? 0) < 8 &&
        book.mailOrigins
        ? groupImportedRules(book.rules, book.mailOrigins)
        : book.rules;
    }),
  );
  return books
    .flat()
    .filter((r) => r.actions?.some((a) => a.timer || isLabelAction(a)));
}

export async function savedGroupNames(userId: string) {
  return [...new Set((await groupedRules(userId)).flatMap(labelGroupNames))];
}

export async function labelRulesFor(
  userId: string,
  domain: LabelDomain,
  current?: WorkflowConfig,
) {
  const rules = await groupedRules(
    userId,
    current && { domain, rules: current.rules },
  );
  return rules.filter((r) =>
    r.actions?.some((a) => a.kind === `${domain}.label` || a.timer),
  );
}

export async function groupConflict(
  userId: string,
  domain: Domain,
  rules: Workflow[],
) {
  if (!rules.some((r) => r.actions.some(isLabelAction))) return;
  return conflictingLabelGroup(await groupedRules(userId, { domain, rules }));
}

export async function getWorkflows(
  userId: string,
  domain: Domain,
  includeChoices = false,
) {
  const config = workflowConfig(
    domain === "mail" && includeChoices
      ? await discoverMailboxRules(userId)
      : await getRuleBook(userId, domain),
  );
  if (
    domain === "mail" &&
    (includeChoices || config.rules.some((r) => r.timerId))
  )
    config.mailboxTimers = await mailboxTimers(userId, config.mailOrigins);
  return config;
}

// Called on opening the editor and when a delivery sees a new provider rule.
export async function hasIncomingWorkflows(userId: string, mailboxId: string) {
  if (!ownsWorkspace(userId)) return false;
  const book = await getRuleBook(userId, "mail");
  return mailboxCandidates(book, mailboxId, "Incoming").length > 0;
}

export async function mailboxBook(userId: string, rows: RuleWithActions[]) {
  if (!ownsWorkspace(userId)) return;
  const book = await getRuleBook(userId, "mail");
  if (
    !book.mailOrigins ||
    rows.some(
      (row) =>
        !Object.hasOwn(book.mailOrigins!, row.id) && mailboxWorkflow(row),
    )
  )
    return discoverMailboxRules(userId);
  return book;
}

// A locked reread makes simultaneous deliveries share one import.
export async function discoverMailboxRules(userId: string) {
  const path = workspaceFile(userId, "mail");
  const rows = await prisma.rule.findMany({
    where: {
      emailAccount: { userId },
      organizationRuleId: null,
      ...automationRuleScope,
    },
    include: { actions: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
  });
  const book = await getRuleBook(userId, "mail");
  if (!importMailboxRules(book, rows)) return book;
  return withFileLock(path, async () => {
    const { book: current } = await loadRuleBook(userId, "mail");
    const changes = importMailboxRules(current, rows);
    if (!changes) return current;
    const updated = {
      ...current,
      ...changes,
      sentFrom: current.sentFrom ?? Date.now(),
      workflowVersion,
      revision: randomUUID(),
    };
    await writeEncryptedJson(path, updated);
    return updated;
  });
}

// Renaming a rule or its timer leaves pending invocations valid. Form field
// order and omitted optional keys can change during a JSON round trip.
function executionSettings(rule: unknown) {
  const value = JSON.parse(JSON.stringify(rule));
  value.name = undefined;
  // A new interval governs the next check. It does not change the answer
  // for an already classified snapshot or invalidate a running delivery.
  value.cooldownMs = undefined;
  for (const action of value.actions ?? value.steps ?? [])
    if (action.timer) action.timer.name = undefined;
  if (!Array.isArray(value.actions)) return value;
  const normalized: Workflow = withLabelChoices(value);
  if (!normalized.trigger) return normalized;
  const source = triggerDomain(normalized.trigger);
  return {
    ...normalized,
    scope: scopeKey(source, normalized),
    historyLimit: undefined,
    actions: normalized.actions.map((action) =>
      action.transform
        ? {
            ...action,
            transform: {
              ...action.transform,
              scope: scopeKey(
                source,
                action.transform,
                stepConversation(action),
              ),
              historyLimit: undefined,
            },
          }
        : action,
    ),
  };
}
export function sameExecution(left: unknown, right: unknown) {
  return isDeepStrictEqual(executionSettings(left), executionSettings(right));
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
        current.enabled && old?.enabled && sameExecution(old, rule)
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
  update?: (
    current: Definitions & WorkflowConfig,
  ) => Promise<Partial<Definitions & WorkflowConfig>>,
) {
  const path = workspaceFile(userId, domain);
  return withFileLock(path, async () => {
    const current = await readLockedBook(userId, domain, path);
    if (
      input &&
      (input.domain !== domain || current.revision !== input.revision)
    )
      throw new SafeError(
        "Automations changed in another window. Reload before saving.",
      );
    const next = {
      ...current,
      ...(await update?.(current)),
      workflowVersion,
    };
    if (input) {
      next.revision = randomUUID();
      next.enabled = input.enabled;
      if (current.syncRevision !== undefined && input.syncPaused !== undefined)
        next.syncPaused = input.syncPaused;
      next.rules = input.rules.map(canonicalBinding);
      const conflict = await groupConflict(userId, domain, next.rules);
      if (conflict) throw new SafeError(conflict);
      next.since = activationTimes(current, current.since, next.rules);
    }
    if (current.syncRevision !== undefined) {
      const synced = (config: WorkflowConfig) =>
        config.rules.filter(listensForSync);
      if (
        current.enabled !== next.enabled ||
        current.syncPaused !== next.syncPaused ||
        !isDeepStrictEqual(
          synced(current).map(executionSettings),
          synced(next).map(executionSettings),
        )
      ) {
        next.syncRevision = randomUUID();
        if (!next.syncPaused && current.syncPaused)
          for (const rule of synced(next)) next.since[rule.id] = Date.now();
      }
    }
    const mail =
      domain === "mail" && next.rules.some((r) => r.timerId)
        ? await mailboxTimers(userId, next.mailOrigins)
        : [];
    const problem = timerGraphProblem(next.rules, [
      ...mail.map((timer) => ({ kind: "general.timer" as const, timer })),
    ]);
    if (problem) throw new SafeError(problem);
    if (new Set(next.rules.map((r) => r.id)).size !== next.rules.length)
      throw new SafeError(
        "An automation cannot have two active triggers. Reload before saving.",
      );
    await writeEncryptedJson(path, next);
    return {
      ...workflowConfig(next),
      ...(mail.length && { mailboxTimers: mail }),
    };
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
  status:
    | "retrying"
    | "running"
    | "done"
    | "skipped"
    | "failed"
    | "draft"
    | "dismissed";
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
type Decisions = Record<string, string[] | string | null>;
type Continuation = {
  group: string;
  value: unknown;
  prepared?: RuleEvent | null;
  option?: TaskRule;
  at: number;
};
type Journal = {
  // Private checkpoints are never included in the user-visible history.
  progress?: Record<
    string,
    "preparing" | "dispatching" | "ready" | Continuation
  >;
  runs: Run[];
  seen: Record<string, number>;
  decisions?: Decisions;
  versions?: Record<string, { version: string; id: string }>;
};

// Version 6 keyed independent one-step actions by rule, trigger and occurrence.
// Only the latest observed calendar occurrence can be redelivered. Earlier
// history keeps its original identifiers and human-readable names.
function upgradeTaskRuns(
  data: Journal,
  replacements: { removed: Workflow; retained: Workflow }[],
) {
  let changed = false;
  for (const { removed, retained } of replacements) {
    const key = hashId(retained.id, retained.trigger, 0);
    if (retained.trigger === "tasks.analysis") {
      // A parent analysis that failed after collecting the first instruction
      // resumes from that checkpoint. Give it the complete combined text.
      for (const [id, step] of Object.entries(data.progress ?? {})) {
        if (
          typeof step !== "object" ||
          !step.option ||
          id !== hashId("tasks", key, step.group) ||
          step.option.condition === retained.actions[0].text
        )
          continue;
        step.option.name = retained.name;
        step.option.condition = retained.actions[0].text!;
        changed = true;
      }
      continue;
    }
    const oldKey = hashId(removed.id, removed.trigger, 0);
    const runs = new Map(data.runs.map((run) => [run.id, run]));
    for (const { id } of Object.values(data.versions ?? {})) {
      const from = hashId("tasks", oldKey, id);
      const run = runs.get(from);
      if (!run && !Object.hasOwn(data.seen, from) && !data.progress?.[from])
        continue;
      const to = hashId("tasks", key, id);
      if (runs.has(to) || Object.hasOwn(data.seen, to) || data.progress?.[to])
        continue;
      if (run) run.id = to;
      if (Object.hasOwn(data.seen, from)) {
        data.seen[to] = data.seen[from];
        delete data.seen[from];
      }
      if (data.progress?.[from]) {
        data.progress[to] = data.progress[from];
        delete data.progress[from];
      }
      changed = true;
    }
  }
  return changed;
}

// A version identifies a value. An occurrence identifies the transition to
// that value. Re-observing A is a duplicate, but returning to A after B is not.
export function observeVersion(
  userId: string,
  stream: string,
  version: string,
) {
  return journal(userId, (data, readOnly) => {
    data.versions ??= {};
    const prior = data.versions[stream];
    if (prior?.version === version) {
      readOnly();
      return prior.id;
    }
    const id = prior ? hashId(prior.id, version) : version;
    delete data.versions[stream];
    data.versions[stream] = { version, id };
    if (Object.keys(data.versions).length > 20_000)
      data.versions = Object.fromEntries(
        Object.entries(data.versions).slice(-16_000),
      );
    return id;
  });
}

// An observer can see the same scheduled event on every pass. Remember
// negative decisions too, before any billable work on the next pass.
export async function previousDecisions(userId: string) {
  const data = await read<Journal>(workspaceFile(userId, "activity"), {
    runs: [],
    seen: {},
  });
  return data.decisions ?? {};
}
export function rememberDecisions(userId: string, additions: Decisions) {
  return journal(userId, (data) => {
    storeDecisions(data, additions);
    return true;
  });
}

function storeDecisions(data: Journal, additions: Decisions) {
  data.decisions ??= {};
  for (const [key, value] of Object.entries(additions)) {
    delete data.decisions[key];
    data.decisions[key] = value;
  }
  if (Object.keys(data.decisions).length > 10_000)
    data.decisions = Object.fromEntries(
      Object.entries(data.decisions).slice(-10_000),
    );
}
function upgradeRuns(data: Journal) {
  for (const run of data.runs) {
    const kind: string = run.action;
    if (kind === "messages.reply") run.action = "messages.text";
    if (kind === "contacts.extract") run.action = "contacts.save";
    if (kind === "tasks.followup") run.action = "tasks.create";
  }
  return data;
}
async function journal<T>(
  userId: string,
  fn: (data: Journal, readOnly: () => void) => T,
) {
  const path = workspaceFile(userId, "activity");
  return withFileLock(path, async () => {
    const data = await read<Journal>(path, { runs: [], seen: {} });
    let noWrite = false;
    const result = fn(upgradeRuns(data), () => {
      noWrite = true;
    });
    if (noWrite || result === false) return result;
    // Finished chains discard their private data immediately. An open chain
    // must survive the next retry even if other runs fill up visible history.
    if (data.progress) {
      const cutoff = Date.now() - recoveryWindow;
      for (const [id, step] of Object.entries(data.progress)) {
        if (
          typeof step === "object"
            ? step.at < cutoff
            : step === "ready" && data.seen[id] < cutoff
        )
          delete data.progress[id];
      }
    }
    let finished = 0;
    data.runs = data.runs.filter(
      (run) =>
        run.status === "draft" ||
        run.status === "running" ||
        run.status === "retrying" ||
        ++finished <= 400,
    );
    if (data.progress) {
      const retained = new Set(data.runs.map((run) => run.id));
      for (const [id, phase] of Object.entries(data.progress)) {
        if (typeof phase !== "string" || phase === "ready" || retained.has(id))
          continue;
        delete data.progress[id];
      }
    }
    if (Object.keys(data.seen).length > 20_000)
      data.seen = Object.fromEntries(
        Object.entries(data.seen)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 16_000),
      );
    await writeEncryptedJson(path, data);
    return result;
  });
}
export async function unfinishedRunIds(userId: string) {
  const journal = await read<Journal>(workspaceFile(userId, "activity"), {
    runs: [],
    seen: {},
  });
  const cutoff = Date.now() - recoveryWindow;
  return new Set(
    Object.entries(journal.progress ?? {}).flatMap(([id, progress]) =>
      (typeof progress === "object" ? progress.at : journal.seen[id]) >= cutoff
        ? [id]
        : [],
    ),
  );
}
// Matching can fail before an action is reserved. Keep the failed attempt
// visible without consuming the action key that a later retry will need.
export function recordMatchFailures(
  userId: string,
  item: RuleEvent,
  rules: Workflow[],
) {
  return journal(userId, (data) => {
    const failures = rules.map(
      (rule): Run => ({
        id: hashId("unresolved", rule.id, item.id),
        source: triggerDomain(rule.trigger),
        name: rule.name,
        title: item.title.slice(0, 250),
        action: rule.actions[0].kind,
        at: Date.now(),
        status: "failed",
        detail:
          "Could not check this automation’s conditions. No action ran on this attempt.",
      }),
    );
    const ids = new Set(failures.map((run) => run.id));
    data.runs = [...failures, ...data.runs.filter((run) => !ids.has(run.id))];
  });
}

export async function readRuns(userId: string) {
  return upgradeRuns(
    await read<Journal>(workspaceFile(userId, "activity"), {
      runs: [],
      seen: {},
    }),
  ).runs;
}
// A reservation protects an in-flight operation. A replay must receive the
// actual prior outcome, even when no earlier step has a value to restore.
type PriorRun = {
  unchanged?: boolean;
  status: Run["status"] | "unknown";
  detail?: string;
  checkpoint?: Continuation;
};
// Keep only a digest of the last successful source for an item. New
// activations have a fresh namespace even if their titles are unchanged.
type SourceStamp = { key: string; version: string };
export function sourceStamp(
  rule: Workflow,
  item: RuleEvent,
  since: number | undefined,
  index?: number,
): SourceStamp | undefined {
  if (item.argument?.trim()) return;
  const identity =
    item.conversationId ||
    item.chatId ||
    item.itemId ||
    item.eventId ||
    item.messageId ||
    item.id;
  return {
    key: hashId(
      "prompt-source",
      rule.id,
      rule.trigger,
      since,
      index,
      identity,
      item.mailboxId,
      item.calendarId,
    ),
    version: hashId(
      item.sourceTitle ?? item.title,
      item.sourceText ?? item.text,
      item.selection,
      item.input,
    ),
  };
}

export function reserveRun(
  userId: string,
  run: Run,
  serialized = false,
  sources: SourceStamp[] = [],
) {
  return journal<true | PriorRun>(userId, (data, readOnly) => {
    const existing = data.runs.find((row) => row.id === run.id);
    const phase = data.progress?.[run.id];
    if (phase && typeof phase === "object") {
      readOnly();
      return { status: existing?.status ?? "done", checkpoint: phase };
    }
    // Only an exclusive delivery owner can know an in-flight attempt
    // was interrupted. An unconfirmed external write is never repeated.
    const interrupted = serialized && existing && phase === "dispatching";
    if (interrupted) {
      existing.status = "failed";
      existing.detail =
        "Interrupted during an action. Check the destination before retrying.";
      delete data.progress?.[run.id];
    }
    const resume = phase === "ready" || (serialized && phase === "preparing");
    if (!resume && (data.seen[run.id] || existing)) {
      if (!interrupted) readOnly();
      return {
        status: existing?.status ?? "unknown",
        detail: existing?.detail,
      };
    }
    if (!resume && sources.some((s) => data.decisions?.[s.key] === s.version)) {
      const detail = "The source title and text are unchanged.";
      data.seen[run.id] = run.at;
      data.runs.unshift({ ...run, status: "skipped", detail });
      return { status: "skipped", unchanged: true, detail };
    }
    if (serialized) {
      data.progress ??= {};
      data.progress[run.id] = "preparing";
    } else delete data.progress?.[run.id];
    data.seen[run.id] = run.at;
    if (existing) data.runs.splice(data.runs.indexOf(existing), 1);
    data.runs.unshift(run);
    return true;
  });
}
export function markDispatch(userId: string, id: string) {
  return journal(userId, (data) => {
    if (data.progress?.[id] !== "preparing")
      throw new SafeError("This action is no longer reserved.");
    data.progress[id] = "dispatching";
    return true;
  });
}
function discardCheckpoints(data: Journal, group: string) {
  if (!data.progress) return;
  for (const [id, step] of Object.entries(data.progress)) {
    if (typeof step === "object" && step.group === group)
      delete data.progress[id];
  }
}

export function finishRun(
  userId: string,
  id: string,
  result: Pick<Run, "status" | "detail" | "draft">,
  checkpoint?: Continuation | string,
  resumable = false,
  consumed?: string,
  completed: SourceStamp[] = [],
) {
  return journal(userId, (data) => {
    const run = data.runs.find((r) => r.id === id);
    if (!run)
      throw new SafeError("This automation result is no longer available.");
    if (run.status !== "running")
      throw new SafeError("This result has already been handled.");
    Object.assign(run, result);
    if (resumable) {
      // Keep the values of earlier completed steps until this chain finishes.
      data.progress ??= {};
      data.progress[id] = "ready";
      return true;
    }
    if (
      completed.length &&
      (result.status === "done" || result.status === "draft")
    ) {
      storeDecisions(
        data,
        Object.fromEntries(completed.map((s) => [s.key, s.version])),
      );
    }
    if (data.progress && result.status !== "retrying") {
      // Release child results in the same commit as their consumer, never
      // between a successful model request and a failed parent action.
      if (consumed) discardCheckpoints(data, consumed);
      delete data.progress[id];
      if (typeof checkpoint === "string") discardCheckpoints(data, checkpoint);
      else if (checkpoint) data.progress[id] = checkpoint;
    }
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

export type ScheduleSnapshot = {
  version: string;
  id: string;
  offered?: Record<string, number>;
};
type Snapshot = {
  at: number;
  items: Record<string, string>;
  schedules?: Record<string, ScheduleSnapshot>;
  owners?: Record<string, string>;
};

// A partial snapshot can still completely describe an individual record.
// Forget its removed children while retaining those of deferred records.
function mergeSnapshot(
  old: Snapshot,
  items: Snapshot["items"],
  complete: boolean,
  owners?: Snapshot["owners"],
) {
  if (complete) return { items, owners };
  const retained = Object.entries(old.items).filter(([key]) => {
    const parent = old.owners?.[key];
    return (
      !Object.hasOwn(items, key) &&
      !(owners && parent && Object.hasOwn(items, parent))
    );
  });
  const next = Object.fromEntries([
    ...retained.slice(-20_000),
    ...Object.entries(items),
  ]);
  const parents =
    old.owners || owners
      ? Object.fromEntries(
          Object.entries({ ...old.owners, ...owners }).filter(([key]) =>
            Object.hasOwn(next, key),
          ),
        )
      : undefined;
  return { items: next, owners: parents };
}

// Mark only the revision written by the rule. A subsequent human edit still
// differs and the normal observer will deliver it.
export async function recordWrittenItems(
  userId: string,
  domain: Domain,
  changes: Record<string, string>,
  owners?: Snapshot["owners"],
) {
  const path = workspaceFile(userId, `snapshot-${domain}`);
  return withFileLock(path, async () => {
    const current = await read<Snapshot>(path, { at: 0, items: {} });
    if (!current.at) return;
    await writeEncryptedJson(path, {
      ...current,
      ...mergeSnapshot(current, changes, false, owners),
    });
  });
}

export async function compareSnapshot(
  userId: string,
  domain: Domain,
  items: Record<string, string>,
  complete = true,
  scheduled?: Record<string, string>,
  beforeCommit?: (old: Snapshot) => Promise<void>,
  owners?: Snapshot["owners"],
) {
  const path = workspaceFile(userId, `snapshot-${domain}`);
  return withFileLock(path, async () => {
    const old = await read<Snapshot>(path, { at: 0, items: {} });
    const { items: next, owners: nextOwners } = mergeSnapshot(
      old,
      items,
      complete,
      owners,
    );
    // A → B → A must get a fresh identity even when the time is restored.
    const schedules: Snapshot["schedules"] = {};
    if (scheduled) {
      for (const [key, version] of Object.entries(scheduled)) {
        const prior = old.schedules?.[key];
        schedules[key] =
          prior?.version === version
            ? { ...prior }
            : { version, id: hashId(key, version, old.at, prior?.id) };
      }
      if (!complete)
        for (const [key, prior] of Object.entries(old.schedules ?? {})) {
          if (!Object.hasOwn(items, key) && Object.hasOwn(next, key))
            schedules[key] = prior;
        }
    }
    const comparison = scheduled ? { ...old, schedules } : old;
    await beforeCommit?.(comparison);
    if (
      !old.at ||
      (scheduled &&
        JSON.stringify(schedules) !== JSON.stringify(old.schedules)) ||
      !isDeepStrictEqual(old.owners, nextOwners) ||
      Object.keys(next).length !== Object.keys(old.items).length ||
      Object.keys(items).some((id) => old.items[id] !== items[id])
    ) {
      await writeEncryptedJson(path, {
        at: Date.now(),
        items: next,
        owners: nextOwners,
        ...(scheduled && { schedules }),
      });
    }
    return comparison;
  });
}
