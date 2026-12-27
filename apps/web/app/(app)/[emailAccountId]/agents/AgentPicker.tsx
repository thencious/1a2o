"use client";

import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandInput,
  CommandItem,
  CommandList,
  CommandEmpty,
} from "@/components/ui/command";
import {
  PickerContent,
  Popover,
  PopoverTrigger,
} from "@/components/ui/popover";
import { AgentAvatar, type AgentPictures } from "./AgentAvatar";
import type { PickerAgent } from "./agent-identity";
import styles from "./agent-schedule.module.css";

type Props = {
  iconOnly?: boolean;
  schedule: boolean;
  open: boolean;
  busy: boolean;
  agents: PickerAgent[];
  pictures: AgentPictures;
  loading: boolean;
  loadError: boolean;
  error: string;
  onRefresh: () => void;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
  onSelect: (agent?: PickerAgent) => void;
};

// Search human-readable fields only. Equal scores keep panel and recency order.
function filterAgent(_value: string, query: string, keywords?: string[]) {
  const text = keywords?.join(" ").toLowerCase() ?? "";
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
    ? 1
    : 0;
}

export function AgentPicker({
  iconOnly,
  schedule,
  open,
  busy,
  agents,
  pictures,
  loading,
  loadError,
  error,
  onRefresh,
  onOpenChange,
  onCloseAutoFocus,
  onSelect,
}: Props) {
  const label = schedule ? "New task" : "Add agent";
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={
            iconOnly
              ? "grid size-6 shrink-0 place-items-center rounded-md hover:bg-muted"
              : `workspace-primary ${styles.primary} ${styles.create}`
          }
          aria-label={label}
          title={label}
          disabled={busy}
          aria-busy={busy}
        >
          {iconOnly ? (
            <Plus className="size-4" />
          ) : (
            <>
              <Plus />{" "}
              <span>
                {busy
                  ? schedule
                    ? "Creating task…"
                    : "Opening agent…"
                  : label}
              </span>
            </>
          )}
        </button>
      </PopoverTrigger>
      <PickerContent
        onCloseAutoFocus={onCloseAutoFocus}
        data-agent-options=""
        aria-label="Choose an agent"
        align="end"
        sideOffset={6}
        collisionPadding={8}
        className="flex h-[min(36rem,78dvh)] w-[min(30rem,calc(100vw-16px))] flex-col rounded-2xl border-input bg-popover p-3 text-foreground shadow-lg"
      >
        <h2 className="mb-2 shrink-0 px-1 text-sm font-semibold">
          Choose an agent
        </h2>
        <Command
          label="Search agents"
          filter={filterAgent}
          className="min-h-0 flex-1 gap-2 bg-transparent text-foreground [&_[cmdk-input-wrapper]]:rounded-lg [&_[cmdk-input-wrapper]]:bg-field [&_[cmdk-input-wrapper]:focus-within]:border-ring [&_[cmdk-input-wrapper]]:border [&_[cmdk-input-wrapper]]:border-input"
        >
          <CommandInput
            aria-label="Search agents"
            placeholder="Search agents"
            disabled={busy}
            className="h-8 min-w-0 py-1"
          />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {loadError && (
            <div
              role="alert"
              className="flex items-center justify-between gap-1 text-sm text-destructive"
            >
              Could not refresh agents.
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onRefresh}
              >
                Retry
              </Button>
            </div>
          )}
          <CommandList className="max-h-none flex-1">
            <CommandItem
              value="new-agent"
              keywords={["New agent"]}
              disabled={busy}
              onSelect={() => onSelect()}
              className="mb-1.5 cursor-pointer gap-3 rounded-lg border border-foreground/20 bg-foreground/[0.08] ps-2 pe-3 py-2.5 font-semibold aria-selected:bg-foreground/[0.14] aria-selected:text-foreground"
            >
              <span className="inline-flex w-[38px] shrink-0 justify-center">
                <Plus className="size-[21px]" />
              </span>
              New agent
            </CommandItem>
            {agents.map((agent) => {
              const avatar = pictures.get(agent.id);
              return (
                <CommandItem
                  key={agent.id}
                  value={agent.id}
                  keywords={[
                    agent.title,
                    agent.cwd,
                    agent.model,
                    agent.effort ?? "",
                  ]}
                  disabled={busy}
                  onSelect={() => onSelect(agent)}
                  style={{ backgroundColor: pictures.surface(avatar) }}
                  className="mb-1.5 cursor-pointer gap-3 rounded-lg border border-foreground/10 p-2 pe-3 text-foreground last:mb-0 aria-selected:border-foreground/60 aria-selected:text-foreground"
                >
                  <AgentAvatar avatar={avatar} size={38} />
                  <span className="min-w-0 flex-1">
                    <span
                      className="block truncate font-medium"
                      title={agent.title}
                    >
                      {agent.title}
                    </span>
                    <span className="mt-0.5 flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                      {agent.cwd && (
                        <>
                          <span
                            className="min-w-0 truncate text-left"
                            dir="rtl"
                            title={agent.cwd}
                          >
                            <bdi dir="ltr">{agent.cwd}</bdi>
                          </span>
                          <span aria-hidden="true" className="shrink-0">
                            ·
                          </span>
                        </>
                      )}
                      <span className="inline-flex min-w-0 max-w-[64%] shrink-0 items-baseline gap-1">
                        <span
                          className="truncate"
                          title={agent.model || undefined}
                        >
                          {agent.model || "Default model"}
                        </span>
                        {agent.effort && (
                          <span className="shrink-0">/ {agent.effort}</span>
                        )}
                      </span>
                    </span>
                  </span>
                </CommandItem>
              );
            })}
            {loading && (
              <p role="status" className="p-3 text-sm text-muted-foreground">
                Loading agents…
              </p>
            )}
            {!loading && <CommandEmpty>No matching agents.</CommandEmpty>}
          </CommandList>
        </Command>
      </PickerContent>
    </Popover>
  );
}
