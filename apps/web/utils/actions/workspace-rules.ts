"use server";
import { after } from "next/server";
import { saveLabelColors } from "@/utils/automation/label-color-store";
import { SafeError } from "@/utils/error";
import {
  checkRulePrompts,
  resolvePromptReview,
} from "@/utils/automation/infer-prompt";
import { functionCatalog } from "@/utils/automation/operation-service";
import { draftWorkspaceRule } from "@/utils/automation/draft-rule";
import { z } from "zod";
import { actionClientUser } from "./safe-action";
import { automaticRule, draftKinds } from "@/utils/automation/workspace";
import {
  getWorkflows,
  ownsWorkspace,
  saveWorkflowConfig,
  takeDraft,
} from "@/utils/automation/workspace-store";
import { primeSource } from "@/utils/automation/observe";
import { runManualRule } from "@/utils/automation/manual";
import { saveClassification } from "@/utils/automation/local-rules-service";
import {
  draftRuleInput,
  labelColorChanges,
  manualRuleInput,
  reviewRulePromptInput,
  saveRuleBook,
} from "./workspace-rules.validation";

export const saveLabelColorsAction = actionClientUser
  .metadata({ name: "saveLabelColors" })
  .inputSchema(labelColorChanges)
  .action(({ ctx: { userId }, parsedInput }) => {
    if (!ownsWorkspace(userId))
      throw new SafeError("Workspace access required.");
    return saveLabelColors(userId, parsedInput);
  });

export const draftWorkspaceRuleAction = actionClientUser
  .metadata({ name: "draftWorkspaceRule" })
  .inputSchema(draftRuleInput)
  .action(({ ctx: { userId, logger }, parsedInput }) =>
    draftWorkspaceRule(
      userId,
      parsedInput.domain,
      parsedInput.prompt,
      functionCatalog(userId, logger),
    ),
  );

export const saveWorkflowsAction = actionClientUser
  .metadata({ name: "saveWorkspaceRules" })
  .inputSchema(saveRuleBook)
  .action(async ({ ctx: { userId, logger }, parsedInput: input }) => {
    const current = await getWorkflows(userId, input.domain);
    if (
      input.enabled &&
      input.rules.some(
        (r) =>
          automaticRule(r) ||
          (r.promptReview?.enable && automaticRule({ ...r, enabled: true })),
      ) &&
      !(current.enabled && current.rules.some(automaticRule))
    ) {
      await primeSource(userId, input.domain, logger);
    }
    const { native, ...workflows } = input;
    const saved = await (native
      ? saveClassification(userId, native, workflows)
      : saveWorkflowConfig(userId, workflows));
    if (saved.rules.some((r) => r.promptReview?.state === "pending"))
      after(() => checkRulePrompts(userId, input.domain, logger));
    return saved;
  });

export const reviewRulePromptAction = actionClientUser
  .metadata({ name: "reviewRulePrompt" })
  .inputSchema(reviewRulePromptInput)
  .action(
    async ({
      ctx: { userId, logger },
      parsedInput: { domain, token, decision },
    }) => {
      const saved = await resolvePromptReview(userId, domain, token, decision);
      if (decision.type !== "confirm")
        after(() => checkRulePrompts(userId, domain, logger));
      return saved;
    },
  );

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
