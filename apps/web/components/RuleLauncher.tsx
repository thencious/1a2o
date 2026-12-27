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
import { workflowsUrl } from "@/hooks/useWorkflows";
import { useCommandBindings } from "@/hooks/useCommandBindings";
import { slashOrigin, type SlashSubmit } from "@/utils/messages/slash-input";
import {
  HighlightActions,
  listenForHighlights,
  type Highlight,
} from "./HighlightActions";
import { getActionErrorMessage } from "@/utils/error";
import {
  captureRuleInput,
  selectionRange,
} from "@/utils/automation/field-output";
import {
  consumeRuleDraftAction,
  runManualRuleAction,
} from "@/utils/actions/workspace-rules";
import {
  boundTrigger,
  hotkeyTrigger,
  highlightTrigger,
  matchTypedAutomation,
  matchTextRule,
  normalizeText,
  ruleDomainAt,
} from "@/utils/automation/activation";
import {
  listenForBindings,
  selectedRuleItem,
} from "@/utils/automation/binding-input";
import {
  domainNames,
  triggerDomain,
  type Workflow,
} from "@/utils/automation/workspace";
import { inlineMessageCommandEvent } from "@/utils/messages/slash-context";

export function useRuleLauncher(
  pathname: string,
  submit: SlashSubmit,
  canSubmit: () => boolean,
) {
  const domain = ruleDomainAt(pathname);
  const { ready, load } = useCommandBindings(domain);
  const [selection, setSelection] = useState<Highlight | null>(null);
  const { mutate: refresh } = useSWRConfig();
  const [source, setSource] = useState<{
    target: Element;
    caret: Range | null;
  } | null>(null);
  const inFlight = useRef(new Set<string>());
  const current = useRef({ ready, load, refresh, submit, canSubmit, pathname });
  current.current = { ready, load, refresh, submit, canSubmit, pathname };
  const run = useCallback(
    (
      rule: Workflow,
      text: string,
      argument: string,
      target: Element,
      remove?: () => void,
      caret?: Range | null,
      highlighted?: Highlight,
      origin?: ReturnType<typeof slashOrigin>,
    ) => {
      const { ready, load, refresh, submit, canSubmit, pathname } =
        current.current;
      const config = ready?.owner(rule);
      if (!config) return false;
      const owner = triggerDomain(rule.trigger);
      if (!rule.enabled) {
        toastError({
          description: `${rule.name} is turned off in Automation.`,
        });
        return false;
      }
      const revision = config.revision;
      if (domain === "messages" && !highlighted) {
        const root =
          document.querySelector('[data-workspace-active="true"]') ?? document;
        const composer = (
          target.closest('[data-rule-source="messages"]') ?? root
        ).querySelector<HTMLTextAreaElement>("textarea[data-slash-native]");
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
            description: "Open a writable conversation to run this automation.",
          });
        if (detail.accepted) remove?.();
        return detail.accepted;
      }
      const key = `${owner}/${rule.id}`;
      if (inFlight.current.has(key)) return false;
      const handoff = rule.actions.at(-1)?.kind === "general.chat";
      if (handoff && !canSubmit()) {
        toastError({ description: "Chat is busy. Try again shortly." });
        return false;
      }
      const frame = target.ownerDocument.defaultView?.frameElement;
      const mailFrame = frame?.hasAttribute("data-email-ready")
        ? frame
        : undefined;
      const host = mailFrame ?? target;
      const context = handoff
        ? (origin ?? slashOrigin(host as HTMLElement, pathname))
        : undefined;
      const selection =
        !domain || highlighted?.items ? {} : selectedRuleItem(host, domain);
      remove?.();
      const bookmark = mailFrame ? undefined : captureRuleInput(target, caret);
      const insert = (text: string) => {
        if (
          !bookmark ||
          (domain &&
            selectedRuleItem(target, domain).itemId !== selection.itemId)
        )
          return false;
        return bookmark.insert(text);
      };
      inFlight.current.add(key);
      runManualRuleAction({
        domain: owner,
        origin: domain,
        id: rule.id,
        revision,
        requestId: crypto.randomUUID(),
        binding: rule.command,
        argument: argument || undefined,
        selection: {
          ...selection,
          input: highlighted ? undefined : bookmark?.input,
          selection: highlighted?.text ?? bookmark?.selection,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      })
        .then(async (result) => {
          if (!result?.data)
            throw new Error(getActionErrorMessage(result ?? {}));
          const { outputs, message } = result.data;
          const command = outputs.find(
            (o) => o.action === "general.chat" && o.dispatch,
          );
          if (
            command &&
            context &&
            !submit(
              command.text.startsWith("/") ? command.text : `/${command.text}`,
              context,
            )
          )
            throw new Error("Chat is busy. Try the command again shortly.");
          const inputs = outputs.filter((o) => o.action === "general.input");
          if (inputs.length && insert(inputs.map((o) => o.text).join("\n"))) {
            await Promise.allSettled(
              inputs.map((o) =>
                consumeRuleDraftAction({
                  id: o.id,
                  action: "general.input",
                  dismiss: false,
                }),
              ),
            );
          }
          if (message) toastSuccess({ title: rule.name, description: message });
          if (
            rule.actions.some(
              (a) =>
                a.kind.startsWith("contacts.") ||
                a.operation?.name.startsWith("contacts."),
            )
          )
            refresh("/api/user/messages/contacts").catch(() => {});
        })
        .catch((error) => {
          toastError({
            title: rule.name,
            description:
              error instanceof Error
                ? error.message
                : "Could not run this automation.",
          });
          load(true).catch(() => {});
        })
        .finally(() => {
          bookmark?.release();
          refresh(`${workflowsUrl}?view=drafts`).catch(() => {});
          inFlight.current.delete(key);
        });
      return true;
    },
    [domain],
  );
  const attachBindings = useCallback(
    (doc: Document, highlightOnly = false) => {
      const release =
        !highlightOnly &&
        listenForBindings(doc, {
          domain: domain ?? "all",
          rules: () => current.current.ready?.rules ?? [],
          launch: (target) =>
            setSource({ target, caret: selectionRange(target) }),
          run,
        });
      const stopHighlight =
        domain || pathname.split("/")[2] === "home"
          ? listenForHighlights(doc, setSelection)
          : undefined;
      return () => {
        if (release) release();
        stopHighlight?.();
        setSelection((active) =>
          active?.target.ownerDocument === doc ? null : active,
        );
      };
    },
    [domain, run, pathname],
  );
  const submitText = useCallback(
    (
      text: string,
      target: Element,
      caret?: Range | null,
      context?: ReturnType<typeof slashOrigin>,
    ) => {
      const { ready, load } = current.current;
      if (!ready) {
        load().catch(() => {});
        toastError({
          description: "Automations are still loading. Try again in a moment.",
        });
        return false;
      }
      const matched = matchTypedAutomation(text, ready.rules);
      if (!matched) {
        toastError({
          description:
            "No automation handles this command. Check Automation → All.",
        });
        return false;
      }
      return run(
        matched.rule,
        text,
        matched.argument,
        target,
        undefined,
        caret,
        undefined,
        context,
      );
    },
    [run],
  );
  const buttons = selection
    ? ready?.rules.filter((r) => r.enabled && highlightTrigger(r.trigger))
    : undefined;
  return {
    domain,
    attachBindings,
    submitText,
    highlights:
      selection && buttons?.length ? (
        <HighlightActions
          selection={selection}
          rules={buttons}
          close={() => setSelection(null)}
          run={(rule) => {
            if (
              selection.target.isConnected &&
              run(
                rule,
                "",
                "",
                selection.target,
                undefined,
                selection.caret,
                selection,
              )
            )
              setSelection(null);
          }}
        />
      ) : null,
    launcher: source ? (
      <QuickRule
        key={domain ?? "all"}
        title={domainNames[domain ?? "all"]}
        rules={ready?.rules.filter((r) => r.enabled && boundTrigger(r.trigger))}
        close={() => setSource(null)}
        run={(rule, text, argument) => {
          if (run(rule, text, argument, source.target, undefined, source.caret))
            setSource(null);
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
            Run an automation · {title}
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
          className="ui-field py-2"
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
                  ? "No matching automations"
                  : `No text triggers or hotkeys in ${title}.`}
            </p>
          )}
          {rows.map((rule, i) => (
            <button
              type="button"
              id={`run-rule-${i}`}
              key={`${rule.trigger}-${rule.id}`}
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
