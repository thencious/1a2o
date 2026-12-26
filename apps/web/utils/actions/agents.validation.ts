import { z } from "zod";
export const agentCommand = z.object({
  op: z.enum([
    "add",
    "configure",
    "new",
    "remove",
    "connect",
    "restart",
    "send",
    "timer",
    "pause",
    "cancel",
    "editing",
    "edit_schedule",
    "cancel_all",
  ]),
  id: z.string().uuid().optional(),
  view: z.enum(["app"]).optional(),
  threadId: z.uuid().optional(),
  taskId: z.uuid().optional(),
  append: z.boolean().optional(),
  delay: z.string().max(30).optional(),
  active: z.boolean().optional(),
  settings: z
    .object({
      chat_id: z.string().max(200).optional(),
      chat_title: z.string().max(4096).optional(),
      cwd: z.string().max(4096).optional(),
      model: z.string().max(200).optional(),
      effort: z.string().max(30).optional(),
      message: z.string().max(200_000).optional(),
      cwd_manual: z.boolean().optional(),
    })
    .optional(),
});

const weeklyDelay = z.strictObject({
  kind: z.literal("weekly"),
  windowHours: z.number().int().min(1).max(168),
  minRemaining: z.number().int().min(0).max(99),
});
export type WeeklyDelay = z.infer<typeof weeklyDelay>;

export const agentEditorCommand = agentCommand.extend({
  op: agentCommand.shape.op.or(z.literal("prepare")),
  delay: z.union([agentCommand.shape.delay.unwrap(), weeklyDelay]).optional(),
});
