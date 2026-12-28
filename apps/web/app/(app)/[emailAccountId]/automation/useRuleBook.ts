"use client";
import { listensFor } from "@/utils/automation/trigger-logic";
import { useState } from "react";
import { labelColorsUrl } from "@/providers/LabelColorsProvider";
import { useAccount } from "@/providers/EmailAccountProvider";
import { useAccounts } from "@/hooks/useAccounts";
import {
  rulesInMailbox,
  replaceMailboxRules,
} from "@/utils/automation/mail-workflows";

import useSWR, { useSWRConfig } from "swr";
import { useWorkflows, workflowsUrl } from "@/hooks/useWorkflows";

import {
  saveWorkflowsAction,
  saveLabelColorsAction,
  runManualRuleAction,
} from "@/utils/actions/workspace-rules";

import { requestPromptReview } from "@/utils/automation/prompt-review";
import { timerGraphProblem } from "@/utils/automation/timers";
import { triggerDomain, type Domain } from "@/utils/automation/workspace";
import {
  saveRuleBook,
  type LabelColorChange,
} from "@/utils/actions/workspace-rules.validation";
import { workflowValue, type EditorRule } from "@/utils/automation/rule-editor";
import { getActionErrorMessage } from "@/utils/error";
import { getTodoPreferencesAction } from "@/utils/actions/todo";
import { fetchClassification } from "./LocalRulesPanel";
import type { AutomationTab } from "./AutomationTabs";

type Draft = {
  rule: EditorRule;
  revision?: string;
  original?: EditorRule;
};

export type RuleEditorState = {
  draft: Draft | null;
  edit: (next: Draft | null) => void;
};

