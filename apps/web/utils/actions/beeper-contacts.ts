"use server";
import { actionClientUser } from "./safe-action";
import { refreshContactSources } from "@/utils/contacts/refresh";
import { contactDirectory } from "@/utils/contacts/directory";

export const refreshBeeperContactsAction = actionClientUser
  .metadata({ name: "refreshBeeperContacts" })
  .action(async ({ ctx: { userId } }) => {
    await refreshContactSources(userId);
    return contactDirectory(userId);
  });
