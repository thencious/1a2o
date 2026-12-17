"use server";
import { runConfiguredCommand } from "@/utils/automation/run-command";
import { actionClientUser } from "./safe-action";
import { prepareMessageInvite } from "./message-invite.validation";
import { prepareConversationInvite } from "@/utils/messages/invite-service";
export const prepareMessageInviteAction = actionClientUser
  .metadata({ name: "prepareMessageInvite" })
  .inputSchema(prepareMessageInvite)
  .action(async ({ ctx: { userId }, parsedInput }) =>
    runConfiguredCommand(
      userId,
      parsedInput.command,
      "calendars.invite",
      (options) =>
        prepareConversationInvite(
          userId,
          parsedInput.chatId,
          parsedInput.timezone,
          options,
        ),
    ),
  );
