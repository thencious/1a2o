"use client";
import { useState } from "react";
import type { z } from "zod";
import useSWR, { useSWRConfig } from "swr";
import { useWorkflows, workflowsUrl } from "@/hooks/useWorkflows";
import { saveTaskRulesAction } from "@/utils/actions/todo";
import { saveLocalAutomationAction } from "@/utils/actions/local-automation";
import {
  saveWorkflowsAction,
  runManualRuleAction,
} from "@/utils/actions/workspace-rules";
import { saveLocalRules } from "@/utils/automation/local-rules";
import { taskRuleList, type TaskRule } from "@/utils/todo/task-rules";
import type { Domain } from "@/utils/automation/workspace";
import { saveRuleBook } from "@/utils/actions/workspace-rules.validation";
import {
  asPolicy,
  asClassifier,
  nativeSlots,
  taskValue,
  workflowValue,
  localValue,
  type EditorRule,
} from "@/utils/automation/rule-editor";
import { getActionErrorMessage } from "@/utils/error";
import { fetchClassification } from "./LocalRulesPanel";
import type { AutomationTab } from "./AutomationTabs";

async function fetchTasks(
  url: string,
): Promise<{ rules: TaskRule[]; revision: string }> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error("Could not load task rules.");
  return response.json();
}

export function useRuleBook(domain: Domain, tab: AutomationTab) {
  const workflows = useWorkflows(domain);
  const localDomain =
    domain === "messages" || domain === "calendars" ? domain : null;
  const classification = useSWR(
    tab === "rules" && localDomain
      ? `/api/user/automation?domain=${domain}`
      : null,
    fetchClassification,
  );
  const tasks = useSWR(
    tab === "rules" && domain === "tasks" ? "/api/user/todo/rules" : null,
    fetchTasks,
  );
  const { mutate } = useSWRConfig();
  const [draft, setDraft] = useState<{
    rule: EditorRule;
    mail?: boolean;
    revision: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [success, setSuccess] = useState("");
  const config = workflows.data;
  const rules = config?.rules ?? [];
  const slots = nativeSlots(
    rules,
    classification.data?.rules.length ?? tasks.data?.rules.length ?? 0,
  );
  const native = localDomain
    ? (classification.data?.rules.map((r, i) =>
        asClassifier(localDomain, r, slots[i]),
      ) ?? [])
    : (tasks.data?.rules.map((r, i) => asPolicy(r, slots[i])) ?? []);
  const error = workflows.error || classification.error || tasks.error;
  const loading =
    !config ||
    (tab === "rules" &&
      ((!!localDomain && !classification.data) ||
        (domain === "tasks" && !tasks.data)));
  const revisions = JSON.stringify([
    config?.revision,
    classification.data?.revision,
    tasks.data?.revision,
  ]);
  const edit = (rule: EditorRule, mail = false) => {
    if (busy) return;
    setFailure("");
    setSuccess("");
    setDraft({ rule, mail, revision: revisions });
  };
  const close = () => {
    setDraft(null);
    setFailure("");
  };
  async function submit(job: () => Promise<void>) {
    if (busy) return;
    setFailure("");
    setSuccess("");
    setBusy(true);
    try {
      if (draft && draft.revision !== revisions)
        throw new Error(
          "Rules changed while you were editing. Reopen this rule before saving.",
        );
      await job();
      close();
    } catch (e) {
      setFailure(e instanceof Error ? e.message : "Could not save changes.");
    } finally {
      setBusy(false);
    }
  }
  async function persist({
    native: nativeRules,
    workflows: workflowRules,
    enabled = config?.enabled ?? true,
  }: {
    native?: EditorRule[];
    workflows?: EditorRule[];
    enabled?: boolean;
  }) {
    if (!config) throw new Error("The rule list is still loading.");
    let definitions: z.infer<typeof saveRuleBook>["native"];
    if (nativeRules && localDomain && classification.data) {
      const { enabled, revision } = classification.data;
      const parsed = saveLocalRules.safeParse({
        domain: localDomain,
        revision,
        enabled,
        rules: nativeRules.map(localValue),
      });
      if (!parsed.success) throw new Error(parsed.error.issues[0].message);
      definitions = parsed.data;
    } else if (nativeRules && tasks.data) {
      const parsed = taskRuleList.safeParse(nativeRules.map(taskValue));
      if (!parsed.success) throw new Error(parsed.error.issues[0].message);
      definitions = {
        domain: "tasks" as const,
        revision: tasks.data.revision,
        rules: parsed.data,
      };
    } else if (nativeRules) throw new Error("The rule list is still loading.");
    if (workflowRules) {
      const parsed = saveRuleBook.safeParse({
        domain,
        enabled,
        revision: config.revision,
        rules: workflowRules.map(workflowValue),
        native: definitions,
      });
      if (!parsed.success) throw new Error(parsed.error.issues[0].message);
      const result = await saveWorkflowsAction(parsed.data);
      if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
      await workflows.mutate(result.data, { revalidate: false });
    } else if (definitions) {
      const result =
        definitions.domain === "tasks"
          ? await saveTaskRulesAction(definitions)
          : await saveLocalAutomationAction(definitions);
      if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
    }
    if (definitions)
      await (definitions.domain === "tasks" ? tasks : classification).mutate();
  }
  const group = (r: EditorRule) => (r.classifier || r.policy ? native : rules);
  function change(
    rule: EditorRule,
    op: "save" | "remove" | "up" | "down" = "save",
  ) {
    const groupRules = group(rule);
    const list = [...groupRules];
    const index = list.findIndex((r) => r.id === rule.id);
    const isNative = groupRules === native;
    let other: EditorRule[] | undefined;
    if (op === "save") {
      if (index === -1) {
        const previous = isNative ? rules : native;
        const moving = previous.some((r) => r.id === rule.id);
        if (moving) other = previous.filter((r) => r.id !== rule.id);
        const original = rule.nativeIndex;
        const position =
          isNative && moving && original !== undefined
            ? slots.findIndex((index) => index > original)
            : -1;
        list.splice(position < 0 ? list.length : position, 0, rule);
      } else list[index] = rule;
    } else if (index < 0) return;
    else if (op === "remove") list.splice(index, 1);
    else {
      const target = index + (op === "up" ? -1 : 1);
      if (target < 0 || target >= list.length) return;
      [list[index], list[target]] = [list[target], list[index]];
    }
    return submit(() =>
      persist(
        isNative
          ? { native: list, workflows: other }
          : { native: other, workflows: list },
      ),
    );
  }
  function run(rule: EditorRule) {
    if (!config) return;
    return submit(async () => {
      const result = await runManualRuleAction({
        domain,
        id: rule.id,
        revision: config.revision,
        requestId: crypto.randomUUID(),
      });
      if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
      setSuccess(result.data.message);
      mutate(`${workflowsUrl}?view=drafts`).catch(() => {});
    });
  }
  return {
    draft,
    edit,
    close,
    config,
    native,
    rules,
    error,
    loading,
    busy,
    failure,
    success,
    run,
    change,
    group,
    paused: classification.data?.enabled === false,
    issue: classification.data?.lastError,
    retry: () =>
      Promise.all([
        workflows.mutate(),
        classification.mutate(),
        tasks.mutate(),
      ]),
    toggle: (enabled: boolean) =>
      submit(() => persist({ workflows: rules, enabled })),
  };
}
