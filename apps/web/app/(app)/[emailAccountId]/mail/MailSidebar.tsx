"use client";

import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import Link from "next/link";
import {
  useRevealWorkspace,
  useVisibleWorkspacePathname,
  useWorkspaceHref,
  useWorkspacePrefetch,
} from "@/components/WorkspaceRetention";
import { ReorderableSidebarTabs } from "@/components/ReorderableSidebarTabs";
import { usePhoneAgents } from "@/hooks/useAndroidApp";
import { useNavigation } from "@/hooks/useAppNavigation";
import { useAttention } from "@/hooks/useAttention";
import type { AttentionTab } from "@/utils/attention/types";
import { getMailSidebarRowPresentation } from "@inboxzero/mail-ui/MailSidebarRow";
import {
  ArchiveIcon,
  BellIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  Clock3Icon,
  FileIcon,
  FolderIcon,
  InboxIcon,
  type LucideIcon,
  MegaphoneIcon,
  MessagesSquareIcon,
  HouseIcon,
  PlusIcon,
  SendIcon,
  SettingsIcon,
  ShieldAlertIcon,
  SparklesIcon,
  StarIcon,
  TagIcon,
  Trash2Icon,
  UserIcon,
  Users2Icon,
} from "lucide-react";
import type { MailboxLabelCount } from "@/utils/mail-engine/label-count-targets";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WorkspaceAlerts } from "@/components/workspace/WorkspaceAlerts";
import { AppSidebarHeader } from "@/components/AppSidebarHeader";
import { useSidebarGroups } from "@/components/SidebarTabNavigation";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { EmailLabel } from "@/providers/email-label-types";
import { GmailLabel } from "@/utils/gmail/label";
import { cn } from "@/utils";
import { useLabelColors } from "@/providers/LabelColorsProvider";
import { labelColorId, labelTones } from "@/utils/automation/label-colors";
import {
  isCustomLabelColor,
  LabelSwatch,
} from "@/components/workspace/LabelChip";
import { prefixPath } from "@/utils/path";
import type { OutlookFolder } from "@/utils/outlook/folders";
import { OUTLOOK_INBOX_SECTIONS } from "@/utils/outlook/inbox-sections";
import { getLabelTree, type SidebarLabel } from "./label-tree";
import { splitLabelsByListVisibility } from "./label-visibility";
import { getMailSidebarFolders } from "./outlook-folder-list";
import {
  MailboxItemContextMenu,
  type MailboxItemColorOption,
  type MailboxItem,
  type MailboxItemEdit,
} from "./MailboxItemContextMenu";

/** Where a sidebar row navigates. Mirrors the mail page's `?type=` query shape. */
export type MailNavTarget =
  | { kind: "type"; type: string }
  | { kind: "label"; labelId: string }
  | { kind: "folder"; folderId: string };

export type MailSidebarProps = {
  /** `?type=` of the current view — `inbox` when nothing is selected. */
  activeType: string | null;
  /** `?labelId=` of the current view, when a user label is open. */
  activeLabelId: string | null;
  /** `?folderId=` of the current view, when an Outlook folder is open. */
  activeFolderId: string | null;
  /** Builds the href for a row so the sidebar never owns routing. */
  hrefFor: (target: MailNavTarget) => string;
  /** Runs when a row navigates in place, including to the view already open. */
  onNavigate: () => void;
  labels: EmailLabel[];
  folders: OutlookFolder[];
  /** Keyed by provider label/folder id. Arrives after first paint; may be empty. */
  countsById: Map<string, MailboxLabelCount>;
  categories: MailCategory[];
  categoryHeading: string;
  labelsHeading: string;
  labelSingular: string;
  /** Builds the app section links in the shared sidebar header. */
  emailAccountId: string;
  foldersOnly?: boolean;
  onOpenSettings: () => void;
  onCreateLabel: (name: string) => void;
  onEditMailboxItem: (edit: MailboxItemEdit) => Promise<boolean>;
  onDeleteMailboxItem: (item: MailboxItem) => Promise<boolean>;
  labelEditMode: "color" | "name-and-color";
  labelColorOptions: readonly MailboxItemColorOption[];
  /** Gmail lets a label be hidden from the label and message lists. */
  supportsLabelVisibility?: boolean;
  /** Hide the categories group behind a toggle, collapsed by default. */
  collapsibleCategories?: boolean;
  /** Icon-only rail: rows shrink to their icon and names move into tooltips. */
  collapsed?: boolean;
  /** Shared conversations from teammates. Omitted for users outside an organization. */
  team?: { href: string; unreadCount: number | null };
  footer?: ReactNode;
  unified?: boolean;
  className?: string;
};

