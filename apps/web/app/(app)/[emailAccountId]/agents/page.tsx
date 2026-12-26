import { retainWorkspacePage } from "@/components/retain-workspace-page";
import { AgentSlot } from "./AgentSlot";
function AgentsPage() {
  return <AgentSlot />;
}

export default retainWorkspacePage(AgentsPage);
