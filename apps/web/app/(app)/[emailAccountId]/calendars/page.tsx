import { retainWorkspacePage } from "@/components/retain-workspace-page";
import { UnifiedMonthCalendar } from "./UnifiedMonthCalendar";
import { auth } from "@/utils/auth";
import { redirect } from "next/navigation";

async function CalendarsPage() {
  const session = await auth();
  if (!session?.user.id) redirect("/login");
  return (
    <UnifiedMonthCalendar key={session.user.id} userId={session.user.id} />
  );
}

export default retainWorkspacePage(CalendarsPage);
