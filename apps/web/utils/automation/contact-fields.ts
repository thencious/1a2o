import { z } from "zod";

// These are facts about a merged contact, not guesses based on its display
// text. Absent metadata (e.g. an older timer) stays unknown, distinct from None.
const multiplicity = z.enum(["None", "One", "Multiple"]);
const presence = z.enum(["Present", "Missing"]);
export const contactProperties = z
  .object({
    contactEmails: multiplicity,
    contactDomains: multiplicity,
    contactPhones: multiplicity,
    contactCompany: presence,
  })
  .partial();
export type ContactProperties = z.infer<typeof contactProperties>;
export const contactFieldNames: Record<keyof ContactProperties, string> = {
  contactEmails: "Email addresses",
  contactDomains: "Distinct email domains",
  contactPhones: "Phone numbers",
  contactCompany: "Company",
};
export const contactChoices = {
  contactEmails: multiplicity.options,
  contactDomains: multiplicity.options,
  contactPhones: multiplicity.options,
  contactCompany: presence.options,
} satisfies Record<keyof ContactProperties, string[]>;
export const contactKeys = Object.keys(
  contactFieldNames,
) as (keyof ContactProperties)[];
