"use client";
import { promptScope, scopeDescription } from "@/utils/automation/prompt-scope";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import useSWRImmutable from "swr/immutable";
import {
  ArrowLeft,
  ArrowRight,
  Play,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Clock3,
  Keyboard,
  LoaderCircle,
  MessageSquareText,
  Search,
  TextCursorInput,
  X,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
  focusDialogOnTouch,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  RuleHelp,
  StepName,
  TriggerName,
  ActionName,
} from "@/components/RuleHelp";
import {
  actionHelp,
  triggerHelp,
  orHelp,
  type stepHelp,
} from "@/utils/automation/rule-help";
import { cn } from "@/utils";
import { hotkeyTrigger } from "@/utils/automation/activation";
import { blankWorkflow, examples } from "@/utils/automation/examples";
import {
  findSamples,
  libraries,
  sampleCount,
  sampleFilters,
  sampleIndex,
  type SampleEntry,
  type SampleFilter,
} from "@/utils/automation/library/catalog";
import { copySample, type RuleSample } from "@/utils/automation/library/sample";
import type { EditorRule } from "@/utils/automation/rule-editor";
import {
  triggerDomain,
  domainNames,
  type Domain,
  type RuleAction,
  type Workflow,
} from "@/utils/automation/workspace";

type Props = {
  domain: Domain;
  mailboxId?: string;
  busy: boolean;
  missing: Workflow[];
  edit: (rule: EditorRule) => void;
};

export function useSampleRules(domain: Domain, enabled: boolean) {
  return useSWRImmutable(
    enabled ? ["rule-samples", domain] : null,
    libraries[domain],
  );
}

