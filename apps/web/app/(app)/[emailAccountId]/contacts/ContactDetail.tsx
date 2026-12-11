"use client";

import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { networkName, networkColor } from "@/utils/beeper/network";
import { contactValues, type UnifiedContact } from "@/utils/contacts/merge";
import type {
  BeeperContact,
  ContactAccount,
} from "@/utils/beeper/contact-types";

export function UnifiedContactDetail({
  person,
  onClose,
}: {
  person: UnifiedContact;
  onClose: () => void;
}) {
  const details = [
    ["Email", contactValues(person, "email")],
    ["Phone", contactValues(person, "phoneNumber")],
    ["Company", contactValues(person, "company")],
    ["Position", contactValues(person, "position")],
  ] as const;
  return (
    <>
      <div className="mb-2 flex items-start justify-between gap-2">
        <h2 className="text-lg font-medium">{person.name}</h2>
        <Button
          variant="ghost"
          size="iconXs"
          className="hidden shrink-0 md:inline-flex"
          aria-label="Close contact details"
          title="Close contact details"
          onClick={onClose}
        >
          <X className="size-4" />
        </Button>
      </div>
      {person.ambiguous && (
        <p className="mb-4 text-xs text-muted-foreground">
          Multiple profiles in the same app share this name. They are kept
          separate to avoid combining different people.
        </p>
      )}
      <dl className="mb-5 grid grid-cols-[auto_1fr] gap-x-5 gap-y-3 text-sm">
        {details
          .filter(([, values]) => values.length)
          .map(([label, values]) => (
            <div className="contents" key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 break-words select-text">
                {values.map((value) => (
                  <div key={value}>{value}</div>
                ))}
              </dd>
            </div>
          ))}
      </dl>
      <h3 className="mb-2 text-sm font-medium">Profiles</h3>
      {person.profiles.map((profile) => (
        <section key={profile.key} className="mb-3 rounded-lg border p-3">
          <h4
            className="mb-2 text-sm font-medium"
            style={{ color: networkColor(profile.network, 50, 78) }}
          >
            {profile.network}
          </h4>
          <div className="mb-3 space-y-1">
            {profile.links.map((link) => (
              <a
                key={link}
                href={link}
                target="_blank"
                rel="noreferrer"
                className="block break-all text-xs underline"
              >
                {link}
              </a>
            ))}
          </div>
          {profile.sources.map((source, index) => (
            <div
              key={`${source.key}:${index}`}
              className="border-t py-3 first:border-t-0"
            >
              <SourceContactDetail
                contact={source.contact}
                account={source.account}
              />
              <p className="mt-3 break-all text-xs text-muted-foreground select-text">
                Profile ID: {source.contact.id}
              </p>
            </div>
          ))}
        </section>
      ))}
    </>
  );
}
function SourceContactDetail({
  contact,
  account,
}: {
  contact: BeeperContact;
  account: Pick<ContactAccount, "id" | "name" | "network" | "source">;
}) {
  return (
    <>
      <h2 className="mb-1 text-lg font-medium">{contact.name}</h2>
      <p
        className="mb-5 text-xs"
        style={{ color: networkColor(account.network, 50, 78) }}
      >
        {networkName(account.network)} · {account.name}
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-3 text-sm">
        {contact.profileUnavailable && (
          <>
            <dt className="text-muted-foreground">Profile</dt>
            <dd>LinkedIn has not supplied this member’s profile details.</dd>
          </>
        )}
        {contact.profileUrl && (
          <>
            <dt className="text-muted-foreground">Profile</dt>
            <dd>
              <a
                className="underline"
                href={contact.profileUrl}
                target="_blank"
                rel="noreferrer"
              >
                Open profile
              </a>
            </dd>
          </>
        )}
        {contact.company && (
          <>
            <dt className="text-muted-foreground">Company</dt>
            <dd>{contact.company}</dd>
          </>
        )}
        {contact.position && (
          <>
            <dt className="text-muted-foreground">Position</dt>
            <dd>{contact.position}</dd>
          </>
        )}
        {contact.connectedOn && (
          <>
            <dt className="text-muted-foreground">Connected</dt>
            <dd>{contact.connectedOn}</dd>
          </>
        )}
        {contact.username && (
          <>
            <dt className="text-muted-foreground">Username</dt>
            <dd className="break-all select-text">{contact.username}</dd>
          </>
        )}
        {contact.phoneNumber && (
          <>
            <dt className="text-muted-foreground">Phone</dt>
            <dd className="break-all select-text">{contact.phoneNumber}</dd>
          </>
        )}
        {contact.email && (
          <>
            <dt className="text-muted-foreground">Email</dt>
            <dd className="break-all select-text">{contact.email}</dd>
          </>
        )}
      </dl>
      {Object.entries(contact.details ?? {})
        .filter(([, values]) => values.length)
        .map(([label, values]) => (
          <div key={label} className="mt-3 text-sm">
            <div className="text-muted-foreground">{label}</div>
            {values.map((value) => (
              <p
                className="whitespace-pre-wrap break-words select-text"
                key={value}
              >
                {value}
              </p>
            ))}
          </div>
        ))}
      {!contact.username &&
        account.source !== "conversation-extraction" &&
        !contact.phoneNumber &&
        !contact.email &&
        !contact.profileUrl &&
        !contact.company &&
        !contact.position && (
          <p className="text-xs text-muted-foreground">
            Beeper has not supplied a username, phone number, or email for this
            contact.
          </p>
        )}
      {account.source === "linkedin-session" ||
      account.source === "linkedin-portability" ? (
        <p className="mt-4 text-xs text-muted-foreground">
          Imported directly from LinkedIn. Open the profile to message this
          connection, or use their existing Beeper conversation.
        </p>
      ) : (
        contact.cannotMessage && (
          <p className="mt-4 text-xs text-muted-foreground">
            Beeper reports that a new direct message cannot currently be started
            with this contact.
          </p>
        )
      )}
    </>
  );
}
