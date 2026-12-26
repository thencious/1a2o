"use server";
import { z } from "zod";
import { actionClientUser } from "@/utils/actions/safe-action";
import { saveSenderLearning } from "@/utils/rule/pattern-preference";

export const setSenderLearningAction = actionClientUser
  .metadata({ name: "setSenderLearning" })
  .inputSchema(z.object({ enabled: z.boolean() }))
  .action(({ ctx: { userId }, parsedInput }) =>
    saveSenderLearning(userId, parsedInput.enabled),
  );
