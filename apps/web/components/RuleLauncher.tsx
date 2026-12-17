"use client";
import { useCallback, useRef, useState } from "react";
import { useSWRConfig } from "swr";
import { Keyboard } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toastError, toastSuccess } from "@/components/Toast";
import { useWorkflows, workflowsUrl } from "@/hooks/useWorkflows";
import { getActionErrorMessage } from "@/utils/error";
import { runManualRuleAction } from "@/utils/actions/workspace-rules";
import {
  boundTrigger,
  hotkeyTrigger,
  matchTextRule,
  normalizeText,
  ruleDomainAt,
} from "@/utils/automation/activation";
import {
  listenForBindings,
  selectedRuleItem,
} from "@/utils/automation/binding-input";
import { domainNames, type Workflow } from "@/utils/automation/workspace";
import { inlineMessageCommandEvent } from "@/utils/messages/slash-context";

export function useRuleLauncher(pathname: string) {
  const domain = ruleDomainAt(pathname);
  const { data, mutate } = useWorkflows(domain);
  const { mutate: refresh } = useSWRConfig();
  const [source, setSource] = useState<Element | null>(null);
  const inFlight = useRef(new Set<string>());
  const current = useRef({ data, mutate, refresh });
  current.current = { data, mutate, refresh };
  const run = useCallback(
    (rule: Workflow, text: string, argument: string, target: Element) => {
      const { data: config, mutate, refresh } = current.current;
      if (!config || !domain || !rule.command) return false;
      if (!rule.enabled) {
        toastError({ description: `${rule.name} is turned off in Rules.` });
        return false;
      }
      const revision = config.revision;
      if (domain === "messages") {
        const root =
          document.querySelector('[data-workspace-active="true"]') ?? document;
        const composer = root.querySelector<HTMLTextAreaElement>(
          "textarea[data-slash-native]",
        );
        const detail = {
          text: text.trimStart(),
          activation: {
            id: rule.id,
            revision,
            hotkey: hotkeyTrigger(rule.trigger),
          },
          accepted: false,
        };
        composer?.dispatchEvent(
          new CustomEvent(inlineMessageCommandEvent, { detail }),
        );
        if (!detail.accepted)
          toastError({
            description: "Open a writable conversation to run this rule.",
          });
        return detail.accepted;
      }
      if (inFlight.current.has(rule.id)) return false;
      const selection = selectedRuleItem(target, domain);
      inFlight.current.add(rule.id);
      runManualRuleAction({
        domain,
        id: rule.id,
        revision,
        requestId: crypto.randomUUID(),
        binding: rule.command,
        argument,
        selection,
      })
        .then((result) => {
          if (!result?.data)
            throw new Error(getActionErrorMessage(result ?? {}));
          toastSuccess({ title: rule.name, description: result.data.message });
          refresh(`${workflowsUrl}?view=drafts`).catch(() => {});
          if (rule.actions.some((a) => a.kind === "contacts.save"))
            refresh("/api/user/messages/contacts").catch(() => {});
        })
        .catch((error) => {
          toastError({
            title: rule.name,
            description:
              error instanceof Error
                ? error.message
                : "Could not run this rule.",
          });
          mutate().catch(() => {});
        })
        .finally(() => inFlight.current.delete(rule.id));
      return true;
    },
    [domain],
  );
  const attachBindings = useCallback(
    (doc: Document) => {
      if (!domain) return;
      return listenForBindings(doc, {
        domain,
        rules: () => current.current.data?.rules ?? [],
        launch: setSource,
        run,
      });
    },
    [domain, run],
  );
  const submitText = useCallback(
    (text: string, target: Element) => {
      if (!domain || !current.current.data) return;
      const matched = matchTextRule(text, current.current.data.rules);
      if (matched) return run(matched.rule, text, matched.argument, target);
    },
    [domain, run],
  );
  return {
    attachBindings,
    submitText,
    launcher:
      source && domain ? (
        <QuickRule
          key={domain}
          title={domainNames[domain]}
          rules={data?.rules.filter(
            (r) => r.enabled && boundTrigger(r.trigger),
          )}
          close={() => setSource(null)}
          run={(rule, text, argument) => {
            if (run(rule, text, argument, source)) setSource(null);
          }}
        />
      ) : null,
  };
}
function QuickRule({
  title,
  rules,
  close,
  run,
}: {
  title: string;
  rules: Workflow[] | undefined;
  close: () => void;
  run: (rule: Workflow, text: string, argument: string) => void;
}) {
  const [text, setText] = useState("");
  const [index, setIndex] = useState(0);
  const match = matchTextRule(text, rules ?? []);
  const rows = match
    ? [match.rule]
    : (rules ?? []).filter((r) =>
        normalizeText(`${r.command} ${r.name}`).includes(normalizeText(text)),
      );
  const selected = Math.min(index, rows.length - 1);
  function choose(rule: Workflow) {
    if (!rule) return;
    if (match?.rule === rule) run(rule, text, match.argument);
    else run(rule, rule.command!, "");
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        data-slash-ignore=""
        aria-describedby={undefined}
        className="max-w-lg gap-3 p-4"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Keyboard className="size-4" />
            Run a rule · {title}
          </DialogTitle>
        </DialogHeader>
        <input
          autoFocus
          value={text}
          onChange={(event) => {
            setIndex(0);
            setText(event.target.value);
          }}
          aria-label="Type a trigger"
          placeholder="Type a trigger or search by name"
          className="rounded-lg border bg-background px-3 py-2 text-sm"
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") {
              e.preventDefault();
              if (!e.repeat) choose(rows[selected]);
            }
            if (rows.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              const next =
                (selected + (e.key === "ArrowDown" ? 1 : -1) + rows.length) %
                rows.length;
              setIndex(next);
              document
                .getElementById(`run-rule-${next}`)
                ?.scrollIntoView({ block: "nearest" });
            }
          }}
        />
        <div className="max-h-[45dvh] overflow-auto">
          {!rows.length && (
            <p className="text-sm text-muted-foreground">
              {!rules
                ? "Loading…"
                : rules.length
                  ? "No matching rules"
                  : `No text triggers or hotkeys in ${title}.`}
            </p>
          )}
          {rows.map((rule, i) => (
            <button
              type="button"
              id={`run-rule-${i}`}
              key={rule.id}
              onClick={() => choose(rule)}
              onMouseMove={() => setIndex(i)}
              aria-pressed={selected === i}
              className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-muted aria-pressed:bg-muted"
            >
              <span className="truncate">{rule.name}</span>
              <kbd className="max-w-[50%] truncate text-xs text-muted-foreground">
                {rule.command}
              </kbd>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
