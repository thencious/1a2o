import "server-only";
import { resolve } from "node:path";
import { userDataFile } from "@/utils/storage/encrypted-json";
import { localWorkspaceRoot } from "@/utils/local-workspace";

// A single inventory for writers and the derived name index. Adding a source
// here makes creation, refresh and disconnect invalidate existing chat names.
export const contactFiles = {
  beeper: () => resolve(localWorkspaceRoot(), ".context/beeper/contacts.json"),
  linkedIn: (userId: string) => userDataFile("linkedin-contacts", userId),
  email: (userId: string) => userDataFile("email-contacts", userId),
  saved: (userId: string) => userDataFile("saved-contacts", userId),
};
