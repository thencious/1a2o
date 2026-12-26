import { getAction, getRule } from "@/__tests__/helpers";
import { getRuleConfig } from "@/utils/rule/consts";
import { mailboxWorkflow } from "@/utils/automation/mail-workflows";
import { synchronizedRule } from "@/utils/automation/upgrade";
import { defaultRules } from "@/utils/automation/local-rules";
import type { Observed } from "@/utils/automation/events";

const messages = [
  [
    "Business",
    "Project proposal",
    "Please review the contract and send the revised consulting proposal to our client before the procurement meeting.",
  ],
  [
    "Casual",
    "Beach picnic",
    "Hey sis, want to have a picnic with the family on Saturday? I can bring the dog and a frisbee.",
  ],
  [
    "Notification",
    "Delivery",
    "Automated notification. Parcel 4872 was delivered at 11:32 AM. Do not reply to this message.",
  ],
  ["Other", "Untitled", "---"],
] as const;
type MessageFacts = { outgoing?: boolean; list?: boolean; invite?: boolean };
const mail: [string, string, string, MessageFacts?][] = [
  [
    "Newsletter",
    "The Garden Weekly",
    "Your weekly newsletter. In this issue: summer fruit, garden paths, and three growing tips. You are subscribed to this publication.",
    { list: true },
  ],
  [
    "Marketing",
    "Weekend discount",
    "Flash sale! Save 40% on all our plants. Shop now using your discount code at checkout. Unsubscribe here.",
    { list: true },
  ],
  [
    "Calendar",
    "Calendar invitation",
    "Calendar notification: Invitation to product sync, Tuesday at 3 PM. Join meeting or RSVP in Calendar.",
    { invite: true },
  ],
  [
    "Receipt",
    "Receipt for purchase",
    "Payment receipt. Payment of $59.00 has been received. Order 348216 for a desk lamp. Amount due $0. This is an automatic receipt.",
  ],
  [
    "Notification",
    "Account access alert",
    "Automated account security notification: new sign-in detected on your account. No action required.",
  ],
  [
    "To Reply",
    "Quote revision",
    "From client to me: Hi, could you send me the revised quotation as a PDF by Friday? Thanks, Robin.",
  ],
  [
    "Awaiting Reply",
    "Missing attachment",
    "From me to supplier: Hi, could you please send me the missing signed document? Thanks. No response yet.",
    { outgoing: true },
  ],
  [
    "FYI",
    "General announcement",
    "From my manager to me: For your information, the team is moving to the West office in May. No action or reply needed.",
  ],
  [
    "Actioned",
    "Approved design",
    "Client asked me for the approved design. I sent it. Client replied: Thank you, I have received it. This is complete, no further action needed.",
  ],
];

const categories = [
  "NEWSLETTER",
  "MARKETING",
  "CALENDAR",
  "RECEIPT",
  "NOTIFICATION",
  "TO_REPLY",
  "AWAITING_REPLY",
  "FYI",
  "ACTIONED",
] as const;
const mailboxId = "fixture-mailbox";

export function categoryRules(domain: "messages" | "mail") {
  if (domain === "messages")
    return defaultRules("messages").map((rule) =>
      synchronizedRule("messages", rule),
    );
  return categories.map((systemType, i) => {
    const label = mail[i][0];
    const rule = mailboxWorkflow({
      ...getRule(
        getRuleConfig(systemType).instructions,
        [getAction({ label })],
        label,
      ),
      id: `${mailboxId}-${systemType}`,
      systemType,
      emailAccountId: mailboxId,
      runOnThreads: i >= 5,
    });
    if (!rule) throw new Error(`Missing default rule ${systemType}`);
    return rule;
  });
}
export function categoryEvents(domain: "messages" | "mail", time: number) {
  const samples: readonly (readonly [string, string, string, MessageFacts?])[] =
    domain === "mail" ? mail : messages;
  return samples.map(
    ([label, title, text, facts], i): { label: string; event: Observed } => {
      const id = `example-${i}`;
      if (domain === "messages")
        return {
          label,
          event: {
            trigger: "messages.received",
            item: { id, title, text, time, chatId: id, network: "SMS" },
            synced: {
              sourceAt: time,
              occurredAt: time,
              occurrence: id,
              fingerprint: id,
              revision: "initial",
              context: `Robin: ${text}`,
            },
          },
        };
      const outgoing = facts?.outgoing;
      const account = "owner@example.org";
      const from = outgoing ? account : "sender@example.org";
      const to = outgoing ? "supplier@example.org" : account;
      return {
        label,
        event: {
          trigger: "mail.inbox",
          item: {
            id,
            title,
            text,
            time,
            account,
            mailboxId,
            direction: outgoing ? "Outgoing" : "Incoming",
            thread: "New or continuing",
            mailStage: "Live",
            sender: outgoing ? "Owner" : "Robin",
            email: from,
            labels: [],
          },
          evidence: {
            context: {
              mailbox: account,
              isCalendarInvite: !!facts?.invite,
              mailingList: !!facts?.list,
              current: { from, to, subject: title, content: text },
              corrections: null,
              previousNewestFirst: [],
            },
            matched: [],
          },
        },
      };
    },
  );
}
