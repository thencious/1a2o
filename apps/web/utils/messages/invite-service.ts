import { emailRequest } from "@/utils/automation/workspace";
import { commandPrompt } from "./command-prompts";
import { actionCompletion } from "@/utils/ai-routing/dispatch";
import "server-only";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import { getConversationInviteContext } from "@/utils/beeper/service";
import { contactDirectory } from "@/utils/contacts/directory";
import { mergeContacts, contactValues } from "@/utils/contacts/merge";
import { getCalendarDefaults } from "@/utils/calendar/defaults-store";
import { getTodoIntegration } from "@/utils/todo/integration-store";
import { taskPolicy } from "@/utils/todo/task-rules";
import { SafeError } from "@/utils/error";
import {
  lastConversationLines,
  meetingExtraction,
  validatedInvite,
  type MessageInviteResult,
} from "./invite";

export async function prepareConversationInvite(
  userId: string,
  chatId: string,
  timezone: string,
  options: { limit?: number; text?: string; fallback?: string } = {},
): Promise<MessageInviteResult> {
  const [context, directory, defaults, tasks] = await Promise.all([
    getConversationInviteContext(userId, chatId, options.limit ?? 50),
    contactDirectory(userId),
    getCalendarDefaults(userId),
    getTodoIntegration(userId),
  ]);
  const lines = lastConversationLines(context.messages, options.limit ?? 50);
  if (!lines.length)
    throw new SafeError(
      "There are no recent conversation lines to use for an invitation.",
    );
  if (lines.reduce((length, line) => length + line.text.length, 0) > 100_000)
    throw new SafeError(
      `The last ${options.limit ?? 50} lines are too long to analyze in one request. No invitation was sent.`,
    );
  const people = mergeContacts(directory.accounts);
  const normalize = (name: string) =>
    name.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
  const participants = context.participants
    .filter((person) => !person.self)
    .map((person) => {
      const byId = people.filter((candidate) =>
        candidate.profiles.some((profile) =>
          profile.sources.some(
            (source) =>
              source.account.id === context.accountId &&
              source.contact.id === person.id,
          ),
        ),
      );
      const matches = byId.length
        ? byId
        : people.filter((candidate) =>
            contactValues(candidate, "name").some(
              (name) => normalize(name) === normalize(person.name),
            ),
          );
      const emails = [
        ...new Set([
          ...(person.email ? [person.email] : []),
          ...(matches.length === 1 ? contactValues(matches[0], "email") : []),
        ]),
      ].filter((email) => z.email().safeParse(email).success);
      return { id: person.id, name: person.name, emails };
    });
  const policy = taskPolicy(tasks.taskRules);
  const timeInstructions = (
    await readFile(
      resolve(process.cwd(), "public/open-todo-zero/TIME-PICKING.md"),
      "utf8",
    )
  ).replaceAll(
    "{{LATE_NIGHT_CUTOFF}}",
    `${String(policy.lateNightHour).padStart(2, "0")}:00`,
  );
  const response = await actionCompletion(
    userId,
    "http://127.0.0.1:3010/api/v1/chat/completions",
    {
      method: "POST",
      signal: AbortSignal.timeout(180_000),
      headers: {
        Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
        "x-inbox-zero-feature": "Messages /invite meeting extraction",
        "x-inbox-zero-items": "1",
      },
      body: JSON.stringify({
        model: "nvidia/nemotron-3.5-super-vl:free",
        max_tokens: 4096,
        temperature: 0,
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "meeting_invitation",
            strict: true,
            schema: z.toJSONSchema(meetingExtraction),
          },
        },
        messages: [
          {
            role: "system",
            content:
              commandPrompt("calendars.invite", options.text) +
              "\n\n" +
              timeInstructions,
          },
          {
            role: "user",
            content: JSON.stringify({
              timezone,
              conversation: context.title,
              participants,
              lines,
            }),
          },
        ],
      }),
    },
  );
  if (!response.ok)
    throw new SafeError(
      `Meeting extraction failed (HTTP ${response.status}). No invitation was sent. Please try again later.`,
    );
  const data = await response.json();
  let extraction: z.infer<typeof meetingExtraction>;
  try {
    extraction = meetingExtraction.parse(
      JSON.parse(data.choices?.[0]?.message?.content ?? ""),
    );
  } catch {
    throw new SafeError(
      "The AI did not return a usable meeting proposal. No invitation was sent.",
    );
  }
  if (!extraction.found)
    throw new SafeError(
      `No meeting-organizing discussion was found in the last ${options.limit ?? 50} conversation lines.`,
    );
  if (
    !extraction.participant_ids.length &&
    participants.length === 1 &&
    !extraction.attendee_emails.length
  )
    extraction.participant_ids.push(participants[0].id);
  let proposal: ReturnType<typeof validatedInvite>;
  try {
    proposal = validatedInvite(extraction, lines, participants);
  } catch {
    throw new SafeError(
      "The meeting could not be tied to the recent conversation. No invitation was sent.",
    );
  }
  const candidateEmails = [
    ...new Set(
      participants
        .filter((person) => extraction.participant_ids.includes(person.id))
        .flatMap((person) => person.emails),
    ),
  ];
  if (!proposal.guests.length && !candidateEmails.length)
    return {
      kind: "email_request",
      text: options.fallback || emailRequest,
    };
  const conference: "none" | "google_meet" | "zoom" =
    proposal.mode === "online" && !proposal.hasMeetingUrl
      ? defaults.meetingProvider
      : "none";
  if (proposal.mode === "unspecified")
    proposal.warnings.push(
      "Choose an online meeting service or enter the physical meeting location.",
    );
  if (conference === "zoom" && !defaults.zoomMeetingUrl)
    proposal.warnings.push(
      "Add a Zoom personal meeting link in Settings → Calendars, or choose Google Meet.",
    );
  return {
    kind: "invitation",
    proposal: { ...proposal, conference, candidateEmails },
  };
}