export function RuleLibrary({ domain, mailboxId, busy, missing, edit }: Props) {
  const [open, setOpen] = useState(false);
  const switching = useRef(false);
  const { data, error, mutate } = useSampleRules(domain, open);
  const choose = (rule: EditorRule) => {
    if (busy) return;
    switching.current = true;
    setOpen(false);
    edit(rule);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        switching.current = false;
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5 rounded-full"
          disabled={busy}
        >
          <BookOpen className="size-4" />
          Sample automations
          <span className="text-xs tabular-nums text-muted-foreground">
            {domain === "all" ? examples.all.length : sampleCount}
          </span>
        </Button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        data-slash-ignore=""
        onOpenAutoFocus={(event) => {
          focusDialogOnTouch(event);
          if (event.defaultPrevented) return;
          const search = (
            event.currentTarget as HTMLElement
          )?.querySelector<HTMLInputElement>('input[type="search"]');
          event.preventDefault();
          (search ?? (event.currentTarget as HTMLElement)).focus({
            preventScroll: true,
          });
        }}
        onCloseAutoFocus={(event) => {
          if (switching.current) event.preventDefault();
        }}
        className="h-[min(42rem,94dvh)] w-[calc(100%-1rem)] max-w-[58rem] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-xl border-border p-0 dark:border-border md:w-[calc(100%-2rem)]"
      >
        <header className="flex min-w-0 items-center gap-2 border-b py-2 pl-4 pr-12">
          <DialogTitle className="flex-1 text-base">
            Sample automations · {domainNames[domain]}
          </DialogTitle>
          <QuickExamples domain={domain} missing={missing} choose={choose} />
        </header>
        {data ? (
          <Browse
            key={domain}
            entries={data}
            busy={busy}
            mailboxId={mailboxId}
            onChoose={choose}
          />
        ) : (
          <div
            className="grid place-content-center justify-items-center gap-3 text-sm text-muted-foreground"
            role="status"
          >
            {error ? (
              <>
                Samples couldn’t load.
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => mutate().catch(() => {})}
                >
                  Try again
                </Button>
              </>
            ) : (
              <LoaderCircle
                className="size-5 animate-spin"
                aria-label="Loading samples"
              />
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Browse({
  entries,
  mailboxId,
  onChoose,
  busy,
}: {
  entries: RuleSample[];
  mailboxId?: string;
  onChoose: Props["edit"];
  busy: boolean;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<SampleFilter>("All");
  const [index, setIndex] = useState(0);
  const [details, setDetails] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const all = useMemo(() => sampleIndex(entries), [entries]);
  const rows = useMemo(
    () => findSamples(all, filter, query),
    [all, filter, query],
  );
  const selected = rows[index];
  const missingMailbox =
    selected?.sample.trigger === "mail.inbox" && !mailboxId;
  useEffect(() => {
    const dialog = search.current?.closest('[role="dialog"]');
    if (
      document.activeElement === dialog &&
      !window.matchMedia?.("(hover: none)").matches
    )
      search.current?.focus({ preventScroll: true });
  }, []);

  function reset() {
    setIndex(0);
    if (list.current) list.current.scrollTop = 0;
  }
  function focusRow(position: number, focus = true) {
    const row = list.current?.children[position]?.querySelector("button");
    if (focus) row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  }
  function select(position: number) {
    setIndex(position);
    setDetails(true);
    requestAnimationFrame(() => {
      if (back.current?.offsetWidth)
        back.current.focus({ preventScroll: true });
    });
  }
  function move(event: KeyboardEvent, position: number) {
    if (!rows.length || event.nativeEvent.isComposing) return;
    const typing = event.target === search.current;
    if (event.key === "Enter" && typing) {
      event.preventDefault();
      if (!event.repeat) {
        select(position);
        focusRow(position);
      }
      return;
    }
    let next = position;
    if (event.key === "ArrowDown") next++;
    else if (event.key === "ArrowUp") next--;
    else if (!typing && event.key === "Home") next = 0;
    else if (!typing && event.key === "End") next = rows.length - 1;
    else return;
    event.preventDefault();
    next = Math.max(0, Math.min(rows.length - 1, next));
    setIndex(next);
    focusRow(next, !typing);
  }
  return (
    <div className="grid min-h-0 min-w-0 md:grid-cols-[44%_minmax(0,1fr)]">
      <section
        className={cn(
          "flex min-h-0 min-w-0 flex-col md:border-r",
          details && "max-md:hidden",
        )}
      >
        <div className="space-y-2 px-3 pb-2 pt-3">
          <div className="flex h-10 items-center gap-2 rounded-lg border bg-muted/40 px-2.5 focus-within:border-foreground/40">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              ref={search}
              type="search"
              aria-label="Search samples"
              placeholder="Search samples"
              className="min-w-0 flex-1 border-0 bg-transparent p-0 text-sm outline-none placeholder:text-muted-foreground focus:border-0 focus:ring-0 [&::-webkit-search-cancel-button]:hidden"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                reset();
              }}
              onKeyDown={(e) => move(e, index)}
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                className="grid size-7 shrink-0 place-items-center rounded-md hover:bg-muted"
                onClick={() => {
                  setQuery("");
                  reset();
                  search.current?.focus();
                }}
              >
                <X className="size-3.5" />
              </button>
            )}
            <span
              role="status"
              className="text-xs tabular-nums text-muted-foreground"
            >
              {rows.length}
              <span className="sr-only"> results</span>
            </span>
          </div>
          <div className="flex gap-0.5 overflow-x-auto text-xs [scrollbar-width:thin]">
            {sampleFilters.map((value) => (
              <button
                type="button"
                key={value}
                aria-pressed={filter === value}
                className={cn(
                  "h-8 shrink-0 rounded-md px-2.5 font-medium max-[390px]:px-1.5",
                  filter === value
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                )}
                onClick={() => {
                  setFilter(value);
                  reset();
                }}
              >
                {value}
              </button>
            ))}
          </div>
        </div>
        <ol
          ref={list}
          aria-label="Ranked examples"
          className="min-h-0 flex-1 space-y-px overflow-y-auto overscroll-contain px-2 pb-2 [scrollbar-width:thin]"
        >
          {rows.map((entry, position) => {
            const active = index === position;
            const summary = [
              entry.trigger,
              entry.timer && "Timer",
              entry.actions.join(" + "),
            ]
              .filter(Boolean)
              .join(" · ");
            const detail = [
              triggerHelp(entry.sample.trigger, entry.sample),
              entry.timer &&
                (entry.sample.schedule?.anchor === "now"
                  ? `The timer waits ${duration(entry.sample.schedule.offset)} before running the actions.`
                  : `The actions run when the timer fires (${entry.timer}).`),
              ...entry.sample.actions.map((a) => actionHelp[a.kind]),
            ]
              .filter(Boolean)
              .join("\n");
            return (
              <li key={entry.rank}>
                <RuleHelp
                  label={summary}
                  detail={detail}
                  tabIndex={active ? 0 : -1}
                  className={cn(
                    "flex w-full gap-0 rounded-lg pr-2.5",
                    active
                      ? "focus-within:bg-muted md:bg-muted"
                      : "hover:bg-muted/50",
                  )}
                >
                  <button
                    type="button"
                    aria-current={active ? "true" : undefined}
                    tabIndex={active ? 0 : -1}
                    onKeyDown={(event) => move(event, position)}
                    onClick={() => select(position)}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-2.5 text-left focus-visible:outline-offset-[-2px]"
                  >
                    <span className="w-6 shrink-0 self-start pt-0.5 text-center text-xs tabular-nums text-muted-foreground">
                      {entry.rank}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium leading-5">
                        {entry.sample.name}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {summary}
                      </span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground md:hidden" />
                  </button>
                </RuleHelp>
              </li>
            );
          })}
          {!selected && (
            <li className="grid justify-items-center gap-2 py-8 text-sm text-muted-foreground">
              No matching samples
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setQuery("");
                  setFilter("All");
                  reset();
                  search.current?.focus();
                }}
              >
                Clear filters
              </Button>
            </li>
          )}
        </ol>
      </section>
      <section
        className={cn(
          "flex min-h-0 min-w-0 flex-col",
          !details && "max-md:hidden",
        )}
      >
        <button
          type="button"
          ref={back}
          className="flex w-fit items-center gap-1.5 px-4 py-3 text-sm text-muted-foreground md:hidden"
          onClick={() => {
            setDetails(false);
            requestAnimationFrame(() => focusRow(index));
          }}
        >
          <ArrowLeft className="size-4" /> Samples
        </button>
        {selected ? (
          <>
            <Preview key={selected.rank} entry={selected} />
            <div className="flex shrink-0 items-center justify-end gap-3 border-t px-4 py-3 md:px-6">
              {missingMailbox && (
                <p
                  role="status"
                  className="mr-auto text-xs text-muted-foreground"
                >
                  Select an inbox to use this sample.
                </p>
              )}
              <Button
                size="sm"
                disabled={busy || missingMailbox}
                onClick={() => onChoose(copySample(selected.sample, mailboxId))}
                className="gap-2 rounded-full bg-foreground px-4 text-background hover:bg-foreground/90 dark:bg-foreground dark:hover:bg-foreground/90"
              >
                Use sample <ArrowRight className="size-4" />
              </Button>
            </div>
          </>
        ) : (
          <div className="grid h-full place-items-center bg-muted/15">
            <BookOpen className="size-12 text-muted-foreground/30" />
          </div>
        )}
      </section>
    </div>
  );
}

