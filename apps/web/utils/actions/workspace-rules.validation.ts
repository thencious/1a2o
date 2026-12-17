import { z } from "zod";
import { domainSchema, saveWorkflows } from "@/utils/automation/workspace";
import { saveLocalRules } from "@/utils/automation/local-rules";
import { taskRuleList } from "@/utils/todo/task-rules";

export const saveRuleBook = saveWorkflows
  .and(
    z.object({
      native: z
        .union([
          saveLocalRules,
          z.object({
            domain: z.literal("tasks"),
            revision: z.string(),
            rules: taskRuleList,
          }),
        ])
        .optional(),
    }),
  )
  .refine(
    ({ domain, native }) => !native || domain === native.domain,
    "Rules must belong to the same tab.",
  );

export const manualRuleInput = z.object({
  domain: domainSchema,
  id: z.string().min(1).max(100),
  revision: z.string().min(1).max(100),
  requestId: z.uuid(),
  binding: z.string().max(100).optional(),
  argument: z.string().max(16_000).optional(),
  selection: z
    .object({
      title: z.string().max(2000).optional(),
      text: z.string().max(16_000).optional(),
      sender: z.string().max(2000).optional(),
      email: z.string().max(320).optional(),
      account: z.string().max(2000).optional(),
      network: z.string().max(100).optional(),
      start: z.string().max(100).optional(),
      end: z.string().max(100).optional(),
      chatId: z.string().max(2048).optional(),
      itemId: z.string().max(2500).optional(),
      mailboxId: z.string().max(250).optional(),
    })
    .optional(),
});
