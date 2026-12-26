import type { RuleSample } from "./sample";

export const contacts: RuleSample[] = [
  {
    name: "Follow up with someone tomorrow",
    trigger: "contacts.command",
    command: "/followup",
    actions: [
      {
        kind: "tasks.create",
        title: "Follow up with {title}",
        text: "Use the saved contact details for {title}.\n{text}",
        minutes: 1440,
      },
    ],
    example: "Jules Bennett · jules@example.org",
  },
  {
    name: "Start a relationship note",
    trigger: "contacts.command",
    command: "/profile",
    actions: [
      {
        kind: "notes.create",
        title: "{title}",
        text: "{text}\n\n## How we met\n\n## What matters to them\n\n## Next conversation",
      },
    ],
    example: "Mai Chen · mai@example.org · Alder Studio",
  },
  {
    name: "Draft a friendly first message",
    trigger: "contacts.command",
    command: "/hello",
    prompt:
      "Write a warm introductory message addressing the selected contact by their saved name. Mention a listed organization if available. Ask one low-pressure question and avoid invented familiarity.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Robin Park · Robin@example.org · Harbor Design",
  },
  {
    name: "Catch new contacts with no usable name",
    trigger: "contacts.created",
    prompt:
      "Match only a contact whose display name consists of a phone number or email address in place of a person or organization name.",
    actions: [
      {
        kind: "tasks.create",
        title: "Identify contact · {title}",
        text: "Verify the person’s name before changing the record. {text}",
      },
    ],
    example: "+1 202 555 0146 · +1 202 555 0146",
  },
  {
    name: "Make a compact contact card",
    trigger: "contacts.command",
    command: "/card",
    actions: [
      {
        kind: "general.show",
        text: "{title}\n{text}",
      },
    ],
    example: "Luis Mora · luis@example.org · +1 202 555 0137 · North Studio",
  },
  {
    name: "Set a reminder to reconnect in a month",
    trigger: "contacts.command",
    command: "/reconnect",
    schedule: {
      anchor: "now",
      offset: 43_200,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.create",
        title: "Reconnect with {title}",
        text: "Review your earlier conversation and choose a personal reason to get in touch.",
      },
    ],
    example: "Ana Ruiz · ana@example.org",
  },
  {
    name: "Make a task for an introduction",
    trigger: "contacts.command",
    command: "/intro",
    actions: [
      {
        kind: "tasks.create",
        title: "Introduce {title}",
        text: "{argument}\n\nCheck both people are happy to be introduced before sharing contact details.",
      },
    ],
    asArgument: true,
    example:
      "Ask if they would like an introduction to the architect working on the garden.",
  },
  {
    name: "Ask for an email address politely",
    trigger: "contacts.command",
    command: "/askemail",
    prompt:
      "Write one short, friendly message addressed to the selected person by name asking which email address they prefer for follow-up. Leave out the existing contact details.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Nia West · +1 202 555 0161",
  },
  {
    name: "Check new work contacts missing an email",
    trigger: "contacts.created",
    prompt:
      "Match a contact that has an employer or job title in its details but no email address.",
    actions: [
      {
        kind: "tasks.create",
        title: "Find a preferred email for {title}",
        text: "Check with the person before adding a new address. {text}",
      },
    ],
    example: "Nico Lake · Stone Workshop · Production manager",
  },
  {
    name: "Prepare for a first call",
    trigger: "contacts.command",
    command: "/firstcall",
    prompt:
      "Write a short first-call agenda based on the contact’s stated organization. Include three open questions and the company’s exact name. Leave unstated priorities open.",
    actions: [
      {
        kind: "general.show",
        text: "{title}\n\n{text}",
      },
    ],
    example: "Kai Brooks · Elm Manufacturing · kai@example.org",
  },
  {
    name: "Start a meeting note for this person",
    trigger: "contacts.hotkey",
    command: "Ctrl+Alt+M",
    actions: [
      {
        kind: "notes.create",
        title: "Meeting · {title}",
        text: "{now}\n\n## Topics\n\n## Decisions\n\n## What I promised\n\n## What they promised",
      },
    ],
    example: "Sofia Lane · sofia@example.org",
  },
  {
    name: "Review a contact with multiple email addresses",
    trigger: "contacts.changed",
    filters: [
      {
        field: "contactEmails",
        operator: "equals",
        value: "Multiple",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "Review addresses for {title}",
        text: "Check whether each saved address is still valid. Keep alternate addresses until confirmed. {text}",
      },
    ],
    example: "Jules Cole · jules@example.org · jules.work@example.com",
  },
  {
    name: "Create a draft catch-up call for next week",
    trigger: "contacts.command",
    command: "/catchup",
    actions: [
      {
        kind: "calendars.event",
        title: "Catch up with {title}",
        text: "Confirm availability with {title} before adding guests.",
        minutes: 10_080,
        duration: 30,
      },
    ],
    example: "Jay Lin · jay@example.org",
  },
  {
    name: "Write a check-in after a long gap",
    trigger: "contacts.command",
    command: "/checkin",
    prompt:
      "Write a short friendly greeting addressed by the person’s saved name. Ask how they have been, keeping the tone natural and avoiding assumptions about when we last spoke.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Mina Fox · mina@example.org",
  },
  {
    name: "Remember someone from an event",
    trigger: "contacts.command",
    command: "/met",
    actions: [
      {
        kind: "notes.create",
        title: "Met · {title}",
        text: "{argument}\n\nSaved {now}\n\n## Follow-up",
      },
    ],
    asArgument: true,
    example: "Met at the design fair and discussed recycled paper samples.",
  },
  {
    name: "Identify shared inboxes",
    trigger: "contacts.created",
    prompt:
      "Match an organization’s shared service or team mailbox, such as a support or bookings desk, instead of a named person.",
    actions: [
      {
        kind: "notes.create",
        title: "Shared inbox · {title}",
        text: "{text}\n\n## What this inbox handles\n\n## Named contact if known",
      },
    ],
    example: "Ridge support desk · support@example.org · Ridge Equipment",
  },
  {
    name: "Draft a meeting request",
    trigger: "contacts.command",
    command: "/meet",
    prompt:
      "Write a brief meeting request addressed to the person by name. Ask for a convenient time and a preferred format. Avoid giving a date or implying confirmed availability.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Jordan Mills · jordan@example.org",
  },
  {
    name: "Make a call task due in three hours",
    trigger: "contacts.command",
    command: "/call",
    actions: [
      {
        kind: "tasks.create",
        title: "Call {title}",
        text: "Check the preferred phone number first.\n{text}",
        minutes: 180,
      },
    ],
    example: "Pat Daly · +1 202 555 0152",
  },
  {
    name: "Flag a contact with multiple phone numbers",
    trigger: "contacts.changed",
    filters: [
      {
        field: "contactPhones",
        operator: "equals",
        value: "Multiple",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "Check the preferred number for {title}",
        text: "Confirm which number to use. Preserve other numbers that still belong to this contact.",
      },
    ],
    example: "Dara Quinn · +1 202 555 0145 · +1 202 555 0186",
  },
  {
    name: "Prepare an email subject and greeting",
    trigger: "contacts.command",
    command: "/greeting",
    prompt:
      "Write a short email subject about getting in touch in the title field. Put a greeting using the contact’s saved name in the text field. Omit honorifics unless explicitly present.",
    actions: [
      {
        kind: "general.show",
        text: "{title}\n\n{text}",
      },
    ],
    example: "Lena Wu · lena@example.org",
  },
  {
    name: "Check a reference before hiring",
    trigger: "contacts.command",
    command: "/refcheck",
    actions: [
      {
        kind: "tasks.create",
        title: "Check references for {title}",
        text: "{argument}\n\nConfirm the scope and obtain consent before contacting anyone.",
      },
    ],
    asArgument: true,
    example:
      "Review their previous retail fit-out work and ask about delivery reliability.",
  },
  {
    name: "Save a supplier record",
    trigger: "contacts.command",
    command: "/supplier",
    actions: [
      {
        kind: "notes.create",
        title: "Supplier · {title}",
        text: "{text}\n\n## Materials or services\n\n## Prices\n\n## Lead time\n\n## Order history",
      },
    ],
    example: "Cora Ellis · Stoneware Supply · cora@example.org",
  },
  {
    name: "Check placeholder names on new or edited contacts",
    trigger: "contacts.created",
    orTriggers: [
      {
        trigger: "contacts.changed",
        filters: [],
      },
    ],
    prompt:
      "Match only a contact whose display name is a generic placeholder such as Unknown Caller, Unnamed Contact, FirstName LastName or Name Here.",
    actions: [
      {
        kind: "tasks.create",
        title: "Verify the name “{title}”",
        text: "Check the name and spelling against the original conversation or source profile before editing this contact.",
      },
    ],
    example: "Unknown Caller · +1 202 555 0170",
  },
  {
    name: "Make a research task before contacting someone",
    trigger: "contacts.command",
    command: "/prepare",
    actions: [
      {
        kind: "tasks.create",
        title: "Prepare to contact {title}",
        text: "Review the organization, what we can offer and one useful question.\n\n{text}",
      },
    ],
    example: "Malik Ross · City Instruments",
  },
  {
    name: "Draft a thank-you for a specific favor",
    trigger: "contacts.command",
    command: "/thanks",
    prompt:
      "Write a warm thank-you addressed to the selected contact. Use only the favor described in my input. Mention exactly what helped and avoid broad promises.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "Thanks for sending the Aurora sample pack before our deadline.",
  },
  {
    name: "Create a private record of what someone prefers",
    trigger: "contacts.command",
    command: "/preferences",
    actions: [
      {
        kind: "notes.create",
        title: "Preferences · {title}",
        text: "{argument}\n\nConfirmed details only",
      },
    ],
    asArgument: true,
    example: "Prefers calls on Thursdays and design mockups as PDF files.",
  },
  {
    name: "Review new contacts from LinkedIn",
    trigger: "contacts.created",
    filters: [
      {
        field: "network",
        operator: "contains",
        value: "LinkedIn",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "Review new connection · {title}",
        text: "Decide whether a personal introduction or a note about how you met would help.",
      },
    ],
    example: "Ellis Ross · LinkedIn · North Studio",
  },
  {
    name: "Write a request for a quote",
    trigger: "contacts.command",
    command: "/quote",
    prompt:
      "Write a brief quote request to the selected contact. Include the exact product and quantities supplied. Ask for lead time and delivery cost. Do not place an order.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "Request pricing for 150 recycled cardboard sleeves.",
  },
  {
    name: "Create a checklist for a new client",
    trigger: "contacts.command",
    command: "/client",
    actions: [
      {
        kind: "notes.create",
        title: "Client · {title}",
        text: "{text}\n\n## Goals\n\n## Scope and boundaries\n\n## Points of contact\n\n## Dates\n\n## Next approval",
      },
    ],
    example: "Nadia Cruz · Lake Agency · nadia@example.org",
  },
  {
    name: "Find records with a phone number in the name field",
    trigger: "contacts.changed",
    prompt:
      "Match a contact whose display name mixes a person’s name with a full phone number in the same field.",
    actions: [
      {
        kind: "tasks.create",
        title: "Review the display name for {title}",
        text: "Check whether the number should be kept separately in the phone field.",
      },
    ],
    example: "Nadia +1 202 555 0103 · +1 202 555 0103",
  },
  {
    name: "Prepare a contact introduction for a colleague",
    trigger: "contacts.command",
    command: "/introduce",
    prompt:
      "Write a brief natural introduction of the selected person to someone new. Use their exact name and listed organization. Leave out contact details and unsupported endorsements.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Aki Tan · Juniper Labs · aki@example.org",
  },
  {
    name: "Capture a lead with a next step",
    trigger: "contacts.command",
    command: "/lead",
    actions: [
      {
        kind: "tasks.create",
        title: "Qualify lead · {title}",
        text: "{argument}\n\nConfirm the need, timeline and next decision.",
        minutes: 4320,
      },
    ],
    asArgument: true,
    example: "Ask about workshop size and preferred delivery month.",
  },
  {
    name: "Collect accounts from the same person for review",
    trigger: "contacts.changed",
    filters: [
      {
        field: "network",
        operator: "contains",
        value: "LinkedIn",
      },
      {
        field: "network",
        operator: "contains",
        value: "WhatsApp",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "Review linked profiles for {title}",
        text: "Check that the LinkedIn and WhatsApp profiles belong to the same person. Keep distinct contact details.",
      },
    ],
    example: "Kai Nguyen · LinkedIn, WhatsApp",
  },
  {
    name: "Record a call outcome",
    trigger: "contacts.command",
    command: "/called",
    actions: [
      {
        kind: "notes.create",
        title: "Call · {title}",
        text: "{now}\n\n{argument}\n\n## Next action",
      },
    ],
    asArgument: true,
    example: "Agreed to send two samples after the new material arrives.",
  },
  {
    name: "Make a negotiation checklist",
    trigger: "contacts.command",
    command: "/negotiate",
    prompt:
      "Write a neutral discussion checklist from the information I provide. Include the stated quantity, open questions and a way to compare offers. Mark assumptions.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    asArgument: true,
    example:
      "Discuss a quote for 240 printed labels and whether delivery is included.",
  },
  {
    name: "Check edited contacts with no email or phone",
    trigger: "contacts.changed",
    filters: [
      {
        field: "contactEmails",
        operator: "equals",
        value: "None",
      },
      {
        field: "contactPhones",
        operator: "equals",
        value: "None",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "Check how to reach {title}",
        text: "Look for a confirmed email address or phone number in the source profile before editing the record.",
      },
    ],
    example: "Ren Chen · Horizon Design",
  },
  {
    name: "Plan a 15-minute welcome call",
    trigger: "contacts.command",
    command: "/welcome",
    actions: [
      {
        kind: "calendars.event",
        title: "Welcome · {title}",
        text: "Introduce ourselves and ask about a useful next step. Confirm availability first.",
        minutes: 1440,
        duration: 15,
      },
    ],
    example: "Alex Flynn · New Leaf Studio",
  },
  {
    name: "Write a gentle follow-up on a proposal",
    trigger: "contacts.command",
    command: "/proposal",
    prompt:
      "Write one short, friendly follow-up using the proposal name in my input. Ask if a question or clarification would help. Avoid implying the contact has already accepted.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "Check in on the Harbor workshop proposal.",
  },
  {
    name: "Start a collaborator page",
    trigger: "contacts.command",
    command: "/partner",
    actions: [
      {
        kind: "notes.create",
        title: "Collaboration · {title}",
        text: "{text}\n\n## Shared goal\n\n## Responsibilities\n\n## Decisions\n\n## Next milestone",
      },
    ],
    example: "Sid Green · sid@example.org · Branch Studio",
  },
  {
    name: "Keep new recruiter contacts easy to revisit",
    trigger: "contacts.created",
    prompt:
      "Match only a contact whose recorded job title identifies them as a recruiter or talent acquisition specialist.",
    actions: [
      {
        kind: "notes.create",
        title: "Recruiting · {title}",
        text: "{text}\n\n## Role and company\n\n## Application status\n\n## Questions",
      },
    ],
    example: "Sue Nash · Talent Acquisition Specialist · Nook Systems",
  },
  {
    name: "Review a contact after a job change",
    trigger: "contacts.command",
    command: "/newrole",
    actions: [
      {
        kind: "tasks.create",
        title: "Update work details for {title}",
        text: "{argument}\n\nConfirm the new role and keep any still-valid personal addresses.",
      },
    ],
    asArgument: true,
    example: "Moved to Ash Works as head of production.",
  },
  {
    name: "Sketch an interview question set",
    trigger: "contacts.command",
    command: "/interview",
    prompt:
      "Write five open questions for a first conversation with someone from the named organization. Include the organization’s name. Avoid inferring the person’s responsibilities.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Imani Bell · River Publishing · imani@example.org",
  },
  {
    name: "Save the current contact details before an edit",
    trigger: "contacts.hotkey",
    command: "Ctrl+Alt+B",
    actions: [
      {
        kind: "notes.create",
        title: "Contact snapshot · {title}",
        text: "Recorded {now}\n\n{text}",
      },
    ],
    example: "Joni Fox · joni@example.org · +1 202 555 0118",
  },
  {
    name: "Organize a contact’s referrals",
    trigger: "contacts.command",
    command: "/referrals",
    actions: [
      {
        kind: "notes.create",
        title: "Referrals · {title}",
        text: "{argument}\n\n## Introductions requested\n\n## Permissions\n\n## Outcomes",
      },
    ],
    asArgument: true,
    example: "Offered to introduce two local distributors after the launch.",
  },
  {
    name: "Find contacts using a generic billing address",
    trigger: "contacts.created",
    prompt:
      "Match only an email address for a shared billing, accounts payable or invoicing team.",
    actions: [
      {
        kind: "tasks.create",
        title: "Confirm the billing contact · {title}",
        text: "Verify the correct person or shared address for invoices. {text}",
      },
    ],
    example: "North Office · billing@example.org",
  },
  {
    name: "Make a speaking invitation",
    trigger: "contacts.command",
    command: "/speaker",
    prompt:
      "Write a personal invitation to speak at the named event. Include the event name, topic and any stated constraints. Ask for interest and avoid suggesting agreement.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "Invite a guest to speak about model making at the Lantern festival.",
  },
  {
    name: "Track a referral I received",
    trigger: "contacts.command",
    command: "/referred",
    actions: [
      {
        kind: "tasks.create",
        title: "Follow up on referral from {title}",
        text: "{argument}\n\nMention the introduction only with permission.",
        minutes: 2880,
      },
    ],
    asArgument: true,
    example: "Talk to the recommended studio about ceramic molds.",
  },
  {
    name: "Prepare a portfolio request",
    trigger: "contacts.command",
    command: "/portfolio",
    prompt:
      "Write a friendly note asking for a link to recent work relevant to the supplied field. Keep the specialty and avoid requesting confidential material.",
    actions: [
      {
        kind: "general.show",
        text: "{title}\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Looking for examples of recent exhibition lighting projects.",
  },
  {
    name: "Start a note for a contractor",
    trigger: "contacts.command",
    command: "/contractor",
    actions: [
      {
        kind: "notes.create",
        title: "Contractor · {title}",
        text: "{text}\n\n## Scope\n\n## Estimate\n\n## Availability\n\n## Access arrangements\n\n## Work completed",
      },
    ],
    example: "Rae Fox · Oak Repairs · rae@example.org",
  },
  {
    name: "Review a contact with several email domains",
    trigger: "contacts.changed",
    filters: [
      {
        field: "contactDomains",
        operator: "equals",
        value: "Multiple",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "Confirm work email for {title}",
        text: "Review which business addresses are current without discarding other profiles.",
      },
    ],
    example: "Wren Reed · wren@example.com · wren@example.org",
  },
  {
    name: "Prepare a calendar hold for a longer consultation",
    trigger: "contacts.command",
    command: "/consult",
    actions: [
      {
        kind: "calendars.event",
        title: "Consultation with {title}",
        text: "{argument}",
        minutes: 2880,
        duration: 60,
      },
    ],
    asArgument: true,
    example:
      "Review the sample materials and agree on the next round of tests.",
  },
  {
    name: "Record a project team member’s role",
    trigger: "contacts.command",
    command: "/team",
    actions: [
      {
        kind: "notes.create",
        title: "Team role · {title}",
        text: "{argument}\n\n## Responsibilities\n\n## Dependencies\n\n## Backup person",
      },
    ],
    asArgument: true,
    example: "Dara handles the lighting plan for the theater project.",
  },
  {
    name: "Turn a networking goal into a task",
    trigger: "contacts.command",
    command: "/goal",
    prompt:
      "Write a specific task title and a short body with one concrete next step for this relationship. Include the actual goal or project name in the body.",
    actions: [
      {
        kind: "tasks.create",
        title: "{title}",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "Explore a joint exhibit called Quiet Forms with this artist.",
  },
  {
    name: "Create a quick directory entry",
    trigger: "contacts.command",
    command: "/directory",
    prompt:
      "Write one directory line with the saved name and organization. Include the full name exactly and leave out personal phone numbers and email addresses.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Ria Green · Northlight Studio · ria@example.org",
  },
  {
    name: "Record the context for a personal gift",
    trigger: "contacts.command",
    command: "/gift",
    actions: [
      {
        kind: "notes.create",
        title: "Gift ideas · {title}",
        text: "{argument}\n\n## Past gifts\n\n## Ideas to revisit",
      },
    ],
    asArgument: true,
    example: "Likes small notebooks, dark green covers and mechanical pencils.",
  },
  {
    name: "Create a reminder for a guest’s visit",
    trigger: "contacts.command",
    command: "/visit",
    actions: [
      {
        kind: "tasks.create",
        title: "Prepare for visit by {title}",
        text: "{argument}\n\nConfirm arrival details, access and anything to bring.",
      },
    ],
    asArgument: true,
    example: "Arrange a workshop tour for two visitors from West Mill.",
  },
  {
    name: "Keep track of a mentoring relationship",
    trigger: "contacts.command",
    command: "/mentor",
    actions: [
      {
        kind: "notes.create",
        title: "Mentoring · {title}",
        text: "{text}\n\n## Goals\n\n## Questions\n\n## Advice to try\n\n## Next conversation",
      },
    ],
    example: "Toby West · Elm Lab · toby@example.org",
  },
  {
    name: "Ask for the best way to stay in touch",
    trigger: "contacts.command",
    command: "/channel",
    prompt:
      "Write a short greeting with the saved person’s name and ask which contact method they prefer. Keep the message suitable for either email or chat.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Eva North · eva@example.org · +1 202 555 0138",
  },
  {
    name: "Keep a record of new guilds",
    trigger: "contacts.created",
    filters: [
      {
        field: "title",
        operator: "contains",
        value: "Guild",
      },
    ],
    actions: [
      {
        kind: "notes.create",
        title: "Association · {title}",
        text: "{text}\n\n## Member services\n\n## Relevant events",
      },
    ],
    example: "Ceramics Guild · hello@example.org",
  },
  {
    name: "Write a request for feedback",
    trigger: "contacts.command",
    command: "/feedback",
    prompt:
      "Write a short request for feedback on the supplied deliverable. Include the deliverable name and one specific question about usability. Avoid inventing a deadline.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "Ask for feedback on the Drift onboarding guide.",
  },
  {
    name: "Make a task to verify a phone number",
    trigger: "contacts.command",
    command: "/phonecheck",
    actions: [
      {
        kind: "tasks.create",
        title: "Confirm the number for {title}",
        text: "Verify the current number before calling. Keep other valid numbers.\n\n{text}",
      },
    ],
    example: "Val Hunt · +1 202 555 0148",
  },
  {
    name: "Capture a media contact",
    trigger: "contacts.command",
    command: "/press",
    actions: [
      {
        kind: "notes.create",
        title: "Press · {title}",
        text: "{text}\n\n## Publication and beat\n\n## Previous coverage\n\n## Relevant story ideas\n\n## Pitch status",
      },
    ],
    example: "Rico Lowe · Beacon Journal · rico@example.org",
  },
  {
    name: "Plan a short interview slot",
    trigger: "contacts.command",
    command: "/interviewslot",
    actions: [
      {
        kind: "calendars.event",
        title: "Interview · {title}",
        text: "{argument}",
        minutes: 4320,
        duration: 45,
      },
    ],
    asArgument: true,
    example: "Discuss the candidate’s recent product photography work.",
  },
  {
    name: "Organize business card follow-up",
    trigger: "contacts.command",
    command: "/businesscard",
    actions: [
      {
        kind: "tasks.create",
        title: "Review business card for {title}",
        text: "Compare saved details against the card, check spelling and note how we met.\n\n{text}",
      },
    ],
    example: "Ava Shaw · Plain Paper · ava@example.org",
  },
  {
    name: "Prepare a partner update",
    trigger: "contacts.command",
    command: "/update",
    prompt:
      "Write a short collaborative update using the information supplied. Name the specific project, what changed and any decision still needed. Preserve uncertainty.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "The Brook launch is on track but we still need a decision on the venue.",
  },
  {
    name: "Find organization-only records",
    trigger: "contacts.created",
    prompt:
      "Match only when the display name is clearly an organization or business rather than a named individual.",
    actions: [
      {
        kind: "notes.create",
        title: "Organization · {title}",
        text: "{text}\n\n## Named contacts\n\n## Service provided",
      },
    ],
    example: "Lake Print Services Ltd · studio@example.org",
  },
  {
    name: "Prepare to reconnect after a conference",
    trigger: "contacts.command",
    command: "/conference",
    schedule: {
      anchor: "now",
      offset: 2880,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.create",
        title: "Follow up with {title} after the event",
        text: "{argument}\n\nMention the shared event and check for existing messages first.",
      },
    ],
    asArgument: true,
    example: "Met during the design conference workshop on sustainable paper.",
  },
  {
    name: "Ask for an updated address book entry",
    trigger: "contacts.command",
    command: "/verify",
    prompt:
      "Write a short message addressed to the saved name asking whether their contact details are current. Avoid repeating private addresses or phone numbers in the message.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Nolan Day · nolan@example.org",
  },
  {
    name: "Start an alumni contact note",
    trigger: "contacts.command",
    command: "/alumni",
    actions: [
      {
        kind: "notes.create",
        title: "Alumni · {title}",
        text: "{argument}\n\n## Shared activities\n\n## Topics to revisit\n\n## Last conversation",
      },
    ],
    asArgument: true,
    example: "Both volunteered for the university photography club.",
  },
  {
    name: "Review a shared support channel",
    trigger: "contacts.changed",
    filters: [
      {
        field: "email",
        operator: "starts",
        value: "support@",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "Verify support channel · {title}",
        text: "Check whether the current address is still the right channel for service requests. {email}",
      },
    ],
    example: "Alder Studio · support@example.org",
  },
  {
    name: "Generate a concise relationship summary",
    trigger: "contacts.command",
    command: "/summary",
    prompt:
      "Write two short sentences for my private notes. First name the project or occasion we shared. Then describe the person’s stated contribution. Omit guesses about seniority or closeness.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "We worked together on the Tern exhibition. They arranged the workshop venue.",
  },
  {
    name: "Save a business opportunity from a conversation",
    trigger: "contacts.command",
    command: "/opportunity",
    actions: [
      {
        kind: "notes.create",
        title: "Opportunity · {title}",
        text: "{argument}\n\n## Problem and constraints\n\n## Timing\n\n## Open questions\n\n## Next step",
      },
    ],
    asArgument: true,
    example: "Potential collaboration on a small batch of recycled stationery.",
  },
  {
    name: "Create a reminder for a promised sample",
    trigger: "contacts.command",
    command: "/sample",
    actions: [
      {
        kind: "tasks.create",
        title: "Send the sample to {title}",
        text: "{argument}\n\nConfirm the delivery address directly before dispatch.",
        minutes: 1440,
      },
    ],
    asArgument: true,
    example: "They requested the matte finish in dark blue.",
  },
  {
    name: "Prepare a reference request",
    trigger: "contacts.command",
    command: "/reference",
    prompt:
      "Write a polite request for permission to list this person as a reference for the supplied role. Name the role and allow them to decline.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "Ask for a reference for a furniture designer position.",
  },
  {
    name: "Make a project handoff checklist",
    trigger: "contacts.command",
    command: "/handoff",
    prompt:
      "Write a short handoff checklist for the named work. Preserve file names, separate access from ownership and include a confirmation step.",
    actions: [
      {
        kind: "tasks.create",
        title: "Prepare handoff to {sourceTitle}",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "Hand over gallery.pdf and the print schedule.",
  },
  {
    name: "Set up a note for wholesale contacts",
    trigger: "contacts.created",
    filters: [
      {
        field: "text",
        operator: "contains",
        value: "Wholesale",
      },
    ],
    actions: [
      {
        kind: "notes.create",
        title: "Wholesale contact · {title}",
        text: "{text}\n\n## Price list\n\n## Minimum order\n\n## Shipping",
      },
    ],
    example: "Sana Pike · Pine Wholesale",
  },
  {
    name: "Draft a request for permission to share details",
    trigger: "contacts.command",
    command: "/consent",
    prompt:
      "Write a brief question addressed to the selected person by name asking whether I may share their business contact details for an introduction. Omit the details themselves.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Suri Voss · suri@example.org",
  },
  {
    name: "Track a new contact’s trial period",
    trigger: "contacts.command",
    command: "/trial",
    schedule: {
      anchor: "now",
      offset: 20_160,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.create",
        title: "Ask {title} about their trial",
        text: "{argument}\n\nReview existing feedback and ask one useful question.",
      },
    ],
    asArgument: true,
    example: "Two-week pilot of the workshop scheduling tool.",
  },
  {
    name: "Create a named call sheet",
    trigger: "contacts.command",
    command: "/callsheet",
    actions: [
      {
        kind: "notes.create",
        title: "Call sheet · {title}",
        text: "{text}\n\n## Purpose\n\n## Questions\n\n## Decisions needed\n\n## Next action",
      },
    ],
    example: "Jon Aster · jon@example.org",
  },
  {
    name: "Prepare a warm event reminder",
    trigger: "contacts.command",
    command: "/reminder",
    prompt:
      "Write a friendly reminder for this contact about the named event. Restate the supplied date and location. Avoid assuming that they confirmed attendance.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "Oak open house on Saturday at the library.",
  },
  {
    name: "Record a press request as a task",
    trigger: "contacts.command",
    command: "/pressrequest",
    actions: [
      {
        kind: "tasks.create",
        title: "Respond to media request from {title}",
        text: "{argument}\n\nCheck the requested deadline and confirm any quotation before release.",
        priority: "important",
      },
    ],
    asArgument: true,
    example:
      "An editor asked for a short comment on the new neighborhood market.",
  },
  {
    name: "Prepare a question for a mentor",
    trigger: "contacts.command",
    command: "/advice",
    prompt:
      "Write a concise request for advice based on the choice I describe. Preserve both alternatives and ask for a perspective instead of asking the mentor to decide for me.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "Should I focus on ceramics or printmaking for my next course?",
  },
  {
    name: "Build a volunteer role note",
    trigger: "contacts.command",
    command: "/volunteer",
    actions: [
      {
        kind: "notes.create",
        title: "Volunteer · {title}",
        text: "{argument}\n\n## Availability\n\n## Role\n\n## Training needed",
      },
    ],
    asArgument: true,
    example: "Prefers the welcome desk on Saturday mornings.",
  },
  {
    name: "Review a business relationship after 90 days",
    trigger: "contacts.command",
    command: "/quarter",
    schedule: {
      anchor: "now",
      offset: 129_600,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.create",
        title: "Review relationship with {title}",
        text: "Check for open commitments or a useful reason to reconnect after 90 days.",
      },
    ],
    example: "Dev Gray · dev@example.org",
  },
  {
    name: "Flag a company contact without an email or phone",
    trigger: "contacts.created",
    filters: [
      {
        field: "contactCompany",
        operator: "equals",
        value: "Present",
      },
      {
        field: "contactEmails",
        operator: "equals",
        value: "None",
      },
      {
        field: "contactPhones",
        operator: "equals",
        value: "None",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "Check ways to reach {title}",
        text: "Look for a verified contact method in the original source before adding one.",
      },
    ],
    example: "Seth Hall · West Studio",
  },
  {
    name: "Prepare a personal congratulations message",
    trigger: "contacts.command",
    command: "/congrats",
    prompt:
      "Write a warm congratulations message addressed directly to this person. Name the award or project and the achievement. Avoid implying that I attended.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "Won the Spring Craft Award for a handmade chair.",
  },
  {
    name: "Make a note for an expert I can consult",
    trigger: "contacts.command",
    command: "/expert",
    actions: [
      {
        kind: "notes.create",
        title: "Expertise · {title}",
        text: "{argument}\n\n## Questions to ask\n\n## Relevant examples\n\n## Referrals",
      },
    ],
    asArgument: true,
    example: "Works on industrial ceramics and glaze testing.",
  },
  {
    name: "Draft a gentle introduction after a referral",
    trigger: "contacts.command",
    command: "/via",
    prompt:
      "Write a first message in two sentences. State that the named referrer suggested I get in touch about the stated topic. Ask whether the person has time to chat about it. Use the referrer’s exact name. Attribute no opinions, praise or motives to them.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "Leah suggested I contact this person about sustainable packaging.",
  },
  {
    name: "Save a record of preferred pronunciation",
    trigger: "contacts.command",
    command: "/pronounce",
    actions: [
      {
        kind: "notes.create",
        title: "Pronunciation · {title}",
        text: "{argument}\n\nUse the wording given by the person.",
      },
    ],
    asArgument: true,
    example: "Prefers the short name Jo, pronounced like Joe.",
  },
  {
    name: "Create a review task for a sponsorship lead",
    trigger: "contacts.command",
    command: "/sponsor",
    actions: [
      {
        kind: "tasks.create",
        title: "Review sponsorship fit · {title}",
        text: "{argument}\n\nCheck alignment, audience, timing and who should make contact.",
      },
    ],
    asArgument: true,
    example: "Potential sponsor for the community science fair.",
  },
  {
    name: "Prepare a neutral apology",
    trigger: "contacts.command",
    command: "/apology",
    prompt:
      "Write one sentence apologizing directly for what I did. Mention the incident by name and the action I missed. Keep to those facts and stop before discussing consequences or future actions.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "I missed the Eastbank planning call without giving notice.",
  },
  {
    name: "Draft a calendar hold for a studio tour",
    trigger: "contacts.command",
    command: "/tour",
    actions: [
      {
        kind: "calendars.event",
        title: "Studio tour · {title}",
        text: "Confirm arrival instructions and accessibility before inviting guests. {argument}",
        minutes: 10_080,
        duration: 90,
      },
    ],
    asArgument: true,
    example: "Tour the printing room and the material library.",
  },
  {
    name: "Track a recommendation from this person",
    trigger: "contacts.command",
    command: "/recommended",
    actions: [
      {
        kind: "notes.create",
        title: "Recommended by {title}",
        text: "{argument}\n\n## What I tried\n\n## What to report back",
      },
    ],
    asArgument: true,
    example: "Try the public workshop on Saturday and bring a sketchbook.",
  },
  {
    name: "Record a loan of equipment",
    trigger: "contacts.command",
    command: "/loan",
    actions: [
      {
        kind: "tasks.create",
        title: "Check equipment loan with {title}",
        text: "{argument}\n\nConfirm the return arrangement and condition.",
        minutes: 10_080,
      },
    ],
    asArgument: true,
    example: "Lent the folding display stands for the exhibition.",
  },
  {
    name: "Prepare a testimonial request",
    trigger: "contacts.command",
    command: "/testimonial",
    prompt:
      "Write a short invitation for honest feedback on the named work. Include the project name and make clear that publication would require separate permission.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "Feedback on the Indigo shop renovation.",
  },
  {
    name: "Prepare questions for a stockist",
    trigger: "contacts.command",
    command: "/stockist",
    prompt:
      "Write a concise set of questions about the named product for a potential stockist. Cover minimum quantities, delivery and availability. Include the product name verbatim.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "Alder ceramic mugs in the satin glaze.",
  },
  {
    name: "Keep a record of a contact’s availability",
    trigger: "contacts.command",
    command: "/availability",
    actions: [
      {
        kind: "notes.create",
        title: "Availability · {title}",
        text: "{argument}\n\nRecorded {now}\nConfirm before booking.",
      },
    ],
    asArgument: true,
    example: "Generally available after 3 PM on weekdays, London time.",
  },
  {
    name: "Draft an invitation to participate in research",
    trigger: "contacts.command",
    command: "/participant",
    prompt:
      "Write a low-pressure research invitation naming the topic and time commitment. Make participation optional. Avoid assumptions about eligibility or consent.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "A 20-minute interview about public library checkouts.",
  },
  {
    name: "Make a name badge preview",
    trigger: "contacts.command",
    command: "/badge",
    actions: [
      {
        kind: "general.show",
        text: "{title}\n{argument}",
      },
    ],
    asArgument: true,
    example: "Workshop facilitator",
  },
  {
    name: "Prepare a thank-you task for a volunteer",
    trigger: "contacts.command",
    command: "/volunteerthanks",
    schedule: {
      anchor: "now",
      offset: 1440,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.create",
        title: "Thank {title} for volunteering",
        text: "{argument}\n\nMention the specific contribution in a personal message.",
        priority: "unimportant",
      },
    ],
    asArgument: true,
    example: "Helped set up the welcome desk and greeted speakers.",
  },
];