function Preview({ entry }: { entry: SampleEntry }) {
  const { rank, sample, groups, timer, actions } = entry;
  const triggerIcon = hotkeyTrigger(sample.trigger)
    ? Keyboard
    : sample.command
      ? TextCursorInput
      : Zap;
  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 pb-5 pt-1 text-sm [overflow-wrap:anywhere] [scrollbar-width:thin] md:px-6 md:pt-5">
      <div>
        <p className="mb-1 text-xs font-medium text-muted-foreground">
          #{rank} in {domainNames[triggerDomain(sample.trigger)]}
        </p>
        <h3 className="text-lg font-semibold leading-6 tracking-tight">
          {sample.name}
        </h3>
      </div>
      <Step icon={triggerIcon} label="Trigger">
        {groups.map((group, index) => (
          <div key={`${group.trigger}-${index}`} className="space-y-1">
            {index > 0 && (
              <div className="text-xs font-medium text-muted-foreground">
                <RuleHelp label="OR" detail={orHelp} />
              </div>
            )}
            <TriggerName
              trigger={groups.length === 1 ? sample.trigger : group.trigger}
              rule={groups.length === 1 ? sample : undefined}
              label={group.label}
              className={sample.command ? "font-mono" : undefined}
            />
            {group.conditions && (
              <p className="text-muted-foreground">{group.conditions}</p>
            )}
          </div>
        ))}
        {timer && (
          <div className="mt-1 flex items-center gap-1.5">
            <Clock3 className="size-3.5 shrink-0" />
            <ActionName
              action={{ kind: "general.timer" }}
              label={
                sample.schedule?.anchor === "now"
                  ? `${duration(sample.schedule.offset)} later`
                  : timer
              }
            />
          </div>
        )}
      </Step>
      <Step icon={MessageSquareText} label="Prompt">
        {sample.prompt ?? (
          <span className="text-muted-foreground">
            {groups.some((group) => group.trigger === "tasks.analysis")
              ? "Uses the task analysis prompt"
              : "No AI needed"}
          </span>
        )}
        {sample.prompt && (
          <p className="mt-1 text-xs text-muted-foreground">
            Context ·{" "}
            {scopeDescription(
              promptScope(triggerDomain(sample.trigger), sample),
            )}
          </p>
        )}
      </Step>
      <Step icon={Play} label={actions.length > 1 ? "Actions" : "Action"}>
        {sample.actions.map((action, i) => (
          <div key={action.kind} className="space-y-1">
            <ActionName action={action} label={actions[i]} />
            <ActionDetails
              action={action}
              source={triggerDomain(sample.trigger)}
            />
          </div>
        ))}
      </Step>
      <div className="rounded-xl bg-muted/55 px-4 py-3">
        <div className="mb-1 text-xs font-medium text-muted-foreground">
          {sample.asArgument
            ? "Try typing"
            : sample.historyLimit
              ? "Sample conversation"
              : "Sample input"}
        </div>
        <p className="whitespace-pre-wrap">
          {sample.asArgument && (
            <span className="font-mono">{sample.command} </span>
          )}
          {sample.example}
        </p>
      </div>
    </div>
  );
}

