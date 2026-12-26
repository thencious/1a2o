import { z } from "zod";
import { nonemptyLines } from "./conversation-lines";
import { meetingLink } from "@/utils/calendar/invite-link";
import { inviteTime } from "./invite-time";

export type InviteLine = {
  id: string;
  senderId: string;
  sender: string;
  text: string;
  time: string;
  outgoing: boolean;
};
export const meetingExtraction = z.object({
  found: z.boolean(),
  title: z.string().max(512),
  description: z.string().max(4000),
  start: z.string().nullable(),
  end: z.string().nullable(),
  mode: z.enum(["physical", "online", "unspecified"]),
  location: z.string().max(2000),
  meeting_url: z.string().nullable(),
  attendee_emails: z.array(z.string()).max(100),
  participant_ids: z.array(z.string()).max(100),
  source_message_ids: z.array(z.string()).max(50),
  warnings: z.array(z.string().max(500)).max(20),
});

export function lastConversationLines(messages: InviteLine[], limit = 50) {
  const sorted = [
    ...new Map(messages.map((message) => [message.id, message])).values(),
  ].sort(
    (a, b) =>
      Date.parse(a.time) - Date.parse(b.time) || a.id.localeCompare(b.id),
  );
  const lines = sorted.flatMap((message) =>
    nonemptyLines(message.text).map((text) => ({ ...message, text })),
  );
  return limit > 0 ? lines.slice(-limit) : [];
}

export function validatedInvite(
  extracted: z.infer<typeof meetingExtraction>,
  lines: InviteLine[],
  participants: { id: string; emails: string[] }[],
) {
  const warnings = [...extracted.warnings];
  const emails = new Set(
    lines
      .flatMap(
        (line) =>
          line.text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [],
      )
      .concat(participants.flatMap((person) => person.emails))
      .map((email) => email.toLowerCase()),
  );
  const validEmail = z.email();
  const guests = [
    ...new Set(
      extracted.attendee_emails.filter(
        (email) =>
          validEmail.safeParse(email).success &&
          emails.has(email.toLowerCase()),
      ),
    ),
  ];
  for (const id of guests.length ? [] : extracted.participant_ids) {
    const person = participants.find((person) => person.id === id);
    if (
      person?.emails.length === 1 &&
      !guests.some((email) =>
        person.emails.some(
          (candidate) => candidate.toLowerCase() === email.toLowerCase(),
        ),
      )
    )
      guests.push(person.emails[0]);
    if (
      person &&
      person.emails.length > 1 &&
      !guests.some((email) =>
        person.emails.some(
          (candidate) => candidate.toLowerCase() === email.toLowerCase(),
        ),
      )
    )
      warnings.push(
        "A participant has multiple email addresses. Choose the correct guest address.",
      );
  }
  const instant = z.iso.datetime({ offset: true });
  const timing = inviteTime(
    lines,
    extracted.source_message_ids,
    extracted.start && instant.safeParse(extracted.start).success
      ? new Date(extracted.start).toISOString()
      : null,
    extracted.end && instant.safeParse(extracted.end).success
      ? new Date(extracted.end).toISOString()
      : null,
  );
  let { start, end } = timing;
  if (start && !end) {
    end = new Date(Date.parse(start) + 30 * 60_000).toISOString();
    warnings.push("No end time was agreed; a 30-minute meeting is suggested.");
  }
  if (start && end && Date.parse(end) <= Date.parse(start)) {
    start = null;
    end = null;
    warnings.push("The meeting time needs clarification.");
  }
  const ids = new Set(lines.map((line) => line.id));
  if (
    !extracted.source_message_ids.length ||
    extracted.source_message_ids.some((id) => !ids.has(id))
  )
    throw new Error(
      "The meeting could not be tied to the recent conversation. Please try again.",
    );
  // Either field can contain a suggested URL. Only keep links from the chat.
  const location = extracted.location.trim();
  const meetingUrl = [extracted.meeting_url, location]
    .filter(
      (value): value is string =>
        !!value && lines.some((line) => line.text.includes(value)),
    )
    .map(meetingLink)
    .find(Boolean);
  if (!start) warnings.push("Add the agreed meeting date and start time.");
  return {
    title: extracted.title,
    description: extracted.description,
    start,
    end,
    ...("sourceZone" in timing && start && { sourceZone: timing.sourceZone }),
    guests,
    location: meetingUrl ?? (/\w+:\/\//i.test(location) ? "" : location),
    mode: extracted.mode,
    hasMeetingUrl: Boolean(meetingUrl),
    warnings: [...new Set(warnings)],
  };
}
export type PreparedMessageInvite = ReturnType<typeof validatedInvite> & {
  conference: "none" | "google_meet" | "zoom";
  candidateEmails: string[];
};
export type MessageInviteResult =
  | { kind: "email_request"; text: string; proposal?: PreparedMessageInvite }
  | { kind: "invitation"; proposal: PreparedMessageInvite };
