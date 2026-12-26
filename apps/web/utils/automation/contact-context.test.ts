import { describe, expect, it } from "vitest";
import { mergeContacts } from "@/utils/contacts/merge";
import { contactRuleItem, contactCounts } from "./contact-context";
import { contactKeys } from "./contact-fields";
import { matchesFilters, supportsFilter, workflowSchema } from "./workspace";
import { copySample } from "./library/sample";
import { contacts } from "./library/contacts";

describe("Contact facts in rules", () => {
  it("distinguishes address aliases, domains and phones across merged profiles", () => {
    const [person] = mergeContacts([
      {
        id: "a",
        network: "SMS",
        name: "Phone",
        fetchedAt: null,
        pages: 1,
        contacts: [
          {
            id: "p",
            name: "Jo Lee",
            email: "Jo@Example.org",
            phoneNumber: "+1 202 555 0138",
          },
        ],
      },
      {
        id: "b",
        network: "LinkedIn",
        name: "LinkedIn",
        fetchedAt: null,
        pages: 1,
        contacts: [
          {
            id: "s",
            name: "Jo Lee",
            emails: ["jo@example.org", "team@example.org"],
            phoneNumber: "(202) 555-0138",
            company: "North",
          },
        ],
      },
    ]);
    expect(person.profiles).toHaveLength(2);
    const item = contactRuleItem(person);
    expect(item).toMatchObject({
      contactEmails: "Multiple",
      contactDomains: "One",
      contactPhones: "One",
      contactCompany: "Present",
    });
    expect(item.text).toContain("team@example.org");
    expect(item.text).toContain("North");
    expect(
      contactCounts(
        ["Jo@Example.org", "jo@example.org", "Jo Lee <jo@example.org>"],
        [],
        [],
      ),
    ).toMatchObject({ contactEmails: "One", contactDomains: "One" });
    expect(
      contactCounts(
        ["a@example.org", "a@example.net"],
        ["+1 202 555 0118", "+1 202 555 0145"],
        [],
      ),
    ).toMatchObject({ contactDomains: "Multiple", contactPhones: "Multiple" });
  });
  it("uses the same editable criteria in the editor and on background events, with no model call", () => {
    const sample = contacts.find((c) =>
      c.filters?.some((f) => f.field === "contactDomains"),
    )!;
    const rule = workflowSchema.parse(copySample(sample));
    expect(rule.prompt).toBeUndefined();
    const item = { id: "sample", title: "Example", text: "Same text" };
    const same = {
      ...item,
      ...contactCounts(["me@studio.org", "us@studio.org"], [], []),
    };
    const different = {
      ...item,
      ...contactCounts(["me@studio.org", "me@studio.net"], [], []),
    };
    expect(matchesFilters(rule, same)).toBe(false);
    expect(matchesFilters(rule, different)).toBe(true);
    rule.filters[0].value = "One";
    expect(matchesFilters(rule, same)).toBe(true);
    expect(matchesFilters(rule, different)).toBe(false);
    for (const field of contactKeys) {
      expect(supportsFilter("contacts.created", field)).toBe(true);
      expect(supportsFilter("contacts.changed", field)).toBe(true);
      expect(supportsFilter("contacts.timer", field)).toBe(true);
      expect(supportsFilter("mail.received", field)).toBe(false);
    }
  });
  it("checks edits with neither contact method even without a company, and never guesses missing facts", () => {
    const sample = contacts.find(
      (c) =>
        c.trigger === "contacts.changed" &&
        c.filters?.some(
          (f) => f.field === "contactEmails" && f.value === "None",
        ) &&
        c.filters.some(
          (f) => f.field === "contactPhones" && f.value === "None",
        ),
    )!;
    const rule = workflowSchema.parse(copySample(sample));
    const item = { id: "edited", title: "Ellis", text: "" };
    expect(matchesFilters(rule, item)).toBe(false);
    expect(matchesFilters(rule, { ...item, contactPhones: "None" })).toBe(
      false,
    );
    expect(matchesFilters(rule, { ...item, contactEmails: "None" })).toBe(
      false,
    );
    for (const companies of [[], ["Studio"]]) {
      for (const emails of [[], ["me@example.org"]]) {
        for (const phones of [[], ["202-555-0135"]]) {
          expect(
            matchesFilters(rule, {
              ...item,
              ...contactCounts(emails, phones, companies),
            }),
          ).toBe(!emails.length && !phones.length);
        }
      }
    }
  });
  it("keeps unknown details separate from an explicitly empty address book field", () => {
    const sample = contacts.find(
      (c) =>
        c.trigger === "contacts.created" &&
        c.filters?.some(
          (f) => f.field === "contactEmails" && f.value === "None",
        ) &&
        c.filters.some(
          (f) => f.field === "contactCompany" && f.value === "Present",
        ),
    )!;
    const rule = workflowSchema.parse(copySample(sample));
    const item = { id: "new", title: "Ellis", text: "Studio" };
    expect(matchesFilters(rule, item)).toBe(false);
    expect(
      matchesFilters(rule, { ...item, ...contactCounts([], [], ["Studio"]) }),
    ).toBe(true);
    expect(
      matchesFilters(rule, {
        ...item,
        ...contactCounts([], ["202-555-0135"], ["Studio"]),
      }),
    ).toBe(false);
    expect(
      matchesFilters(rule, {
        ...item,
        ...contactCounts(["me@example.org"], [], ["Studio"]),
      }),
    ).toBe(false);
    expect(
      matchesFilters(rule, { ...item, ...contactCounts([], [], []) }),
    ).toBe(false);
  });
});
