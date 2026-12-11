import {
  ArchiveIcon,
  BarChartBigIcon,
  BrushIcon,
  CalendarIcon,
  ContactRoundIcon,
  ListChecksIcon,
  TerminalSquareIcon,
  FileTextIcon,
  HardDriveIcon,
  MailIcon,
  MailsIcon,
  MessagesSquareIcon,
  MicIcon,
  SparklesIcon,
  Users2Icon,
  ZapIcon,
  type LucideIcon,
} from "lucide-react";
import { prefixPath } from "@/utils/path";

type Destination = {
  id: string;
  name: string;
  icon: LucideIcon;
  count?: number;
  path?: `/${string}`;
  global?: boolean;
};

const mainTabs: Destination[] = [
  {
    id: "mail",
    name: "Mail",
    icon: MailIcon,
    path: "/mail?accountScope=all&split=all",
  },
  { id: "messages", name: "Messages", icon: MessagesSquareIcon },
  { id: "contacts", name: "Contacts", icon: ContactRoundIcon },
  { id: "calendars", name: "Calendars", icon: CalendarIcon },
  { id: "todo", name: "Tasks", icon: ListChecksIcon },
  { id: "notes", name: "Notes", icon: FileTextIcon },
  { id: "agents", name: "Agents", icon: TerminalSquareIcon },
];

type NavigationOptions = {
  accountId: string;
  scope: "all" | "single";
  meetings: boolean;
  briefs: boolean;
  attachments: boolean;
  integrations: boolean;
  team?: { path: `/${string}`; unread?: number };
  deepClean: boolean;
  rememberedHref: (href: string) => string;
};

export function workspaceNavigation(options: NavigationOptions) {
  const tabs = options.meetings
    ? [...mainTabs, { id: "meetings", name: "Meetings", icon: MicIcon }]
    : mainTabs;
  const tools: Destination[] = [
    { id: "automation", name: "Rules", icon: SparklesIcon },
    { id: "usage", name: "Usage", icon: BarChartBigIcon },
    { id: "channels", name: "Channels", icon: MessagesSquareIcon },
  ];
  if (options.briefs)
    tools.push({ id: "briefs", name: "Meeting Briefs", icon: FileTextIcon });
  if (options.attachments)
    tools.push({ id: "drive", name: "Attachments", icon: HardDriveIcon });
  if (options.integrations)
    tools.push({ id: "integrations", name: "Integrations", icon: ZapIcon });
  if (options.team)
    tools.push({
      id: "shared",
      name: "Discussions",
      icon: Users2Icon,
      global: true,
      path: options.team.path,
      count: options.team.unread,
    });
  tools.push(
    { id: "bulk-unsubscribe", name: "Bulk Unsubscribe", icon: MailsIcon },
    { id: "bulk-archive", name: "Bulk Archive", icon: ArchiveIcon },
    { id: "stats", name: "Analytics", icon: BarChartBigIcon },
  );
  if (options.deepClean)
    tools.push({ id: "clean", name: "Deep Clean", icon: BrushIcon });

  function resolve(item: Destination) {
    const path = item.path ?? (`/${item.id}` as const);
    const base = item.global ? path : prefixPath(options.accountId, path);
    const href =
      item.id === "mail" ? base : `${base}?accountScope=${options.scope}`;
    return { ...item, href: options.rememberedHref(href) };
  }
  return {
    emailAccountId: options.accountId,
    manageItems: tabs.map(resolve),
    moreItems: tools.map(resolve),
  };
}
