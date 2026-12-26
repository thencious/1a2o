import type { RuleSample } from "./sample";

export const notes: RuleSample[] = [
  {
    name: "Turn a tagged checkbox into a task",
    trigger: "notes.checklist",
    filters: [
      {
        field: "text",
        operator: "contains",
        value: "#task",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "{text}",
        text: "From the note “{title}”.",
      },
    ],
    example: "# Renovation\n\n- [ ] Order paint samples #task",
  },
  {
    name: "Summarize a long note in place",
    trigger: "notes.command",
    command: "/recap",
    prompt:
      "Write a concise summary of the selected note with the main point and up to three supporting facts. Keep exact product or project names.",
    actions: [
      {
        kind: "notes.append",
        text: "## Summary\n\n{text}",
      },
    ],
    example:
      "Weekly review · The Larch pilot gained six customers after the checkout redesign.",
  },
  {
    name: "Extract a checklist from meeting notes",
    trigger: "notes.command",
    command: "/actions",
    prompt:
      "Write a Markdown checklist of explicit commitments and requests, including each named owner and stated deadline. Exclude work that is already done.",
    actions: [
      {
        kind: "notes.append",
        text: "## Action items\n\n{text}",
      },
    ],
    example:
      "Board notes · Mia will send the forecast on Monday and Leo will book the room.",
  },
  {
    name: "Make a task from the selected passage",
    trigger: "notes.hotkey",
    command: "Ctrl+Alt+T",
    actions: [
      {
        kind: "tasks.create",
        title: "{text}",
        text: "From the note “{title}”.",
      },
    ],
    example: "Move studio · Get a quote for the truck",
  },
  {
    name: "Start meeting notes with a template",
    trigger: "notes.created",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Meeting",
      },
    ],
    actions: [
      {
        kind: "notes.append",
        text: "## Agenda\n\n## Discussion\n\n## Decisions\n\n## Actions",
      },
    ],
    example: "Meeting with the workshop team",
  },
  {
    name: "Find unresolved questions",
    trigger: "notes.command",
    command: "/openquestions",
    prompt:
      "Write a list of only the unanswered questions in this note. Keep the original names and question wording. Exclude resolved questions and unrelated statements.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Launch plan · Who will present the Mira demo? The venue is confirmed.",
  },
  {
    name: "Turn rough notes into a polished copy",
    trigger: "notes.command",
    command: "/clean",
    prompt:
      "Rewrite the note with clear headings and short paragraphs. Preserve facts, dates, named projects and uncertainty. Leave the original intact.",
    actions: [
      {
        kind: "notes.create",
        title: "Edited · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "First draft · atlas workshop went well. follow up with Lian. attendance maybe 36.",
  },
  {
    name: "Remember to revisit an idea next week",
    trigger: "notes.command",
    command: "/revisit",
    schedule: {
      anchor: "now",
      offset: 10_080,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.create",
        title: "Revisit {title}",
        text: "Read the original note and decide whether to pursue the idea. {text}",
      },
    ],
    example: "Smaller packaging · Could a paper sleeve replace the box?",
  },
  {
    name: "Highlight decisions and their reasons",
    trigger: "notes.command",
    command: "/decisions",
    prompt:
      "Write a list of agreed decisions and the reason stated for each. Include named alternatives and leave unresolved options separate.",
    actions: [
      {
        kind: "notes.append",
        text: "## Decision log\n\n{text}",
      },
    ],
    example:
      "Venue notes · We chose Harbor Hall over West Pier because it has step-free access.",
  },
  {
    name: "Write a short title for an untidy note",
    trigger: "notes.command",
    command: "/title",
    prompt:
      "Write a compact title for this note. Use the exact project or product name followed by a brief noun phrase for the subject. Limit the answer to six words. Put only that title in the text.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Scratchpad · The Solace project needs a new lighting plan for the stage.",
  },
  {
    name: "Save a dated journal prompt",
    trigger: "notes.command",
    command: "/journal",
    actions: [
      {
        kind: "notes.append",
        text: "## {now}\n\nWhat happened today?\n\nWhat felt important?\n\nWhat will I try tomorrow?",
      },
    ],
    example: "Daily journal",
  },
  {
    name: "Turn a reading note into flashcards",
    trigger: "notes.command",
    command: "/cards",
    prompt:
      "Write question and answer pairs grounded only in the note. Use bold questions and short answers. Keep the named concepts.",
    actions: [
      {
        kind: "notes.append",
        text: "## Recall questions\n\n{text}",
      },
    ],
    example:
      "Color theory · Complementary colors sit opposite each other on a color wheel. Red and green are a pair.",
  },
  {
    name: "Create a follow-up task after meeting notes",
    trigger: "notes.created",
    prompt:
      "Match meeting notes that give a named person an action to take, including a commitment they agreed to. Exclude agendas with no assigned actions.",
    actions: [
      {
        kind: "tasks.create",
        title: "Review commitments in {title}",
        text: "Check the names and due dates before delegating. {text}",
      },
    ],
    example: "Workshop minutes · Lee agreed to order samples by Monday.",
  },
  {
    name: "Turn a plan into a project brief",
    trigger: "notes.command",
    command: "/brief",
    prompt:
      "Write a project brief beginning with the project’s exact name. Extract its audience, objective, constraints, budget, deliverables and open questions. Retain exact names and amounts in the brief.",
    actions: [
      {
        kind: "notes.create",
        title: "Brief · {sourceTitle}",
        text: "## Original brief\n\n{sourceText}\n\n## Project plan\n\n{text}",
      },
    ],
    example:
      "Pilot · Luna is for independent cafés. Produce one sample stand with a budget of $90.",
  },
  {
    name: "Make a table from a list",
    trigger: "notes.command",
    command: "/table",
    prompt:
      "Write a Markdown table with one row for every entry. Keep all names, people, quantities and attributes as separate columns. Include a header and use the original details exactly.",
    actions: [
      {
        kind: "notes.append",
        text: "## Table\n\n{text}",
      },
    ],
    example: "Orders · Ada wants 6 mugs in teal. Bruno wants 8 mugs in white.",
  },
  {
    name: "Capture an important task from a checkbox",
    trigger: "notes.checklist",
    filters: [
      {
        field: "text",
        operator: "starts",
        value: "Urgent",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "{text}",
        text: "From the note “{title}”.",
        priority: "urgent",
      },
    ],
    example: "# Store opening\n\n- [ ] Urgent repair to the lock",
  },
  {
    name: "Check for contradictions",
    trigger: "notes.command",
    command: "/contradictions",
    prompt:
      "Write a private list of conflicting claims. Quote both values or statements exactly and ask what should be verified. Avoid resolving the conflict by guessing.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Launch brief · Page one says 180 guests. The venue sheet lists a final count of 120.",
  },
  {
    name: "Create a short shareable version",
    trigger: "notes.command",
    command: "/share",
    prompt:
      "Write a short update for collaborators using only confirmed public details from the note. Name the project, the decision and any stated next action or owner. Omit private asides, contact information and any inferred dates or actions.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Meeting recap · The Hazel pilot starts Monday. Sara owns setup. Private aside about the budget.",
  },
  {
    name: "Save research links as a resource list",
    trigger: "notes.command",
    command: "/sources",
    prompt:
      "Write a Markdown list of distinct URLs in the note, each with a short description derived from adjacent text. Preserve exact URLs and never open them.",
    actions: [
      {
        kind: "notes.append",
        text: "## Sources\n\n{text}",
      },
    ],
    example:
      "Design reading · Reference guide https://example.org/layout and samples https://example.org/grid",
  },
  {
    name: "Start a weekly review page",
    trigger: "notes.created",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Weekly review",
      },
    ],
    actions: [
      {
        kind: "notes.append",
        text: "## Wins\n\n## Unfinished work\n\n## What to stop doing\n\n## Priorities for next week",
      },
    ],
    example: "Weekly review for June 14",
  },
  {
    name: "Make a task due in 24 hours from a Tomorrow checkbox",
    trigger: "notes.checklist",
    filters: [
      {
        field: "text",
        operator: "starts",
        value: "Tomorrow",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "{text}",
        text: "From the note “{title}”.",
        minutes: 1440,
      },
    ],
    example: "# Personal reminders\n\n- [ ] Tomorrow call the bookshop",
  },
  {
    name: "Write an email from a note",
    trigger: "notes.command",
    command: "/email",
    prompt:
      "Write an email draft based on the note. Include a suggested subject, a greeting, the main request and any stated deadline. Preserve names and avoid inventing a sender.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Budget review · Ask Jade to approve the spring budget by Friday.",
  },
  {
    name: "Find statements that need a source",
    trigger: "notes.command",
    command: "/verify",
    prompt:
      "Write a Markdown bullet list of claims in the note that need a source. For each, quote the claim and specify the type of evidence that could verify it.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Draft article · The project reduced waiting time by 38% in three months.",
  },
  {
    name: "Turn interview notes into research themes",
    trigger: "notes.command",
    command: "/themes",
    prompt:
      "Write a concise Markdown list of research themes from the interviews. For each theme include the participants’ names and a short direct quote in their exact words. Mark a theme when only one person mentioned it.",
    actions: [
      {
        kind: "notes.create",
        title: "Themes · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Product research · Sara said “Export is too slow”. Ana said “I wait for every download”.",
  },
  {
    name: "Create a task for each explicit promise",
    trigger: "notes.checklist",
    filters: [
      {
        field: "text",
        operator: "starts",
        value: "I will",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "{text}",
        text: "I committed to this in “{title}”.",
      },
    ],
    example: "# Group meeting\n\n- [ ] I will send the venue deposit",
  },
  {
    name: "Draft a five-minute presentation",
    trigger: "notes.command",
    command: "/talk",
    prompt:
      "Write a five-minute talk outline from this note with an opening hook, three main points and a concise ending. Preserve project and product names.",
    actions: [
      {
        kind: "notes.create",
        title: "Talk · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Why Willow worked · Willow reduced printing errors by letting customers check the layout themselves.",
  },
  {
    name: "Add a glossary of unfamiliar terms",
    trigger: "notes.command",
    command: "/terms",
    prompt:
      "Write a glossary using only terms and meanings in the note. Preserve the original spelling and mark missing definitions unknown.",
    actions: [
      {
        kind: "notes.append",
        text: "## Glossary\n\n{text}",
      },
    ],
    example:
      "Workshop notes · Kerf means the width of the cut made by a saw. Check the meaning of runout.",
  },
  {
    name: "Prepare a research note with a prefix",
    trigger: "notes.created",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Research",
      },
    ],
    actions: [
      {
        kind: "notes.append",
        text: "## Question\n\n## Evidence\n\n## Limitations\n\n## Sources\n\n## Next experiment",
      },
    ],
    example: "Research on kitchen waste",
  },
  {
    name: "Save the latest project status separately",
    trigger: "notes.command",
    command: "/snapshot",
    actions: [
      {
        kind: "notes.create",
        title: "Snapshot · {title}",
        text: "Saved {now}\n\n{text}",
      },
    ],
    example: "Factory pilot · The second run passed all checks.",
  },
  {
    name: "Write a clearer explanation for a beginner",
    trigger: "notes.command",
    command: "/explain",
    prompt:
      "Explain the note in plain language for a newcomer. Name the central concept, give one everyday example and keep all stated limitations.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Basics of kerning · Kerning adjusts the space between specific pairs of letters.",
  },
  {
    name: "Create a packing checklist",
    trigger: "notes.command",
    command: "/pack",
    prompt:
      "Write an unchecked Markdown packing list from the items in the note. Group by use and retain stated quantities. Separate optional suggestions.",
    actions: [
      {
        kind: "notes.append",
        text: "## Packing list\n\n{text}",
      },
    ],
    example:
      "Hiking trip · Two water bottles, a compass and a lightweight towel.",
  },
  {
    name: "Distill customer feedback into improvements",
    trigger: "notes.command",
    command: "/improve",
    prompt:
      "Write a Markdown bullet list pairing each customer problem with a possible improvement. Quote the original words, then start a separate line with a clearly labeled suggestion.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Trial feedback · “The search box is hard to find.” “I can never tell which file synced.”",
  },
  {
    name: "Turn a tagged question into a research task",
    trigger: "notes.checklist",
    filters: [
      {
        field: "text",
        operator: "starts",
        value: "Research",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "{text}",
        text: "Investigate the question recorded in “{title}” and save the evidence.",
      },
    ],
    example: "# Materials\n\n- [ ] Research whether cork can handle moisture",
  },
  {
    name: "Learn from a lecture with a self-test",
    trigger: "notes.command",
    command: "/quiz",
    prompt:
      "Write three short recall questions with a separate answer key based only on the note. Keep essential technical terms and exact numbers.",
    actions: [
      {
        kind: "notes.append",
        text: "## Self-test\n\n{text}",
      },
    ],
    example:
      "Astronomy · Mercury is the closest planet to the Sun and completes an orbit in 88 days.",
  },
  {
    name: "Save dates as a chronological list",
    trigger: "notes.command",
    command: "/dates",
    prompt:
      "Write a chronological timeline in Markdown. Use one bullet per dated event. Copy stated dates without adding a year or changing the wording.",
    actions: [
      {
        kind: "notes.append",
        text: "## Timeline\n\n{text}",
      },
    ],
    example: "Travel · Flight on 17 May, hotel on 18 May and train on 20 May.",
  },
  {
    name: "Add structure to a recipe",
    trigger: "notes.command",
    command: "/recipe",
    prompt:
      "Write a recipe with the supplied ingredients and numbered steps. Preserve stated quantities and repeat only the recorded method. Explicitly mark missing times, measurements and checks as unknown.",
    actions: [
      {
        kind: "notes.create",
        title: "Recipe · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Lemon syrup · Mix 200 g sugar with lemon juice, then stir over gentle heat.",
  },
  {
    name: "Review a proposal before sending",
    trigger: "notes.command",
    command: "/critique",
    prompt:
      "Write a constructive review of this proposal with one strength, one unsupported assumption and one practical question. Refer to a specific stated goal or figure.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Shop proposal · We want 200 customers per week and have no footfall estimate yet.",
  },
  {
    name: "Draft a copy with personal details removed",
    trigger: "notes.command",
    command: "/redact",
    prompt:
      "Write a copy replacing personal names, email addresses, phone numbers and street addresses with role labels. Preserve the non-personal project code in the text.",
    actions: [
      {
        kind: "notes.create",
        title: "Redaction draft for review",
        text: "{text}",
      },
    ],
    example:
      "Planning · Project X471. Contact Robin at robin@example.org for the booking details.",
  },
  {
    name: "Collect links I mean to read",
    trigger: "notes.checklist",
    filters: [
      {
        field: "text",
        operator: "contains",
        value: "https://",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "Read · {text}",
        text: "Saved from “{title}”.",
        priority: "unimportant",
      },
    ],
    example: "# Reading list\n\n- [ ] https://example.org/new-study",
  },
  {
    name: "Start a call log with a hotkey",
    trigger: "notes.hotkey",
    command: "Ctrl+Alt+L",
    actions: [
      {
        kind: "notes.append",
        text: "## Call · {now}\n\nParticipants\n\nKey points\n\nNext step",
      },
    ],
    example: "Supplier log",
  },
  {
    name: "Turn observations into an experiment plan",
    trigger: "notes.command",
    command: "/testidea",
    prompt:
      "Write a small experiment plan with the observation, hypothesis, variable to change and measure of success. Keep the original measurement units.",
    actions: [
      {
        kind: "notes.append",
        text: "## Experiment\n\n{text}",
      },
    ],
    example:
      "Seedling trial · Plants by the window grew 3 cm more than the others.",
  },
  {
    name: "Add an outline for a new project",
    trigger: "notes.created",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Project",
      },
    ],
    actions: [
      {
        kind: "notes.append",
        text: "## Outcome\n\n## Constraints\n\n## Milestones\n\n## Responsibilities\n\n## Risks",
      },
    ],
    example: "Project Alpine",
  },
  {
    name: "Find parts that need clarification",
    trigger: "notes.command",
    command: "/unclear",
    prompt:
      "Write up to three clarification questions about vague references or missing details. Quote the ambiguous phrase from the note in each question.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Brief · Make it more premium and send it to the usual people.",
  },
  {
    name: "Keep a list of open dependencies",
    trigger: "notes.command",
    command: "/waiting",
    prompt:
      "Write a list of outstanding dependencies. Include who is expected to act and the precise item they owe. Leave completed requests out.",
    actions: [
      {
        kind: "notes.append",
        text: "## Waiting on\n\n{text}",
      },
    ],
    example:
      "Supplier update · We are waiting for Jae to confirm stock. Vera already approved pricing.",
  },
  {
    name: "Turn a tagged call into a task",
    trigger: "notes.checklist",
    filters: [
      {
        field: "text",
        operator: "starts",
        value: "Call",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "{text}",
        text: "Call listed in “{title}”. Check the note before dialing.",
      },
    ],
    example: "# Client list\n\n- [ ] Call Niko about the workshop dates",
  },
  {
    name: "Capture a bug report as a task",
    trigger: "notes.command",
    command: "/bug",
    prompt:
      "Write an issue title and a bug description containing the observed behavior, reproduction steps, environment and exact error code if stated. Distinguish confirmed steps from guesses.",
    actions: [
      {
        kind: "tasks.create",
        title: "{title}",
        text: "{text}",
      },
    ],
    example:
      "Export issue · On mobile, open the editor and tap Save. Error DX79 appears.",
  },
  {
    name: "Make a travel itinerary",
    trigger: "notes.command",
    command: "/itinerary",
    prompt:
      "Write a day-by-day itinerary using only the dates, places and transport in the note. Keep confirmation references exactly.",
    actions: [
      {
        kind: "notes.create",
        title: "Itinerary · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Summer trip · Friday arrive in Nice on flight NC214, Saturday visit the market, Sunday train to Lyon.",
  },
  {
    name: "Format a recipe shopping list",
    trigger: "notes.command",
    command: "/ingredients",
    prompt:
      "Write a shopping list with aisle headings for the ingredients that are present. Under each heading start each line with - [ ] and include the original quantity, unit and ingredient. Exclude utensils and empty aisles.",
    actions: [
      {
        kind: "notes.append",
        text: "## Shopping list\n\n{text}",
      },
    ],
    example: "Pancakes · 250 ml milk, two eggs, one cup of flour, mixing bowl.",
  },
  {
    name: "Write a client handover",
    trigger: "notes.command",
    command: "/handover",
    prompt:
      "Write a handover note with the named deliverables, unresolved issues and next owner. Preserve file names and delivery status.",
    actions: [
      {
        kind: "notes.create",
        title: "Handover · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Banner project · Final artwork is sign.pdf. Rina will confirm the print quantity.",
  },
  {
    name: "Draft a lightweight project risk log",
    trigger: "notes.command",
    command: "/risks",
    prompt:
      "Write a small table of risks that follow from the note, with impact and a suggested mitigation. Keep the specific risk sources visible.",
    actions: [
      {
        kind: "notes.append",
        text: "## Risks\n\n{text}",
      },
    ],
    example:
      "Outdoor screening · If rain arrives, the projector has no cover. Power is limited.",
  },
  {
    name: "Save a quote without rewriting it",
    trigger: "notes.command",
    command: "/quote",
    actions: [
      {
        kind: "notes.create",
        title: "Excerpt · {title}",
        text: "{text}\n\nSource note · {title}",
      },
    ],
    example: "Studio visit · A good tool disappears into the work.",
  },
  {
    name: "Find things worth discussing at the next meeting",
    trigger: "notes.command",
    command: "/discuss",
    prompt:
      "Write a proposed meeting agenda based on unresolved decisions in this note. Include the specific options people are considering.",
    actions: [
      {
        kind: "notes.append",
        text: "## For discussion\n\n{text}",
      },
    ],
    example:
      "Kitchen plan · Decide between walnut and ash. Choose a delivery day.",
  },
  {
    name: "Get a second look at a draft in two days",
    trigger: "notes.command",
    command: "/freshlook",
    schedule: {
      anchor: "now",
      offset: 2880,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.create",
        title: "Reread {title}",
        text: "Read the draft with fresh eyes and check for one section to simplify.",
      },
    ],
    example: "Draft exhibition introduction",
  },
  {
    name: "Write a summary for a child",
    trigger: "notes.command",
    command: "/simple",
    prompt:
      "Explain the core idea in three short sentences suitable for a child. Keep the name of the subject and give one everyday illustration.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "How magnets work · A magnet can attract certain metals without touching them.",
  },
  {
    name: "Add a lesson plan template",
    trigger: "notes.created",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Lesson plan",
      },
    ],
    actions: [
      {
        kind: "notes.append",
        text: "## Learning goal\n\n## Warm-up\n\n## Example\n\n## Practice\n\n## Check for understanding",
      },
    ],
    example: "Lesson plan for fractions",
  },
  {
    name: "Turn a journal entry into reflection prompts",
    trigger: "notes.command",
    command: "/reflect",
    prompt:
      "Write three open-ended questions grounded in the specific events described in the entry. Include a concrete detail from the day. Avoid making personal judgments.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Saturday · I spent the morning in the garden and felt more focused in the afternoon.",
  },
  {
    name: "Capture ideas for a later version",
    trigger: "notes.checklist",
    filters: [
      {
        field: "text",
        operator: "contains",
        value: "#someday",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "{text}",
        text: "Low-priority idea from “{title}”.",
        priority: "unimportant",
      },
    ],
    example: "# Product ideas\n\n- [ ] Explore a larger display #someday",
  },
  {
    name: "Find redundant material",
    trigger: "notes.command",
    command: "/repeats",
    prompt:
      "Write a short list of repeated points and suggest which phrasing to keep. Include one quote that shows each repetition.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Speech draft · Our main goal is clarity. We want a clear message. Clarity matters most.",
  },
  {
    name: "Extract a repeatable troubleshooting guide",
    trigger: "notes.command",
    command: "/guide",
    prompt:
      "Write a troubleshooting guide from the symptoms, checks and successful fix. Preserve the exact error identifier and label unverified theories separately.",
    actions: [
      {
        kind: "notes.create",
        title: "Troubleshooting · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Printer problem · Error P708 cleared after we reseated the tray. Replacing paper had no effect.",
  },
  {
    name: "Save a change log entry",
    trigger: "notes.command",
    command: "/changelog",
    actions: [
      {
        kind: "notes.append",
        text: "## Update · {now}\n\nChanged\n\nReason\n\nImpact",
      },
    ],
    example: "Design spec revisions",
  },
  {
    name: "Translate selected text into English",
    trigger: "notes.command",
    command: "/english",
    prompt:
      "Translate the selected text into English and preserve names, dates, product codes and URLs. Keep headings and lists in Markdown.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Entrega · El pedido FX908 llega el viernes.",
  },
  {
    name: "Turn a customer story into a release note",
    trigger: "notes.command",
    command: "/release",
    prompt:
      "Write a short release note focusing on the customer-visible improvement. Include the exact feature name and avoid promising a release date.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Inbox improvements · Smart Sort now groups completed items separately. Internal storage has changed.",
  },
  {
    name: "Capture a book note in a consistent format",
    trigger: "notes.created",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Book notes",
      },
    ],
    actions: [
      {
        kind: "notes.append",
        text: "## Author\n\n## Central idea\n\n## Passages\n\n## Where I disagree\n\n## What to apply",
      },
    ],
    example: "Book notes on The Odyssey",
  },
  {
    name: "Find the main argument and its support",
    trigger: "notes.command",
    command: "/argument",
    prompt:
      "Write a compact argument map listing the main claim, evidence and one unresolved assumption. Preserve the precise figures in the note.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Service hours · Extending opening by one hour may help. Last week 27 visitors arrived at closing.",
  },
  {
    name: "Prepare a meeting invitation draft",
    trigger: "notes.command",
    command: "/invitation",
    prompt:
      "Write a concise invitation with the meeting purpose, date, place and requested response. Preserve the venue name. Leave missing details open for confirmation.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Meetup · Saturday, 11 AM at Elm Workshop. Ask everyone to confirm numbers.",
  },
  {
    name: "Make a to-buy list from tagged lines",
    trigger: "notes.checklist",
    filters: [
      {
        field: "text",
        operator: "starts",
        value: "Buy",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "{text}",
        text: "Shopping item from “{title}”.",
      },
    ],
    example: "# Renovation\n\n- [ ] Buy white tile grout",
  },
  {
    name: "Organize a collection into categories",
    trigger: "notes.command",
    command: "/group",
    prompt:
      "Write an inventory organized into at least two categories where possible. Each category should have a descriptive heading followed by a bullet list. Include every supplied item exactly once, with original names and model numbers.",
    actions: [
      {
        kind: "notes.append",
        text: "## Grouped list\n\n{text}",
      },
    ],
    example:
      "Storage list · USB hub, HDMI cable, notebooks, paper and a Zebra pen.",
  },
  {
    name: "Collect estimates into a budget table",
    trigger: "notes.command",
    command: "/budget",
    prompt:
      "Write an itemized Markdown table of the stated costs, keeping exact amounts and currencies. Separate estimates from confirmed costs and flag missing prices.",
    actions: [
      {
        kind: "notes.append",
        text: "## Budget\n\n{text}",
      },
    ],
    example:
      "Market stall · Fee EUR 190 confirmed. Signs estimated EUR 45. Transport still unknown.",
  },
  {
    name: "Build a style guide from editing feedback",
    trigger: "notes.command",
    command: "/style",
    prompt:
      "Write reusable editorial guidelines based on the corrections in this note. Preserve exact preferred spellings and use one example.",
    actions: [
      {
        kind: "notes.create",
        title: "Style guide · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Editing guidelines · Write Northstar as one word and spell out department names.",
  },
  {
    name: "Make an outline before revising",
    trigger: "notes.command",
    command: "/outline",
    prompt:
      "Write a proposed outline for reorganizing this material. Include a heading using the central topic and order sections logically without writing the full draft.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Talk notes · Composting basics, how to start a pile, benefits and common mistakes.",
  },
  {
    name: "Start a lab notebook record",
    trigger: "notes.created",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Experiment",
      },
    ],
    actions: [
      {
        kind: "notes.append",
        text: "## Hypothesis\n\n## Setup\n\n## Controls\n\n## Results\n\n## Interpretation\n\n## Next test",
      },
    ],
    example: "Experiment on surface texture",
  },
  {
    name: "Prepare a comparison of research sources",
    trigger: "notes.command",
    command: "/compare",
    prompt:
      "Write a Markdown comparison table. Treat each named person or source in these notes as a row. Compare their main concerns and anything they agree on. Use the names exactly as given. Leave unstated details blank.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Reading notes · Khan emphasizes cost. Silva focuses on durability. Both recommend a small pilot.",
  },
  {
    name: "Find a memorable quote",
    trigger: "notes.command",
    command: "/pullquote",
    prompt:
      "Copy one complete sentence verbatim from the note that best captures its point. Keep names and numbers exactly and add no invented quotation.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Oral history · In 1978 the bridge became the heart of our neighborhood.",
  },
  {
    name: "Plan a follow-up after an interview",
    trigger: "notes.created",
    schedule: {
      anchor: "now",
      offset: 1440,
      late: "now",
    },
    prompt:
      "Match only notes documenting a completed interview with a participant and their responses.",
    actions: [
      {
        kind: "tasks.create",
        title: "Review interview notes · {title}",
        text: "Check open questions, verify quotations and decide whether to follow up.",
      },
    ],
    example:
      "User interview with Sam · Sam described difficulty finding the search button.",
  },
  {
    name: "Turn meeting outcomes into a status board",
    trigger: "notes.command",
    command: "/board",
    prompt:
      "Write a Markdown table grouped by status, with owner and next action columns. Keep named people and explicit completion status. Use Unknown for missing information.",
    actions: [
      {
        kind: "notes.append",
        text: "## Work board\n\n{text}",
      },
    ],
    example:
      "Delivery plan · Quinn completed design. Max is waiting for materials. Jo will organize pickup.",
  },
  {
    name: "Prepare a short audio script",
    trigger: "notes.command",
    command: "/voiceover",
    prompt:
      "Write a conversational 30-second voiceover using the supplied topic and facts. Preserve the exact name of the product. Avoid introducing new claims.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Product video · The Drift lamp folds flat for storage and comes with a travel sleeve.",
  },
  {
    name: "Start a client discovery page",
    trigger: "notes.created",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Discovery",
      },
    ],
    actions: [
      {
        kind: "notes.append",
        text: "## Current workflow\n\n## Friction\n\n## Desired outcome\n\n## Decision process\n\n## Next conversation",
      },
    ],
    example: "Discovery with Studio Blue",
  },
  {
    name: "Turn a note into a 45-minute work block",
    trigger: "notes.command",
    command: "/workblock",
    actions: [
      {
        kind: "calendars.event",
        title: "Work on {title}",
        text: "{text}",
        minutes: 60,
        duration: 45,
      },
    ],
    example: "Plan studio move · Compare movers and check dates.",
  },
  {
    name: "Review a math or data note for units",
    trigger: "notes.command",
    command: "/units",
    prompt:
      "Write a list of measurements, their exact units and any inconsistent or missing units. Preserve original values and do not silently convert them.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Shelf plan · Width 105 cm, depth 420 mm, height 90 with units still missing.",
  },
  {
    name: "Make a packing task from an equipment checkbox",
    trigger: "notes.checklist",
    filters: [
      {
        field: "text",
        operator: "contains",
        value: "#pack",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "{text}",
        text: "Equipment to bring from “{title}”.",
      },
    ],
    example: "# Studio visit\n\n- [ ] Pack the tripod #pack",
  },
  {
    name: "Prepare a script for a difficult conversation",
    trigger: "notes.command",
    command: "/talkthrough",
    prompt:
      "Write a short, respectful opening for a discussion about the issue described. Name the issue, use the supplied facts and ask a question without assigning blame.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Shared workshop · The kiln was booked twice on Friday and we need a fair schedule.",
  },
  {
    name: "Convert test observations to issues",
    trigger: "notes.command",
    command: "/defects",
    prompt:
      "Write one Markdown checkbox per distinct fault using the format “- [ ] Model identifier · number affected · observed symptom”. Include the leading hyphen and replace the fields with the recorded details. Omit successful tests and speculation.",
    actions: [
      {
        kind: "notes.append",
        text: "## Issues to investigate\n\n{text}",
      },
    ],
    example:
      "Prototype checks · Two units of model S41 flicker when tilted. Three units passed.",
  },
  {
    name: "Set up a field observation template",
    trigger: "notes.created",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Field notes",
      },
    ],
    actions: [
      {
        kind: "notes.append",
        text: "## Location and conditions\n\n## Observations\n\n## Sketches and references\n\n## Questions for next visit",
      },
    ],
    example: "Field notes at the wetland",
  },
  {
    name: "Review a reading note after one week",
    trigger: "notes.created",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Reading notes",
      },
    ],
    schedule: {
      anchor: "now",
      offset: 10_080,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.create",
        title: "Recall the main ideas from {title}",
        text: "Try to explain the main idea from memory before reopening the note.",
      },
    ],
    example: "Reading notes on urban parks",
  },
  {
    name: "Prepare an FAQ draft",
    trigger: "notes.command",
    command: "/faq",
    prompt:
      "Write an FAQ by turning each fact in the source into a new customer question followed by a factual answer. Copy all applicable numbers exactly. Do not assume other policies.",
    actions: [
      {
        kind: "notes.create",
        title: "FAQ · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Returns policy draft · Returns are accepted within 21 days with the original receipt.",
  },
  {
    name: "Make a study plan from difficult topics",
    trigger: "notes.command",
    command: "/study",
    prompt:
      "Write a Markdown study plan. Use one heading per named topic, followed by a short exercise and a way to check understanding.",
    actions: [
      {
        kind: "notes.append",
        text: "## Study plan\n\n{text}",
      },
    ],
    example:
      "Math topics · Fractions feel easy. Ratios and percentages need practice.",
  },
  {
    name: "Draft alt text from an image description",
    trigger: "notes.command",
    command: "/alttext",
    prompt:
      "Write concise alt text from only the visual details described in the note. Include the main subject and visible text. Skip inferences about identity or emotion.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Image notes · A blue tram passes the station under a sign reading Riverside.",
  },
  {
    name: "Sort workshop materials by station",
    trigger: "notes.command",
    command: "/stations",
    prompt:
      "Write a Markdown checklist grouped by each named work area. Include quantities and mark shared items separately.",
    actions: [
      {
        kind: "notes.append",
        text: "## Station setup\n\n{text}",
      },
    ],
    example:
      "Workshop setup · Painting table needs six brushes. Cutting table needs two rulers. Both share tape.",
  },
  {
    name: "Start an incident report",
    trigger: "notes.created",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Incident",
      },
    ],
    actions: [
      {
        kind: "notes.append",
        text: "## Impact\n\n## Timeline\n\n## Evidence\n\n## Mitigation\n\n## Follow-up",
      },
    ],
    example: "Incident on the booking service",
  },
  {
    name: "Extract words for a language notebook",
    trigger: "notes.command",
    command: "/vocab",
    prompt:
      "Write a two-column vocabulary table using the foreign terms and meanings explicitly in the note. Keep the original accents and spelling.",
    actions: [
      {
        kind: "notes.append",
        text: "## Vocabulary\n\n{text}",
      },
    ],
    example:
      "Italian lesson · finestra means window, strada means road and città means city.",
  },
  {
    name: "Check a proposal against stated constraints",
    trigger: "notes.command",
    command: "/fit",
    prompt:
      "Write a pass, fail or unknown assessment of each explicit requirement in this note. Compare the exact measurements, including units, and explain uncertain cases.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Display case · Maximum width is 380 mm. The proposed shelf is 390 mm wide.",
  },
  {
    name: "Prepare a release announcement checklist",
    trigger: "notes.created",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Release plan",
      },
    ],
    actions: [
      {
        kind: "notes.append",
        text: "## Audience\n\n## What changed\n\n## Documentation\n\n## Rollout\n\n## How to get help",
      },
    ],
    example: "Release plan for desktop edition",
  },
  {
    name: "Make a task to verify a citation",
    trigger: "notes.checklist",
    filters: [
      {
        field: "text",
        operator: "contains",
        value: "#cite",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "Verify source · {text}",
        text: "Check the source and record a citation in “{title}”.",
      },
    ],
    example: "# Article notes\n\n- [ ] Find original population survey #cite",
  },
  {
    name: "Make a scene list from a story",
    trigger: "notes.command",
    command: "/scenes",
    prompt:
      "Write a scene-by-scene outline from the story, preserving character and place names, without inventing new events.",
    actions: [
      {
        kind: "notes.create",
        title: "Scenes · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "First chapter · Hana misses the ferry and walks back to the old pier. Later she meets Ivo at the inn.",
  },
  {
    name: "Prepare a list of things to photograph",
    trigger: "notes.command",
    command: "/shotlist",
    prompt:
      "Write a short shot list based on the event details. Group it by location. Preserve the named places and mark new ideas as suggestions.",
    actions: [
      {
        kind: "notes.append",
        text: "## Shot list\n\n{text}",
      },
    ],
    example:
      "Market visit · Record the clock at West Gate and capture the stalls along River Road.",
  },
  {
    name: "Create a dated practice entry",
    trigger: "notes.hotkey",
    command: "Ctrl+Alt+P",
    actions: [
      {
        kind: "notes.append",
        text: "## Practice · {now}\n\nFocus\n\nWhat improved\n\nWhat to repeat",
      },
    ],
    example: "Piano practice",
  },
  {
    name: "Distill a personal decision into trade-offs",
    trigger: "notes.command",
    command: "/tradeoffs",
    prompt:
      "Write a comparison of the named choices and stated priorities. Keep unknowns separate and avoid making a decision for me.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Commute · Bike saves money but needs storage. Train is faster in bad weather.",
  },
  {
    name: "Turn an interview into a quote bank",
    trigger: "notes.command",
    command: "/quotes",
    prompt:
      "Write a list of exact quotations from the interview. Name the speaker beside each excerpt and omit unattributed statements.",
    actions: [
      {
        kind: "notes.create",
        title: "Quotes · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Oral history · Nadia said “The library was our second home.” Luca said “Everyone knew the librarian.”",
  },
  {
    name: "Add monthly reflection prompts to a review note",
    trigger: "notes.created",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Month in review",
      },
    ],
    actions: [
      {
        kind: "notes.append",
        text: "## Moments to keep\n\n## Surprises\n\n## Work to carry forward\n\n## One change next month",
      },
    ],
    example: "Month in review for October",
  },
  {
    name: "Extract a color palette from a design note",
    trigger: "notes.command",
    command: "/palette",
    prompt:
      "Write a Markdown table with three columns for Color, Exact code and Intended use. Include each named color on its own row. Keep codes as supplied and leave missing fields blank.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Brand sheet · Accent orange #F47A32 for warnings. Secondary text uses slate #9CA3AF.",
  },
];
