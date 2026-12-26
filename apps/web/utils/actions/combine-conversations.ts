"use server";
import { actionClientUser } from "./safe-action";
import {
  combineConversations,
  combineConversationsSchema,
} from "@/utils/messages/combine-conversations";

export const combineConversationsAction = actionClientUser
  .metadata({ name: "combineConversations" })
  .inputSchema(combineConversationsSchema)
  .action(({ ctx: { userId }, parsedInput }) =>
    combineConversations(userId, parsedInput),
  );
