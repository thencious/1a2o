"use server";
import { actionClientUser } from "./safe-action";
import { agentEditorCommand } from "./agents.validation";
import { localAgentsRequest } from "@/utils/agents/service";
import type { AgentPanel } from "@/utils/agents/types";

export const agentCommandAction = actionClientUser
  .metadata({ name: "localAgentCommand" })
  .inputSchema(agentEditorCommand)
  .action(async ({ ctx: { userId }, parsedInput }) => {
    if (parsedInput.op !== "prepare")
      return localAgentsRequest(userId, "/command", parsedInput);

    // Open a blank CLI in one browser round trip. The desktop host still owns
    // the panel and its session, just as for a normally opened conversation.
    const { id }: AgentPanel = await localAgentsRequest(userId, "/command", {
      op: "add",
    });
    try {
      return await localAgentsRequest(userId, "/command", { op: "new", id });
    } catch (error) {
      await localAgentsRequest(userId, "/command", { op: "remove", id }).catch(
        () => {},
      );
      throw error;
    }
  });
