import { extractDomainFromEmail, extractEmailAddress } from "@/utils/email";
import { phoneKey } from "@/utils/contacts/conversation-names";
import { contactValues, type UnifiedContact } from "@/utils/contacts/merge";
import type { ContactProperties } from "./contact-fields";

// Keep the snapshot version based on the original text. New filter fields
// must not turn unchanged contacts into thousands of contact edits.
export function contactRuleItem(
  person: UnifiedContact,
  source: "snapshot" | "selection" = "snapshot",
) {
  const emails = contactValues(person, "email");
  const phones = contactValues(person, "phoneNumber");
  const companies = contactValues(person, "company");
  const details = [...emails, ...phones, ...companies];
  return {
    itemId: person.key,
    title: person.name,
    sender: person.name,
    email: emails[0],
    text:
      source === "selection"
        ? details.join("\n").slice(0, 16_000)
        : [...details, ...contactValues(person, "position")].sort().join("\n"),
    ...contactCounts(emails, phones, companies),
  };
}

export function contactCounts(
  emails: string[],
  phones: string[],
  companies: string[],
): Required<ContactProperties> {
  const addresses = emails
    .map((value) => (extractEmailAddress(value) || value).trim().toLowerCase())
    .filter(Boolean);
  const domains = addresses.map(extractDomainFromEmail).filter(Boolean);
  const numbers = phones
    .map((value) => phoneKey(value) || value.trim())
    .filter(Boolean);
  return {
    contactEmails: multiplicity(addresses),
    contactDomains: multiplicity(domains),
    contactPhones: multiplicity(numbers),
    contactCompany: companies.some((c) => c.trim()) ? "Present" : "Missing",
  };
}

function multiplicity(values: string[]) {
  const size = new Set(values).size;
  return size === 0 ? "None" : size === 1 ? "One" : "Multiple";
}
