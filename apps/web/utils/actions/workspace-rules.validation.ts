import { z } from "zod";
import { CHIP_COLORS } from "@/utils/automation/label-colors";
import { contactProperties } from "@/utils/automation/contact-fields";
import {
  domainSchema,
  tabSchema,
  maxActions,
  saveWorkflows,
} from "@/utils/automation/workspace";
import { saveLocalRules } from "@/utils/automation/local-rules";

export const labelColorChanges = z
  .array(
    z.object({
      domain: z.enum(["mail", "messages", "calendars"]),
      name: z.string().trim().min(1).max(250),
      color: z
        .union([
          z.enum(CHIP_COLORS),
          z.custom<`#${string}`>(
            (value) =>
              typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value),
          ),
        ])
        .nullable(),
      initial: z.boolean().optional(),
    }),
  )
  .min(1)
  .max(maxActions);
export type LabelColorChange = z.infer<typeof labelColorChanges>[number];

export const draftRuleInput = z.object({
  domain: domainSchema,
  prompt: z.string().trim().min(1).max(4000),
});
export type DraftRuleInput = z.infer<typeof draftRuleInput>;

export const saveRuleBook = saveWorkflows
  .and(
    z.object({
      native: saveLocalRules.optional(),
    }),
  )
  .refine(
    ({ domain, native }) => !native || domain === native.domain,
    "Automations must belong to the same tab.",
  );

const reviewDecision = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("revise"),
    prompt: z.string().trim().min(1).max(8000),
  }),
  z.object({ type: z.literal("retry") }),
  z.object({ type: z.literal("confirm") }),
]);
export type ReviewDecision = z.infer<typeof reviewDecision>;
export const reviewRulePromptInput = z.object({
  domain: domainSchema,
  token: z.uuid(),
  decision: reviewDecision,
});

export const manualRuleInput = z.object({
  domain: domainSchema,
  origin: tabSchema.optional(),
  id: z.string().min(1).max(100),
  revision: z.string().min(1).max(100),
  requestId: z.uuid(),
  binding: z.string().max(100).optional(),
  argument: z.string().max(16_000).optional(),
  selection: z
    .object({
      title: z.string().max(2000).optional(),
      ...contactProperties.shape,
      text: z.string().max(16_000).optional(),
      sender: z.string().max(2000).optional(),
      email: z.string().max(320).optional(),
      account: z.string().max(2000).optional(),
      network: z.string().max(100).optional(),
      start: z.string().max(100).optional(),
      end: z.string().max(100).optional(),
      chatId: z.string().max(2048).optional(),
      conversationId: z.string().max(2048).optional(),
      messageId: z.string().max(2500).optional(),
      calendarKey: z.string().max(2500).optional(),
      eventId: z.string().max(2500).optional(),
      calendarId: z.string().max(2048).optional(),
      connectionId: z.string().max(256).optional(),
      etag: z.string().max(1024).optional(),
      timezone: z
        .string()
        .max(120)
        .refine((timeZone) => {
          try {
            new Intl.DateTimeFormat("en", { timeZone });
            return true;
          } catch {
            return false;
          }
        }, "Choose a valid time zone.")
        .optional(),
      input: z.string().max(16_000).optional(),
      selection: z.string().max(16_000).optional(),
      itemId: z.string().max(2500).optional(),
      mailboxId: z.string().max(250).optional(),
    })
    .optional(),
});