type SystemItem = {
  name: string;
  type: string;
  /** null means the row never shows a count (a "sent unread" number is noise). */
  countId: string | null;
  Icon: LucideIcon;
};

export const MAIL_SCHEDULED_TYPE = "scheduled";

/** Everything the inbox isn't. Visited rarely enough to stay behind a toggle. */
const MAILBOX_ITEMS: SystemItem[] = [
  { name: "Drafts", type: "draft", countId: "DRAFT", Icon: FileIcon },
  { name: "Sent", type: "sent", countId: null, Icon: SendIcon },
  { name: "Archived", type: "archive", countId: null, Icon: ArchiveIcon },
  { name: "Starred", type: "starred", countId: null, Icon: StarIcon },
  {
    name: "Scheduled",
    type: MAIL_SCHEDULED_TYPE,
    countId: null,
    Icon: Clock3Icon,
  },
  { name: "Spam", type: "spam", countId: null, Icon: ShieldAlertIcon },
  { name: "Trash", type: "trash", countId: null, Icon: Trash2Icon },
];

const MAIL_FOLDER_ITEMS: SystemItem[] = [
  { name: "Sent items", type: "sent", countId: null, Icon: SendIcon },
  { name: "Drafts", type: "draft", countId: "DRAFT", Icon: FileIcon },
  { name: "Archive", type: "archive", countId: null, Icon: ArchiveIcon },
  { name: "Deleted items", type: "trash", countId: "TRASH", Icon: Trash2Icon },
];

export type MailCategory = {
  name: string;
  type: string;
  Icon: LucideIcon;
};

export const MAIL_CATEGORIES: MailCategory[] = [
  {
    name: "Personal",
    type: GmailLabel.PERSONAL,
    Icon: UserIcon,
  },
  {
    name: "Social",
    type: GmailLabel.SOCIAL,
    Icon: Users2Icon,
  },
  {
    name: "Updates",
    type: GmailLabel.UPDATES,
    Icon: BellIcon,
  },
  {
    name: "Forums",
    type: GmailLabel.FORUMS,
    Icon: MessagesSquareIcon,
  },
  {
    name: "Promotions",
    type: GmailLabel.PROMOTIONS,
    Icon: MegaphoneIcon,
  },
];

export const OUTLOOK_INBOX_CATEGORIES: MailCategory[] =
  OUTLOOK_INBOX_SECTIONS.map((section) => ({
    ...section,
    Icon: section.type === "focused" ? SparklesIcon : InboxIcon,
  }));

