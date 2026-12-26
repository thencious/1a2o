"use client";

import { format } from "date-fns";
import { MessageSquare } from "lucide-react";
import { useMinuteClock } from "@/hooks/useMinuteClock";
import { HomeGrid } from "./HomeGrid";
import { PanelMenu, useHomeLayout } from "./HomeLayout";
import { useAndroidApp } from "@/hooks/useAndroidApp";
import { AgentSlot } from "../agents/AgentSlot";
import { UnifiedMonthCalendar } from "../calendars/UnifiedMonthCalendar";
import { WorkspaceLink } from "./HomeSection";
import { RecentMail, RecentMessages } from "./Recent";
import { HomeTasks } from "./HomeTasks";
import { QuickNote } from "./QuickNote";
import styles from "./home.module.css";

export function HomeWorkspace({ userId }: { userId: string }) {
  const android = useAndroidApp();
  const layout = useHomeLayout(userId, android);
  const now = useMinuteClock();

  const content = {
    mail: <RecentMail now={now} />,
    messages: <RecentMessages />,
    calendars: <UnifiedMonthCalendar userId={userId} homeTime={now} />,
    todo: <HomeTasks now={now} userId={userId} />,
    notes: <QuickNote userId={userId} />,
    agents: <AgentSlot compact />,
  };
  return (
    <div
      className={styles.home}
      data-command-context={JSON.stringify({ tab: "home" })}
    >
      <header className={styles.top}>
        <h1>Home</h1>
        <time suppressHydrationWarning>{format(now, "EEEE, MMM d")}</time>
        <PanelMenu layout={layout} />
        <WorkspaceLink tab="assistant" className={styles.chat}>
          <MessageSquare size={15} />
          Chat
        </WorkspaceLink>
      </header>
      <HomeGrid layout={layout} content={content} android={android} />
    </div>
  );
}
