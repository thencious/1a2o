import type { RuleSample } from "./sample";

export const calendars: RuleSample[] = [
  {
    name: "Prepare for a client meeting the day before",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "start",
      offset: -1440,
      late: "skip",
    },
    prompt:
      "Match only a meeting with an external client or prospective customer.",
    actions: [
      {
        kind: "tasks.create",
        title: "Prepare for {title}",
        text: "Review the account, open questions and agenda before {start}. {text}",
      },
    ],
    example:
      "Quarterly review with client Oak Studio · Review delivery and pricing with the customer.",
  },
  {
    name: "Collect meeting decisions after a review",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "end",
      offset: 10,
      late: "skip",
    },
    prompt:
      "Match a review with a decision to be made, including selecting, approving or rejecting a proposal or design. Exclude solo reading and general catch-ups.",
    actions: [
      {
        kind: "tasks.create",
        title: "Capture decisions from {title}",
        text: "Write down decisions, owners and next steps. Meeting ended at {end}.",
      },
    ],
    example: "Design decision review · Select the final layout and approve it.",
  },
  {
    name: "Find video calls at a glance",
    trigger: "calendars.synced",
    prompt:
      "Match events containing a video conference join link or explicit online meeting instructions.",
    actions: [
      {
        kind: "calendars.label",
        label: "Video calls",
      },
    ],
    example:
      "Project check-in · Join the video meeting at https://meet.example.org/kickoff",
  },
  {
    name: "Turn an event into a meeting note",
    trigger: "calendars.command",
    command: "/meetingnote",
    actions: [
      {
        kind: "notes.create",
        title: "{title}",
        text: "{start} – {end}\n\n## Agenda\n{text}\n\n## Decisions\n\n## Follow-up",
      },
    ],
    example: "Quarterly review · Costs, staffing and next steps",
  },
  {
    name: "Spot changes to travel bookings",
    trigger: "calendars.changed",
    prompt:
      "Match only a booked flight, rail journey, hotel stay or ferry crossing.",
    actions: [
      {
        kind: "tasks.create",
        title: "Recheck {title}",
        text: "Verify transport, reservations and the updated time of {start}. {text}",
        priority: "important",
      },
    ],
    example: "Flight 207 to Porto · Updated departure from Terminal 1.",
  },
  {
    name: "Write a quick meeting brief",
    trigger: "calendars.command",
    command: "/briefing",
    prompt:
      "Write a one-minute brief for the selected event with its name, stated purpose, preparation and a useful opening question. Identify missing agenda details.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Orchard kickoff · Discuss a pilot and choose a launch owner.",
  },
  {
    name: "Group focus blocks",
    trigger: "calendars.synced",
    prompt:
      "Match events reserved for solo concentrated work, deep work or uninterrupted writing.",
    actions: [
      {
        kind: "calendars.label",
        label: "Focus time",
      },
    ],
    example: "Deep work · Blocked for uninterrupted writing.",
  },
  {
    name: "Plan for an appointment two hours ahead",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "start",
      offset: -120,
      late: "skip",
    },
    prompt:
      "Match only an in-person appointment with a clinic, dentist or other care provider.",
    actions: [
      {
        kind: "tasks.create",
        title: "Get ready for {title}",
        text: "Check travel time, documents and the address for {start}. {text}",
      },
    ],
    example: "Dentist appointment at North Clinic · Check in at reception.",
  },
  {
    name: "Pull prep work out of an invite",
    trigger: "calendars.command",
    command: "/preptask",
    prompt:
      "Write a task with a short imperative title and an unchecked Markdown checklist of the items to prepare or bring. Use a separate line for each item.",
    actions: [
      {
        kind: "tasks.create",
        title: "{title}",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Mercury demo · Bring the sample device and prepare the slide deck.",
  },
  {
    name: "Separate holidays and days off",
    trigger: "calendars.synced",
    prompt:
      "Match only vacation, public holiday or leave entries that indicate time away from work.",
    actions: [
      {
        kind: "calendars.label",
        label: "Time off",
      },
    ],
    example: "Annual leave · Out of office all day.",
  },
  {
    name: "Flag a new appointment that needs documents",
    trigger: "calendars.created",
    prompt:
      "Match only events asking attendees to bring specific documents or identification.",
    actions: [
      {
        kind: "tasks.create",
        title: "Gather documents for {title}",
        text: "Check which documents are required before {start}. {text}",
      },
    ],
    example:
      "Enrollment visit · Please bring your passport and proof of address.",
  },
  {
    name: "Make follow-up notes after a one-to-one",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "end",
      offset: 5,
      late: "skip",
    },
    prompt: "Match only a scheduled one-to-one check-in between two people.",
    actions: [
      {
        kind: "notes.create",
        title: "{title} · Follow-up",
        text: "Meeting ended {end}\n\n## Agreements\n\n## Things to revisit\n\n## Next check-in",
      },
    ],
    example: "Weekly one-to-one with Ellis · Discuss goals and progress.",
  },
  {
    name: "Keep track of school and family events",
    trigger: "calendars.synced",
    prompt:
      "Match family commitments such as a school pickup, child’s activity or parent-teacher meeting.",
    actions: [
      {
        kind: "calendars.label",
        label: "Family",
      },
    ],
    example: "Parent-teacher meeting at Brighton School",
  },
  {
    name: "Prepare for travel three days in advance",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "start",
      offset: -4320,
      late: "skip",
    },
    prompt: "Match only a booked flight or overnight train departure.",
    actions: [
      {
        kind: "tasks.create",
        title: "Pack for {title}",
        text: "Review tickets, documents, baggage and travel to the departure point. {text}",
      },
    ],
    example: "Overnight train to Vienna · Coach 6, berth 15.",
  },
  {
    name: "List questions for the host",
    trigger: "calendars.command",
    command: "/askhost",
    prompt:
      "Write the event name as the title. In the body, ask up to three practical questions for the organizer about missing information, skipping anything already covered in the invitation.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Birch workshop · Materials will be provided. No room or arrival instructions listed.",
  },
  {
    name: "Mark hard deadlines separately from meetings",
    trigger: "calendars.synced",
    prompt:
      "Match entries marking when work must be submitted, applications close or a fixed deadline expires.",
    actions: [
      {
        kind: "calendars.label",
        label: "Deadlines",
      },
    ],
    example: "Final deadline for grant submission",
  },
  {
    name: "Prepare a repeat meeting a week later",
    trigger: "calendars.command",
    command: "/nextweek",
    actions: [
      {
        kind: "calendars.event",
        title: "{title}",
        text: "{text}",
        minutes: 10_080,
        duration: 30,
      },
    ],
    example: "Sprint planning · Review priorities for the next week",
  },
  {
    name: "React to changed interviews",
    trigger: "calendars.changed",
    prompt:
      "Match only an interview with a job candidate or potential employer.",
    actions: [
      {
        kind: "tasks.create",
        title: "Check interview details for {title}",
        text: "Review the new time, location and contact information. {start}\n{text}",
      },
    ],
    example:
      "Job interview with the product lead · Revised time and video link.",
  },
  {
    name: "Keep in-person events easy to find",
    trigger: "calendars.synced",
    prompt:
      "Match only events explicitly taking place in person at a physical venue with a stated location.",
    actions: [
      {
        kind: "calendars.label",
        label: "In person",
      },
    ],
    example: "Supplier introduction in person · East Market, room 12.",
  },
  {
    name: "Prepare for recurring team planning",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "start",
      offset: -60,
      late: "skip",
    },
    prompt: "Match only sprint planning or an upcoming team planning meeting.",
    actions: [
      {
        kind: "tasks.create",
        title: "Collect priorities for {title}",
        text: "Bring capacity, blockers and the top decisions for this cycle.",
      },
    ],
    example:
      "Engineering sprint planning · Set priorities for the next two weeks.",
  },
  {
    name: "Label job interviews",
    trigger: "calendars.synced",
    prompt:
      "Match an interview, hiring panel or recruiting screen for an employment candidate.",
    actions: [
      {
        kind: "calendars.label",
        label: "Interviews",
      },
    ],
    example: "Candidate interview for the product designer role",
  },
  {
    name: "Capture the outcome of a sales call",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "end",
      offset: 15,
      late: "skip",
    },
    prompt:
      "Match only a sales discovery call, a customer demo or a conversation with a prospective buyer.",
    actions: [
      {
        kind: "tasks.create",
        title: "Log next steps for {title}",
        text: "Record the opportunity, concerns, owner and agreed follow-up date.",
      },
    ],
    example: "Sales discovery call with prospective buyer",
  },
  {
    name: "Draft a concise agenda",
    trigger: "calendars.command",
    command: "/agenda",
    prompt:
      "Write a proposed meeting agenda based on the event goals. Include three distinct discussion questions, followed by one separate closing decision.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Kite retrospective · Discuss delays and select one change for the next launch.",
  },
  {
    name: "Find events that include preparation instructions",
    trigger: "calendars.synced",
    prompt:
      "Match an explicit request to read, prepare or complete something before the meeting. Exclude material that will only be covered during the meeting.",
    actions: [
      {
        kind: "calendars.label",
        label: "Pre-work",
      },
    ],
    example: "Strategy review · Please read the concept paper before we meet.",
  },
  {
    name: "Remember check-in for a flight",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "start",
      offset: -1440,
      late: "skip",
    },
    prompt:
      "Match only a flight reservation with a flight number or departure airport.",
    actions: [
      {
        kind: "tasks.create",
        title: "Check flight check-in for {title}",
        text: "Look up the airline’s check-in window and confirm your booking details. {start}",
      },
    ],
    example: "Flight KL620 from Atlanta to Amsterdam · Depart from ATL.",
  },
  {
    name: "Prepare a workshop materials list",
    trigger: "calendars.command",
    command: "/materials",
    prompt:
      "Write a checklist of the materials explicitly requested, grouped into what the host supplies and what I need to bring. Keep the names of specialized tools.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Printmaking workshop · Bring your own brayer. Ink and paper provided.",
  },
  {
    name: "Review new all-day holds",
    trigger: "calendars.created",
    filters: [
      {
        field: "timing",
        operator: "equals",
        value: "All day",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "Check all-day hold for {title}",
        text: "Confirm whether the day needs to stay blocked. {start}",
      },
    ],
    example: "Company retreat · All day",
  },
  {
    name: "Highlight birthdays and anniversaries",
    trigger: "calendars.synced",
    prompt: "Match only a birthday or an anniversary celebration.",
    actions: [
      {
        kind: "calendars.label",
        label: "Celebrations",
      },
    ],
    example: "Nora’s birthday dinner",
  },
  {
    name: "Nudge me about a birthday in advance",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "start",
      offset: -4320,
      late: "skip",
    },
    prompt: "Match an event explicitly marking someone’s birthday.",
    actions: [
      {
        kind: "tasks.create",
        title: "Plan a birthday greeting for {title}",
        text: "Decide on a message, call or gift before {start}.",
      },
    ],
    example: "Elliot’s 30th birthday",
  },
  {
    name: "Prepare a second session two weeks later",
    trigger: "calendars.command",
    command: "/fortnight",
    actions: [
      {
        kind: "calendars.event",
        title: "{title} · Follow-up",
        text: "{text}",
        minutes: 20_160,
        duration: 45,
      },
    ],
    example: "Coaching session with June · Revisit exercise 4",
  },
  {
    name: "Check updated team commitments",
    trigger: "calendars.changed",
    prompt:
      "Match only an upcoming project milestone, launch date or project delivery deadline.",
    actions: [
      {
        kind: "calendars.label",
        label: "Review changes",
      },
    ],
    example: "Comet project delivery deadline · Release moved to Thursday.",
  },
  {
    name: "Group recurring check-ins",
    trigger: "calendars.synced",
    prompt:
      "Match regular team standups, brief team check-ins and daily coordination calls.",
    actions: [
      {
        kind: "calendars.label",
        label: "Team check-ins",
      },
    ],
    example: "Daily team standup",
  },
  {
    name: "Draft a request for a different time",
    trigger: "calendars.command",
    command: "/reschedule",
    prompt:
      "Write a polite rescheduling request for this event. Use its name and ask the organizer for alternatives without claiming that I am available.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Glacier review · Confirm the next phase with the design lead.",
  },
  {
    name: "Turn a training session into practice",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "end",
      offset: 1440,
      late: "skip",
    },
    prompt:
      "Match only a class, training workshop or course where participants learn a skill.",
    actions: [
      {
        kind: "tasks.create",
        title: "Practice what I learned in {title}",
        text: "Choose one skill from the session and try it in a small example.",
      },
    ],
    example: "Hands-on training in spreadsheet formulas",
  },
  {
    name: "Organize sports and training sessions",
    trigger: "calendars.synced",
    prompt:
      "Match only events where I will exercise, practice a sport or attend a fitness class.",
    actions: [
      {
        kind: "calendars.label",
        label: "Exercise",
      },
    ],
    example: "Evening swimming practice",
  },
  {
    name: "Keep expense checks close to business trips",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "end",
      offset: 60,
      late: "skip",
    },
    prompt: "Match only an explicit business trip or work travel entry.",
    actions: [
      {
        kind: "tasks.create",
        title: "Collect travel receipts for {title}",
        text: "Collect receipts and note the business purpose before filing expenses.",
      },
    ],
    example: "Business trip to meet suppliers in Lyon",
  },
  {
    name: "Open a task for a new speaking engagement",
    trigger: "calendars.created",
    prompt:
      "Match an event where I have a speaking role, including presenting a talk, giving a speech or participating as a panelist. Audience-only invitations do not qualify.",
    actions: [
      {
        kind: "tasks.create",
        title: "Prepare my talk for {title}",
        text: "Confirm the audience, timing, equipment and slide deadline. {text}",
        priority: "important",
      },
    ],
    example: "Annual forum · You are presenting the opening address.",
  },
  {
    name: "Prepare a travel brief",
    trigger: "calendars.command",
    command: "/directions",
    prompt:
      "Write an arrival card. Copy the venue, entrance, address and access instructions exactly as given. Keep stated times with the activity they describe. Distinguish opening hours from meeting and arrival times.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Harbor visit · Dock 7, 82 Pacific Road. Use the east ramp. Reception opens at 9.",
  },
  {
    name: "Highlight time set aside for appointments",
    trigger: "calendars.synced",
    prompt:
      "Match confirmed personal appointments with a service provider such as a barber, optician, dentist or repair shop.",
    actions: [
      {
        kind: "calendars.label",
        label: "Personal appointments",
      },
    ],
    example: "Eye test at the optician",
  },
  {
    name: "Start a project page for a kickoff",
    trigger: "calendars.created",
    prompt:
      "Match a new project kickoff meeting at the start of a project or engagement.",
    actions: [
      {
        kind: "notes.create",
        title: "Kickoff · {title}",
        text: "{start}\n\n{text}\n\n## Goal\n\n## Owners\n\n## Open questions",
      },
    ],
    example:
      "Project kickoff for a new field study · Introduce team and milestones.",
  },
  {
    name: "Spot a room that still needs booking",
    trigger: "calendars.created",
    prompt:
      "Match only events explicitly stating that the room or venue still needs to be booked.",
    actions: [
      {
        kind: "tasks.create",
        title: "Arrange a room for {title}",
        text: "Confirm a venue, share the details and check capacity before {start}.",
      },
    ],
    example: "Planning offsite · Conference room still needs to be reserved.",
  },
  {
    name: "Prepare talking points for a one-to-one",
    trigger: "calendars.command",
    command: "/oneonone",
    prompt:
      "Write three questions for the one-to-one. Tie each to a stated topic or label it as a suggestion.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "One-to-one with Rio · Review the recent rollout and discuss support needs.",
  },
  {
    name: "Find activities with a fee",
    trigger: "calendars.synced",
    prompt:
      "Match an event specifying a ticket price, registration fee or charge to attend.",
    actions: [
      {
        kind: "calendars.label",
        label: "Paid activities",
      },
    ],
    example: "Pottery evening · Entry costs $30 per participant.",
  },
  {
    name: "Draft a travel block one hour after the start",
    trigger: "calendars.command",
    command: "/transfer",
    actions: [
      {
        kind: "calendars.event",
        title: "Travel from {title}",
        text: "Check the onward route and travel time. {text}",
        minutes: 60,
        duration: 30,
      },
    ],
    example: "One-hour site visit · North entrance",
  },
  {
    name: "Log a training session when it ends",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "end",
      offset: 0,
      late: "skip",
    },
    prompt:
      "Match a professional development seminar, certification class or continuing education session.",
    actions: [
      {
        kind: "notes.create",
        title: "Learning log · {title}",
        text: "{start} – {end}\n\n{text}\n\n## Key idea\n\n## Try next",
      },
    ],
    example: "Professional development seminar on accessible design",
  },
  {
    name: "Separate school exams and assessments",
    trigger: "calendars.synced",
    prompt: "Match a scheduled exam, graded assessment or formal test session.",
    actions: [
      {
        kind: "calendars.label",
        label: "Exams",
      },
    ],
    example: "Final biology exam in Hall A",
  },
  {
    name: "Get ready for an exam a week ahead",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "start",
      offset: -10_080,
      late: "skip",
    },
    prompt: "Match a scheduled academic or professional certification exam.",
    actions: [
      {
        kind: "tasks.create",
        title: "Plan revision for {title}",
        text: "Identify weak areas and schedule practice before {start}.",
        priority: "important",
      },
    ],
    example: "Professional certification exam · Registration confirmed.",
  },
  {
    name: "Collect guest and arrival details",
    trigger: "calendars.command",
    command: "/visitorcard",
    prompt:
      "Write a compact visit card from the event description. Copy the venue, address, arrival instructions and host using only stated details. Include a line only when it has a value.",
    actions: [
      {
        kind: "notes.create",
        title: "Visit · {title}",
        text: "{text}",
      },
    ],
    example: "Warehouse tour · Enter Juno Works at Gate 4 and ask for Pilar.",
  },
  {
    name: "Flag social dinners and outings",
    trigger: "calendars.synced",
    prompt:
      "Match a social meal, casual outing or celebration with friends or relatives.",
    actions: [
      {
        kind: "calendars.label",
        label: "Social",
      },
    ],
    example: "Dinner with friends at the waterfront",
  },
  {
    name: "Check new bookings with a deposit",
    trigger: "calendars.created",
    prompt:
      "Match only events explicitly asking for a deposit that still needs to be paid.",
    actions: [
      {
        kind: "tasks.create",
        title: "Review deposit for {title}",
        text: "Check the amount, payment terms and deadline in the original booking. {text}",
      },
    ],
    example: "Studio booking · A $50 deposit is due before the visit.",
  },
  {
    name: "Make a packing list for outdoor plans",
    trigger: "calendars.command",
    command: "/outdoors",
    prompt:
      "Write a packing list for the activity. Distinguish required items from optional suggestions and leave out items the host supplies.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Pine Ridge nature walk · Bring binoculars and a raincoat. Lunch is provided.",
  },
  {
    name: "Label confirmed product demos",
    trigger: "calendars.synced",
    prompt:
      "Match a live product demonstration for customers, prospects or an internal audience.",
    actions: [
      {
        kind: "calendars.label",
        label: "Product demos",
      },
    ],
    example: "Live dashboard demo for the partner team",
  },
  {
    name: "Request notes for a meeting I missed",
    trigger: "calendars.command",
    command: "/missed",
    prompt:
      "Write a friendly request for notes and decisions from the selected meeting. Include the exact meeting name and ask whether any follow-up falls to me.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Otter retrospective · Collect lessons learned from the rollout.",
  },
  {
    name: "Keep track of household service visits",
    trigger: "calendars.synced",
    prompt:
      "Match an appointment for a repair, inspection or installation at home.",
    actions: [
      {
        kind: "calendars.label",
        label: "Home visits",
      },
    ],
    example: "Boiler service at home · Technician arrival window 9 to 11.",
  },
  {
    name: "Check access before a home repair",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "start",
      offset: -180,
      late: "skip",
    },
    prompt:
      "Match only a technician or contractor visit to repair or install something at home.",
    actions: [
      {
        kind: "tasks.create",
        title: "Prepare access for {title}",
        text: "Confirm the technician’s arrival window and clear the work area.",
      },
    ],
    example: "Plumber visiting our home to repair the kitchen sink",
  },
  {
    name: "Turn event details into a shareable text",
    trigger: "calendars.command",
    command: "/eventtext",
    prompt:
      "Write a short invitation using the event name, time and place exactly as supplied. Exclude private access codes and guest addresses.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Lantern Fair · Friday at 6 PM, Market Hall. Doors open at 5:45.",
  },
  {
    name: "Mark overnight stays",
    trigger: "calendars.synced",
    prompt:
      "Match only a confirmed hotel, hostel or vacation rental stay or check-in.",
    actions: [
      {
        kind: "calendars.label",
        label: "Lodging",
      },
    ],
    example: "Harbor Hotel check-in · Reservation confirmed for two nights.",
  },
  {
    name: "Log an expense review after an event",
    trigger: "calendars.command",
    command: "/receipttask",
    actions: [
      {
        kind: "tasks.create",
        title: "Review expenses for {title}",
        text: "Collect receipts, note the purpose and check whether reimbursement is due. {start}\n{text}",
      },
    ],
    example: "Trade show in Paris · Travel and exhibition materials",
  },
  {
    name: "Find new items marked tentative",
    trigger: "calendars.created",
    filters: [
      {
        field: "title",
        operator: "contains",
        value: "tentative",
      },
    ],
    actions: [
      {
        kind: "calendars.label",
        label: "Tentative",
      },
    ],
    example: "Tentative hold for a client call",
  },
  {
    name: "Make a short prep note for a board meeting",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "start",
      offset: -2880,
      late: "skip",
    },
    prompt: "Match only a formal board of directors or trustee meeting.",
    actions: [
      {
        kind: "notes.create",
        title: "Board prep · {title}",
        text: "Meeting {start}\n\n{text}\n\n## Decisions needed\n\n## Questions to raise\n\n## Papers to review",
      },
    ],
    example: "Board of trustees meeting · Approve annual reports.",
  },
  {
    name: "Record the questions after a customer interview",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "end",
      offset: 20,
      late: "skip",
    },
    prompt:
      "Match a user research interview or usability test with product users. Exclude hiring interviews for employment or job candidates.",
    actions: [
      {
        kind: "notes.create",
        title: "Research · {title}",
        text: "{start}\n\n## What surprised me\n\n## Supporting observations\n\n## Follow-up questions",
      },
    ],
    example: "User research interview with a customer about the new checkout",
  },
  {
    name: "Mark events with accessibility instructions",
    trigger: "calendars.synced",
    prompt:
      "Match only an event whose details include specific accessibility arrangements, such as a step-free entrance, captions, interpretation or mobility assistance.",
    actions: [
      {
        kind: "calendars.label",
        label: "Accessibility",
      },
    ],
    example: "Museum tour · Step-free access is through the garden entrance.",
  },
  {
    name: "Check RSVP deadlines on new invitations",
    trigger: "calendars.created",
    prompt:
      "Match only an event explicitly asking attendees to RSVP by a deadline.",
    actions: [
      {
        kind: "tasks.create",
        title: "Respond to {title}",
        text: "Confirm attendance by the RSVP deadline in the invitation. {text}",
      },
    ],
    example: "Fundraising supper · Please RSVP by the first of June.",
  },
  {
    name: "Prepare a list of attendees to follow up with",
    trigger: "calendars.command",
    command: "/connections",
    prompt:
      "Write a one-line entry for each named attendee with a suggested question based on their stated role or interest. Use a simple bulleted list and preserve names.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Supplier roundtable · Mei leads shipping and Hugo handles quality control.",
  },
  {
    name: "Review revised on-call duties",
    trigger: "calendars.changed",
    prompt:
      "Match an on-call shift, duty roster entry or support coverage shift.",
    actions: [
      {
        kind: "tasks.create",
        title: "Check new coverage for {title}",
        text: "Confirm the handoff time of {start} and check for conflicts.",
      },
    ],
    example: "Weekend on-call shift · Start moved to 7 AM.",
  },
  {
    name: "Link a new onboarding session to a checklist",
    trigger: "calendars.created",
    prompt: "Match a scheduled onboarding session for a new team member.",
    actions: [
      {
        kind: "tasks.create",
        title: "Prepare onboarding for {title}",
        text: "Confirm access, welcome materials and the assigned buddy. {text}",
      },
    ],
    example: "New employee onboarding · Welcome the new analyst.",
  },
  {
    name: "Find classes I teach",
    trigger: "calendars.synced",
    prompt:
      "Match an event explicitly identifying me as the instructor or tutor leading a class.",
    actions: [
      {
        kind: "calendars.label",
        label: "Teaching",
      },
    ],
    example: "Friday ceramics class · You are the instructor.",
  },
  {
    name: "Keep rental return times visible",
    trigger: "calendars.synced",
    prompt:
      "Match a scheduled return of rented equipment, a vehicle or borrowed gear.",
    actions: [
      {
        kind: "calendars.label",
        label: "Rental returns",
      },
    ],
    example: "Rental car return at airport counter",
  },
  {
    name: "Check a rental before returning it",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "start",
      offset: -90,
      late: "skip",
    },
    prompt:
      "Match only a rental return appointment for a vehicle or equipment.",
    actions: [
      {
        kind: "tasks.create",
        title: "Get ready for {title}",
        text: "Locate accessories, check the return point and document the condition.",
      },
    ],
    example: "Rental return for the projector · Drop off at store.",
  },
  {
    name: "Group mentoring sessions",
    trigger: "calendars.synced",
    prompt:
      "Match a one-to-one mentoring, coaching or career guidance session.",
    actions: [
      {
        kind: "calendars.label",
        label: "Mentoring",
      },
    ],
    example: "Career coaching with my mentor",
  },
  {
    name: "Start an action log for a retrospective",
    trigger: "calendars.created",
    prompt:
      "Match a team retrospective or post-project review to learn from completed work.",
    actions: [
      {
        kind: "notes.create",
        title: "Retro · {title}",
        text: "Scheduled {start}\n\n## Keep\n\n## Change\n\n## Experiment\n\n## Owner",
      },
    ],
    example: "Sprint retrospective · Identify what worked and what to change.",
  },
  {
    name: "Prepare a debrief the day after the event",
    trigger: "calendars.command",
    command: "/debrief",
    actions: [
      {
        kind: "calendars.event",
        title: "Debrief · {title}",
        text: "Review what worked and capture one change. {text}",
        minutes: 1440,
        duration: 15,
      },
    ],
    example: "Workshop with Southbank · Test a new facilitation method",
  },
  {
    name: "Find scheduled medication reviews",
    trigger: "calendars.synced",
    prompt:
      "Match only scheduled prescription appointments, medication reviews or pharmacy consultations.",
    actions: [
      {
        kind: "calendars.label",
        label: "Prescription visits",
      },
    ],
    example: "Annual medication review with the pharmacist",
  },
  {
    name: "Check new events with a guest presentation",
    trigger: "calendars.created",
    prompt:
      "Match only an event with an explicitly named guest speaker or visiting lecturer.",
    actions: [
      {
        kind: "tasks.create",
        title: "Confirm speaker details for {title}",
        text: "Check the speaker’s bio, setup and arrival instructions. {text}",
      },
    ],
    example: "Guest lecture by Dr Rowan · Introduction to marine archaeology.",
  },
  {
    name: "Make a friendly reminder for attendees",
    trigger: "calendars.command",
    command: "/attendees",
    prompt:
      "Write a short reminder for participants with the event name and any preparation stated. Keep personal contact details and internal comments out.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example: "Cypress open house · Bring a photo ID for reception.",
  },
  {
    name: "Find time reserved for writing",
    trigger: "calendars.synced",
    prompt:
      "Match a calendar block reserved for writing, editing or revising an article, chapter or manuscript.",
    actions: [
      {
        kind: "calendars.label",
        label: "Writing",
      },
    ],
    example: "Edit chapter 3 of the manuscript",
  },
  {
    name: "Check a visa appointment one week ahead",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "start",
      offset: -10_080,
      late: "skip",
    },
    prompt:
      "Match only a booked visa, passport or immigration appointment with an office or consulate.",
    actions: [
      {
        kind: "tasks.create",
        title: "Review paperwork for {title}",
        text: "Check the appointment notice and official requirements for {start}.",
        priority: "important",
      },
    ],
    example:
      "Passport appointment at the consulate · Bring the original forms.",
  },
  {
    name: "Collect calendar items for moving day",
    trigger: "calendars.synced",
    prompt:
      "Match an appointment with movers or a scheduled key handoff for a home move.",
    actions: [
      {
        kind: "calendars.label",
        label: "Moving house",
      },
    ],
    example: "Apartment key handover with the landlord before moving in",
  },
  {
    name: "Save an event as a project milestone",
    trigger: "calendars.command",
    command: "/milestone",
    actions: [
      {
        kind: "notes.create",
        title: "Milestone · {title}",
        text: "Target {start}\n\n{text}\n\n## Acceptance criteria\n\n## Evidence\n\n## Sign-off",
      },
    ],
    example: "Supplier review · Check the completed drawings before approval",
  },
  {
    name: "Make a snapshot of a changed booking",
    trigger: "calendars.changed",
    prompt:
      "Match hotel reservations and confirmed bookings of a hall, studio or other venue.",
    actions: [
      {
        kind: "notes.create",
        title: "Updated booking · {title}",
        text: "New time {start} – {end}\n\n{text}\n\nRecorded {now}",
      },
    ],
    example: "Studio reservation · Updated hall booking with a new start time.",
  },
  {
    name: "Sort volunteer commitments",
    trigger: "calendars.synced",
    prompt:
      "Match shifts or scheduled duties as a volunteer for a community organization.",
    actions: [
      {
        kind: "calendars.label",
        label: "Volunteering",
      },
    ],
    example: "Volunteer shift sorting food donations at the community pantry",
  },
  {
    name: "Prepare for an inspection 12 hours ahead",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "start",
      offset: -720,
      late: "skip",
    },
    prompt:
      "Match an inspection appointment for a building, rental property or vehicle.",
    actions: [
      {
        kind: "tasks.create",
        title: "Review the inspection checklist for {title}",
        text: "Check access, documents and requested preparation before {start}.",
      },
    ],
    example: "Annual vehicle inspection at East Garage",
  },
  {
    name: "Turn a conference into a networking plan",
    trigger: "calendars.command",
    command: "/networking",
    prompt:
      "Write a short networking plan for the named event with two relevant conversation starters and one follow-up idea. Keep the event name in the text.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Northstar conference · Independent game designers discussing their first launches.",
  },
  {
    name: "Make interviews easier to compare",
    trigger: "calendars.command",
    command: "/scorecard",
    actions: [
      {
        kind: "notes.create",
        title: "Interview · {title}",
        text: "{start}\n\n## Role requirements\n\n## Evidence from answers\n\n## Open questions\n\n## Next step",
      },
    ],
    example: "Interview with Robin · Operations coordinator",
  },
  {
    name: "Mark events requiring safety equipment",
    trigger: "calendars.synced",
    prompt:
      "Match only visits where people must wear protective gear such as safety boots, glasses or helmets.",
    actions: [
      {
        kind: "calendars.label",
        label: "Equipment required",
      },
    ],
    example:
      "Factory tour · All visitors must bring safety boots and protective glasses.",
  },
  {
    name: "Set a check-in after a move-in appointment",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "end",
      offset: 30,
      late: "skip",
    },
    prompt: "Match only a move-in inspection or residential property handover.",
    actions: [
      {
        kind: "tasks.create",
        title: "Record handover for {title}",
        text: "Note the meter readings, key count and any items needing attention.",
      },
    ],
    example: "Apartment move-in inspection and key handoff",
  },
  {
    name: "Create an exhibit visit journal",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "end",
      offset: 30,
      late: "skip",
    },
    prompt:
      "Match only planned visits to an art exhibition, gallery or museum display.",
    actions: [
      {
        kind: "notes.create",
        title: "Exhibition · {title}",
        text: "Visited {start}\n\n## Works to remember\n\n## Questions\n\n## Ideas",
      },
    ],
    example: "Visit the new textile exhibition at the city museum",
  },
  {
    name: "Find events that include a rehearsal",
    trigger: "calendars.synced",
    prompt:
      "Match a rehearsal or practice session held before a show or presentation. Performances for an audience are excluded.",
    actions: [
      {
        kind: "calendars.label",
        label: "Rehearsals",
      },
    ],
    example: "Dress rehearsal for the spring concert",
  },
  {
    name: "Make a plan for a volunteer organizer",
    trigger: "calendars.command",
    command: "/runofshow",
    prompt:
      "Write an event timeline in the given order, preserving each time exactly as written. Place each activity once, including those without a time. Label any suggested timing as a proposal. End with timing questions for the organizer.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Canal Cleanup · Meet at 10, distribute gloves and gather again at noon.",
  },
  {
    name: "Check a new reservation’s cancellation terms",
    trigger: "calendars.created",
    prompt:
      "Match only bookings subject to a stated cancellation deadline or a fee for changing or canceling the reservation.",
    actions: [
      {
        kind: "tasks.create",
        title: "Review cancellation terms for {title}",
        text: "Find the final date for changes and keep the booking details. {text}",
      },
    ],
    example: "Hotel booking · Free cancellation ends 48 hours before arrival.",
  },
  {
    name: "Label local collection appointments",
    trigger: "calendars.synced",
    prompt:
      "Match a booked pickup appointment for an order, parcel or repaired item.",
    actions: [
      {
        kind: "calendars.label",
        label: "Collect orders",
      },
    ],
    example: "Collect repaired camera at service desk · Pickup slot confirmed.",
  },
  {
    name: "Look for local community events",
    trigger: "calendars.synced",
    prompt:
      "Match a local neighborhood gathering, residents’ meeting, town hall or community forum.",
    actions: [
      {
        kind: "calendars.label",
        label: "Community",
      },
    ],
    example: "Residents’ meeting about playground improvements",
  },
  {
    name: "Prepare for a pet appointment",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "start",
      offset: -180,
      late: "skip",
    },
    prompt: "Match an appointment for a pet at a vet clinic or groomer.",
    actions: [
      {
        kind: "tasks.create",
        title: "Prepare for {title}",
        text: "Check the booking instructions and bring the pet’s records and carrier if needed.",
      },
    ],
    example: "Vet checkup for our dog at Willow Animal Clinic",
  },
  {
    name: "Mark ticketed performances",
    trigger: "calendars.synced",
    prompt:
      "Match events for attending a live performance as an audience member, including concerts, plays, ballet and comedy shows. Exclude rehearsals, auditions and performances by the user.",
    actions: [
      {
        kind: "calendars.label",
        label: "Live shows",
      },
    ],
    example: "Evening at the theatre · Tickets for Hamlet, row J.",
  },
  {
    name: "Save a record of an equipment test",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "end",
      offset: 0,
      late: "skip",
    },
    prompt: "Match a planned physical test of a device, prototype or machine.",
    actions: [
      {
        kind: "notes.create",
        title: "Test log · {title}",
        text: "Test date {start}\n\n## Setup\n\n## Measurements\n\n## Observations\n\n## Repeat test",
      },
    ],
    example: "Prototype motor endurance test at the workshop",
  },
  {
    name: "Create a question sheet for a class",
    trigger: "calendars.command",
    command: "/studyguide",
    prompt:
      "Write a study guide with a list of concepts from the event and three questions to take to class.",
    actions: [
      {
        kind: "notes.create",
        title: "Study guide · {sourceTitle}",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example: "Astronomy seminar · Orbital motion and the phases of the moon.",
  },
  {
    name: "Collect timed events hosted on Zoom",
    trigger: "calendars.synced",
    filters: [
      {
        field: "text",
        operator: "contains",
        value: "zoom.us/",
      },
      {
        field: "timing",
        operator: "equals",
        value: "Timed",
      },
    ],
    actions: [
      {
        kind: "calendars.label",
        label: "Zoom",
      },
    ],
    example: "Remote staff meeting · https://us02web.zoom.us/j/123456789",
  },
  {
    name: "Prepare for an equipment pickup",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "start",
      offset: -60,
      late: "skip",
    },
    prompt: "Match only collection of rental equipment at the start of a hire.",
    actions: [
      {
        kind: "tasks.create",
        title: "Check collection list for {title}",
        text: "Review the booked kit and bring the rental confirmation. {text}",
      },
    ],
    example: "Pick up rented camera kit · Start of rental, show the voucher.",
  },
  {
    name: "Follow up on a fundraising event",
    trigger: "calendars.scheduled",
    schedule: {
      anchor: "end",
      offset: 1440,
      late: "skip",
    },
    prompt:
      "Match charity fundraising events that collect money for a cause, such as a benefit dinner or fundraising concert.",
    actions: [
      {
        kind: "tasks.create",
        title: "Review support for {title}",
        text: "List people to thank and collect an update on the outcome.",
      },
    ],
    example: "Fundraising concert for the local food bank",
  },
  {
    name: "Create a handover note with a hotkey",
    trigger: "calendars.hotkey",
    command: "Ctrl+Alt+H",
    actions: [
      {
        kind: "notes.create",
        title: "Handover · {title}",
        text: "Scheduled {start} to {end}\n\n{text}\n\n## Outstanding items\n\n## Next owner",
      },
    ],
    example:
      "Field operations shift · Maintenance update for the next operator",
  },
];