export function MailSidebar({
  activeType,
  activeLabelId,
  activeFolderId,
  hrefFor,
  onNavigate,
  labels,
  folders,
  countsById,
  categories,
  categoryHeading,
  labelsHeading,
  labelSingular,
  foldersOnly = false,
  emailAccountId,
  onOpenSettings,
  onCreateLabel,
  onEditMailboxItem,
  onDeleteMailboxItem,
  labelEditMode,
  labelColorOptions,
  supportsLabelVisibility = false,
  collapsibleCategories = false,
  collapsed = false,
  team,
  footer,
  unified = false,
  className,
}: MailSidebarProps) {
  const navigation = useNavigation();
  const phoneAgents = usePhoneAgents();
  const revealWorkspace = useRevealWorkspace();
  const shouldPrefetch = useWorkspacePrefetch();
  const homeHref = useWorkspaceHref(
    `${prefixPath(emailAccountId, "/home")}?accountScope=${unified ? "all" : "single"}`,
  );
  const { data: attention } = useAttention();
  const pathname = useVisibleWorkspacePathname();
  const isActiveTab = (href: string) => {
    const [path] = href.split("?");
    return pathname === path || pathname.startsWith(`${path}/`);
  };
  const { groups, toggleGroup } = useSidebarGroups();
  const showTools = groups.tools;
  const mailPath = prefixPath(emailAccountId, "/mail");
  const inboxHref = unified
    ? `${mailPath}?accountScope=all&split=all`
    : hrefFor({ kind: "type", type: "inbox" });
  const sentIsActive =
    !activeLabelId && !activeFolderId && activeType === "sent";
  const mailFolderHref = (type: string) => {
    if (type === "sent" && sentIsActive) return inboxHref;
    return unified
      ? `${mailPath}?accountScope=all&type=${type}`
      : hrefFor({ kind: "type", type });
  };
  const visibleFolders = MAIL_FOLDER_ITEMS.filter(
    (folder) =>
      folder.type !== "trash" || (countsById.get("TRASH")?.total ?? 0) > 0,
  );
  const [isAddingLabel, setIsAddingLabel] = useState(false);
  const [newLabelName, setNewLabelName] = useState("");
  const sidebarFolders = getMailSidebarFolders(folders);
  const { visibleLabels, hiddenLabels } = splitLabelsByListVisibility({
    labels,
    countsById,
  });
  const labelTree = getLabelTree(
    visibleLabels,
    labelEditMode === "name-and-color",
  );
  const hasNestedLabels = labelTree.some((root) => root.children.length > 0);
  // Hidden labels stay flat: they are an escape hatch, not a place to browse.
  const hiddenLabelNodes = getLabelTree(hiddenLabels, false);
  const hasHiddenActiveLabel = hiddenLabels.some(
    (label) => label.id === activeLabelId,
  );

  const isCategoryActive =
    !activeLabelId &&
    !activeFolderId &&
    categories.some((category) => category.type === activeType);
  const [showCategories, setShowCategories] = useState(isCategoryActive);
  const [showLabels, setShowLabels] = useState(true);
  const [showHiddenLabels, setShowHiddenLabels] = useState(false);
  // Nothing in the rail can toggle a group, so there a group follows the open
  // view rather than a stored choice, which would otherwise be a one-way door.
  // The expanded sidebar keeps whatever the user chose.
  const showCategoryRows =
    !collapsibleCategories || (collapsed ? isCategoryActive : showCategories);

  const isMailboxActive =
    !activeLabelId &&
    !activeFolderId &&
    MAILBOX_ITEMS.some((item) => item.type === activeType);
  const [showMailboxes, setShowMailboxes] = useState(
    isMailboxActive || foldersOnly,
  );
  const showMailboxRows = collapsed ? isMailboxActive : showMailboxes;

  useEffect(() => {
    if (isCategoryActive) setShowCategories(true);
  }, [isCategoryActive]);

  useEffect(() => {
    if (isMailboxActive) setShowMailboxes(true);
  }, [isMailboxActive]);

  // Expand when the open view changes to a label so a collapsed list can
  // still reveal the selected row. A same-label collapse stays put.
  useEffect(() => {
    if (activeLabelId) setShowLabels(true);
  }, [activeLabelId]);

  // Opening a hidden label from elsewhere (search, a thread's chips) must not
  // leave the sidebar without a row for the view the user is looking at.
  useEffect(() => {
    if (hasHiddenActiveLabel) setShowHiddenLabels(true);
  }, [hasHiddenActiveLabel]);

  const submitNewLabel = (event: FormEvent) => {
    event.preventDefault();
    const name = newLabelName.trim();
    if (!name) return;
    onCreateLabel(name);
    setNewLabelName("");
    setIsAddingLabel(false);
  };

  return (
    <aside
      className={cn(
        "flex w-[256px] shrink-0 flex-col overflow-hidden border-border border-r bg-sidebar px-2 pb-2.5",
        foldersOnly ? "pt-2" : "pt-0.5",
        className,
      )}
    >
      {foldersOnly ? (
        <div className="shrink-0 px-2.5 pt-1 pb-3 text-sm font-semibold">
          Mail folders
        </div>
      ) : (
        <>
          <AppSidebarHeader collapsed={collapsed} />

          <Button
            variant="primaryPill"
            size={collapsed ? "icon" : "default"}
            asChild
            className={
              collapsed
                ? "mb-2 size-8 shrink-0 self-center"
                : "mb-3.5 w-full shrink-0 justify-start gap-2 px-4"
            }
          >
            <Link
              href={homeHref}
              prefetch={shouldPrefetch(homeHref)}
              onNavigate={(event: { preventDefault(): void }) => {
                if (revealWorkspace?.(homeHref)) event.preventDefault();
                onNavigate();
              }}
              aria-current={isActiveTab(homeHref) ? "page" : undefined}
              aria-label="Home"
            >
              <HouseIcon className="size-4 shrink-0" />
              {!collapsed && "Home"}
            </Link>
          </Button>
        </>
      )}

      {/* The negative margin lets the scrollbar sit in the sidebar's own
          padding, so a platform-width bar can't crowd the unread counts. */}
      <div className="-mr-1.5 flex min-h-0 flex-1 flex-col overflow-y-auto pr-1.5 scrollbar-thin">
        {(!unified || foldersOnly) && (
          <nav className="flex flex-col gap-px">
            <NavRow
              href={inboxHref}
              onNavigate={onNavigate}
              active={
                pathname.includes("/mail") &&
                !activeLabelId &&
                !activeFolderId &&
                (!activeType || activeType === "inbox")
              }
              icon={<InboxIcon className="size-4 shrink-0" />}
              name="Inbox"
              count={unified ? null : displayCount(countsById.get("INBOX"))}
              emphasizeCount
              collapsed={collapsed}
            />
          </nav>
        )}

        {(!unified || foldersOnly) && (!collapsed || showMailboxRows) && (
          <>
            {!foldersOnly && (
              <GroupHeading
                collapsed={collapsed}
                expanded={showMailboxes}
                onToggle={() => setShowMailboxes((open) => !open)}
              >
                More
              </GroupHeading>
            )}
            {showMailboxRows && (
              <nav className="flex flex-col gap-px">
                {(unified ? visibleFolders : MAILBOX_ITEMS).map(
                  ({ name, type, countId, Icon }) => (
                    <NavRow
                      key={type}
                      href={mailFolderHref(type)}
                      onNavigate={onNavigate}
                      active={
                        !activeLabelId && !activeFolderId && activeType === type
                      }
                      icon={<Icon className="size-4 shrink-0" />}
                      name={name}
                      count={
                        countId ? displayCount(countsById.get(countId)) : null
                      }
                      collapsed={collapsed}
                    />
                  ),
                )}
              </nav>
            )}
          </>
        )}

        {/* The rail replaces headings with a rule, so an empty group would
            leave a stray line behind. */}
        {!unified &&
          categories.length > 0 &&
          (!collapsed || showCategoryRows) && (
            <>
              <GroupHeading
                collapsed={collapsed}
                expanded={collapsibleCategories ? showCategories : undefined}
                onToggle={
                  collapsibleCategories
                    ? () => setShowCategories((open) => !open)
                    : undefined
                }
              >
                {categoryHeading}
              </GroupHeading>
              {showCategoryRows && (
                <nav className="flex flex-col gap-px">
                  {categories.map(({ name, type, Icon }) => (
                    <NavRow
                      key={type}
                      href={hrefFor({ kind: "type", type })}
                      onNavigate={onNavigate}
                      active={
                        !activeLabelId && !activeFolderId && activeType === type
                      }
                      icon={<Icon className="size-3.5 shrink-0" />}
                      name={name}
                      count={null}
                      collapsed={collapsed}
                    />
                  ))}
                </nav>
              )}
            </>
          )}

        {!unified && sidebarFolders.length > 0 && (
          <>
            <GroupHeading collapsed={collapsed}>Folders</GroupHeading>
            <nav className="flex flex-col gap-px">
              {sidebarFolders.map((folder) => (
                <MailboxItemContextMenu
                  key={folder.id}
                  item={{
                    kind: "folder",
                    id: folder.id,
                    name: folder.displayName,
                  }}
                  typeName="folder"
                  editMode="name"
                  onEdit={onEditMailboxItem}
                  onDelete={onDeleteMailboxItem}
                >
                  <NavRow
                    href={hrefFor({ kind: "folder", folderId: folder.id })}
                    onNavigate={onNavigate}
                    active={activeFolderId === folder.id}
                    icon={
                      <FolderIcon
                        className="size-3.5 shrink-0"
                        style={
                          collapsed
                            ? undefined
                            : { marginLeft: folder.depth * 12 }
                        }
                      />
                    }
                    name={folder.displayName}
                    count={displayCount(countsById.get(folder.id))}
                    collapsed={collapsed}
                  />
                </MailboxItemContextMenu>
              ))}
            </nav>
          </>
        )}

        {!unified && (!collapsed || (showLabels && labelTree.length > 0)) ? (
          <>
            <GroupHeading
              collapsed={collapsed}
              expanded={showLabels}
              onToggle={() => setShowLabels((open) => !open)}
              action={
                <button
                  type="button"
                  onClick={() => {
                    setShowLabels(true);
                    setIsAddingLabel((open) => !open);
                  }}
                  aria-expanded={isAddingLabel}
                  aria-label={`Create ${labelSingular}`}
                  className="rounded-md p-0.5 text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <PlusIcon className="size-3.5" />
                </button>
              }
            >
              {labelsHeading}
            </GroupHeading>
            {showLabels && (
              <nav className="flex flex-col gap-px">
                {labelTree.map((node) => (
                  <LabelBranch
                    key={node.label.id}
                    node={node}
                    hasNestedLabels={hasNestedLabels}
                    collapsed={collapsed}
                    activeLabelId={activeLabelId}
                    hrefFor={hrefFor}
                    onNavigate={onNavigate}
                    countsById={countsById}
                    labelSingular={labelSingular}
                    labelEditMode={labelEditMode}
                    labelColorOptions={labelColorOptions}
                    supportsLabelVisibility={supportsLabelVisibility}
                    onEditMailboxItem={onEditMailboxItem}
                    onDeleteMailboxItem={onDeleteMailboxItem}
                  />
                ))}
              </nav>
            )}

            {showLabels && hiddenLabelNodes.length > 0 && !collapsed && (
              <>
                <button
                  type="button"
                  onClick={() => setShowHiddenLabels((open) => !open)}
                  aria-expanded={showHiddenLabels}
                  className="flex items-center gap-1 rounded-md px-2.5 py-1 text-muted-foreground text-xs hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {showHiddenLabels ? (
                    <ChevronDownIcon className="size-3" />
                  ) : (
                    <ChevronRightIcon className="size-3" />
                  )}
                  More
                </button>
                {showHiddenLabels && (
                  <nav className="flex flex-col gap-px">
                    {hiddenLabelNodes.map((node) => (
                      <LabelBranch
                        key={node.label.id}
                        node={node}
                        hasNestedLabels={false}
                        collapsed={collapsed}
                        activeLabelId={activeLabelId}
                        hrefFor={hrefFor}
                        onNavigate={onNavigate}
                        countsById={countsById}
                        labelSingular={labelSingular}
                        labelEditMode={labelEditMode}
                        labelColorOptions={labelColorOptions}
                        supportsLabelVisibility={supportsLabelVisibility}
                        onEditMailboxItem={onEditMailboxItem}
                        onDeleteMailboxItem={onDeleteMailboxItem}
                      />
                    ))}
                  </nav>
                )}
              </>
            )}

            {showLabels && isAddingLabel && !collapsed ? (
              <form
                onSubmit={submitNewLabel}
                className="flex gap-1.5 px-2.5 py-2"
              >
                <Input
                  value={newLabelName}
                  onChange={(event) => setNewLabelName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") setIsAddingLabel(false);
                  }}
                  placeholder={`${labelSingular} name`}
                  aria-label={`New ${labelSingular} name`}
                  autoFocus
                  className="h-7 min-w-0 flex-1 px-2 text-xs"
                />
                <Button
                  type="submit"
                  variant="gradient"
                  size="xs-2"
                  disabled={!newLabelName.trim()}
                >
                  Add
                </Button>
              </form>
            ) : null}
          </>
        ) : null}
        {!foldersOnly && (
          <ReorderableSidebarTabs
            items={[
              ...navigation.manageItems.map((item) => ({
                id: item.id,
                name: item.name,
                handle: (
                  <div className="relative">
                    <NavRow
                      key={item.href}
                      sectionId={item.id}
                      prefetch={shouldPrefetch(item.href)}
                      href={
                        item.id === "agents" && phoneAgents
                          ? undefined
                          : item.id === "mail" && pathname === mailPath
                            ? inboxHref
                            : item.href
                      }
                      onClick={
                        item.id === "agents" && phoneAgents
                          ? () => {
                              onNavigate();
                              window.location.assign("onea2o://agents");
                            }
                          : undefined
                      }
                      onNavigate={onNavigate}
                      active={isActiveTab(item.href)}
                      icon={<item.icon className="size-3.5 shrink-0" />}
                      name={item.name}
                      attentionDot={Boolean(
                        attention?.counts[item.id as AttentionTab],
                      )}
                      count={item.count ?? null}
                      collapsed={collapsed}
                    />
                    {item.id === "mail" && (
                      <button
                        type="button"
                        aria-label={`${groups.mail ? "Collapse" : "Expand"} Mail folders`}
                        data-section-toggle="mail"
                        aria-expanded={groups.mail}
                        onClick={() => toggleGroup("mail")}
                        className={cn(
                          "flex size-6 items-center justify-center rounded text-muted-foreground max-lg:size-10 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          collapsed
                            ? "mx-auto"
                            : "absolute right-0.5 top-1/2 -translate-y-1/2",
                        )}
                      >
                        <SectionChevron expanded={groups.mail} />
                      </button>
                    )}
                  </div>
                ),
                children: item.id === "mail" && groups.mail && (
                  <nav
                    aria-label="Mail folders"
                    className={cn(
                      "mt-px flex flex-col gap-px",
                      !collapsed && "ml-3 border-l border-border/60 pl-1",
                    )}
                  >
                    {visibleFolders.map(({ name, type, countId, Icon }) => (
                      <NavRow
                        key={type}
                        sectionId={`mail-${type}`}
                        href={mailFolderHref(type)}
                        onNavigate={onNavigate}
                        active={
                          pathname.includes("/mail") &&
                          !activeLabelId &&
                          !activeFolderId &&
                          activeType === type
                        }
                        icon={<Icon className="size-3.5 shrink-0" />}
                        name={name}
                        count={
                          countId
                            ? (countsById.get(countId)?.total ?? null)
                            : null
                        }
                        collapsed={collapsed}
                      />
                    ))}
                    {collapsed && (
                      <div
                        aria-hidden="true"
                        className="mx-auto my-2 h-px w-6 bg-border"
                      />
                    )}
                  </nav>
                ),
              })),
              {
                id: "tools",
                name: "Tools",
                handle: (
                  <GroupHeading
                    section="tools"
                    collapsed={collapsed}
                    expanded={showTools}
                    onToggle={() => toggleGroup("tools")}
                  >
                    Tools
                  </GroupHeading>
                ),
                children: showTools && (
                  <nav
                    data-section-navigation
                    aria-label="Tools"
                    className="flex flex-col gap-px"
                  >
                    {navigation.moreItems.map((item) => (
                      <NavRow
                        key={item.href}
                        href={item.href}
                        sectionId={item.id}
                        onNavigate={onNavigate}
                        active={isActiveTab(item.href)}
                        icon={<item.icon className="size-3.5 shrink-0" />}
                        name={item.name}
                        count={item.count ?? null}
                        collapsed={collapsed}
                      />
                    ))}
                  </nav>
                ),
              },
            ]}
          />
        )}
      </div>
      {!foldersOnly && (
        <>
          <nav className="flex shrink-0 flex-col gap-px pt-2">
            {team && (
              <NavRow
                href={team.href}
                onNavigate={onNavigate}
                active={false}
                icon={<Users2Icon className="size-4 shrink-0" />}
                name="Discussions"
                count={team.unreadCount}
                emphasizeCount
                collapsed={collapsed}
              />
            )}
            <div
              className={cn(
                "grid grid-cols-[minmax(0,1fr)_auto] items-center",
                collapsed && "-mx-2 [&>button:first-child]:max-w-full",
              )}
            >
              <NavRow
                onClick={onOpenSettings}
                onNavigate={onNavigate}
                active={pathname === "/settings"}
                icon={<SettingsIcon className="size-4 shrink-0" />}
                name="Settings"
                count={null}
                collapsed={collapsed}
              />
              <WorkspaceAlerts placement={collapsed ? "rail" : "sidebar"} />
            </div>
          </nav>
          {footer}
        </>
      )}
    </aside>
  );
}

