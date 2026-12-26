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

export const workspaceTabs = {
  mail: {
    name: "Mail",
    icon: MailIcon,
    path: "/mail?accountScope=all&split=all",
  },
  messages: { name: "Messages", icon: MessagesSquareIcon },
  contacts: { name: "Contacts", icon: ContactRoundIcon },
  calendars: { name: "Calendars", icon: CalendarIcon },
  todo: { name: "Tasks", icon: ListChecksIcon },
  notes: { name: "Notes", icon: FileTextIcon },
  agents: { name: "Agents", icon: TerminalSquareIcon },
} satisfies Record<string, Omit<Destination, "id">>;

const mainTabs: Destination[] = Object.entries(workspaceTabs).map(
  ([id, tab]) => ({ id, ...tab }),
);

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
    { id: "automation", name: "Automation", icon: SparklesIcon },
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

export function workspaceTabName(pathname: string) {
  const id = pathname.split("/")[2];
  if (id === "home") return "Home";
  return mainTabs.find((item) => item.id === id)?.name;
}
