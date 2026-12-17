import "server-only";
import { z } from "zod";
import { SafeError } from "@/utils/error";
import type { BeeperContact } from "@/utils/beeper/contact-types";
import { contactDirectory } from "./directory";
import { mergeContacts, contactValues } from "./merge";
import { contactName } from "./conversation-extraction";
import { updateSavedContacts } from "./local-store";

export const contactDetails = z.object({
  name: z.string().trim().min(1).max(200),
  emails: z.array(z.email()).optional(),
  phoneNumbers: z.array(z.string().max(200)).optional(),
  companies: z.array(z.string().max(500)).optional(),
  positions: z.array(z.string().max(500)).optional(),
  profileUrls: z
    .array(z.url().refine((value) => /^https?:/.test(value)))
    .optional(),
  details: z.record(z.string(), z.array(z.string().max(2000))).optional(),
});
export function saveContactDetails(
  userId: string,
  input: z.infer<typeof contactDetails>,
) {
  return updateSavedContacts(userId, async (contacts) => {
    const directory = await contactDirectory(userId),
      matches = mergeContacts(directory.accounts).filter((person) =>
        contactValues(person, "name").some(
          (name) => contactName(name) === contactName(input.name),
        ),
      );
    if (matches.length > 1 || matches[0]?.ambiguous)
      throw new SafeError(
        "More than one contact has this name. Specify the correct profile before editing.",
      );
    const existing = contacts.find(
      (contact) => contactName(contact.name) === contactName(input.name),
    );
    const contact: BeeperContact = existing ?? {
      id: `name:${contactName(input.name)}`,
      name: input.name,
    };
    for (const field of [
      "emails",
      "phoneNumbers",
      "companies",
      "positions",
      "profileUrls",
    ] as const)
      contact[field] = [
        ...new Set([...(contact[field] ?? []), ...(input[field] ?? [])]),
      ];
    contact.details = { ...contact.details };
    for (const [label, values] of Object.entries(input.details ?? {}))
      contact.details[label] = [
        ...new Set([...(contact.details[label] ?? []), ...values]),
      ];
    return {
      contacts: existing ? contacts : [...contacts, contact],
      saved: true,
    };
  }).then(({ saved }) => ({ saved }));
}
