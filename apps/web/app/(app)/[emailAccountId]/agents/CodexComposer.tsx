"use client";
import type { ModelChoice } from "./agent-schedules";

import {
  ArrowUp,
  History,
  Paperclip,
  Settings2,
  X,
  ListEnd,
  Pencil,
  Trash2,
} from "lucide-react";
import {
  memo,
  useCallback,
  useId,
  useMemo,
  useEffect,
  useLayoutEffect,
  useSyncExternalStore,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { chatControlShortcut } from "@/utils/chatgpt/shortcuts";
import styles from "./codex-composer.module.css";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { VoiceInput } from "@/components/voice/VoiceInput";
import { getInboxZeroDesktopApp } from "@/utils/desktop-app";
import type { CodexItem } from "./CodexOutput";
import { command as panelCommand } from "./agent-command";
import { useSWRConfig } from "swr";
import type { ThreadComposer, Draft, Attachment } from "./thread-composer";
import { CodexVoice } from "./CodexVoice";
import { TranscriptQuote } from "./TranscriptQuote";
import { VisualAttachment } from "./VisualAttachment";

type Model = {
  model: string;
  displayName: string;
  isDefault?: boolean;
  defaultReasoningEffort: string;
  supportedReasoningEfforts: { reasoningEffort: string }[];
  serviceTiers?: { id: string; name: string }[];
};
type Rpc = <T>(type: string, payload?: object) => Promise<T>;
type Props = {
  threadId: string;
  onRename: (id: string, title: string) => void;
  composer: ThreadComposer;
  onModel?: (selection: ModelChoice) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  dropVersion?: number;
  takeDroppedFiles?: () => File[];
  voiceEvents: EventTarget;
  active: boolean;
  connected: boolean;
  busy: boolean;
  turnId?: string;
  turnStatus?: string;
  lastTurnId?: string;
  prediction: string;
  usage: string;
  settings: { model: string; effort: string; cwd: string };
  getTurns: () => { items: CodexItem[] }[];
  rpc: Rpc;
  transcript: RefObject<HTMLDivElement | null>;
  onError: (message: string) => void;
};
// Retrieval is only needed for /speak or ArrowUp. Keep typing independent of history size.
function latestMessageText(
  turns: ReturnType<Props["getTurns"]>,
  role: "userMessage" | "agentMessage",
) {
  for (let i = turns.length - 1; i >= 0; i--) {
    const item = turns[i].items.findLast(
      (item) => item.type === role && (role === "userMessage" || item.text),
    );
    if (item)
      return role === "agentMessage"
        ? item.text
        : item.content?.map((part) => part.text ?? "").join(" ");
  }
}

const commands = [
  "model",
  "reasoning",
  "plan",
  "goal",
  "compact",
  "status",
  "mcp",
  "attach",
  "files",
  "skills",
  "queue",
  "speak",
  "usage",
  "review",
  "fork",
  "side",
  "new",
  "goals",
  "pause",
  "resume",
  "fast",
  "rename",
  "apps",
  "create",
  "permissions",
];
const iconButton =
  "inline-flex size-7 shrink-0 items-center justify-center rounded hover:bg-muted disabled:opacity-40";
const textButton = "rounded px-2 py-1 text-left text-xs hover:bg-muted";
const blank: Draft = { text: "", files: [] };

// Ordinary keystrokes don't change any controls. Only track the parts of
// the prompt that affect suggestions and whether sending is available.
function promptMode(text: string) {
  if (!text) return "empty";
  if (!text.trim()) return "whitespace";
  if (/^\/[\w-]*$/.test(text)) return text;
  return text.match(/(?:^|\s)([@$][^\s@$]*)$/)?.[1] ?? "writing";
}

export const CodexComposer = memo(function CodexComposer({
  threadId,
  onRename,
  composer,
  inputRef: field,
  dropVersion,
  takeDroppedFiles,
  voiceEvents,
  active,
  connected,
  busy,
  turnId,
  turnStatus,
  lastTurnId,
  prediction,
  usage,
  settings,
  onModel,
  getTurns,
  rpc,
  transcript,
  onError,
}: Props) {
  const { mutate } = useSWRConfig();
  const settingId = useId();
  const { draft, earlier, queue, paused, restored } = useSyncExternalStore(
    composer.subscribe,
    composer.snapshot,
    composer.snapshot,
  );
  const { setDraft, setQueue, setPaused } = composer;
  const [inputMode, setInputMode] = useState(() => promptMode(draft.text));
  useLayoutEffect(() => {
    const input = field.current;
    if (input && input.value !== draft.text) input.value = draft.text;
    setInputMode(promptMode(draft.text));
  }, [draft, field]);
  useLayoutEffect(() => {
    if (!active) return;
    const flush = () => composer.flushInput();
    const onVisibility = () => {
      if (document.hidden) flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
      flush();
    };
  }, [active, composer]);
  const [model, setModel] = useState("");
  const [effort, setEffort] = useState("");
  const [approvalPolicy, setApprovalPolicy] = useState("");
  const [apps, setApps] = useState<Attachment[]>([]);
  const [tier, setTier] = useState("");
  const [mode, setMode] = useState<"plan" | "default" | undefined>();
  const [models, setModels] = useState<Model[]>([]);
  const [section, setSection] = useState<
    "drafts" | "settings" | "attach" | "sketch" | "apps" | "create" | null
  >(null);
  const [predict, setPredict] = useState(() => {
    try {
      return localStorage.getItem("1a2o.agent.predictions") === "1";
    } catch {
      return false;
    }
  });
  const predicted = useRef("");
  useEffect(() => {
    if (
      !active ||
      !connected ||
      !predict ||
      busy ||
      turnStatus !== "completed" ||
      !lastTurnId ||
      predicted.current === lastTurnId
    )
      return;
    predicted.current = lastTurnId;
    rpc("predict", { turnId: lastTurnId }).catch((e) => onError(e.message));
  }, [rpc, onError, active, connected, predict, busy, turnStatus, lastTurnId]);
  const [selector, setSelector] = useState<"model" | "reasoning" | null>(null);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const noticeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!notice || !noticeRef.current) return;
    const fade = noticeRef.current.animate([{ opacity: 1 }, { opacity: 0 }], {
      delay: 2000,
      duration: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 0
        : 180,
      easing: "ease-out",
      fill: "forwards",
    });
    fade.onfinish = () => setNotice("");
    return () => fade.cancel();
  }, [notice]);
  const [highlight, setHighlight] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [resources, setResources] = useState<Attachment[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  const lock = useRef(false);
  const lastSubmission = useRef("");
  const selectedModel =
    model || settings.model || models.find((m) => m.isDefault)?.model || "";
  const catalog = models.find((m) => m.model === selectedModel);
  const selectedEffort =
    effort ||
    (!model && settings.effort) ||
    catalog?.defaultReasoningEffort ||
    "";
  useEffect(() => {
    if (selectedModel && selectedEffort)
      onModel?.({ model: selectedModel, effort: selectedEffort });
  }, [selectedModel, selectedEffort, onModel]);
  const changeModel = useCallback((value: string) => {
    setModel(value);
    setEffort("");
    setTier("");
  }, []);
  const shortcutModels = useMemo(
    () =>
      models.map((item) => ({
        id: item.model,
        reasoningLevels: item.supportedReasoningEfforts.map((level) => ({
          effort: level.reasoningEffort,
        })),
      })),
    [models],
  );
  // The select menus register all their options, even while closed. Typing
  // a prompt shouldn't rebuild either menu.
  const selectors = useMemo(() => {
    const effortOptions =
      catalog?.supportedReasoningEfforts.map((item) => item.reasoningEffort) ??
      [];
    return (
      <div className={styles.selectors}>
        <Select
          open={selector === "model"}
          onOpenChange={(open) => setSelector(open ? "model" : null)}
          value={selectedModel || undefined}
          onValueChange={changeModel}
        >
          <SelectTrigger
            aria-label="Codex model"
            title="Model (Ctrl+Shift+↑/↓)"
            aria-keyshortcuts="Control+Shift+ArrowUp Control+Shift+ArrowDown"
            className={styles.selector}
          >
            <SelectValue placeholder="Model">
              {catalog?.displayName || selectedModel || "Model"}
            </SelectValue>
          </SelectTrigger>
          <SelectContent side="top" align="start">
            {models.map((m) => (
              <SelectItem key={m.model} value={m.model}>
                {m.displayName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          open={selector === "reasoning"}
          onOpenChange={(open) => setSelector(open ? "reasoning" : null)}
          value={selectedEffort || undefined}
          onValueChange={setEffort}
        >
          <SelectTrigger
            aria-label="Reasoning effort"
            title="Thinking level (Shift+↑/↓)"
            aria-keyshortcuts="Shift+ArrowUp Shift+ArrowDown"
            className={styles.selector}
          >
            <SelectValue placeholder="Thinking">
              {selectedEffort || "Thinking"}
            </SelectValue>
          </SelectTrigger>
          <SelectContent side="top" align="start">
            {effortOptions.map((value) => (
              <SelectItem key={value} value={value}>
                {value}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  }, [catalog, changeModel, models, selectedEffort, selectedModel, selector]);
  const symbol =
    !dismissed && (inputMode.startsWith("@") || inputMode.startsWith("$"))
      ? inputMode[0]
      : "";
  const query = symbol ? inputMode.slice(1) : "";
  const slash = !dismissed && inputMode.startsWith("/");
  const hasContent =
    !!draft.files.length ||
    (inputMode !== "empty" && inputMode !== "whitespace");
  const choices = slash
    ? commands
        .filter((name) => name.startsWith(inputMode.slice(1)))
        .map((name) => `/${name}`)
    : symbol
      ? resources.map((file) => file.name)
      : [];
  const selection = Math.min(highlight, choices.length - 1);
  useEffect(() => {
    if (!connected || !active) return;
    let current = true;
    rpc<{ data: Model[] }>("models")
      .then((list) => {
        if (current) setModels(list.data);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [rpc, connected, active]);
  useEffect(() => {
    setResources([]);
    setHighlight(0);
    if (!connected || !symbol) return;
    let live = true;
    const timer = setTimeout(async () => {
      try {
        let items: Attachment[];
        if (symbol === "$") {
          const result = await rpc<{
            data: {
              skills: { name: string; path: string; enabled: boolean }[];
            }[];
          }>("skills");
          items = result.data
            .flatMap((row) => row.skills)
            .filter(
              (s) =>
                s.enabled && s.name.toLowerCase().includes(query.toLowerCase()),
            )
            .map((s) => ({ kind: "skill", name: s.name, path: s.path }));
        } else {
          const [fileList, chatList] = await Promise.allSettled([
            rpc<{ files: { path: string; root: string }[] }>("files", {
              query,
            }),
            rpc<{ data: { id: string; name?: string; preview?: string }[] }>(
              "chats",
              { query },
            ),
          ]);
          if (fileList.status === "rejected" && chatList.status === "rejected")
            throw fileList.reason;
          items = [];
          if (fileList.status === "fulfilled")
            items.push(
              ...fileList.value.files.slice(0, 16).map(
                (f): Attachment => ({
                  kind: "path",
                  name: f.path,
                  path: /^(?:[A-Za-z]:|\/)/.test(f.path)
                    ? f.path
                    : `${f.root}/${f.path}`,
                }),
              ),
            );
          if (chatList.status === "fulfilled")
            items.push(
              ...chatList.value.data
                .filter((t) => t.id !== threadId)
                .slice(0, 8)
                .map(
                  (t): Attachment => ({
                    kind: "chat",
                    name: t.name || t.preview?.slice(0, 80) || "Conversation",
                    path: t.id,
                  }),
                ),
            );
        }
        if (live) setResources(items.slice(0, 24));
      } catch (error) {
        if (live) onError((error as Error).message);
      }
    }, 180);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [symbol, query, connected, rpc, onError, threadId]);
  function edit(text: string) {
    setNotice("");
    setDraft((d) => ({ ...d, text }));
    setDismissed(false);
    setHighlight(0);
  }
  function insert(before: string, after = "", fallback = "") {
    const { text } = composer.flushInput();
    const start = field.current?.selectionStart ?? text.length;
    const end = field.current?.selectionEnd ?? start;
    const selected = text.slice(start, end) || fallback;
    edit(text.slice(0, start) + before + selected + after + text.slice(end));
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(
        start + before.length,
        start + before.length + selected.length,
      );
    });
  }
  const addFiles = useCallback(
    (files: File[]) => {
      setDraft((old) => ({
        ...old,
        files: [
          ...old.files,
          ...files.map((file): Attachment => {
            const path = getInboxZeroDesktopApp()?.getDroppedFilePath?.(file);
            if (
              path &&
              !/^((image\/(png|jpeg|gif|webp))|audio\/.*)$/.test(file.type)
            )
              return { kind: "path", name: file.name, path };
            return { kind: "file", name: file.name, file };
          }),
        ],
      }));
      setSection(null);
    },
    [setDraft],
  );
  useEffect(() => {
    if (!active || !restored || !dropVersion) return;
    const files = takeDroppedFiles?.();
    if (files?.length) {
      addFiles(files);
      field.current?.focus();
    }
  }, [active, restored, dropVersion, takeDroppedFiles, addFiles, field]);
  const deliver = useCallback(
    async (value: Draft, steerId?: string) => {
      if (lock.current || !connected) return false;
      lock.current = true;
      setSending(true);
      onError("");
      try {
        if (
          value.files.length > 16 ||
          value.files.reduce((sum, item) => sum + (item.file?.size || 0), 0) >
            8 * 1024 * 1024
        )
          throw new Error("Attach up to 16 files totalling 8 MiB per message.");
        const files = await Promise.all(
          value.files.map(async ({ file, ...item }) =>
            file
              ? { ...item, mime: file.type, data: await fileData(file) }
              : item,
          ),
        );
        await rpc(steerId ? "steer" : "send", {
          text: value.text,
          files,
          turnId: steerId,
          model: selectedModel,
          effort: selectedEffort,
          serviceTier: tier,
          approvalPolicy,
          mode,
        });
        lastSubmission.current = value.text;
        return true;
      } catch (error) {
        onError((error as Error).message);
        return false;
      } finally {
        lock.current = false;
        setSending(false);
      }
    },
    [
      connected,
      rpc,
      onError,
      selectedModel,
      selectedEffort,
      mode,
      tier,
      approvalPolicy,
    ],
  );
  useEffect(() => {
    if (!queue.length || busy || sending || paused || !connected) return;
    if (turnStatus === "failed" || turnStatus === "interrupted") {
      setPaused(true);
      return;
    }
    const first = queue[0];
    if (lock.current) return;
    deliver(first).then((ok) => {
      if (ok) setQueue((q) => q.filter((item) => item !== first));
      else setPaused(true);
    });
  }, [
    queue,
    busy,
    sending,
    paused,
    connected,
    deliver,
    turnStatus,
    setQueue,
    setPaused,
  ]);
  function enqueue() {
    const current = composer.flushInput();
    if (!current.text.trim() && !current.files.length) return;
    setQueue((q) => [...q, current]);
    setDraft(blank);
  }
  async function command(name: string, args = "") {
    setDismissed(true);
    setNotice("");
    const submitted = composer.flushInput();
    // A new title or panel is its own confirmation.
    let message = "";
    if (name === "model" || name === "reasoning") setSelector(name);
    else if (name === "permissions") setSection("settings");
    else if (name === "create") setSection("create");
    else if (name === "apps") {
      setApps([]);
      setSection("apps");
      const append = (items: Attachment[]) =>
        setApps((previous) =>
          Array.from(
            new Map(
              [...previous, ...items].map((item) => [item.path, item]),
            ).values(),
          ),
        );
      const results = await Promise.allSettled([
        rpc<{
          data: {
            id: string;
            name: string;
            isEnabled?: boolean;
            isAccessible?: boolean;
          }[];
        }>("apps").then((r) =>
          append(
            r.data
              .filter((a) => a.isAccessible !== false && a.isEnabled !== false)
              .map((a) => ({
                kind: "mention",
                name: a.name,
                path: `app://${a.id}`,
              })),
          ),
        ),
        rpc<{
          marketplaces: {
            plugins: {
              id: string;
              name: string;
              enabled: boolean;
              installed: boolean;
            }[];
          }[];
        }>("plugins").then((r) =>
          append(
            r.marketplaces
              .flatMap((m) => m.plugins)
              .filter((p) => p.enabled && p.installed)
              .map((p) => ({
                kind: "mention",
                name: p.name,
                path: `plugin://${p.id}`,
              })),
          ),
        ),
      ]);
      if (results.every((result) => result.status === "rejected"))
        throw new Error("Codex could not load the connected apps or plugins.");
    } else if (name === "usage") {
      const result = await rpc<{
        rateLimits: {
          primary?: { usedPercent: number };
          secondary?: { usedPercent: number };
        };
      }>("usage");
      message =
        [
          result.rateLimits.primary &&
            "Primary window " +
              result.rateLimits.primary.usedPercent +
              "% used",
          result.rateLimits.secondary &&
            "Secondary window " +
              result.rateLimits.secondary.usedPercent +
              "% used",
        ]
          .filter(Boolean)
          .join(" / ") || "No quota data returned.";
    } else if (name === "review") {
      await rpc("review");
      message = "Review started";
    } else if (name === "rename") {
      if (!args) {
        edit("/rename ");
        return;
      }
      const title = Array.from(args.trim()).slice(0, 200).join("");
      await rpc("rename", { name: title });
      onRename(threadId, title);
    } else if (name === "fast") {
      const fast = catalog?.serviceTiers?.find((t) =>
        /fast/i.test(`${t.id} ${t.name}`),
      );
      if (!fast) throw new Error("This model has no Fast service tier.");
      setTier(tier === fast.id ? "" : fast.id);
      setSection("settings");
    } else if (name === "goals" || name === "pause" || name === "resume") {
      const { goal } = await rpc<{
        goal?: { objective: string; status: string };
      }>(name);
      if (!goal) message = "No active goal.";
      else if (name === "goals") message = `${goal.status} · ${goal.objective}`;
      else message = `Goal ${goal.status}`;
    } else if (name === "fork" || name === "side" || name === "new") {
      const thread =
        name === "new"
          ? null
          : (await rpc<{ thread: { id: string } }>("fork")).thread;
      const panel = await panelCommand<{ id: string }>({ op: "add" });
      try {
        if (!thread) await panelCommand({ op: "new", id: panel.id });
        else
          await panelCommand({
            op: "configure",
            id: panel.id,
            settings: { chat_id: thread.id },
          });
      } catch (e) {
        await panelCommand({ op: "remove", id: panel.id });
        throw e;
      }
      await mutate("/api/user/agents");
    } else if (name === "attach") picker.current?.click();
    else if (name === "files" || name === "skills") {
      edit(name === "files" ? "@" : "$");
      field.current?.focus();
      return;
    } else if (name === "plan") {
      setMode((v) => (v === "plan" ? "default" : "plan"));
    } else if (name === "status") {
      message = [
        settings.cwd,
        selectedModel,
        selectedEffort,
        usage,
        busy ? "Working" : "Idle",
      ]
        .filter(Boolean)
        .join(" · ");
    } else if (name === "queue") {
      if (args) {
        setQueue((q) => [...q, { text: args, files: submitted.files }]);
        setDraft(blank);
      } else {
        edit("/queue ");
      }
      return;
    } else if (name === "goal" && !args) {
      edit("/goal ");
      return;
    } else if (name === "speak") {
      const reply = latestMessageText(getTurns(), "agentMessage");
      if (reply && window.speechSynthesis) {
        speechSynthesis.cancel();
        speechSynthesis.speak(new SpeechSynthesisUtterance(reply));
      }
    } else if (name === "mcp") {
      const result = await rpc<{ data: { name: string }[] }>("mcp");
      message =
        result.data.map((s) => s.name).join(", ") ||
        "No connected MCP servers.";
    } else if (name === "goal" || name === "compact") {
      await rpc(name, { objective: args });
      message = name === "goal" ? "Goal set" : "Compacting…";
    }
    // A delayed reply must not replace newer input or its command result.
    if (composer.flushInput() !== submitted) return;
    setDraft({ ...submitted, text: "" });
    if (message) setNotice(message);
  }
  function choose(i: number) {
    if (slash) {
      command(choices[i].slice(1)).catch((e) => onError(e.message));
      return;
    }
    const item = resources[i];
    if (!item) return;
    if (item.kind === "chat") {
      setDismissed(true);
      const original = composer.flushInput().text;
      rpc<{ text: string }>("quoteChat", { id: item.path })
        .then((result) => {
          setDraft((old) => ({
            ...old,
            text:
              old.text === original
                ? old.text.slice(0, old.text.length - query.length - 1)
                : old.text,
            files: [...old.files, { ...item, excerpt: result.text }],
          }));
        })
        .catch((e) => onError(e.message));
      return;
    }
    setDraft((old) => ({
      ...old,
      text: old.text.slice(0, old.text.length - query.length - 1),
      files: [...old.files, item],
    }));
    setDismissed(true);
    field.current?.focus();
  }
  async function submit(value = composer.flushInput()) {
    if (sending || (!value.text.trim() && !value.files.length)) return;
    const instruction = value.text.match(/^\/(\w+)(?:\s+([\s\S]*))?$/);
    if (instruction && commands.includes(instruction[1])) {
      await command(instruction[1], instruction[2]?.trim());
      return;
    }
    if (busy && !turnId) {
      onError("Wait for the active turn or queue this message.");
      return;
    }
    if (await deliver(value, turnId))
      setDraft((old) => (old === value ? blank : old));
  }
  function closeDrafts() {
    setSection(null);
    field.current?.focus({ preventScroll: true });
  }
  const action = (
    label: string,
    icon: React.ReactNode,
    click: () => void,
    disabled = false,
  ) => (
    <button
      type="button"
      className={iconButton}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={click}
    >
      {icon}
    </button>
  );
  return (
    <div
      data-agent-input-border=""
      className={`${styles.composer} relative min-w-0 text-xs`}
      onKeyDown={(e) => {
        if (
          e.key === "Escape" &&
          !e.nativeEvent.isComposing &&
          (section || selector || notice || (choices.length && !dismissed))
        ) {
          e.preventDefault();
          e.stopPropagation();
          setSection(null);
          setSelector(null);
          setNotice("");
          setDismissed(true);
          return;
        }
        const shortcut = chatControlShortcut(e.nativeEvent, {
          model: selectedModel,
          reasoningEffort: selectedEffort,
          models: shortcutModels,
        });
        if (shortcut) {
          e.preventDefault();
          e.stopPropagation();
          if (shortcut.value) {
            if (shortcut.mode === "model") changeModel(shortcut.value);
            else setEffort(shortcut.value);
          }
          return;
        }
      }}
    >
      {notice && (
        <div ref={noticeRef} role="status" className={styles.notice}>
          <span>{notice}</span>
          <button
            type="button"
            aria-label="Dismiss status"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setNotice("")}
          >
            <X size={12} />
          </button>
        </div>
      )}
      {queue.map((item, i) => (
        <div key={i} className="flex items-center gap-1 border-b px-1">
          <ListEnd size={13} />
          <span className="min-w-0 flex-1 truncate">
            {item.text || item.files[0]?.name}
          </span>
          {action(
            "Edit queued message",
            <Pencil size={12} />,
            () => {
              const current = composer.flushInput();
              setQueue((q) =>
                q.flatMap((v) =>
                  v === item
                    ? current.text || current.files.length
                      ? [current]
                      : []
                    : [v],
                ),
              );
              setDraft(item);
            },
            sending,
          )}
          {action(
            "Remove queued message",
            <Trash2 size={12} />,
            () => setQueue((q) => q.filter((v) => v !== item)),
            sending,
          )}
        </div>
      ))}
      {queue.length > 0 && paused && (
        <button
          type="button"
          className={textButton}
          onClick={() => {
            if (!busy)
              deliver(queue[0]).then((ok) => {
                if (ok) {
                  setQueue((q) => q.slice(1));
                  setPaused(false);
                }
              });
          }}
        >
          Resume queue
        </button>
      )}
      {active && restored && (
        <TranscriptQuote
          transcript={transcript}
          onQuote={(text) => insert(`> ${text.replaceAll("\n", "\n> ")}\n\n`)}
        />
      )}
      {draft.files.length > 0 && (
        <div className="flex flex-wrap gap-1 px-2 pt-1">
          {draft.files.map((f, i) => (
            <button
              type="button"
              key={i}
              title={`Remove ${f.name}`}
              className="inline-flex max-w-full items-center gap-1 rounded bg-muted px-1.5 py-0.5"
              onClick={() =>
                setDraft((d) => ({
                  ...d,
                  files: d.files.filter((_, idx) => idx !== i),
                }))
              }
            >
              <span className="truncate">{f.name}</span>
              <X size={11} />
            </button>
          ))}
        </div>
      )}
      {section === "create" && (
        <div className="flex flex-wrap gap-1 border-b">
          {[
            "image",
            "diagram",
            "interactive chart",
            "document",
            "spreadsheet",
            "presentation",
            "site",
          ].map((kind) => (
            <button
              type="button"
              key={kind}
              className={textButton}
              onClick={() => {
                edit(
                  "Create " +
                    (/^[aeiou]/.test(kind) ? "an " : "a ") +
                    kind +
                    " ",
                );
                setSection(null);
                field.current?.focus();
              }}
            >
              {kind}
            </button>
          ))}
        </div>
      )}
      {section === "apps" && (
        <div className="flex max-h-32 flex-wrap gap-1 overflow-y-auto border-b">
          {apps.length
            ? apps.map((a) => (
                <button
                  type="button"
                  key={a.path}
                  className={textButton}
                  onClick={() => {
                    setDraft((d) => ({ ...d, files: [...d.files, a] }));
                    setSection(null);
                  }}
                >
                  {a.name}
                </button>
              ))
            : "No connected apps available."}
        </div>
      )}
      <div
        className={section === "attach" ? "flex flex-wrap border-b" : "hidden"}
      >
        <CodexVoice
          record
          events={voiceEvents}
          enabled={connected && active}
          rpc={rpc}
          onError={onError}
          onAdd={(file) => addFiles([file])}
        />
        <CodexVoice
          events={voiceEvents}
          enabled={connected && active}
          rpc={rpc}
          onError={onError}
          onAdd={(file) => addFiles([file])}
        />
        <VoiceInput
          onInsert={(text) => insert(text)}
          onSend={(text) => {
            const current = composer.flushInput();
            const value = {
              ...current,
              text: [current.text, text].filter(Boolean).join(" "),
            };
            setDraft(value);
            submit(value).catch((err) => onError(err.message));
          }}
        />
        <button
          type="button"
          className={textButton}
          onClick={() => picker.current?.click()}
        >
          Files and images
        </button>
        <button
          type="button"
          className={textButton}
          onClick={() => {
            setSection(null);
            edit(`${composer.flushInput().text} @`);
            field.current?.focus();
          }}
        >
          Workspace files and folders
        </button>
        <button
          type="button"
          className={textButton}
          onClick={() => setSection("sketch")}
        >
          Sketch or screenshot
        </button>
      </div>
      {section === "sketch" && (
        <VisualAttachment
          onAdd={(file) => addFiles([file])}
          onError={onError}
        />
      )}
      <input
        type="file"
        multiple
        hidden
        ref={picker}
        onChange={(e) => {
          addFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      {choices.length > 0 && !dismissed && (
        <div
          role="listbox"
          aria-label="Composer suggestions"
          className="max-h-36 overflow-auto border-b"
        >
          {choices.map((name, i) => (
            <button
              key={i}
              type="button"
              role="option"
              aria-selected={i === selection}
              className={
                "block w-full truncate " +
                textButton +
                (i === selection ? " bg-muted" : "")
              }
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(i)}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      {predict && prediction && inputMode === "empty" && (
        <button
          type="button"
          className="block w-full truncate px-2 text-left text-muted-foreground"
          title={prediction}
          onClick={() => edit(prediction)}
        >
          {prediction} · Tab
        </button>
      )}
      <textarea
        ref={field}
        aria-label="Message Codex"
        data-agent-input
        disabled={!restored}
        placeholder="Message Codex"
        maxLength={32_000}
        className={styles.input}
        rows={1}
        onChange={(e) => {
          const input = e.currentTarget;
          composer.stageInput(input);
          const next = promptMode(input.value);
          if (next !== inputMode) setInputMode(next);
          if (notice) setNotice("");
          if (dismissed) setDismissed(false);
          if (highlight) setHighlight(0);
        }}
        onBlur={composer.flushInput}
        onPaste={(e) => {
          const pasted = e.clipboardData.getData("text/plain");
          if (!e.clipboardData.files.length && pasted.length > 12_000) {
            e.preventDefault();
            addFiles([
              new File([pasted], "Pasted text.txt", { type: "text/plain" }),
            ]);
            return;
          }
          const files = Array.from(e.clipboardData.files);
          if (files.length) {
            e.preventDefault();
            addFiles(files);
          }
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (
            e.key === "Tab" &&
            !e.shiftKey &&
            predict &&
            prediction &&
            !e.currentTarget.value
          ) {
            e.preventDefault();
            edit(prediction);
            return;
          }
          if (
            choices.length &&
            !dismissed &&
            ["ArrowUp", "ArrowDown", "Enter", "Tab"].includes(e.key) &&
            !e.shiftKey
          ) {
            e.preventDefault();
            if (e.key === "ArrowUp" || e.key === "ArrowDown")
              setHighlight(
                (selection + (e.key === "ArrowUp" ? -1 : 1) + choices.length) %
                  choices.length,
              );
            else choose(selection);
            return;
          }
          if (e.key === "ArrowUp" && !e.currentTarget.value) {
            const last =
              lastSubmission.current ||
              latestMessageText(getTurns(), "userMessage");
            if (last) {
              e.preventDefault();
              edit(last);
            }
            return;
          }
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (e.ctrlKey && busy) enqueue();
            else submit().catch((err) => onError(err.message));
          }
        }}
      />
      <div className={styles.footer}>
        {selectors}
        <div className={styles.actions}>
          {earlier.length > 0 && (
            <Popover
              open={section === "drafts"}
              onOpenChange={(open) => setSection(open ? "drafts" : null)}
            >
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={iconButton}
                  aria-label="Earlier drafts"
                  title={`Earlier drafts (${earlier.length})`}
                >
                  <History size={15} />
                </button>
              </PopoverTrigger>
              <PopoverContent
                aria-label="Earlier drafts"
                side="top"
                align="end"
                collisionPadding={8}
                onCloseAutoFocus={(e) => e.preventDefault()}
                onEscapeKeyDown={closeDrafts}
                className={`${styles.draftMenu} rounded-xl border-input bg-popover p-1 text-popover-foreground dark:border-input dark:text-popover-foreground`}
              >
                <div className="flex items-center justify-between px-2 py-1.5 text-xs font-medium text-muted-foreground">
                  Earlier drafts <span>{earlier.length}</span>
                </div>
                <div className="min-h-0 overflow-y-auto overscroll-contain">
                  {earlier.toReversed().map((text) => (
                    <div
                      key={text}
                      className="flex items-center rounded-lg hover:bg-muted focus-within:bg-muted"
                    >
                      <button
                        type="button"
                        title={text}
                        className="min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left text-xs leading-4"
                        onClick={() => {
                          composer.restoreEarlier(text);
                          closeDrafts();
                        }}
                      >
                        <span className="line-clamp-2 [overflow-wrap:anywhere]">
                          {text}
                        </span>
                      </button>
                      {action(
                        "Discard earlier draft",
                        <X size={14} className="text-muted-foreground" />,
                        () => {
                          composer.discardEarlier(text);
                          if (earlier.length === 1) closeDrafts();
                        },
                      )}
                    </div>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          )}
          {action("Add attachments", <Paperclip size={15} />, () =>
            setSection(section === "attach" ? null : "attach"),
          )}
          <Popover
            open={section === "settings"}
            onOpenChange={(open) => setSection(open ? "settings" : null)}
          >
            <PopoverTrigger asChild>
              <button
                type="button"
                className={iconButton}
                aria-label="Composer settings"
                title="Composer settings"
              >
                <Settings2 size={15} />
              </button>
            </PopoverTrigger>
            <PopoverContent
              aria-label="Composer settings"
              side="top"
              align="end"
              collisionPadding={8}
              className={styles.settingsMenu}
            >
              <div className={styles.settingsHeading}>Composer settings</div>
              <label className={styles.settingRow}>
                <span>Approvals</span>
                <select
                  aria-label="Approval policy"
                  value={approvalPolicy}
                  onChange={(e) => setApprovalPolicy(e.target.value)}
                >
                  <option value="">Thread default</option>
                  <option value="on-request">Ask when needed</option>
                  <option value="untrusted">Ask for untrusted commands</option>
                </select>
              </label>
              {!!catalog?.serviceTiers?.length && (
                <label className={styles.settingRow}>
                  <span>Service tier</span>
                  <select
                    aria-label="Service tier"
                    value={tier}
                    onChange={(e) => setTier(e.target.value)}
                  >
                    <option value="">Default</option>
                    {catalog.serviceTiers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label
                htmlFor={`${settingId}-Plan`}
                className={styles.settingRow}
              >
                <span>Plan mode</span>
                <Switch
                  size="sm"
                  id={`${settingId}-Plan`}
                  aria-label="Plan mode"
                  checked={mode === "plan"}
                  onCheckedChange={(on) => setMode(on ? "plan" : "default")}
                />
              </label>
              <label
                htmlFor={`${settingId}-Follow-up`}
                className={styles.settingRow}
              >
                <span>Follow-up predictions</span>
                <Switch
                  size="sm"
                  id={`${settingId}-Follow-up`}
                  aria-label="Follow-up predictions"
                  checked={predict}
                  onCheckedChange={(on) => {
                    setPredict(on);
                    try {
                      localStorage.setItem(
                        "1a2o.agent.predictions",
                        on ? "1" : "0",
                      );
                    } catch {}
                  }}
                />
              </label>
            </PopoverContent>
          </Popover>
          {mode === "plan" && (
            <span className="text-muted-foreground">Plan</span>
          )}
          {busy &&
            action(
              "Queue after current turn",
              <ListEnd size={15} />,
              enqueue,
              !hasContent,
            )}
          {action(
            busy ? "Steer Codex" : "Send to Codex",
            <ArrowUp size={16} />,
            () => submit().catch((e) => onError(e.message)),
            !connected || sending || !hasContent,
          )}
        </div>
      </div>
    </div>
  );
});

function fileData(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}