function LabelBranch({
  node,
  hasNestedLabels,
  collapsed,
  ...props
}: Pick<
  MailSidebarProps,
  | "activeLabelId"
  | "hrefFor"
  | "onNavigate"
  | "countsById"
  | "labelSingular"
  | "labelEditMode"
  | "labelColorOptions"
  | "supportsLabelVisibility"
  | "onEditMailboxItem"
  | "onDeleteMailboxItem"
> & { node: SidebarLabel; hasNestedLabels: boolean; collapsed: boolean }) {
  const { label, children } = node;
  const selected = useLabelColors()[labelColorId("mail", label.name)];
  const activeDescendantId = children.some((child) =>
    containsLabel(child, props.activeLabelId),
  )
    ? props.activeLabelId
    : null;
  // Branches start closed so a deep label tree doesn't flood the sidebar; only
  // the branch holding the open label reveals itself.
  const [expansion, setExpansion] = useState({
    activeDescendantId,
    expanded: activeDescendantId !== null,
  });
  // Reveal each newly selected descendant while retaining unrelated collapse choices.
  if (expansion.activeDescendantId !== activeDescendantId) {
    setExpansion({
      activeDescendantId,
      expanded: activeDescendantId !== null || expansion.expanded,
    });
  }
  // The rail has no room for a disclosure arrow, so it lists every label flat.
  const expanded = collapsed || expansion.expanded;

  return (
    <div>
      <MailboxItemContextMenu
        item={{ kind: "label", id: label.id, name: label.name }}
        typeName={props.labelSingular}
        editMode={props.labelEditMode}
        currentColor={label.color}
        colorOptions={props.labelColorOptions}
        visibility={
          props.supportsLabelVisibility
            ? {
                labelList: label.labelListVisibility,
                messageList: label.messageListVisibility,
              }
            : undefined
        }
        onEdit={props.onEditMailboxItem}
        onDelete={props.onDeleteMailboxItem}
      >
        <div className="relative">
          {children.length > 0 && !collapsed && (
            <button
              type="button"
              aria-label={`${expanded ? "Collapse" : "Expand"} ${label.name}`}
              aria-expanded={expanded}
              onClick={() =>
                setExpansion({ activeDescendantId, expanded: !expanded })
              }
              className="absolute top-1/2 left-0 z-10 flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {expanded ? (
                <ChevronDownIcon className="size-3" />
              ) : (
                <ChevronRightIcon className="size-3" />
              )}
            </button>
          )}
          <NavRow
            href={props.hrefFor({ kind: "label", labelId: label.id })}
            onNavigate={props.onNavigate}
            active={props.activeLabelId === label.id}
            icon={
              collapsed ? (
                <TagIcon
                  className={cn(
                    "size-4 shrink-0",
                    selected &&
                      !isCustomLabelColor(selected) &&
                      labelTones[selected],
                  )}
                  style={{
                    color: selected
                      ? isCustomLabelColor(selected)
                        ? selected
                        : undefined
                      : (label.color?.backgroundColor ?? undefined),
                  }}
                />
              ) : selected ? (
                <LabelSwatch color={selected} className="size-2.5" />
              ) : (
                <span
                  className="size-2.5 shrink-0 rounded-full bg-muted-foreground/40"
                  style={
                    label.color?.backgroundColor
                      ? { backgroundColor: label.color.backgroundColor }
                      : undefined
                  }
                />
              )
            }
            // Flattened rows lose their parent context, so the tooltip carries
            // the full path instead of the leaf name.
            name={collapsed ? label.name : node.name}
            count={displayCount(props.countsById.get(label.id))}
            nested={hasNestedLabels && !collapsed}
            collapsed={collapsed}
          />
        </div>
      </MailboxItemContextMenu>
      {expanded && children.length > 0 && (
        <div className={collapsed ? undefined : "ml-3"}>
          {children.map((child) => (
            <LabelBranch
              key={child.label.id}
              node={child}
              hasNestedLabels={hasNestedLabels}
              collapsed={collapsed}
              {...props}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function SectionChevron({
  expanded,
  rail,
}: {
  expanded?: boolean;
  rail?: boolean;
}) {
  const Icon = expanded ? ChevronUpIcon : ChevronDownIcon;
  return <Icon aria-hidden="true" size={rail ? 18 : 14} className="shrink-0" />;
}

function GroupHeading({
  section,
  children,
  action,
  expanded,
  onToggle,
  collapsed,
}: {
  section?: string;
  children: ReactNode;
  action?: ReactNode;
  expanded?: boolean;
  onToggle?: () => void;
  collapsed?: boolean;
}) {
  if (section)
    return (
      <button
        type="button"
        data-section-item={section}
        aria-label={String(children)}
        aria-expanded={expanded}
        onClick={onToggle}
        className={cn(
          "flex items-center rounded text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
          collapsed
            ? "mx-auto my-2 justify-center p-1 hover:bg-muted"
            : "w-full justify-between pt-4 pr-[7px] pb-1.5 pl-2.5 max-lg:min-h-10 max-lg:py-0.5",
        )}
      >
        {!collapsed && <span className="truncate">{children}</span>}
        <SectionChevron expanded={expanded} rail={collapsed} />
      </button>
    );
  if (collapsed) return <div className="mx-auto my-2 h-px w-6 bg-border" />;

  return (
    <div className="flex items-center gap-1 px-2.5 pt-4 pb-1.5 max-lg:py-0.5">
      {onToggle ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 cursor-pointer items-center max-lg:min-h-10 font-medium text-muted-foreground text-xs hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="truncate">{children}</span>
        </button>
      ) : (
        <span className="flex-1 font-medium text-muted-foreground text-xs">
          {children}
        </span>
      )}
      {action}
      {onToggle ? (
        <button
          type="button"
          onClick={onToggle}
          tabIndex={-1}
          aria-hidden="true"
          className="cursor-pointer rounded-md p-0.5 max-lg:grid max-lg:size-9 max-lg:place-items-center text-muted-foreground hover:text-foreground"
        >
          {expanded ? (
            <ChevronDownIcon className="size-3 shrink-0" />
          ) : (
            <ChevronRightIcon className="size-3 shrink-0" />
          )}
        </button>
      ) : null}
    </div>
  );
}

function NavRow({
  sectionId,
  href,
  prefetch,
  onClick,
  onNavigate,
  active,
  icon,
  name,
  count,
  emphasizeCount,
  nested,
  collapsed,
  attentionDot,
}: {
  sectionId?: string;
  href?: string;
  prefetch?: boolean;
  /** For rows that open something in place rather than navigating. */
  onClick?: () => void;
  onNavigate: () => void;
  active: boolean;
  icon: ReactNode;
  name: string;
  count: number | null;
  emphasizeCount?: boolean;
  nested?: boolean;
  collapsed?: boolean;
  attentionDot?: boolean;
}) {
  const revealWorkspace = useRevealWorkspace();
  const presentation = getMailSidebarRowPresentation({
    active,
    icon,
    name,
    count,
    emphasizeCount,
    nested,
    collapsed,
  });
  const className = cn(
    presentation.className,
    "relative",
    !collapsed && "max-lg:min-h-11",
  );
  const content = (
    <>
      {presentation.content}
      {attentionDot && (
        <span
          role="status"
          aria-label={`${name} needs attention`}
          className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-attention"
        />
      )}
    </>
  );

  let row: ReactNode;
  if (href) {
    row = (
      <Link
        href={href}
        data-section-item={sectionId}
        prefetch={prefetch}
        onNavigate={(event: { preventDefault(): void }) => {
          if (revealWorkspace?.(href)) event.preventDefault();
          onNavigate();
        }}
        aria-current={active ? "page" : undefined}
        className={className}
      >
        {content}
      </Link>
    );
  } else if (onClick) {
    row = (
      <button
        type="button"
        onClick={onClick}
        className={cn(className, "text-left")}
      >
        {content}
      </button>
    );
  } else {
    row = (
      <div aria-current={active ? "page" : undefined} className={className}>
        {content}
      </div>
    );
  }

  if (!collapsed) return row;

  return (
    <RailTooltip label={count === null ? name : `${name} (${count})`}>
      {row}
    </RailTooltip>
  );
}

/** Names a rail control that has room for its icon only. `null` when expanded. */
export function RailTooltip({
  label,
  children,
}: {
  label: string | null;
  children: ReactNode;
}) {
  if (!label) return children;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

export function getMailCategories({
  isGoogle,
  isOutlook,
}: {
  isGoogle: boolean;
  isOutlook: boolean;
}): MailCategory[] {
  if (isGoogle) return MAIL_CATEGORIES;
  if (isOutlook) return OUTLOOK_INBOX_CATEGORIES;
  return [];
}

export function getMailNavPath(target: MailNavTarget): `/${string}` {
  switch (target.kind) {
    case "label":
      return `/mail?type=label&labelId=${encodeURIComponent(target.labelId)}`;
    case "folder":
      return `/mail?type=folder&folderId=${encodeURIComponent(target.folderId)}`;
    case "type":
      return `/mail?type=${encodeURIComponent(target.type)}`;
  }
}

/**
 * Drafts are never unread, so the only number worth showing there is the total.
 * A zero is noise, so it renders as nothing at all.
 */
function displayCount(count: MailboxLabelCount | undefined): number | null {
  if (!count) return null;
  const value = count.id === "DRAFT" ? count.total : count.unread;
  return value > 0 ? value : null;
}

function containsLabel(node: SidebarLabel, labelId: string | null): boolean {
  return (
    node.label.id === labelId ||
    node.children.some((child) => containsLabel(child, labelId))
  );
}