function ActionDetails({
  action,
  source,
}: {
  action: RuleAction;
  source: Domain;
}) {
  const delay = action.minutes ? duration(action.minutes) : undefined;
  return (
    <div className="space-y-1 whitespace-pre-wrap text-[13px] leading-5 text-muted-foreground">
      {action.title && action.title !== "{title}" && <p>{action.title}</p>}
      {action.text && action.text !== "{text}" && <p>{action.text}</p>}
      {action.kind === "tasks.create" && (
        <p>
          {action.priority === "urgent"
            ? "Urgent"
            : action.priority === "unimportant"
              ? "Low priority"
              : "Important"}
          {delay && ` · Due in ${delay}`}
        </p>
      )}
      {action.kind === "messages.later" && delay && (
        <p>In {delay} · Review before scheduling</p>
      )}
      {action.kind === "calendars.event" && (
        <p>
          {source === "calendars"
            ? delay
              ? `${delay} after the event starts`
              : "At the event start"
            : source === "tasks"
              ? delay
                ? `${delay} after the deadline`
                : "At the task deadline"
              : delay
                ? `In ${delay}`
                : "Now"}{" "}
          · {duration(action.duration ?? 30)} · Review before adding
        </p>
      )}
    </div>
  );
}

function duration(minutes: number) {
  const [amount, unit] =
    minutes % 1440 === 0
      ? [minutes / 1440, "day"]
      : minutes % 60 === 0
        ? [minutes / 60, "hour"]
        : [minutes, "minute"];
  return `${amount} ${unit}${amount === 1 ? "" : "s"}`;
}

function Step({
  label,
  icon: Icon,
  children,
}: {
  label: keyof typeof stepHelp | "Actions";
  icon: typeof Zap;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <h4 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon className="size-3.5" />
        <StepName name={label} />
      </h4>
      <div className="space-y-1.5 leading-5">{children}</div>
    </div>
  );
}

function QuickExamples({
  domain,
  missing,
  choose,
}: Pick<Props, "domain" | "missing"> & { choose: Props["edit"] }) {
  const available = missing.filter((d) => !d.actions.some((a) => a.timer));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghostMuted" size="sm" className="gap-1.5 text-xs">
          More <ChevronDown className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="max-h-[min(70dvh,26rem)] max-w-[calc(100vw-2rem)] overflow-y-auto"
      >
        <DropdownMenuLabel>Quick examples</DropdownMenuLabel>
        {examples[domain].map((example) => (
          <DropdownMenuItem
            key={example.name}
            onSelect={() => choose(blankWorkflow(domain, example))}
          >
            {example.name}
          </DropdownMenuItem>
        ))}
        {available.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Restore defaults</DropdownMenuLabel>
            {available.map((d) => {
              const setup = d.timerId
                ? missing.find((r) =>
                    r.actions.some((a) => a.timer?.id === d.timerId),
                  )
                : undefined;
              return (
                <DropdownMenuItem
                  key={d.id}
                  onSelect={() => choose({ ...d, setup })}
                >
                  Restore {d.name}
                  {d.command ? ` · ${d.command}` : ""}
                </DropdownMenuItem>
              );
            })}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
