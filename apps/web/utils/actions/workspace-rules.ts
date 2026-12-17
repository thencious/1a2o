"use server";
import { draftKinds } from "@/utils/automation/workspace";
import { z } from "zod";
import { actionClientUser } from "./safe-action";
import { automaticRule } from "@/utils/automation/workspace";
import {
  getWorkflows,
  saveWorkflowConfig,
  takeDraft,
} from "@/utils/automation/workspace-store";
import { primeSource } from "@/utils/automation/observe";
import { runManualRule } from "@/utils/automation/manual";
import { saveClassification } from "@/utils/automation/local-rules-service";
import { saveTaskRules } from "@/utils/todo/integration-store";
import { manualRuleInput, saveRuleBook } from "./workspace-rules.validation";

export const saveWorkflowsAction = actionClientUser
  .metadata({ name: "saveWorkspaceRules" })
  .inputSchema(saveRuleBook)
  .action(async ({ ctx: { userId, logger }, parsedInput: input }) => {
    const current = await getWorkflows(userId, input.domain);
    if (
      input.enabled &&
      input.rules.some(automaticRule) &&
      !(current.enabled && current.rules.some(automaticRule))
    ) {
      await primeSource(userId, input.domain, logger);
    }
    const { native, ...workflows } = input;
    if (!native) return saveWorkflowConfig(userId, workflows);
    if (native.domain === "tasks") {
      const { config } = await saveTaskRules(userId, native, workflows);
      return config;
    }
    return saveClassification(userId, native, workflows);
  });

export const consumeRuleDraftAction = actionClientUser
  .metadata({ name: "consumeRuleDraft" })
  .inputSchema(
    z.object({
      id: z.string().regex(/^[0-9a-f]{64}$/),
      action: z.enum(draftKinds),
      dismiss: z.boolean(),
    }),
  )
  .action(async ({ ctx: { userId }, parsedInput: { id, action, dismiss } }) =>
    takeDraft(userId, id, action, dismiss),
  );

export const runManualRuleAction = actionClientUser
  .metadata({ name: "runManualRule" })
  .inputSchema(manualRuleInput)
  .action(({ ctx: { userId, logger }, parsedInput }) =>
    runManualRule(userId, parsedInput, logger),
  );
