"use client";

import * as React from "react";
import { useAtomValue, useSetAtom } from "jotai";
import {
  buildShortcutPaletteCommands,
  type ShortcutHandlers,
} from "@/lib/shortcuts/registry";
import {
  commandDialogAtom,
  mailCommandContextAtom,
  senderCommandContextAtom,
} from "@/store/command-palette";
import {
  Loader2Icon,
  MessageSquarePlusIcon,
  MonitorIcon,
  MoonIcon,
  SunIcon,
  UsersIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { buildMailCommandPalette } from "@/app/(app)/[emailAccountId]/mail/mail-command-palette";
import { buildSnoozeCommandPalette } from "@/app/(app)/[emailAccountId]/mail/snooze-command-palette";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { useCommandPaletteCommands } from "@/hooks/useCommandPaletteCommands";
import { fuzzySearch } from "@/lib/commands/fuzzy-search";
import type { Command, CommandSection } from "@/lib/commands/types";
import { AccountCommandList } from "@/components/AccountCommandList";
import { trackMailAction } from "@/utils/analytics/mail-usage";

const SECTION_ORDER: CommandSection[] = [
  "actions",
  "navigation",
  "rules",
  "accounts",
  "settings",
];

const SECTION_LABELS: Record<CommandSection, string> = {
  actions: "Actions",
  navigation: "Navigation",
  rules: "Automation",
  accounts: "Switch Account",
  settings: "Settings",
};

/** Still shown in ⌘K when a conversation is selected and mail actions take over. */
const ALWAYS_VISIBLE_SHORTCUT_COMMANDS = new Set(["compose", "help"]);

export function CommandMenu({
  initialPage,
  feedbackEnabled,
  shortcutHandlers,
  sidePanelOpen,
}: {
  initialPage: "root" | "snooze";
  feedbackEnabled: boolean;
  shortcutHandlers: ShortcutHandlers;
  sidePanelOpen: boolean;
}) {
  const setDialog = useSetAtom(commandDialogAtom);
  const selection = useAtomValue(mailCommandContextAtom);
  const sender = useAtomValue(senderCommandContextAtom);
  const mailCommandContext = sidePanelOpen ? null : selection;
  const target = mailCommandContext?.target;
  const senderCommandContext =
    target &&
    target.emailAccountId === sender?.emailAccountId &&
    target.threadId === sender.threadId
      ? sender
      : null;
  const [activePage, setPage] = React.useState<"root" | "snooze" | "accounts">(
    initialPage,
  );
  const [search, setSearch] = React.useState("");
  const page =
    activePage === "snooze" && !mailCommandContext?.actions.snooze
      ? "root"
      : activePage;
  const { setTheme } = useTheme();

  const { commands, isLoading } = useCommandPaletteCommands({
    enabled: !mailCommandContext,
  });
  const shortcutCommands = buildShortcutPaletteCommands(shortcutHandlers);
  const mailCommands = mailCommandContext
    ? buildMailCommandPalette({
        ...mailCommandContext,
        ...senderCommandContext,
        actions: {
          ...mailCommandContext.actions,
          openSnooze: mailCommandContext.actions.snooze
            ? () => setPage("snooze")
            : undefined,
          toggleAutoArchive: senderCommandContext?.toggleAutoArchive,
          unsubscribe: senderCommandContext?.unsubscribe,
        },
      })
    : [];

  let allCommands: Command[];
  if (page === "snooze" && mailCommandContext?.actions.snooze) {
    allCommands = buildSnoozeCommandPalette({
      onSnooze: mailCommandContext.actions.snooze,
      query: search,
    });
  } else {
    const actionCommands = mailCommandContext
      ? [
          ...mailCommands,
          ...shortcutCommands.filter((command) =>
            ALWAYS_VISIBLE_SHORTCUT_COMMANDS.has(command.id),
          ),
        ]
      : shortcutCommands;
    const themeCommands: Command[] = [
      { theme: "dark", label: "Dark", icon: MoonIcon },
      { theme: "light", label: "Light", icon: SunIcon },
      { theme: "system", label: "System", icon: MonitorIcon },
    ].map(({ theme, label, icon }) => ({
      id: `theme-${theme}`,
      label: `Set Theme: ${label}`,
      icon,
      section: "settings",
      keywords: ["theme", "appearance", "mode", theme],
      action: () => setTheme(theme),
    }));
    allCommands = [
      ...actionCommands,
      {
        id: "switch-accounts",
        label: "Switch accounts",
        icon: UsersIcon,
        section: "accounts",
        keywords: ["switch", "accounts", "email", "inbox"],
        closeOnSelect: false,
        action: () => setPage("accounts"),
      },
      ...commands,
      ...themeCommands,
    ];
    if (feedbackEnabled) {
      allCommands.push({
        id: "send-feedback",
        label: "Send feedback",
        icon: MessageSquarePlusIcon,
        section: "settings",
        keywords: ["feedback", "bug", "report", "suggestion", "idea"],
        action: () => setDialog("feedback"),
      });
    }
  }

  const filteredCommands =
    page === "snooze" || !search.trim()
      ? allCommands
      : fuzzySearch(search, allCommands);
  const groupedCommands = groupCommands(filteredCommands);

  const executeCommand = (command: Command) => {
    if (command.disabled) return;
    setSearch("");
    if (command.closeOnSelect !== false) {
      setDialog(null);
    }
    command.action();
    trackMailAction({ action: command.id, source: "palette" });
  };

  const handleOpenChange = (isOpen: boolean) => {
    if (!isOpen) setDialog(null);
  };

  return (
    <CommandDialog
      open
      onOpenChange={handleOpenChange}
      onEscapeKeyDown={(event) => {
        if (page === "root") return;
        event.preventDefault();
        setPage("root");
        setSearch("");
      }}
      commandProps={{
        // Disable cmdk's built-in filter since we use custom fuzzy search.
        shouldFilter: false,
        onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => {
          if (event.key !== "Escape") event.stopPropagation();
        },
      }}
    >
      <CommandInput
        key={page}
        autoFocus
        placeholder={
          {
            root: "Type a command or search...",
            snooze: "When should it return? Try Friday at 3pm",
            accounts: "Search accounts...",
          }[page]
        }
        value={search}
        onValueChange={setSearch}
      />
      <CommandList>
        {page === "accounts" ? (
          <AccountCommandList
            search={search}
            onClose={() => handleOpenChange(false)}
            onBack={() => {
              setPage("root");
              setSearch("");
            }}
          />
        ) : isLoading ? (
          <div className="flex items-center justify-center py-6">
            <Loader2Icon className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            <CommandEmpty>
              {page === "snooze"
                ? "Try a date like tomorrow at 3pm."
                : "No results found."}
            </CommandEmpty>
            {SECTION_ORDER.map((section, index) => {
              const sectionCommands = groupedCommands[section];
              if (sectionCommands.length === 0) return null;

              const showSeparator =
                index > 0 &&
                SECTION_ORDER.slice(0, index).some(
                  (s) => groupedCommands[s].length > 0,
                );

              return (
                <React.Fragment key={section}>
                  {showSeparator && <CommandSeparator />}
                  <CommandGroup
                    heading={
                      page === "snooze" && section === "actions"
                        ? "Snooze until"
                        : SECTION_LABELS[section]
                    }
                  >
                    {sectionCommands.map((command) => (
                      <CommandItem
                        key={command.id}
                        value={`${command.id} ${command.label} ${command.keywords?.join(" ") || ""}`}
                        disabled={command.disabled}
                        onSelect={() => executeCommand(command)}
                      >
                        {command.icon && (
                          <command.icon className="mr-2 h-4 w-4" />
                        )}
                        <span className="flex-1">{command.label}</span>
                        {command.description && (
                          <span className="ml-3 shrink-0 text-xs text-muted-foreground">
                            {command.description}
                          </span>
                        )}
                        {command.shortcut && (
                          <CommandShortcut>{command.shortcut}</CommandShortcut>
                        )}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </React.Fragment>
              );
            })}
          </>
        )}
      </CommandList>
    </CommandDialog>
  );
}

function groupCommands(commands: Command[]) {
  const groups: Record<CommandSection, Command[]> = {
    actions: [],
    navigation: [],
    rules: [],
    accounts: [],
    settings: [],
  };

  for (const command of commands) groups[command.section].push(command);

  return groups;
}
