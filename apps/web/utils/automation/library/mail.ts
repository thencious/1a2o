import type { RuleSample } from "./sample";

const openTicket: NonNullable<RuleSample["filters"]> = [
  { field: "title", operator: "contains", value: "[Ticket #" },
  { field: "title", operator: "contains", value: "[Closed]", join: "andNot" },
];

export const mail: RuleSample[] = [
  {
    name: "Flag requests with a deadline",
    trigger: "mail.received",
    prompt:
      "Match only when the sender asks me to do something and states a deadline for it.",
    actions: [
      {
        kind: "mail.star",
      },
      {
        kind: "mail.label",
        label: "Due soon",
      },
    ],
    example: "Please return the signed quote by Friday at noon.",
  },
  {
    name: "Track orders in transit",
    trigger: "mail.received",
    prompt:
      "Match only shipment confirmations with a dispatched parcel or a live tracking number.",
    actions: [
      {
        kind: "mail.label",
        label: "Shipping",
      },
    ],
    example: "Your order has shipped. Track parcel CX731 with the carrier.",
  },
  {
    name: "File receipts for purchases",
    trigger: "mail.received",
    prompt:
      "Match only payment receipts for completed purchases. The payment must have succeeded.",
    actions: [
      {
        kind: "mail.label",
        label: "Receipts",
      },
    ],
    example: "Receipt for order 606. We received your payment of $42.",
  },
  {
    name: "Pull action items out of a long email",
    trigger: "mail.command",
    command: "/nextsteps",
    prompt:
      "Write a checklist of requests made of me. Copy each deliverable, name and deadline using the sender’s wording, including relative weekdays. Keep requesters separate from owners. Leave unassigned work unassigned.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Priya needs the floor plan by Monday and the venue deposit receipt by Friday.",
  },
  {
    name: "Catch sign-in warnings",
    trigger: "mail.received",
    prompt:
      "Match only warnings about an unexpected sign-in, suspicious account access or an unrecognized device.",
    actions: [
      {
        kind: "mail.star",
      },
      {
        kind: "mail.label",
        label: "Account security",
      },
    ],
    example: "We detected an unusual login from a new device. Was this you?",
  },
  {
    name: "Turn an email into a task",
    trigger: "mail.command",
    command: "/totask",
    prompt:
      "Write a short imperative task title and a checklist in the body using the requested work. Preserve any project identifier in the checklist.",
    actions: [
      {
        kind: "tasks.create",
        title: "{title}",
        text: "{text}",
      },
    ],
    example: "Review the Northwind proposal and return comments on the budget.",
  },
  {
    name: "Find bills that still need payment",
    trigger: "mail.received",
    prompt:
      "Match only a bill, invoice or payment request with an outstanding balance to pay.",
    actions: [
      {
        kind: "mail.label",
        label: "Bills due",
      },
    ],
    example: "Statement 7104 has an unpaid balance of $215 due on 3 June.",
  },
  {
    name: "Highlight changes to upcoming travel",
    trigger: "mail.received",
    prompt:
      "Match only when a booked trip is disrupted by a delay, cancellation or itinerary change.",
    actions: [
      {
        kind: "mail.star",
      },
      {
        kind: "mail.label",
        label: "Travel changes",
      },
    ],
    example:
      "Your train 804 will depart two hours late. Here are your new travel details.",
  },
  {
    name: "Draft a short answer to the open question",
    trigger: "mail.command",
    command: "/answer",
    prompt:
      "Write a short reply to the latest question in this email. Mention its topic. When an essential detail or document is missing, ask the sender to provide it. Avoid promising an outcome.",
    actions: [
      {
        kind: "mail.draftReply",
        text: "{text}",
      },
    ],
    example:
      "Can you review the Atlas drawings? I have not attached the latest set yet.",
  },
  {
    name: "Collect reservations and tickets",
    trigger: "mail.received",
    prompt:
      "Match only confirmations of an actual reservation, booked stay or issued ticket.",
    actions: [
      {
        kind: "mail.label",
        label: "Bookings",
      },
    ],
    example:
      "Booking confirmed. Your room at Lake House is reserved for 8 August.",
  },
  {
    name: "Remind me about a thread tomorrow",
    trigger: "mail.command",
    command: "/chase",
    schedule: {
      anchor: "now",
      offset: 1440,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.create",
        title: "Follow up on {title}",
        text: "Check for a reply before following up with {sender}. {text}",
      },
    ],
    example: "Final quote for the studio",
  },
  {
    name: "Prioritize requests for approval",
    trigger: "mail.received",
    prompt:
      "Match requests for my approval. The sender needs my authorization, sign-off or decision to move ahead. Exclude news of decisions that have already been made.",
    actions: [
      {
        kind: "mail.star",
      },
      {
        kind: "mail.label",
        label: "Approval needed",
      },
    ],
    example: "We are blocked until you approve the revised purchase order.",
  },
  {
    name: "Summarize for a busy reader",
    trigger: "mail.command",
    command: "/brief",
    prompt:
      "Write three short lines covering the key news, the decision needed and any dates. Preserve the project name and state when no decision is requested.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "The Vega launch moves to 8 July. We need a choice between the two venues by Thursday.",
  },
  {
    name: "Spot expiring trials before billing",
    trigger: "mail.received",
    prompt:
      "Match any notice saying a free trial is about to end and a charge will follow. Exclude offers to start a trial.",
    actions: [
      {
        kind: "tasks.create",
        title: "Review renewal for {title}",
        text: "Check terms and decide whether to keep this trial. {text}",
      },
    ],
    example:
      "Your free trial ends tomorrow and your card will be charged $19 automatically.",
  },
  {
    name: "Separate newsletters from personal mail",
    trigger: "mail.received",
    prompt:
      "Match recurring editorial newsletters or digests containing several stories or articles.",
    actions: [
      {
        kind: "mail.label",
        label: "Reading list",
      },
    ],
    example:
      "Issue 28 of our weekly digest. Five reads on design, cities and food. Unsubscribe below.",
  },
  {
    name: "Catch undelivered email",
    trigger: "mail.received",
    prompt:
      "Match a bounce, failed delivery, rejection by a recipient’s mail server or other notice of undeliverable email. Exclude successful deliveries.",
    actions: [
      {
        kind: "mail.star",
      },
      {
        kind: "mail.label",
        label: "Delivery failed",
      },
    ],
    example:
      "Delivery failure. Your message to team@example.com was rejected because the mailbox does not exist.",
  },
  {
    name: "Extract meeting logistics",
    trigger: "mail.command",
    command: "/logistics",
    prompt:
      "Write a compact meeting card. Copy the event name, date, time, time zone, place and join link verbatim from the email. Leave missing fields blank and preserve partial dates exactly.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Meet for Cedar kickoff at 15:00 CET on May 9 in Studio 3.",
  },
  {
    name: "Keep important documents together",
    trigger: "mail.received",
    prompt:
      "Match only notices that all parties have finished signing a document and a completed copy is available.",
    actions: [
      {
        kind: "mail.label",
        label: "Signed documents",
      },
    ],
    example:
      "The agreement is fully signed by all parties. Download your completed copy.",
  },
  {
    name: "Follow up on a refund",
    trigger: "mail.received",
    schedule: {
      anchor: "now",
      offset: 10_080,
      late: "now",
    },
    prompt:
      "Match only confirmations that a refund has been initiated or issued.",
    actions: [
      {
        kind: "tasks.create",
        title: "Check refund for {title}",
        text: "Check that the promised credit appeared before contacting support. {text}",
      },
    ],
    example:
      "Your refund of $68 has been issued. Allow five working days for the credit.",
  },
  {
    name: "Ask for a missing attachment",
    trigger: "mail.command",
    command: "/missingfile",
    prompt:
      "Write a polite reply asking the sender to resend the missing file. Use its exact name when supplied and keep the request to two sentences.",
    actions: [
      {
        kind: "mail.draftReply",
        text: "{text}",
      },
    ],
    example:
      "I attached blueprint.pdf for the workshop. Please check it today.",
  },
  {
    name: "Flag failed payments before service stops",
    trigger: "mail.received",
    prompt:
      "Match only alerts that an attempted subscription or bill payment failed or was declined.",
    actions: [
      {
        kind: "mail.star",
      },
      {
        kind: "tasks.create",
        title: "Resolve billing issue for {title}",
        text: "Verify the issue in the provider’s own app. {text}",
      },
    ],
    example:
      "Your monthly payment failed. Access will end next week unless the balance is settled.",
  },
  {
    name: "Find time-sensitive forms",
    trigger: "mail.received",
    prompt:
      "Match only a request for the recipient to complete a specific form, survey for registration or application questionnaire.",
    actions: [
      {
        kind: "mail.label",
        label: "Forms to complete",
      },
    ],
    example:
      "We need you to fill out the enrollment form before your first day.",
  },
  {
    name: "Save a reference copy as a note",
    trigger: "mail.command",
    command: "/clipmail",
    actions: [
      {
        kind: "notes.create",
        title: "{title}",
        text: "From {sender}\n\n{text}",
      },
    ],
    example: "Oak supplier catalogue for the spring collection",
  },
  {
    name: "Group school notices for parents",
    trigger: "mail.received",
    prompt:
      "Match only school communications to families about classes, closures, trips, schedules or permission slips.",
    actions: [
      {
        kind: "mail.label",
        label: "School",
      },
    ],
    example:
      "Dear families, school will close at noon for teacher conferences this Wednesday.",
  },
  {
    name: "Make a long reply concise",
    trigger: "mail.command",
    command: "/trimreply",
    prompt:
      "Rewrite my supplied draft in fewer words while preserving its decisions, proper nouns and dates. Return only the revised email body.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "I wanted to reach out and let you know that we have decided to move Indigo to Tuesday.",
  },
  {
    name: "Collect customer issues needing attention",
    trigger: "mail.received",
    prompt:
      "Match only a customer reporting that a product or service they use is broken or unusable.",
    actions: [
      {
        kind: "mail.label",
        label: "Customer issues",
      },
      {
        kind: "tasks.create",
        title: "Investigate {title}",
        text: "Check the customer report from {sender}. {text}",
      },
    ],
    example:
      "I bought your scanner last week and it now jams on every page. Can you help?",
  },
  {
    name: "Confirm what we agreed",
    trigger: "mail.command",
    command: "/recap",
    prompt:
      "Write a reply that repeats the specific agreement and checks that the sender understood it the same way. Retain quantities and project names.",
    actions: [
      {
        kind: "mail.draftReply",
        text: "{text}",
      },
    ],
    example: "For Project Willow we settled on 12 chairs and two oak tables.",
  },
  {
    name: "Track planned service interruptions",
    trigger: "mail.received",
    prompt:
      "Match only notices of planned service unavailability affecting customers at a stated time.",
    actions: [
      {
        kind: "mail.label",
        label: "Downtime",
      },
    ],
    example:
      "Scheduled maintenance will take the portal offline from 2 to 4 AM on Saturday.",
  },
  {
    name: "Star documents that need a signature or corrections",
    trigger: "mail.received",
    prompt:
      "Match either a request for me to sign a specific document that still needs my signature, or a notice that a submission has been returned for correction or resubmission. Exclude confirmations that nothing more is needed.",
    actions: [
      {
        kind: "mail.star",
      },
    ],
    example:
      "Please sign the attached lease renewal to finish your application.",
  },
  {
    name: "Prepare a response to a price quote",
    trigger: "mail.command",
    command: "/quotecheck",
    prompt:
      "Write a quote breakdown. Copy the exact amount and currency. Separate what that price covers from extra charges and unknowns. Treat additions to the price as separate costs. Finish with up to three useful questions.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "We can supply the Birch desk for EUR 830 plus shipping. Lead time depends on the finish.",
  },
  {
    name: "Make changed appointments stand out",
    trigger: "mail.received",
    prompt:
      "Match only confirmations that a previously scheduled appointment has been moved or canceled.",
    actions: [
      {
        kind: "mail.label",
        label: "Appointment changes",
      },
    ],
    example: "Your dentist appointment has moved from Wednesday to Thursday.",
  },
  {
    name: "Capture account closure deadlines",
    trigger: "mail.received",
    prompt:
      "Match only a provider’s notice that my existing account or stored data will be removed after a specified date or delay.",
    actions: [
      {
        kind: "tasks.create",
        title: "Review account notice from {sender}",
        text: "Check the closure date and export anything needed. {text}",
      },
    ],
    example:
      "Your inactive workspace and its files will be permanently removed in 30 days.",
  },
  {
    name: "Turn feedback into a revision brief",
    trigger: "mail.command",
    command: "/revisions",
    prompt:
      "Write a revision brief. Start the text with the exact name of the deliverable, then list requested changes, unchanged elements and questions.",
    actions: [
      {
        kind: "notes.create",
        title: "{title}",
        text: "{text}",
      },
    ],
    example:
      "For the Lotus poster, enlarge the date and keep the logo as it is.",
  },
  {
    name: "Find invitations that need an RSVP",
    trigger: "mail.received",
    prompt:
      "Match invitations where I still need to answer whether I am coming. Exclude acknowledgements of a response I already gave.",
    actions: [
      {
        kind: "mail.label",
        label: "RSVP",
      },
    ],
    example: "Please RSVP to our gallery opening by 15 May. Will you join us?",
  },
  {
    name: "Flag expiring domains and certificates",
    trigger: "mail.received",
    prompt:
      "Match only warnings about a domain registration or a site certificate approaching expiration.",
    actions: [
      {
        kind: "mail.star",
      },
      {
        kind: "tasks.create",
        title: "Review expiry of {title}",
        text: "Check the renewal in the service dashboard. {text}",
      },
    ],
    example: "Your domain registration for example.org expires in seven days.",
  },
  {
    name: "Write a gracious decline",
    trigger: "mail.command",
    command: "/pass",
    prompt:
      "Write a warm refusal of this invitation. Name the occasion and thank the sender. Give no invented excuse.",
    actions: [
      {
        kind: "mail.draftReply",
        text: "{text}",
      },
    ],
    example: "Would you join the judging panel for the Lantern festival?",
  },
  {
    name: "Track reimbursements",
    trigger: "mail.received",
    prompt:
      "Match only updates on a submitted expense report, mileage claim or reimbursement request.",
    actions: [
      {
        kind: "mail.label",
        label: "Expenses",
      },
    ],
    example: "Your travel reimbursement claim has been approved for payment.",
  },
  {
    name: "Collect delivery problems",
    trigger: "mail.received",
    prompt:
      "Match only delivery attempts that failed, shipments held for an issue or parcels requiring delivery instructions.",
    actions: [
      {
        kind: "mail.label",
        label: "Delivery exceptions",
      },
      {
        kind: "mail.star",
      },
    ],
    example:
      "Delivery attempt failed. Your parcel is on hold until a new address is confirmed.",
  },
  {
    name: "Highlight a teammate waiting for files",
    trigger: "mail.received",
    prompt:
      "Match only when someone asks me to send, upload or give them access to specific files.",
    actions: [
      {
        kind: "mail.label",
        label: "Files requested",
      },
    ],
    example: "Please share the final artwork folder with me so I can print it.",
  },
  {
    name: "Read a message in English",
    trigger: "mail.command",
    command: "/inenglish",
    prompt:
      "Translate the email into natural English. Preserve names, URLs, dates and reference codes exactly. Keep a short original paragraph structure.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Le colis RB741 arrivera demain à votre bureau.",
  },
  {
    name: "Protect a new device return window",
    trigger: "mail.received",
    prompt:
      "Match only a purchase confirmation that gives a specific return deadline or return period for the item just bought.",
    actions: [
      {
        kind: "tasks.create",
        title: "Check return window for {title}",
        text: "Test the purchase and note the final return date. {text}",
      },
    ],
    example:
      "Thanks for buying the monitor. You have 14 days from delivery to return this order.",
  },
  {
    name: "Collect applications and interview updates",
    trigger: "mail.received",
    prompt:
      "Match updates from an employer or recruiter about my own active application or interview process.",
    actions: [
      {
        kind: "mail.label",
        label: "Job search",
      },
    ],
    example:
      "Thank you for interviewing. We would like to move your application to the final stage.",
  },
  {
    name: "Convert a complaint into a support handoff",
    trigger: "mail.command",
    command: "/casefile",
    prompt:
      "Write a support case with the reported issue, impact, steps already tried and unanswered questions. Keep the original ticket ID in the body.",
    actions: [
      {
        kind: "notes.create",
        title: "Support case · {title}",
        text: "{text}",
      },
    ],
    example:
      "Ticket Q804. Downloads fail on mobile even after a restart. The client cannot get a boarding pass.",
  },
  {
    name: "Recognize password reset requests",
    trigger: "mail.received",
    prompt:
      "Match a service email with a link or code specifically for resetting the account password.",
    actions: [
      {
        kind: "mail.label",
        label: "Access requests",
      },
    ],
    example:
      "We received your password reset request. Follow the link to choose a new password.",
  },
  {
    name: "Organize software purchase records",
    trigger: "mail.received",
    prompt:
      "Match only confirmations of a newly issued software license, entitlement or activation key.",
    actions: [
      {
        kind: "mail.label",
        label: "Licenses",
      },
    ],
    example:
      "Your license for PhotoDesk Pro is ready. The activation key is in your account.",
  },
  {
    name: "Follow up on a proposal in three days",
    trigger: "mail.command",
    command: "/proposalcheck",
    schedule: {
      anchor: "now",
      offset: 4320,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.create",
        title: "Check response to {title}",
        text: "Look for a reply or a request for changes before sending a follow-up. {text}",
      },
    ],
    example: "Community garden proposal",
  },
  {
    name: "Extract names and responsibilities",
    trigger: "mail.command",
    command: "/owners",
    prompt:
      "Write a list pairing each named person with their explicitly assigned work. Keep tasks without an owner separate.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Sasha handles lighting. Marco has the venue keys. Catering still needs an owner.",
  },
  {
    name: "Flag changes in subscription price",
    trigger: "mail.received",
    prompt:
      "Match only notices that the price of a service I already pay for will change.",
    actions: [
      {
        kind: "mail.label",
        label: "Price changes",
      },
    ],
    example:
      "Your current subscription fee will increase from $9 to $12 next month.",
  },
  {
    name: "Organize code review requests",
    trigger: "mail.received",
    prompt:
      "Match only when I have been requested as a reviewer of a pull request or code change.",
    actions: [
      {
        kind: "mail.label",
        label: "Code reviews",
      },
    ],
    example:
      "Avery requested your review on pull request 681 to update the navigation.",
  },
  {
    name: "Mark invoices with a literal subject prefix",
    trigger: "mail.received",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Invoice #",
      },
    ],
    actions: [
      {
        kind: "mail.label",
        label: "Invoice numbers",
      },
    ],
    example: "Invoice #1942 for design services",
  },
  {
    name: "Outline what changed in a contract",
    trigger: "mail.command",
    command: "/changes",
    prompt:
      "Write a short comparison of the previous and proposed terms explicitly described in the email. Include the contract name. Mark unclear changes for review.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "The Maple agreement would move from 30 to 45 days for payment and keep its current fee.",
  },
  {
    name: "Save a visitor’s arrival details",
    trigger: "mail.received",
    prompt:
      "Match only confirmed building entry, guest access or visitor check-in instructions for a specific visit.",
    actions: [
      {
        kind: "mail.label",
        label: "Visitors",
      },
    ],
    example:
      "Your guest pass for Studio 6 is confirmed. Check in at the west desk on arrival.",
  },
  {
    name: "Separate transaction disputes",
    trigger: "mail.received",
    prompt:
      "Match only updates concerning a payment dispute or chargeback that has already been opened.",
    actions: [
      {
        kind: "mail.label",
        label: "Disputes",
      },
    ],
    example:
      "We have finished reviewing your dispute for transaction 210. The chargeback was approved.",
  },
  {
    name: "Create a quick call brief",
    trigger: "mail.command",
    command: "/beforecall",
    prompt:
      "Write a call brief with the contact, stated purpose, outstanding decision and one opening question. Preserve the project name.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "We should call about the Juniper fit-out. We need agreement on the tile delivery date.",
  },
  {
    name: "Label open support tickets in received and sent mail",
    trigger: "mail.received",
    filters: openTicket,
    orTriggers: [{ trigger: "mail.sent", filters: openTicket }],
    actions: [
      {
        kind: "mail.label",
        label: "Support tickets",
      },
    ],
    example: "[Ticket #482] Can you check the delivery address?",
  },
  {
    name: "Keep a record of policy changes",
    trigger: "mail.received",
    prompt:
      "Match when a provider announces a change to its legal terms, privacy policy or user agreement. A policy copy or a link with no change announcement does not qualify.",
    actions: [
      {
        kind: "mail.label",
        label: "Terms updates",
      },
    ],
    example:
      "Our privacy policy is changing on July 1. Review the updated terms here.",
  },
  {
    name: "Organize grant and scholarship decisions",
    trigger: "mail.received",
    prompt:
      "Match only final award or rejection decisions about a submitted scholarship or grant application.",
    actions: [
      {
        kind: "mail.label",
        label: "Funding decisions",
      },
    ],
    example:
      "We are pleased to award your submitted research proposal a grant of $4,000.",
  },
  {
    name: "Request a clear decision date",
    trigger: "mail.command",
    command: "/decisiondate",
    prompt:
      "Write a short, courteous reply asking by what date a decision is needed. Mention the specific choice and avoid selecting an option.",
    actions: [
      {
        kind: "mail.draftReply",
        text: "{text}",
      },
    ],
    example:
      "Would you prefer the Amber finish or the Walnut finish for the new desk?",
  },
  {
    name: "Pick out warranty confirmations",
    trigger: "mail.received",
    prompt:
      "Match only product warranty registrations or confirmations of extended coverage on a purchased item.",
    actions: [
      {
        kind: "mail.label",
        label: "Warranties",
      },
    ],
    example:
      "The warranty for your new dishwasher has been registered successfully.",
  },
  {
    name: "Turn an agenda into a prep checklist",
    trigger: "mail.command",
    command: "/prepwork",
    prompt:
      "Write a verb-led title and a prep checklist. In the checklist name the meeting and list each requested material on a separate line, preserving the sender’s wording.",
    actions: [
      {
        kind: "tasks.create",
        title: "{title}",
        text: "{text}",
      },
    ],
    example:
      "At the River review we will discuss the drawings. Please bring printed elevations.",
  },
  {
    name: "Save a list of links from an email",
    trigger: "mail.command",
    command: "/linklist",
    prompt:
      "Write a Markdown list of the exact URLs in the email with a short description next to each. Do not open any links.",
    actions: [
      {
        kind: "notes.create",
        title: "Links · {title}",
        text: "{text}",
      },
    ],
    example:
      "See the guide at https://example.org/guide and the worksheet at https://example.org/sheet.",
  },
  {
    name: "Find requests for reference checks",
    trigger: "mail.received",
    prompt:
      "Match requests for me to give a reference, recommendation or employment verification for a specific individual. Exclude offers to supply references to me.",
    actions: [
      {
        kind: "mail.label",
        label: "References",
      },
    ],
    example:
      "Could you provide a professional reference for Nia as part of her application?",
  },
  {
    name: "Catch online storage limits",
    trigger: "mail.received",
    prompt:
      "Match only a warning that my account is approaching or has already reached a storage limit.",
    actions: [
      {
        kind: "tasks.create",
        title: "Review storage for {title}",
        text: "Check usage and decide what to keep. {text}",
      },
    ],
    example: "Your cloud storage is 98% full. New uploads may stop soon.",
  },
  {
    name: "Draft a gentle payment reminder",
    trigger: "mail.command",
    command: "/paymentnote",
    prompt:
      "Write a polite payment follow-up for the supplied invoice. Keep its exact reference and ask for a status update without assuming a late payment.",
    actions: [
      {
        kind: "mail.draftReply",
        text: "{text}",
      },
    ],
    example:
      "Invoice IR-580 for the studio prints was sent last month. Is there an update?",
  },
  {
    name: "Collect course materials",
    trigger: "mail.received",
    prompt:
      "Match messages from an instructor or course platform releasing actual readings, lecture slides or homework for a class.",
    actions: [
      {
        kind: "mail.label",
        label: "Coursework",
      },
    ],
    example:
      "Week four lecture slides and the assignment sheet for Intro to Art are now available.",
  },
  {
    name: "Flag a direct invitation to collaborate",
    trigger: "mail.received",
    prompt:
      "Match only a personal proposal to work together on a named creative, technical or research project.",
    actions: [
      {
        kind: "mail.label",
        label: "Collaborations",
      },
    ],
    example: "Would you join me as co-author on the Tides photo book?",
  },
  {
    name: "Find export downloads before they expire",
    trigger: "mail.received",
    prompt:
      "Match only a notice that a requested data export or archive is ready and its download has an expiry.",
    actions: [
      {
        kind: "tasks.create",
        title: "Collect export from {sender}",
        text: "Open the service directly and check the download deadline. {text}",
      },
    ],
    example:
      "Your requested archive is ready. The download expires in 48 hours.",
  },
  {
    name: "Mark legal and administrative appointments",
    trigger: "mail.received",
    prompt:
      "Match only a confirmed visit to a government office, consulate or public records office.",
    actions: [
      {
        kind: "mail.label",
        label: "Official appointments",
      },
    ],
    example:
      "Your passport appointment at the consulate is confirmed for Monday at 10:30.",
  },
  {
    name: "Create a plain-language explanation",
    trigger: "mail.command",
    command: "/plainmail",
    prompt:
      "Explain the email in everyday language. Keep reference numbers and distinguish required actions from optional ones.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Under file ZR443 the beneficiary may elect to defer distribution by submitting a form.",
  },
  {
    name: "Star a direct introduction",
    trigger: "mail.received",
    prompt:
      "Match an email that actively introduces me to another named person in the same exchange.",
    actions: [
      {
        kind: "mail.star",
      },
    ],
    example:
      "Leah, meet Arun, our local architect. Arun, Leah is designing a small studio.",
  },
  {
    name: "Organize printed proofs for review",
    trigger: "mail.received",
    prompt:
      "Match only when a print shop asks me to inspect a proof before a production run.",
    actions: [
      {
        kind: "mail.label",
        label: "Print proofs",
      },
    ],
    example:
      "Please review the proof of your menu and approve it before we start printing.",
  },
  {
    name: "Collect rent and building notices",
    trigger: "mail.received",
    prompt:
      "Match notices from building management about maintenance, access, inspections or resident services.",
    actions: [
      {
        kind: "mail.label",
        label: "Building",
      },
    ],
    example:
      "Dear resident, we will test the building fire alarms on Tuesday morning.",
  },
  {
    name: "Save feedback for a performance review",
    trigger: "mail.command",
    command: "/wins",
    prompt:
      "Write an evidence note for my next performance review. Preserve the exact compliment, project name and any results that were stated.",
    actions: [
      {
        kind: "notes.create",
        title: "Feedback · {title}",
        text: "{text}",
      },
    ],
    example:
      "You did a great job on Dawn. Your redesign reduced the setup steps from nine to four.",
  },
  {
    name: "Find volunteer shift assignments",
    trigger: "mail.received",
    prompt:
      "Match only confirmation that I was assigned to a specific volunteer shift or duty.",
    actions: [
      {
        kind: "mail.label",
        label: "Volunteer shifts",
      },
    ],
    example:
      "You are assigned to the food bank check-in desk on Saturday from 9 to 12.",
  },
  {
    name: "Catch calendar sync failure reports",
    trigger: "mail.received",
    prompt:
      "Match only reports of a failed synchronization between connected calendar services.",
    actions: [
      {
        kind: "mail.label",
        label: "Sync issues",
      },
    ],
    example:
      "We could not sync your work calendar. Please reconnect it to resume updates.",
  },
  {
    name: "Spot overdue library items",
    trigger: "mail.received",
    prompt:
      "Match only a library notice that a borrowed item is due soon or past its return date.",
    actions: [
      {
        kind: "mail.label",
        label: "Returns",
      },
      {
        kind: "mail.star",
      },
    ],
    example:
      "Your loan of The Glass City is overdue. Please return or renew it.",
  },
  {
    name: "Star a thread with a keyboard shortcut",
    trigger: "mail.hotkey",
    command: "Ctrl+Alt+S",
    actions: [
      {
        kind: "mail.star",
      },
    ],
    example: "Review the annual report",
  },
  {
    name: "Gather donation acknowledgments",
    trigger: "mail.received",
    prompt:
      "Match a charity receipt or acknowledgment for a donation I have already made.",
    actions: [
      {
        kind: "mail.label",
        label: "Donations",
      },
    ],
    example:
      "Thank you for your gift of $75. Attached is your donation receipt.",
  },
  {
    name: "Turn a vendor update into a client note",
    trigger: "mail.command",
    command: "/clientupdate",
    prompt:
      "Write a short customer update limited to the order name, confirmed progress and expected next step. Use only customer-facing facts. Omit all internal matters, supplier discussions, prices, margins and speculation entirely.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    example:
      "The Kestrel order is assembled. Packing will take another day. Our unit margin is being discussed internally.",
  },
  {
    name: "Track competition entries",
    trigger: "mail.received",
    prompt:
      "Match only a competition or festival organizer confirming receipt of an entry I submitted.",
    actions: [
      {
        kind: "mail.label",
        label: "Submissions",
      },
    ],
    example:
      "We received your short film entry for the summer festival. Your entry number is F52.",
  },
  {
    name: "Flag customs holds",
    trigger: "mail.received",
    prompt:
      "Match notices that an international parcel is being held for customs paperwork or import clearance.",
    actions: [
      {
        kind: "mail.label",
        label: "Customs",
      },
    ],
    example: "Your shipment is held at customs pending an import declaration.",
  },
  {
    name: "Draft a request for an itemized receipt",
    trigger: "mail.command",
    command: "/itemize",
    prompt:
      "Write a friendly request for an itemized receipt for the named order. Include the provided order identifier exactly.",
    actions: [
      {
        kind: "mail.draftReply",
        text: "{text}",
      },
    ],
    example: "For order AB-1928 I only received the card payment confirmation.",
  },
  {
    name: "Separate outage resolutions",
    trigger: "mail.received",
    prompt:
      "Match only a provider confirming that a previously reported incident is fully resolved and service is restored.",
    actions: [
      {
        kind: "mail.label",
        label: "Service restored",
      },
    ],
    example:
      "Incident 736 is resolved. The dashboard is fully operational again.",
  },
  {
    name: "Remember to check a promised sample",
    trigger: "mail.command",
    command: "/samplecheck",
    schedule: {
      anchor: "now",
      offset: 20_160,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.create",
        title: "Check arrival of {title}",
        text: "Confirm the sample arrived and record first impressions. {text}",
      },
    ],
    example: "Walnut veneer samples",
  },
  {
    name: "Save event recordings",
    trigger: "mail.received",
    prompt:
      "Match follow-up emails with an available recording or replay of a past event.",
    actions: [
      {
        kind: "mail.label",
        label: "Replays",
      },
    ],
    example:
      "Thanks for attending. Watch the webinar replay using the link below.",
  },
  {
    name: "Organize a move",
    trigger: "mail.received",
    prompt:
      "Match a confirmed booking for movers, packing services or a home utility transfer. Exclude offers, estimates and quote requests without a booking.",
    actions: [
      {
        kind: "mail.label",
        label: "Moving",
      },
    ],
    example:
      "Your moving crew is booked for 7 June. We will bring packing materials.",
  },
  {
    name: "Check a quote for hidden assumptions",
    trigger: "mail.command",
    command: "/assumptions",
    prompt:
      "Write two lists separating explicit promises from assumptions the buyer would need to verify. Name the quoted service.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "The Sequoia installation includes the frame. We normally finish in one day, subject to access.",
  },
  {
    name: "Collect my outbound estimates",
    trigger: "mail.inbox",
    filters: [
      {
        field: "direction",
        operator: "equals",
        value: "Outgoing",
      },
    ],
    prompt:
      "Match only an email I sent offering a specific price for work or goods.",
    actions: [
      {
        kind: "mail.label",
        label: "Quotes sent",
      },
    ],
    example:
      "I can complete the outdoor signs for $900 including installation.",
  },
  {
    name: "Track lost property claims",
    trigger: "mail.received",
    prompt:
      "Match only updates about a specific missing item report, lost bag search or recovered possession.",
    actions: [
      {
        kind: "mail.label",
        label: "Lost property",
      },
    ],
    example:
      "We located your missing backpack under claim 84. It is ready for collection.",
  },
  {
    name: "Save publication acceptance letters",
    trigger: "mail.received",
    prompt:
      "Match only editorial decisions accepting my article, manuscript or artwork for publication.",
    actions: [
      {
        kind: "mail.label",
        label: "Published work",
      },
    ],
    example: "We are delighted to accept your essay for the autumn issue.",
  },
  {
    name: "Highlight a finished repair",
    trigger: "mail.received",
    prompt:
      "Match a service center announcing that a repaired item is ready for me to collect.",
    actions: [
      {
        kind: "mail.label",
        label: "Ready to collect",
      },
    ],
    example:
      "Your laptop repair is complete. You can collect the device at the front desk.",
  },
  {
    name: "Build a packing list from an organizer’s email",
    trigger: "mail.command",
    command: "/packlist",
    prompt:
      "Write a Markdown checklist of items the organizer actually asks participants to bring. Keep quantities and equipment names.",
    actions: [
      {
        kind: "notes.create",
        title: "Packing · {title}",
        text: "{text}",
      },
    ],
    example:
      "For the outdoor shoot bring two tripods, a reflector and spare batteries.",
  },
  {
    name: "Collect professional training certificates",
    trigger: "mail.received",
    prompt:
      "Match when a course organizer says I completed training and my certificate is ready to collect or download.",
    actions: [
      {
        kind: "mail.label",
        label: "Certificates",
      },
    ],
    example:
      "You completed the workshop and your certificate is available for download.",
  },
  {
    name: "Review upcoming membership votes",
    trigger: "mail.received",
    prompt:
      "Match only active invitations for members to cast a ballot in an association election or vote.",
    actions: [
      {
        kind: "mail.label",
        label: "Member votes",
      },
    ],
    example:
      "Voting for the board election is open to all members until Monday. Cast your ballot here.",
  },
  {
    name: "Pull out an address for navigation",
    trigger: "mail.command",
    command: "/address",
    prompt:
      "Write the complete physical address and any access instructions as two copyable lines. Keep the street number and postcode intact.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Enter at 87 Sycamore Lane, Bath BA1 2EX. Use the blue gate at the rear.",
  },
  {
    name: "Log recurring report deliveries",
    trigger: "mail.received",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Weekly report",
      },
    ],
    actions: [
      {
        kind: "notes.create",
        title: "{title}",
        text: "Received {now} from {sender}\n\n{text}",
      },
    ],
    example: "Weekly report on fleet utilization",
  },
  {
    name: "Organize insurance claim updates",
    trigger: "mail.received",
    prompt:
      "Match only correspondence reporting progress or a decision on a filed insurance claim.",
    actions: [
      {
        kind: "mail.label",
        label: "Claims",
      },
    ],
    example:
      "Your insurance claim for water damage has been assigned to a claims adjuster.",
  },
  {
    name: "Gather research participant instructions",
    trigger: "mail.received",
    prompt:
      "Match instructions for an enrolled research participant about what to do, prepare or bring to a study session. Exclude recruitment or requests to sign up.",
    actions: [
      {
        kind: "mail.label",
        label: "Study sessions",
      },
    ],
    example:
      "Thanks for enrolling in our user study. Please bring your laptop to session two.",
  },
  {
    name: "Ask for permission to quote someone",
    trigger: "mail.command",
    command: "/quotepermission",
    prompt:
      "Write a short reply asking permission to quote the sender’s named remark and asking how to credit them. Preserve the named topic.",
    actions: [
      {
        kind: "mail.draftReply",
        text: "{text}",
      },
    ],
    example:
      "We loved the accessible layout of the Harbor exhibition. It was easy to navigate.",
  },
  {
    name: "File art loan and collection notices",
    trigger: "mail.received",
    prompt:
      "Match only arrangements to borrow, lend or return a named artwork for an exhibition.",
    actions: [
      {
        kind: "mail.label",
        label: "Exhibit loans",
      },
    ],
    example:
      "Please arrange collection of the loaned painting Blue Bay when the exhibition closes.",
  },
];
