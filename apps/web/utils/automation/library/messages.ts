import type { RuleSample } from "./sample";

export const messages: RuleSample[] = [
  {
    name: "Catch up on a busy conversation",
    trigger: "messages.command",
    command: "/catchup",
    historyLimit: 50,
    prompt:
      "Write a private summary of the latest conversation in three bullets. Include decisions, unresolved questions and names of the projects discussed.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "The Harbor launch is now Friday. Sam has approved the design. We still need a venue.",
  },
  {
    name: "Turn a request into a task",
    trigger: "messages.command",
    command: "/todo",
    historyLimit: 15,
    prompt:
      "Write a short task title starting with a verb and a body listing what the other person actually asked me to do. Preserve project names and requested dates in the body.",
    actions: [
      {
        kind: "tasks.create",
        title: "{title}",
        text: "{text}",
      },
    ],
    example: "Could you send the Raven budget to the team before Thursday?",
  },
  {
    name: "Spot messages that need a quick answer",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match only a direct request that needs a reply immediately or by a stated deadline today.",
    actions: [
      {
        kind: "messages.label",
        label: "Time sensitive",
      },
    ],
    example: "Can you confirm by 3 PM today? The courier is waiting.",
  },
  {
    name: "Draft a reply in the sender’s language",
    trigger: "messages.command",
    command: "/mirror",
    historyLimit: 12,
    prompt:
      "Write a short reply in the language of the last incoming message. Repeat the full proper name of the event or subject in a question about the details still needed. Make no promises.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    example: "Bonjour, pouvez-vous nous aider à préparer le festival Azur ?",
  },
  {
    name: "Find the latest plan in a group chat",
    trigger: "messages.command",
    command: "/plan",
    historyLimit: 45,
    prompt:
      "Write the latest confirmed plan and the open questions in two labeled sections. Preserve exact place names, dates and times as quoted in the messages. Include time zones only if explicitly stated there.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Movie night is settled. We chose Orion Cinema on Saturday at 8. Dinner is still undecided.",
  },
  {
    name: "Remind me to reply in two hours",
    trigger: "messages.command",
    command: "/replysoon",
    schedule: {
      anchor: "now",
      offset: 120,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.create",
        title: "Reply to {title}",
        text: "Check the latest message in {network} before replying. {text}",
      },
    ],
    asArgument: true,
    example: "Can we finish the brief today?",
  },
  {
    name: "Save an address someone sent",
    trigger: "messages.command",
    command: "/saveplace",
    historyLimit: 18,
    prompt:
      "Write a place note with a descriptive title and the address, access details and directions stated in the conversation. Keep the street name in the body.",
    actions: [
      {
        kind: "notes.create",
        title: "{title}",
        text: "{text}",
      },
    ],
    example: "Meet at 22 Orchard Street. The entrance is by the small bakery.",
  },
  {
    name: "Catch last-minute changes to plans",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match only a message moving, postponing or canceling an arrangement already made.",
    actions: [
      {
        kind: "messages.label",
        label: "Plans changed",
      },
    ],
    example: "Change of plan. Our 5 PM pickup is now 6:30 at the side door.",
  },
  {
    name: "Make my reply shorter",
    trigger: "messages.command",
    command: "/shorter",
    prompt:
      "Rewrite my own outgoing message as one shorter sentence ready to send. Keep my point of view, the named subject, dates and any question. Return just the message in my voice.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "I just wanted to quickly check in and ask if you had a chance to look at the Orion drawings yet.",
  },
  {
    name: "Pull out questions I still need to answer",
    trigger: "messages.command",
    command: "/questions",
    historyLimit: 35,
    prompt:
      "Write only unanswered questions addressed to me in the recent exchange. Preserve the names of the topics being asked about.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "What time should we open the Atlas exhibit? Also, how many tickets should I print?",
  },
  {
    name: "Give a warmer answer",
    trigger: "messages.command",
    command: "/warmer",
    prompt:
      "Rewrite my message in a friendly conversational tone. Preserve names and boundaries. Avoid adding promises or an elaborate apology.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "No, I cannot cover the River shift on Tuesday.",
  },
  {
    name: "Start a shopping list from a chat",
    trigger: "messages.command",
    command: "/shopping",
    historyLimit: 20,
    prompt:
      "Write a shopping list. Use a separate Markdown checkbox starting with - [ ] for each requested item. Preserve quantities and latest substitutions. Omit canceled items.",
    actions: [
      {
        kind: "notes.create",
        title: "Shopping · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Please bring three lemons, oat milk and brown rice. Skip the bread.",
  },
  {
    name: "Keep track of money requests",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match a pending request for money. The sender wants the recipient to make a payment or pay back a debt. A receipt, a completed transfer or news that someone already paid is outside this category.",
    actions: [
      {
        kind: "messages.label",
        label: "Payment requests",
      },
    ],
    example: "Can you send your $24 share for dinner when you have a moment?",
  },
  {
    name: "Find a time everyone can make",
    trigger: "messages.command",
    command: "/overlap",
    historyLimit: 35,
    prompt:
      "Write a brief availability report. First quote the message text giving names and times. Next compute only this expression using the hours in that quote: max(starts) to min(ends). For example 8–11 and 9–13 gives max(8,9)=9 to min(11,13)=11, therefore 9–11. Use local times unchanged. If end ≤ start, write no overlap.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Ali is free on Tuesday 2–5 and Jo is free Tuesday 3–6. All times are local.",
  },
  {
    name: "Get delivery and pickup updates together",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match only a live parcel delivery update or an order confirmed ready for collection.",
    actions: [
      {
        kind: "messages.label",
        label: "Pickup and delivery",
      },
    ],
    example:
      "Your order is ready. Please collect it at the north counter before 7 PM.",
  },
  {
    name: "Keep a promise someone made",
    trigger: "messages.command",
    command: "/promises",
    historyLimit: 30,
    prompt:
      "Write a list of explicit agreements with owner, work and due date. Keep the stated days and dates verbatim. Include everyone who agreed. List unanswered requests separately. Use one line per person.",
    actions: [
      {
        kind: "notes.create",
        title: "Commitments · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Tess agreed to deliver the first cut on Wednesday. I agreed to review it on Thursday.",
  },
  {
    name: "Ask for a specific time",
    trigger: "messages.command",
    command: "/whattime",
    historyLimit: 12,
    prompt:
      "Write one natural question asking what time would work for the plan under discussion. Name the event or place. Suggest no time yourself.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    example: "Let’s catch up at Luna Cafe this weekend.",
  },
  {
    name: "Extract decisions from a long thread",
    trigger: "messages.command",
    command: "/decisions",
    historyLimit: 60,
    prompt:
      "Write a list of final choices stated in the messages. Quote the chosen option by its exact name for each decision.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "The crew picked Moss as the final fabric. We have yet to set the date.",
  },
  {
    name: "Draft a follow-up for tomorrow",
    trigger: "messages.command",
    command: "/tomorrowping",
    historyLimit: 15,
    prompt:
      "Write a brief, friendly follow-up to the last unresolved request. Mention its subject. Leave greetings independent of the time of day.",
    actions: [
      {
        kind: "messages.later",
        minutes: 1440,
        text: "{text}",
      },
    ],
    example: "I asked about the Juniper mockups and haven’t heard back.",
  },
  {
    name: "Flag an urgent family pickup",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match requests for same-day transport. Someone asks the reader to collect or give a lift to a person today or immediately. Exclude trips already completed.",
    actions: [
      {
        kind: "tasks.create",
        title: "Arrange pickup with {sender}",
        text: "Check the location and time in {network}. {text}",
        priority: "important",
      },
    ],
    example: "Can you pick Mia up from school today? I’m stuck at work.",
  },
  {
    name: "Make a note from the last few messages",
    trigger: "messages.command",
    command: "/keep",
    historyLimit: 10,
    prompt:
      "Write a short reference note with a descriptive title, the useful details in the conversation and any reference numbers. Keep exact codes in the body.",
    actions: [
      {
        kind: "notes.create",
        title: "{title}",
        text: "{text}",
      },
    ],
    example: "Our table is booked under Aster. The reservation code is HD402.",
  },
  {
    name: "Translate a chat into English",
    trigger: "messages.command",
    command: "/translate",
    historyLimit: 8,
    prompt:
      "Translate the latest incoming text into clear English. Preserve place names, numbers, links and codes.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Nos vemos en Plaza Verde a las ocho. Reserva MV460.",
  },
  {
    name: "Confirm a handoff",
    trigger: "messages.command",
    command: "/handoff",
    historyLimit: 18,
    prompt:
      "Write my reply to the latest handoff request. Restate what the sender asks me to hand over, to whom and where, as a confirmation question from me to them. Keep the item name.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    example:
      "Please give the Cobalt folder to Lin at reception when you arrive.",
  },
  {
    name: "Identify support chats about a broken product",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match only a person reporting a specific failure or defect in something they use and asking for help.",
    actions: [
      {
        kind: "messages.label",
        label: "Support needed",
      },
    ],
    example:
      "The left speaker on my new headset cuts out. Can you help me fix it?",
  },
  {
    name: "Save a reading recommendation",
    trigger: "messages.command",
    command: "/readthis",
    historyLimit: 12,
    prompt:
      "Write a reading list from this conversation. Copy each title, author and URL when present. Quote the speaker’s stated reason for each recommendation verbatim, leaving it blank if none was given.",
    actions: [
      {
        kind: "notes.create",
        title: "Reading · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Read The Dispossessed by Ursula Le Guin. The way it handles time is fascinating.",
  },
  {
    name: "Turn a chat into a private call outline",
    trigger: "messages.command",
    command: "/callplan",
    historyLimit: 25,
    prompt:
      "Write a three-point agenda for a call about the open issue in this conversation. Start with the subject, keeping the exact project or product name from the conversation. Include the decision we need.",
    actions: [
      {
        kind: "general.show",
        text: "{title}\n\n{text}",
      },
    ],
    example:
      "We need a call about Maple. Delivery is late and the customer wants another route.",
  },
  {
    name: "Flag requests for a new quote",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match only a potential customer asking me for a price or a written estimate for specific work.",
    actions: [
      {
        kind: "messages.label",
        label: "Quote requests",
      },
    ],
    example: "Could you quote for 40 custom invitations with envelopes?",
  },
  {
    name: "Make my answer more direct",
    trigger: "messages.command",
    command: "/direct",
    prompt:
      "Rewrite the supplied message with the main request first and only essential context after it. Preserve named people and projects.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "Since last week was hectic and we missed our review, I was wondering if you might send the Fern update.",
  },
  {
    name: "Keep an eye on access issues",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match a person saying they cannot access a shared file, workspace or meeting because permission is missing.",
    actions: [
      {
        kind: "messages.label",
        label: "Access blocked",
      },
    ],
    example:
      "I cannot open the planning sheet. It says I need access from the owner.",
  },
  {
    name: "Remember a birthday mentioned in chat",
    trigger: "messages.command",
    command: "/birthday",
    historyLimit: 15,
    prompt:
      "Write a compact note pairing the exact names and birth dates stated in chat. Leave unknown years unset.",
    actions: [
      {
        kind: "notes.create",
        title: "Birthdays · {sourceTitle}",
        text: "{text}",
      },
    ],
    example: "Noor’s birthday is September 14. Eli’s is October 3.",
  },
  {
    name: "Pull out a tracking number",
    trigger: "messages.command",
    command: "/track",
    historyLimit: 12,
    prompt:
      "Write the exact shipment tracking codes and their carriers, each on its own line. Preserve leading zeros.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Here’s the parcel update. Carrier CityPost, tracking ID 004AB72.",
  },
  {
    name: "Follow up a week after an introduction",
    trigger: "messages.command",
    command: "/reconnect",
    schedule: {
      anchor: "now",
      offset: 10_080,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.create",
        title: "Check in with {title}",
        text: "Revisit the introduction in {network} and decide whether to follow up. {text}",
      },
    ],
    asArgument: true,
    example: "Mira, meet Jules from the ceramics studio.",
  },
  {
    name: "Tag conversations about new jobs",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match a direct invitation to discuss a specific job, freelance engagement or hiring opportunity.",
    actions: [
      {
        kind: "messages.label",
        label: "Opportunities",
      },
    ],
    example:
      "We are hiring a project lead for our museum. Would you be open to a call about the role?",
  },
  {
    name: "Write a response without overcommitting",
    trigger: "messages.command",
    command: "/hold",
    historyLimit: 10,
    prompt:
      "Write just my reply as one sentence of this form, with the requested activity in place of the brackets. “Let me check whether I can [activity] and get back to you.” Keep the name, date and any time in the activity.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    example: "Can you run the Willow demo next Thursday?",
  },
  {
    name: "Collect quick polls in group chats",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match an open group vote. The sender is asking recipients to choose between options. Exclude results of a vote already held.",
    actions: [
      {
        kind: "messages.label",
        label: "Group decisions",
      },
    ],
    example:
      "Team, please vote by tonight. Should we choose the north or south venue?",
  },
  {
    name: "Prepare an introduction for two people",
    trigger: "messages.command",
    command: "/introduce",
    prompt:
      "Write a short group message from me introducing two other people to one another. Greet both people by name, mention why I am connecting them and let them decide whether to talk. Keep their roles distinct from mine.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "Introduce Nina who runs a print shop to Rory who needs art book binding.",
  },
  {
    name: "Turn a plan into an errands checklist",
    trigger: "messages.command",
    command: "/errands",
    historyLimit: 25,
    prompt:
      "Write a single useful task title and group the errands in the body by named stop. Preserve any exact item names and pickup codes.",
    actions: [
      {
        kind: "tasks.create",
        title: "{title}",
        text: "{text}",
      },
    ],
    example:
      "Collect package YK32 from the station and buy two light bulbs at Home Corner.",
  },
  {
    name: "Respond to thanks naturally",
    trigger: "messages.command",
    command: "/welcome",
    historyLimit: 8,
    prompt:
      "Write a brief, warm response to the thanks in this conversation. Mention what helped and keep the original topic name.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    example:
      "Thank you so much for helping with the Marina launch presentation.",
  },
  {
    name: "Find amounts and who paid",
    trigger: "messages.command",
    command: "/split",
    historyLimit: 24,
    prompt:
      "Write a list of who paid for what in this chat. For each statement containing a currency amount, copy the stated payer’s name, amount and purchase. List any offers to pay separately.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Toni paid USD 32 for tickets. Kai paid USD 18 for the taxi. I offered to cover snacks.",
  },
  {
    name: "File a reminder to send a document",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match only when someone asks me to send them a specific document or file.",
    actions: [
      {
        kind: "tasks.create",
        title: "Send requested files to {sender}",
        text: "Verify the recipient and review this request in {network}. {text}",
      },
    ],
    example: "Can you send me the revised PDF of the floor plan?",
  },
  {
    name: "Write a friendly reminder about a deadline",
    trigger: "messages.command",
    command: "/nudge",
    historyLimit: 18,
    prompt:
      "Write a brief, courteous reminder mentioning the outstanding item and the exact agreed deadline. Avoid blame.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    example:
      "The draft for Cedar is due on Thursday and we still need it for review.",
  },
  {
    name: "Keep restaurant recommendations",
    trigger: "messages.command",
    command: "/food",
    historyLimit: 25,
    prompt:
      "Write a restaurant list with names, suggested dishes and locations mentioned. Keep each recommendation on its own line.",
    actions: [
      {
        kind: "notes.create",
        title: "Places to eat · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Try Tamarind on Pine Road for the green curry and the mango rice.",
  },
  {
    name: "Verify a delivery address before use",
    trigger: "messages.command",
    command: "/confirmplace",
    historyLimit: 16,
    prompt:
      "Write a question confirming the full address and delivery instructions as stated. Preserve street numbers and names.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    example: "We need the samples left at 92 Acacia Avenue by the rear gate.",
  },
  {
    name: "Spot messages reporting a service outage",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match only messages reporting a shared service is currently offline or unavailable to multiple people.",
    actions: [
      {
        kind: "messages.label",
        label: "Outage",
      },
    ],
    example:
      "Nobody on our team can reach the booking site. It has been down for an hour.",
  },
  {
    name: "Turn open issues into a task list",
    trigger: "messages.command",
    command: "/blockers",
    historyLimit: 40,
    prompt:
      "Write a task for reviewing open issues. In its body, use one line per issue naming the affected project or team and the exact resource, decision or access still needed.",
    actions: [
      {
        kind: "tasks.create",
        title: "{title}",
        text: "{text}",
      },
    ],
    example:
      "The Echo build still needs parts and the Nova team is waiting for test access.",
  },
  {
    name: "Send the main point first",
    trigger: "messages.command",
    command: "/headline",
    prompt:
      "Rewrite the supplied update into a short headline followed by one supporting sentence. Preserve the project name and result.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "We spent a week testing the new hinges and the Elm bench finally passed the load test.",
  },
  {
    name: "Plan a call across time zones",
    trigger: "messages.command",
    command: "/zones",
    historyLimit: 20,
    prompt:
      "Write a list of preferred hours and time zones. Pair each time directly with its name from the message text. Use the names in the text only. Mark an unstated zone as unknown.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Cleo prefers 09:00–11:00 BST. Max can do the afternoon but has not given a time zone.",
  },
  {
    name: "Recognize links to shared documents",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match only a message sharing a specific document or folder through an included URL.",
    actions: [
      {
        kind: "messages.label",
        label: "Shared documents",
      },
    ],
    example:
      "Here is the shared schedule spreadsheet https://example.org/sheets/45 so you can edit it.",
  },
  {
    name: "Take a meeting note from a chat",
    trigger: "messages.command",
    command: "/minutes",
    historyLimit: 60,
    prompt:
      "Write one paragraph of minutes. Start the first sentence with the meeting name. State decisions, then list follow-ups with owners. Keep the summary grounded in the conversation.",
    actions: [
      {
        kind: "notes.create",
        title: "{title}",
        text: "{text}",
      },
    ],
    example:
      "Wrap-up from the Polaris meeting with Bea and Leo. We chose a smaller room. Leo will call the venue.",
  },
  {
    name: "Propose a simpler alternative",
    trigger: "messages.command",
    command: "/alternative",
    historyLimit: 12,
    prompt:
      "Write a respectful one-sentence alternative for the event. Begin with the name of the event and suggest one simpler option.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    example:
      "For the Solstice party we could hold three separate planning meetings this week.",
  },
  {
    name: "Get notified about a lost item",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match only a current report that a person has lost an item or a request to check for a missing belonging.",
    actions: [
      {
        kind: "messages.label",
        label: "Lost and found",
      },
    ],
    example: "I think I left my violin at your place. Could you have a look?",
  },
  {
    name: "Share an arrival estimate",
    trigger: "messages.command",
    command: "/eta",
    prompt:
      "Write a casual arrival update using the place and exact estimate supplied. Do not calculate a new arrival time.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "Heading to Hillcrest station, about 18 minutes away.",
  },
  {
    name: "Keep shared recipes together",
    trigger: "messages.command",
    command: "/recipe",
    historyLimit: 24,
    prompt:
      "Write a recipe note with the dish name, stated ingredient quantities and numbered cooking steps. Flag missing measurements.",
    actions: [
      {
        kind: "notes.create",
        title: "{title}",
        text: "{text}",
      },
    ],
    example:
      "For lemon pasta, boil 200 g of spaghetti and toss with the zest of one lemon and olive oil.",
  },
  {
    name: "Track unanswered invitations",
    trigger: "messages.received",
    schedule: {
      anchor: "now",
      offset: 1440,
      late: "now",
    },
    prompt:
      "Match a personal invitation that asks whether the reader will come, join or attend. Exclude thanks for past attendance.",
    actions: [
      {
        kind: "tasks.create",
        title: "Check invitation from {sender}",
        text: "See if you already replied to this invitation. {text}",
      },
    ],
    example:
      "Will you come to my gallery opening on Friday? Please let me know either way.",
  },
  {
    name: "Catch feedback on a shared draft",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match only concrete feedback on a creative draft, design or document that recommends a specific change.",
    actions: [
      {
        kind: "messages.label",
        label: "Review comments",
      },
    ],
    example:
      "In your draft please move the opening paragraph below the photo. The idea is easier to follow there.",
  },
  {
    name: "Make a neutral reply to criticism",
    trigger: "messages.command",
    command: "/calm",
    historyLimit: 8,
    prompt:
      "Write a calm response acknowledging the specific concern. Name the issue and propose a fact-finding step without assigning blame.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    example: "The Aurora delivery missed two boxes again. This is frustrating.",
  },
  {
    name: "Collect travel recommendations",
    trigger: "messages.command",
    command: "/tripideas",
    historyLimit: 35,
    prompt:
      "Write a short travel guide grouped by place. Capture attractions and practical tips that were actually recommended.",
    actions: [
      {
        kind: "notes.create",
        title: "Trip ideas · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "In Porto go to the riverside early. Take the train to Braga if you have an extra day.",
  },
  {
    name: "Prepare a group announcement",
    trigger: "messages.command",
    command: "/announce",
    prompt:
      "Rewrite the supplied information as one clear group announcement with the change first and the requested response at the end. Keep names and times.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "The opening of Studio Moss moved to 11 AM. Please tell me if you can still attend.",
  },
  {
    name: "Flag a request to cover a shift",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match a request for the reader to take over someone’s work shift, or trade shifts. A simple statement of someone’s hours or schedule does not qualify.",
    actions: [
      {
        kind: "messages.label",
        label: "Shift swaps",
      },
    ],
    example:
      "Could you cover my closing shift on Thursday? I can take your Saturday morning.",
  },
  {
    name: "Keep a shortlist of product suggestions",
    trigger: "messages.command",
    command: "/shortlist",
    historyLimit: 24,
    prompt:
      "Write a compact comparison of the products mentioned, listing stated pros, cons and costs next to each exact model name.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "The Breeze X2 is quieter but costs $120. The Delta 5 is only $80 and heavier.",
  },
  {
    name: "Tag voice call requests",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match requests to call, ring or phone the sender, return a call or join a voice call. Exclude references to an earlier call with no new request.",
    actions: [
      {
        kind: "messages.label",
        label: "Call requested",
      },
    ],
    example:
      "Could you ring me when you leave the office? I need five minutes.",
  },
  {
    name: "Choose a professional tone",
    trigger: "messages.command",
    command: "/formal",
    prompt:
      "Rewrite the supplied chat as a professional but approachable message. Keep the same names and request. Omit a letter-style signature.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "hey could u check if Luca got the sample yet",
  },
  {
    name: "Capture a job referral",
    trigger: "messages.command",
    command: "/referral",
    historyLimit: 30,
    prompt:
      "Write a task title naming the opportunity and a body with the role, organization, contact and requested next step. Keep the organization in the body.",
    actions: [
      {
        kind: "tasks.create",
        title: "Review {title}",
        text: "{text}",
      },
    ],
    example:
      "Meridian is hiring an illustrator. I can refer you if you share your portfolio with me.",
  },
  {
    name: "Summarize the latest disagreement fairly",
    trigger: "messages.command",
    command: "/sides",
    historyLimit: 35,
    prompt:
      "Write a comparison of views in the latest disagreement. Extract two brief direct quotes that name whose view each is, then quote any common goal. Preserve exact names. Leave motives unstated unless explicitly given.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Kira wants fewer stops to save time. Dax wants a stop for supplies. Both want to reach camp by sunset.",
  },
  {
    name: "Draft a check-in for four hours from now",
    trigger: "messages.command",
    command: "/in4h",
    actions: [
      {
        kind: "messages.later",
        minutes: 240,
        text: "{argument}",
      },
    ],
    asArgument: true,
    example: "Did the box arrive safely?",
  },
  {
    name: "Pull action dates into a private timeline",
    trigger: "messages.command",
    command: "/timeline",
    historyLimit: 35,
    prompt:
      "Write a chronological timeline of the milestones mentioned in chat. Keep exact names and separate undated steps.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Copper proofs on May 3, print run on May 8 and launch on May 19.",
  },
  {
    name: "Catch last-minute cancellations from a sitter",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match only a caregiver saying they can no longer make a previously agreed care arrangement.",
    actions: [
      {
        kind: "messages.label",
        label: "Care cover",
      },
    ],
    example: "I’m sorry, I can no longer babysit on Friday as we agreed.",
  },
  {
    name: "Prepare a polite boundary",
    trigger: "messages.command",
    command: "/boundary",
    prompt:
      "Write a short first-person message setting the specific boundary in my input. Preserve any stated time or day. Keep it friendly and direct.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "I cannot take work calls after 7 PM on Fridays.",
  },
  {
    name: "Write instructions as numbered steps",
    trigger: "messages.command",
    command: "/steps",
    historyLimit: 18,
    prompt:
      "Write the app or product name in the title and a short numbered list of menu actions in the text. Preserve names and order exactly. Start with the first control the user needs to open.",
    actions: [
      {
        kind: "general.show",
        text: "{title}\n\n{text}",
      },
    ],
    example: "In Orbit open Settings then tap Storage and choose Export.",
  },
  {
    name: "Save a workout someone recommended",
    trigger: "messages.command",
    command: "/workout",
    historyLimit: 15,
    prompt:
      "Write a simple exercise log template from the supplied routine. Use the listed exercise names, sets and repetitions as given.",
    actions: [
      {
        kind: "notes.create",
        title: "Workout · {sourceTitle}",
        text: "{text}",
      },
    ],
    example: "Try two rounds of 12 squats and 10 lunges with a minute of rest.",
  },
  {
    name: "Highlight requests for a receipt",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match only messages asking the recipient to supply evidence of a purchase, such as a receipt or invoice. Exclude replies that already provide the evidence.",
    actions: [
      {
        kind: "messages.label",
        label: "Receipts requested",
      },
    ],
    example: "Can you send the lunch receipt so I can submit our expenses?",
  },
  {
    name: "Check wording before sending",
    trigger: "messages.command",
    command: "/tonecheck",
    prompt:
      "Write a private tone check of the supplied text. Describe how it might read, quote the key phrase and offer one alternative preserving the subject.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "Why is the Nimbus report still sitting in drafts?",
  },
  {
    name: "Capture a bug report from chat",
    trigger: "messages.command",
    command: "/bugreport",
    historyLimit: 25,
    prompt:
      "Write a short issue title and a bug report with observed behavior, expected behavior, device and steps provided. Preserve the feature name and avoid inventing steps.",
    actions: [
      {
        kind: "tasks.create",
        title: "{title}",
        text: "{text}",
      },
    ],
    example:
      "On Android, tapping Export in the Flint app closes it instead of saving a file.",
  },
  {
    name: "Confirm an order quantity",
    trigger: "messages.command",
    command: "/quantity",
    historyLimit: 12,
    prompt:
      "Write a brief confirmation question with the final item names and exact quantities. Account for corrections in the conversation.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    example:
      "Change the order to 32 blue notebooks instead of the original 20.",
  },
  {
    name: "Tag messages with accessible travel needs",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match only a message specifically requesting accessible transport, a step-free route or a mobility accommodation.",
    actions: [
      {
        kind: "messages.label",
        label: "Access planning",
      },
    ],
    example:
      "Could you arrange a step-free route from the car park for our guest?",
  },
  {
    name: "Save a podcast recommendation",
    trigger: "messages.command",
    command: "/listen",
    historyLimit: 18,
    prompt:
      "Write a listening queue with podcast names, episode topics and links. Copy a stated reason to listen if there is one. Keep the description factual, using only the recommendation itself.",
    actions: [
      {
        kind: "notes.create",
        title: "Listening · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Try the Horizon podcast’s interview with a ceramicist about rebuilding after a kiln failure.",
  },
  {
    name: "Flag a mention of items ready for review",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match an explicit update that a specific deliverable is finished and ready for me to review.",
    actions: [
      {
        kind: "messages.label",
        label: "Ready for review",
      },
    ],
    example:
      "The first cut of your launch film is ready for your review. Can you take a look?",
  },
  {
    name: "Acknowledge a new introduction",
    trigger: "messages.command",
    command: "/hello",
    historyLimit: 12,
    prompt:
      "Write my first response in a group where someone has just introduced me to a new person. Thank the introducer briefly, then greet the other person by name and mention our shared interest in a separate sentence.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    example: "Ari, meet Evie. You both organize community design workshops.",
  },
  {
    name: "Keep a reference number handy",
    trigger: "messages.command",
    command: "/reference",
    historyLimit: 18,
    prompt:
      "Write one line per reference number. Start each line with its type, then the exact case, ticket or booking code. Preserve hyphens and leading zeros.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "The support case is MK-00941 and the service desk already has the receipt.",
  },
  {
    name: "Mark this chat for weekend reading",
    trigger: "messages.hotkey",
    command: "Ctrl+Alt+R",
    actions: [
      {
        kind: "messages.label",
        label: "Read later",
      },
    ],
    example: "I sent the long interview we talked about.",
  },
  {
    name: "Capture a client’s preferred contact method",
    trigger: "messages.command",
    command: "/preference",
    historyLimit: 30,
    prompt:
      "Write a note about the contact channels, hours and names the person explicitly prefers. Preserve any time limits and avoid inferring preferences.",
    actions: [
      {
        kind: "notes.create",
        title: "Contact preferences · {sourceTitle}",
        text: "{text}",
      },
    ],
    example: "Please contact me on Signal after 4 PM. I rarely check my email.",
  },
  {
    name: "Draft an apology for a delay",
    trigger: "messages.command",
    command: "/sorry",
    prompt:
      "Write a short apology naming the delayed item, acknowledging the inconvenience and avoiding invented explanations or dates.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "I am late sending the Slate mockups and need to apologize to the team.",
  },
  {
    name: "List locations for a photo shoot",
    trigger: "messages.command",
    command: "/locations",
    historyLimit: 24,
    prompt:
      "Write a location shortlist with the exact place names and any constraints about access, light or timing that people mentioned.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "East Wharf is quiet before 9. The glasshouse at Kew needs permission.",
  },
  {
    name: "Triage reports of damaged deliveries",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match a report that a delivered item arrived broken, damaged or missing parts.",
    actions: [
      {
        kind: "messages.label",
        label: "Damaged items",
      },
    ],
    example:
      "My order arrived with the front panel cracked and one bracket missing.",
  },
  {
    name: "Write a recap for someone who joined late",
    trigger: "messages.command",
    command: "/bringup",
    historyLimit: 50,
    prompt:
      "Write a friendly chat recap for someone new to the discussion. Include the named plan, current decision and open question. Keep private speculation out.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    example:
      "For the Iris trip we agreed on Saturday. We still need to decide who drives.",
  },
  {
    name: "Get a list of names for check-in",
    trigger: "messages.command",
    command: "/guestlist",
    historyLimit: 35,
    prompt:
      "Write a guest list based on explicit attendance confirmations. Group confirmed and tentative names separately and keep stated plus-ones.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Uma confirmed she is coming with Jay. Mateo might be there too.",
  },
  {
    name: "Save suggestions for a gift",
    trigger: "messages.command",
    command: "/gifts",
    historyLimit: 20,
    prompt:
      "Write each gift idea in the format “Recipient — suggested gift”. Copy the recipient’s name from the words of the message. The person reporting the gift idea may be someone else.",
    actions: [
      {
        kind: "notes.create",
        title: "Gift ideas · {sourceTitle}",
        text: "{text}",
      },
    ],
    example: "Ari would love a small sketchbook and prefers dotted pages.",
  },
  {
    name: "Track a favor I owe",
    trigger: "messages.command",
    command: "/favor",
    actions: [
      {
        kind: "tasks.create",
        title: "Return a favor for {title}",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "Kai helped me move the piano. Offer to help paint their studio.",
  },
  {
    name: "Group messages with an explicit help tag",
    trigger: "messages.received",
    filters: [
      {
        field: "text",
        operator: "starts",
        value: "#help",
      },
    ],
    actions: [
      {
        kind: "messages.label",
        label: "Help requested",
      },
    ],
    example: "#help Is there a spare headset in the studio?",
  },
  {
    name: "Draft a compact status for my team",
    trigger: "messages.command",
    command: "/teamupdate",
    historyLimit: 20,
    prompt:
      "Write a team update with one line each for finished work, current work and blockers. Preserve the project name and avoid claiming unfinished work is done.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    example:
      "The Sol login page is finished. I am testing the passcode flow. Need a test phone.",
  },
  {
    name: "Remember to return something I borrowed",
    trigger: "messages.command",
    command: "/borrowed",
    schedule: {
      anchor: "now",
      offset: 4320,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.create",
        title: "Return borrowed item to {title}",
        text: "Check the agreement in chat and arrange the return. {text}",
      },
    ],
    asArgument: true,
    example: "You can use my tile cutter over the weekend.",
  },
  {
    name: "Prepare discussion questions for a book club",
    trigger: "messages.command",
    command: "/bookclub",
    historyLimit: 25,
    prompt:
      "Write three book club questions. The first question must include the full book title as given. Draw on the observations in chat and avoid spoilers.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "We are reading Piranesi and comparing how the narrator remembers the rooms.",
  },
  {
    name: "Turn a correction into a clean final message",
    trigger: "messages.command",
    command: "/correct",
    historyLimit: 12,
    prompt:
      "Write one clearly corrected version of the update. Use the latest stated value and leave obsolete details out. Keep the place name.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    example:
      "Correction for the Oak Hall group. Doors open at 6 PM, replacing the previously announced 5 PM.",
  },
  {
    name: "Save packing instructions from a host",
    trigger: "messages.command",
    command: "/bring",
    historyLimit: 20,
    prompt:
      "Write a packing checklist of what the host asks visitors to bring. Keep provided items separate and retain specific equipment names.",
    actions: [
      {
        kind: "notes.create",
        title: "What to bring · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Bring a headlamp and a waterproof jacket. We provide sleeping bags.",
  },
  {
    name: "Prepare feedback on a supplier sample",
    trigger: "messages.command",
    command: "/samplefeedback",
    prompt:
      "Write a short message to the supplier. Begin with the exact product name, then explain what to keep and the requested adjustment with units.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "For the Delta hinge, keep the finish but increase the hole spacing by 2 mm.",
  },
  {
    name: "List games and activities for a gathering",
    trigger: "messages.command",
    command: "/activities",
    historyLimit: 30,
    prompt:
      "Write a short list of suggested activities, including any group size or equipment needs mentioned. Preserve exact game names.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "We could play Codenames with six people or bring a frisbee to the park.",
  },
  {
    name: "Find messages about a spare ticket",
    trigger: "messages.received",
    scope: "item",
    prompt:
      "Match first-person offers to give away or sell admission that the sender currently has available. People asking to receive or buy a ticket do not qualify.",
    actions: [
      {
        kind: "messages.label",
        label: "Spare tickets",
      },
    ],
    example: "I have one spare ticket for the Friday concert. Anyone want it?",
  },
  {
    name: "Prepare a multilingual event update",
    trigger: "messages.command",
    command: "/bilingual",
    prompt:
      "Translate the supplied event update into Spanish and include the original meaning in English as well. Return two separate paragraphs, Spanish first, then English. Preserve the venue name and exact time in both.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "The event at Casa Rosa now starts at 18:30 and entry is free.",
  },
  {
    name: "Create a game night score record",
    trigger: "messages.command",
    command: "/scores",
    historyLimit: 20,
    prompt:
      "Write the final score table using only the named players and stated points. Clearly mark any unfinished rounds.",
    actions: [
      {
        kind: "notes.create",
        title: "Scores · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Final scores for round one. Lou 38, Pat 42, Jules 27. Round two is still going.",
  },
  {
    name: "Save a quote for a speech",
    trigger: "messages.command",
    command: "/quotenote",
    historyLimit: 12,
    prompt:
      "Write a private note preserving the quoted words verbatim with their stated speaker and occasion. Add a reminder to check permission before sharing.",
    actions: [
      {
        kind: "notes.create",
        title: "Quote · {sourceTitle}",
        text: "{text}",
      },
    ],
    example: "At the dinner Remi said “A good team makes quiet work possible.”",
  },
];