export function useRuleBook(
  domain: Domain,
  tab: AutomationTab,
  editor: RuleEditorState,
) {
  const workflows = useWorkflows(domain);
  const localDomain =
    domain === "messages" || domain === "calendars" ? domain : null;
  const classification = useSWR(
    tab === "rules" && localDomain
      ? `/api/user/automation?domain=${domain}`
      : null,
    fetchClassification,
  );
  const { mutate } = useSWRConfig();
  const { draft } = editor;
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [success, setSuccess] = useState("");
  const config = workflows.data;
  const { emailAccountId } = useAccount();
  const mailboxId = domain === "mail" ? emailAccountId : undefined;
  const { data: accounts } = useAccounts(!!mailboxId && !!draft);
  const rules: EditorRule[] = mailboxId
    ? rulesInMailbox(config?.rules ?? [], mailboxId)
    : (config?.rules ?? []);
  const error = workflows.error;
  const loading = !config;
  const revisions = config?.revision ?? "";
  const edit = (rule: EditorRule) => {
    if (busy) return;
    setFailure("");
    setSuccess("");
    // A new AI draft can open from another tab. Only an existing rule
    // has an original version to compare against when the editor saves.
    const original =
      triggerDomain(rule.trigger) === domain
        ? rules.find((r) => r.id === rule.id)
        : undefined;
    editor.edit({
      rule: {
        ...rule,
        ...(listensFor(rule, "mail.inbox") && { mailboxId: emailAccountId }),
        ...(rule.setup &&
          listensFor(rule.setup, "mail.inbox") && {
            setup: { ...rule.setup, mailboxId: emailAccountId },
          }),
      },
      ...(original && { revision: revisions, original }),
    });
  };
  const close = () => {
    editor.edit(null);
    setFailure("");
  };
  async function submit(job: () => Promise<void>) {
    if (busy) return;
    setFailure("");
    setSuccess("");
    setBusy(true);
    try {
      if (
        draft &&
        draft.revision !== revisions &&
        JSON.stringify(draft.original) !==
          JSON.stringify(rules.find((r) => r.id === draft.rule.id))
      )
        throw new Error(
          "Automations changed while you were editing. Reopen this automation before saving.",
        );
      await job();
      if (draft) close();
    } catch (e) {
      setFailure(e instanceof Error ? e.message : "Could not save changes.");
    } finally {
      setBusy(false);
    }
  }
  async function persist(
    list: EditorRule[],
    enabled = config?.enabled ?? true,
    syncPaused = config?.syncPaused,
  ) {
    if (!config) throw new Error("The automation list is still loading.");
    const visible = list.flatMap((r) =>
      r.setup ? [r.setup, workflowValue(r)] : [workflowValue(r)],
    );
    const rows = mailboxId
      ? replaceMailboxRules(config.rules, mailboxId, visible)
      : visible;
    const issue = timerGraphProblem(
      rows,
      (config.mailboxTimers ?? []).map((timer) => ({
        kind: "general.timer" as const,
        timer,
      })),
    );
    if (issue) throw new Error(issue);
    const parsed = saveRuleBook.safeParse({
      domain,
      enabled,
      syncPaused,
      revision: config.revision,
      rules: rows,
    });
    if (!parsed.success) throw new Error(parsed.error.issues[0].message);
    const result = await saveWorkflowsAction(parsed.data);
    if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
    await workflows.mutate(result.data, { revalidate: false });
    for (const row of result.data.rules) {
      if (
        row.promptReview?.state === "pending" &&
        !config.rules.some(
          (r) => r.promptReview?.token === row.promptReview?.token,
        )
      )
        requestPromptReview(domain, row.promptReview.token);
    }
    if (domain === "tasks" && typeof BroadcastChannel !== "undefined") {
      getTodoPreferencesAction()
        .then((updated) => {
          if (!updated?.data) return;
          const channel = new BroadcastChannel("zenro-note-task-transfer");
          channel.postMessage({
            workspace: "task-preferences",
            preferences: updated.data,
          });
          channel.close();
        })
        .catch(() => {});
    }
    if (localDomain)
      mutate(`/api/user/automation?domain=${domain}`).catch(() => {});
  }
  async function persistColors(changes: LabelColorChange[]) {
    const result = await saveLabelColorsAction(changes);
    if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
    await mutate(labelColorsUrl, result.data, { revalidate: false });
  }
  function change(
    rule: EditorRule,
    op: "save" | "colors" | "remove" | "up" | "down" = "save",
    colors: LabelColorChange[] = [],
  ) {
    // A color-only edit has no reason to revise, approve or rerun a rule.
    if (op === "colors") return submit(() => persistColors(colors));
    const list = [...rules];
    const index = list.findIndex((r) => r.id === rule.id);
    if (op === "save") {
      if (index >= 0) list[index] = rule;
      else list.push(rule);
    } else if (index < 0) return;
    else if (op === "remove") list.splice(index, 1);
    else {
      const target = index + (op === "up" ? -1 : 1);
      if (target < 0 || target >= list.length) return;
      [list[index], list[target]] = [list[target], list[index]];
    }
    return submit(async () => {
      await persist(list);
      if (colors.length) {
        try {
          await persistColors(colors);
        } catch {
          setSuccess(
            "Automation saved. The label color could not be saved. Reopen the automation to retry.",
          );
          return;
        }
      }
      const destination = rule.setup?.mailboxId ?? rule.mailboxId;
      if (
        op === "save" &&
        mailboxId &&
        destination &&
        destination !== mailboxId
      ) {
        const email = accounts?.emailAccounts.find(
          (a) => a.id === destination,
        )?.email;
        setSuccess(
          `Saved in ${email ?? "the selected inbox"}. Switch to that inbox to see the automation.`,
        );
      }
    });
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
    rules,
    emailAccountId,
    mailboxId,
    error,
    loading,
    busy,
    failure,
    success,
    run,
    change,
    paused: !!config?.syncPaused,
    toggleSync: (enabled: boolean) =>
      submit(() => persist(rules, config?.enabled, !enabled)),
    issue: classification.data?.lastError,
    retry: () => Promise.all([workflows.mutate(), classification.mutate()]),
    toggle: (enabled: boolean) => submit(() => persist(rules, enabled)),
  };
}
