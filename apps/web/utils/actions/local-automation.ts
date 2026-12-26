"use server";
import { z } from "zod";
import { contactProperties } from "@/utils/automation/contact-fields";
import { actionClientUser } from "./safe-action";
import { saveLocalRules } from "@/utils/automation/local-rules";
import { triggerKeys } from "@/utils/automation/workspace";
import {
  setLocalRules,
  testRuleMatches,
} from "@/utils/automation/local-rules-service";

export const saveLocalAutomationAction = actionClientUser
  .metadata({ name: "saveLocalAutomationRules" })
  .inputSchema(saveLocalRules)
  .action(async ({ ctx: { userId }, parsedInput }) =>
    setLocalRules(userId, parsedInput),
  );
export const testLocalAutomationAction = actionClientUser
  .metadata({ name: "testLocalAutomationRules" })
  .inputSchema(
    z.object({
      revision: z.string().min(1).max(100).optional(),
      trigger: z.enum(triggerKeys),
      item: z.object({
        ...contactProperties.shape,
        title: z.string().max(2000),
        text: z.string().max(16_000),
        sourceText: z.string().max(16_000).optional(),
        sender: z.string().max(2000),
        email: z.string().max(320),
        account: z.string().max(2000),
        network: z.string().max(100),
        start: z.string().max(100),
        end: z.string().max(100),
        timing: z.string().max(100),
        direction: z.string().max(100).optional(),
        thread: z.string().max(100).optional(),
        mailStage: z.string().max(100).optional(),
        mailboxId: z.string().max(250).optional(),
        labels: z.array(z.string().max(500)).max(250).optional(),
        timerId: z.string().max(100),
        estimatedSeconds: z.number().finite(),
      }),
    }),
  )
  .action(async ({ ctx: { userId }, parsedInput }) =>
    testRuleMatches(
      userId,
      parsedInput.trigger,
      parsedInput.item,
      true,
      parsedInput.revision,
    ),
  );
