import { redirect } from "next/navigation";
import { retainWorkspacePage } from "@/components/retain-workspace-page";
import { auth } from "@/utils/auth";
import { HomeWorkspace } from "./HomeWorkspace";

async function HomePage() {
  const session = await auth();
  if (!session?.user.id) redirect("/login");
  return <HomeWorkspace key={session.user.id} userId={session.user.id} />;
}

export default retainWorkspacePage(HomePage);
