import { noteChecklist } from "@/utils/automation/checklist";
import { contactCounts } from "@/utils/automation/contact-context";
import { phoneKey } from "@/utils/contacts/conversation-names";
import type { RuleSample } from "@/utils/automation/library/sample";
import { triggerDomain, type RuleEvent } from "@/utils/automation/workspace";

// Synthetic examples never borrow context from a real account or conversation.
export function sampleEvent(
  sample: RuleSample,
  id: string,
  now: number,
  content = sample.example,
): RuleEvent {
  const domain = triggerDomain(sample.trigger);
  const [heading, ...body] =
    sample.trigger === "notes.checklist"
      ? [
          content.split("\n")[0].replace(/^# /, ""),
          ...noteChecklist(id, content).map((item) => item.text),
        ]
      : content.split(" · ");
  const title =
    domain === "messages"
      ? "Robin"
      : domain === "contacts" && sample.asArgument
        ? "Alex Kim"
        : heading;
  const text = body.length ? body.join(" · ") : content;
  const start = now + 45 * 86_400_000;
  return {
    id,
    itemId: id,
    title,
    text,
    ...(sample.asArgument && { argument: content }),
    ...(domain === "agents" &&
      sample.command && { title: "Workspace", sourceText: "Workspace" }),
    time: now,
    ...(sample.trigger === "tasks.completed" && { completedAt: now }),
    now: new Date(now).toISOString(),
    timezone: "UTC",
    ...(domain === "mail" && {
      mailboxId: "sandbox",
      messageId: id,
      direction:
        sample.trigger === "mail.inbox" || sample.trigger === "mail.sent"
          ? "Outgoing"
          : "Incoming",
      email: "robin@example.org",
      sender: "Robin",
    }),
    ...(domain === "messages" && {
      chatId: id,
      sender: "Robin",
      network: "SMS",
    }),
    ...(domain === "contacts" && {
      sender: title,
      ...(!sample.asArgument &&
        contactCounts(
          body.filter((value) => value.includes("@")),
          body.filter((value) => phoneKey(value)),
          body.filter((value) => !value.includes("@") && !phoneKey(value)),
        )),
      email: text.match(/[\w.-]+@[\w.-]+/)?.[0],
      network: sample.filters?.some((f) => f.field === "network")
        ? body[0]
        : undefined,
      text: body.length ? body.join("\n") : content,
      ...(sample.asArgument && { sourceText: "Alex Kim" }),
    }),
    ...(["calendars", "tasks"].includes(domain) && {
      start: new Date(start).toISOString(),
      estimatedSeconds: 2700,
      timing: body.includes("All day") ? "All day" : "Timed",
    }),
    ...(domain === "calendars" && {
      end: new Date(start + 3_600_000).toISOString(),
      calendarKey: "sandbox",
    }),
    ...(domain === "agents" &&
      !sample.command && {
        text:
          sample.trigger === "agents.waiting"
            ? (body[0] ?? "waitingOnUserInput")
            : "Agent finished its task",
      }),
  };
}
