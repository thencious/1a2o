import type { RuleSample } from "./sample";

export const tasks: RuleSample[] = [
  {
    name: "Tell me when it’s time to start",
    trigger: "tasks.scheduled",
    schedule: {
      anchor: "start",
      offset: -15,
      late: "now",
      estimate: true,
    },
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example:
      "Prepare slides for the board · Estimate 45 minutes and leave a short buffer.",
  },
  {
    name: "Break a big task into small steps",
    trigger: "tasks.command",
    command: "/breakdown",
    prompt:
      "Write an ordered checklist that takes this task from its current state to completion. Start with one concrete action under ten minutes. Include the named goal, outstanding work and a final verification. Skip anything already done.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Launch the Hazel website · Copy is ready but images need resizing.",
  },
  {
    name: "Flag an unfinished task at its deadline",
    trigger: "tasks.scheduled",
    schedule: {
      anchor: "start",
      offset: 0,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.urgent",
      },
    ],
    example: "Submit the application by 4 PM",
  },
  {
    name: "Save a working note for a task",
    trigger: "tasks.command",
    command: "/worknote",
    actions: [
      {
        kind: "notes.create",
        title: "{title}",
        text: "{text}\n\n## Progress\n\n## Open questions\n\n## Next step",
      },
    ],
    example: "Fix a leaking tap · Check which washer fits.",
  },
  {
    name: "Get a full day’s notice before a deadline",
    trigger: "tasks.scheduled",
    schedule: {
      anchor: "start",
      offset: -1440,
      late: "skip",
    },
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Deliver client drawings by Thursday at 5 PM",
  },
  {
    name: "Find a practical first step",
    trigger: "tasks.command",
    command: "/firststep",
    prompt:
      "Write one concrete five-minute starting action for this task. State exactly what to open, find or decide. Include the named project or deliverable.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Organize the Cedar archive · Photos are spread across three folders.",
  },
  {
    name: "Follow up two days after sending a proposal",
    trigger: "tasks.completed",
    schedule: {
      anchor: "now",
      offset: 2880,
      late: "now",
    },
    prompt:
      "Match sending, submitting or delivering a proposal, bid or quote to a client. Exclude reviewing a bid received from someone else.",
    actions: [
      {
        kind: "tasks.create",
        title: "Check response to {title}",
        text: "Look for a reply before following up. Original task notes follow.\n{text}",
      },
    ],
    example: "Send the garden proposal to the client",
  },
  {
    name: "Prioritize new Urgent tasks and edits tagged #asap",
    trigger: "tasks.created",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Urgent",
      },
    ],
    orTriggers: [
      {
        trigger: "tasks.changed",
        filters: [
          {
            field: "title",
            operator: "contains",
            value: "#asap",
          },
        ],
      },
    ],
    actions: [
      {
        kind: "tasks.urgent",
      },
    ],
    example: "Urgent printer repair for the front desk",
  },
  {
    name: "Define what done looks like",
    trigger: "tasks.command",
    command: "/donewhen",
    prompt:
      "Write a checklist of observable conditions required to finish. Keep the original requirements separate from any suggestions and use unchecked boxes.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Finish the Spruce catalog · All prices must be verified and links must open.",
  },
  {
    name: "Remind me to chase work I’m waiting on",
    trigger: "tasks.created",
    schedule: {
      anchor: "now",
      offset: 4320,
      late: "now",
    },
    prompt:
      "Match only a task explicitly waiting for someone else’s reply, decision or delivery.",
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Waiting for Lee to confirm the revised artwork",
  },
  {
    name: "Open a task brief as a checklist note",
    trigger: "tasks.command",
    command: "/checklist",
    prompt:
      "Write a Markdown checklist of verifiable steps for this deliverable. Keep all named constraints.",
    actions: [
      {
        kind: "notes.create",
        title: "Checklist · {sourceTitle}",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Prepare the Elm newsletter · Include the new prices and test links on mobile.",
  },
  {
    name: "Get a heads-up before a time-specific task",
    trigger: "tasks.scheduled",
    filters: [
      {
        field: "timing",
        operator: "equals",
        value: "Timed",
      },
    ],
    schedule: {
      anchor: "start",
      offset: -30,
      late: "skip",
    },
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Call the repair company at 10 AM",
  },
  {
    name: "Catch tasks blocking other people",
    trigger: "tasks.created",
    prompt:
      "Match a task if its completion is required for someone else to get started. This includes approvals another party needs from me. Exclude cases where their action is what I need.",
    actions: [
      {
        kind: "tasks.urgent",
      },
    ],
    example:
      "Approve the proof · The print shop cannot start until I sign off.",
  },
  {
    name: "Draft a progress update from my task notes",
    trigger: "tasks.command",
    command: "/progress",
    prompt:
      "Write the task name as a title and a short status update in the body. Report progress and blockers using the recorded facts only. Keep missing details unknown.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Move the Ocean store · Cabinets are packed. Still waiting for a moving van.",
  },
  {
    name: "Keep a log of completed milestones",
    trigger: "tasks.completed",
    prompt:
      "Match only a completed project milestone such as a launch, signed handover or final delivery.",
    actions: [
      {
        kind: "notes.create",
        title: "Milestone · {title}",
        text: "Recorded {now}\n\n{text}",
      },
    ],
    example: "Launch the first public version of the booking site",
  },
  {
    name: "Split waiting time from work time",
    trigger: "tasks.analysis",
    actions: [
      {
        kind: "tasks.instruction",
        text: "Estimate only the time I spend actively doing the work. Exclude shipping, approvals, cooling, processing and unattended waiting from the work estimate.",
      },
    ],
    example: "Order prints and wait three days for shipping",
  },
  {
    name: "Add a final check before a submission",
    trigger: "tasks.scheduled",
    schedule: {
      anchor: "start",
      offset: -120,
      late: "skip",
    },
    prompt:
      "Match only tasks that require submitting an application, form, assignment or proposal to someone else.",
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Submit the competition application before noon",
  },
  {
    name: "Plan around missing information",
    trigger: "tasks.command",
    command: "/unblock",
    prompt:
      "Write the project name as the title. In the body, give the main blocker and the exact question that would resolve it. Suggest one independent step I can do while I wait for the answer.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example: "Book the Coast venue · I still need the guest count from Alex.",
  },
  {
    name: "Capture a task for next week with a shortcut",
    trigger: "tasks.hotkey",
    command: "Ctrl+Alt+W",
    actions: [
      {
        kind: "tasks.create",
        title: "Revisit {title}",
        text: "Review the original task and choose the next step. {text}",
        minutes: 10_080,
      },
    ],
    example: "Explore options for a new supplier · Check trial order costs.",
  },
  {
    name: "Check important handoffs after completion",
    trigger: "tasks.completed",
    schedule: {
      anchor: "now",
      offset: 1440,
      late: "now",
    },
    prompt:
      "Match only completed transfers of responsibility or delivery of project files to a new owner.",
    actions: [
      {
        kind: "tasks.create",
        title: "Verify handoff of {title}",
        text: "Check that the next owner has what they need.",
      },
    ],
    example: "Hand over the project files to the new owner",
  },
  {
    name: "Save a dependency list",
    trigger: "tasks.command",
    command: "/dependencies",
    prompt:
      "Write a list of prerequisites. Keep names attached to the exact work, approvals or materials each person owes. Use only stated dependencies. Distinguish someone supplying information from someone approving it.",
    actions: [
      {
        kind: "notes.create",
        title: "Dependencies · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Order the exhibition banners · We need final images from Pari and size approval from Jo.",
  },
  {
    name: "Check scheduled calls five minutes early",
    trigger: "tasks.scheduled",
    schedule: {
      anchor: "start",
      offset: -5,
      late: "skip",
    },
    prompt:
      "Match tasks to make or join a call. The main action must be speaking with someone by phone or video. Exclude writing, sending messages or referring to a past call.",
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Call Nia about the permit at 4 PM",
  },
  {
    name: "Give travel tasks a realistic estimate",
    trigger: "tasks.analysis",
    prompt: "Match only tasks about preparing for or making a specific trip.",
    actions: [
      {
        kind: "tasks.instruction",
        text: "Separate the stated journey time from packing, check-in and transfers. Count only the preparation I must do as focused work and preserve an explicit departure deadline.",
      },
    ],
    example: "Pack for the train journey to Lyon on Saturday",
  },
  {
    name: "Keep a receipt note after purchasing",
    trigger: "tasks.completed",
    prompt:
      "Match tasks for buying or ordering a specific product. Exclude research or comparison shopping.",
    actions: [
      {
        kind: "notes.create",
        title: "Purchase · {title}",
        text: "Recorded {now}\n\n{text}\n\n## Receipt\n\n## Warranty and returns",
      },
    ],
    example: "Buy a replacement battery for the camera",
  },
  {
    name: "Mark tasks with an immediate safety issue",
    trigger: "tasks.created",
    prompt:
      "Match hazards that need attention now, including blocked emergency access or unsafe conditions. Exclude general safety planning and training.",
    actions: [
      {
        kind: "tasks.urgent",
      },
    ],
    example:
      "Clear the blocked fire exit immediately · The exit is currently obstructed.",
  },
  {
    name: "Create a progress checkpoint in an hour",
    trigger: "tasks.command",
    command: "/checkpoint",
    schedule: {
      anchor: "now",
      offset: 60,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example:
      "Refine the proposal · See how much of the budget section is complete.",
  },
  {
    name: "Write an effective delegation brief",
    trigger: "tasks.command",
    command: "/delegate",
    prompt:
      "Write a short brief addressed to a teammate with the requested outcome, available resources, constraints and an invitation to ask questions. Preserve exact file names.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Prepare the quarterly deck · Use the totals in ledger.csv and keep it under ten slides.",
  },
  {
    name: "Log completed training",
    trigger: "tasks.completed",
    prompt:
      "Match only a completed course, training module or certification assessment.",
    actions: [
      {
        kind: "notes.create",
        title: "Training · {title}",
        text: "Completed around {now}\n\n{text}\n\n## Evidence\n\n## Next skill",
      },
    ],
    example: "Complete the accessibility certification course",
  },
  {
    name: "Check in on a stalled research task",
    trigger: "tasks.created",
    schedule: {
      anchor: "now",
      offset: 10_080,
      late: "now",
    },
    prompt:
      "Match a task to research, compare or evaluate options before a decision.",
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Compare three options for the new packaging supplier",
  },
  {
    name: "Write a shorter task title",
    trigger: "tasks.command",
    command: "/retitle",
    prompt:
      "Write one short task title beginning with a verb, keeping the specific project name and main outcome. Output only that title.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "At some point this week I need to get round to putting the Phoenix order into our system.",
  },
  {
    name: "Identify tasks with missing input",
    trigger: "tasks.created",
    prompt:
      "Match only tasks explicitly missing a needed file, contact detail, address or measurement.",
    actions: [
      {
        kind: "notes.create",
        title: "Missing information · {title}",
        text: "Check what is needed before starting.\n\n{text}",
      },
    ],
    example: "Prepare a quote · The window dimensions are missing.",
  },
  {
    name: "Plan a rehearsal before a presentation",
    trigger: "tasks.scheduled",
    schedule: {
      anchor: "start",
      offset: -1440,
      late: "skip",
    },
    prompt:
      "Match only tasks to give a presentation, deliver a talk or lead a live demo.",
    actions: [
      {
        kind: "tasks.create",
        title: "Rehearse {title}",
        text: "Run through the presentation once and check timing and equipment.",
      },
    ],
    example: "Present the final design to the client",
  },
  {
    name: "Manage errands as a single route",
    trigger: "tasks.command",
    command: "/route",
    prompt:
      "Write a list grouping the named errands by location and suggesting a sensible order. Keep place names. Avoid guessing distances or opening times.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    example:
      "Saturday errands · Pick up keys at Central Station, get bread at King Street and return books near Central Station.",
  },
  {
    name: "Create a project decision record",
    trigger: "tasks.command",
    command: "/decisionlog",
    prompt:
      "Write a decision note with options considered, the chosen option, the stated reason and any open questions. Use the exact option names.",
    actions: [
      {
        kind: "notes.create",
        title: "Decision · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Choose a supplier · We chose Aspen over Birch because delivery was two weeks faster.",
  },
  {
    name: "Respect written time budgets",
    trigger: "tasks.analysis",
    prompt:
      "Match only a task that states a maximum amount of time to spend working on it.",
    actions: [
      {
        kind: "tasks.instruction",
        text: "Treat an explicit time budget as a cap on active work. Preserve any actual deadline separately and avoid turning a duration into a clock time.",
      },
    ],
    example: "Spend no more than 45 minutes outlining my talk",
  },
  {
    name: "Review a renewal one day ahead",
    trigger: "tasks.scheduled",
    schedule: {
      anchor: "start",
      offset: -1440,
      late: "skip",
    },
    prompt:
      "Match only a task to renew, cancel or review an active subscription or membership.",
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Decide whether to renew my annual gym membership",
  },
  {
    name: "Prepare a concise issue report",
    trigger: "tasks.command",
    command: "/issue",
    prompt:
      "Write an issue report with the observed problem, steps to reproduce, expected behavior and unanswered questions. Preserve exact error codes.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Fix the receipt export · Download fails with error D27 when no date range is set.",
  },
  {
    name: "Prepare a two-hour recovery plan",
    trigger: "tasks.command",
    command: "/rescue",
    prompt:
      "Write a realistic two-hour plan for the task. Put essential work first and list what can be deferred. Preserve any named deliverables.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Finish the tender response · We need a budget table and a cover letter. The design polish can wait.",
  },
  {
    name: "Notify me when a watched task changes unless muted",
    trigger: "tasks.changed",
    filters: [
      {
        field: "title",
        operator: "contains",
        value: "#watch",
      },
      {
        field: "title",
        operator: "contains",
        value: "#mute",
        join: "andNot",
      },
    ],
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Pickup moved to Friday #watch",
  },
  {
    name: "Start a handoff note after a delivery",
    trigger: "tasks.completed",
    prompt:
      "Match tasks explicitly completed by delivering a final file or finished product to another person.",
    actions: [
      {
        kind: "notes.create",
        title: "Delivered · {title}",
        text: "Recorded {now}\n\n{text}\n\n## Recipient\n\n## Version\n\n## Outstanding support",
      },
    ],
    example: "Deliver final artwork to the publisher",
  },
  {
    name: "Get ready for an important appointment",
    trigger: "tasks.scheduled",
    schedule: {
      anchor: "start",
      offset: -90,
      late: "skip",
    },
    prompt:
      "Match going to an existing appointment or consultation. Exclude booking, changing or canceling appointments.",
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Attend the optician appointment at 11:30",
  },
  {
    name: "Make a task easier to restart",
    trigger: "tasks.command",
    command: "/restart",
    prompt:
      "Write a short restart note identifying where work stopped, any file to open and the next action. Preserve file names and flag missing information.",
    actions: [
      {
        kind: "notes.create",
        title: "Resume · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Edit the film · I stopped at scene six in cut4.mov and still need to fix the captions.",
  },
  {
    name: "Distinguish event dates from prep deadlines",
    trigger: "tasks.analysis",
    prompt:
      "Match preparing materials or doing work in advance of a dated event. Exclude tasks to attend the event itself.",
    actions: [
      {
        kind: "tasks.instruction",
        text: "Keep the event date distinct from the preparation deadline. Use an explicit due date for the work. Leave the deadline unset if the only date is background information.",
      },
    ],
    example: "Prepare the handouts for the workshop on June 18",
  },
  {
    name: "Check the outcome of a job application",
    trigger: "tasks.completed",
    schedule: {
      anchor: "now",
      offset: 10_080,
      late: "now",
    },
    prompt:
      "Match only a task that submitted an application for a job or internship.",
    actions: [
      {
        kind: "tasks.create",
        title: "Check application status · {title}",
        text: "Look for an update before contacting the hiring team.",
      },
    ],
    example: "Submit my application for the museum internship",
  },
  {
    name: "Log a change to a tagged deadline",
    trigger: "tasks.scheduled",
    filters: [
      {
        field: "title",
        operator: "contains",
        value: "#milestone",
      },
    ],
    actions: [
      {
        kind: "notes.create",
        title: "Milestone update · {title}",
        text: "Observed {now}\nCurrent deadline {start}\n\n{text}",
      },
    ],
    example: "Approve factory sample #milestone",
  },
  {
    name: "Design a small experiment",
    trigger: "tasks.command",
    command: "/experiment",
    prompt:
      "Write a low-cost test for the proposed idea with a hypothesis, one variable, a measure and a decision criterion. Name the feature being tested.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Test a new onboarding flow · We want more visitors to finish registration.",
  },
  {
    name: "Leave a buffer before sending files",
    trigger: "tasks.scheduled",
    schedule: {
      anchor: "start",
      offset: -20,
      late: "skip",
      estimate: true,
    },
    prompt:
      "Match tasks whose goal is sending files to someone, such as sharing a document, slides or a presentation.",
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Prepare and send the slides to the venue",
  },
  {
    name: "Make a task note for financial records",
    trigger: "tasks.completed",
    prompt:
      "Match only a task that paid a specific invoice, bill or outstanding balance.",
    actions: [
      {
        kind: "notes.create",
        title: "Payment record · {title}",
        text: "Recorded {now}\n\n{text}\n\n## Confirmation reference",
      },
    ],
    example: "Pay the studio electricity bill",
  },
  {
    name: "Turn a draft into acceptance criteria",
    trigger: "tasks.command",
    command: "/acceptance",
    prompt:
      "Write a Markdown checklist of observable acceptance criteria for this work. Copy exact quantities and flag any suggested thresholds separately.",
    actions: [
      {
        kind: "notes.create",
        title: "Checks · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Finish the new sign · It should fit a 450 mm space and stand upright on a counter.",
  },
  {
    name: "Revisit quick tasks in half an hour",
    trigger: "tasks.created",
    filters: [
      {
        field: "title",
        operator: "contains",
        value: "#quick",
      },
    ],
    schedule: {
      anchor: "now",
      offset: 30,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Reply to Lee #quick",
  },
  {
    name: "Prepare a release checklist",
    trigger: "tasks.command",
    command: "/release",
    prompt:
      "Write a practical release checklist covering verification, a rollback plan and a post-release check. Include the specific version in the steps.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example: "Release desktop version 3.8 · Check sign-in and file import.",
  },
  {
    name: "Remember to collect requested feedback",
    trigger: "tasks.completed",
    schedule: {
      anchor: "now",
      offset: 4320,
      late: "now",
    },
    prompt:
      "Match the act of requesting a critique or comments FROM others. Giving comments TO others is outside this category.",
    actions: [
      {
        kind: "tasks.create",
        title: "Check for feedback · {title}",
        text: "Gather responses already received and decide whether to send a reminder.",
      },
    ],
    example: "Ask the team for feedback on the website",
  },
  {
    name: "Set aside hands-on time for cooking",
    trigger: "tasks.analysis",
    prompt: "Match only a task to prepare or cook a meal, bake or make a dish.",
    actions: [
      {
        kind: "tasks.instruction",
        text: "Estimate active preparation and cooking work separately from waiting, baking or chilling. Preserve an explicit serving time as the deadline.",
      },
    ],
    example: "Bake bread for dinner · Dough rises for two hours.",
  },
  {
    name: "Prepare for a group handoff",
    trigger: "tasks.scheduled",
    schedule: {
      anchor: "start",
      offset: -60,
      late: "skip",
    },
    prompt:
      "Match a transfer of responsibility to another person, such as handing off a duty, shift, active incident or live role.",
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Hand over evening support duty to the night team",
  },
  {
    name: "Save a post-task reflection",
    trigger: "tasks.command",
    command: "/reflect",
    actions: [
      {
        kind: "notes.create",
        title: "Reflection · {title}",
        text: "{text}\n\n## What worked\n\n## What slowed me down\n\n## Try next time",
      },
    ],
    example: "Organize an outdoor exhibition · Rain delayed setup by an hour.",
  },
  {
    name: "Find a cheaper way to do the task",
    trigger: "tasks.command",
    command: "/lean",
    prompt:
      "Write two low-cost ideas that fit the exact size and transport constraints. For each, suggest simple materials and a test to check that the idea meets the constraints before spending money. Treat durability as unverified.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Build a portable display · It must fit in a suitcase and survive four trips.",
  },
  {
    name: "Keep track of recurring household maintenance",
    trigger: "tasks.completed",
    schedule: {
      anchor: "now",
      offset: 129_600,
      late: "now",
    },
    prompt:
      "Match completed household maintenance involving a filter replacement or cleaning. Exclude purchasing supplies.",
    actions: [
      {
        kind: "tasks.create",
        title: "Check maintenance needs · {title}",
        text: "Review the condition and the manufacturer’s guidance before deciding if more work is needed.",
      },
    ],
    example: "Replace the kitchen extractor filter",
  },
  {
    name: "Capture a lesson when resolving an incident",
    trigger: "tasks.completed",
    prompt:
      "Match recovery from a service outage, including restoring a system after an incident. Exclude planned maintenance.",
    actions: [
      {
        kind: "notes.create",
        title: "Incident review · {title}",
        text: "Recorded {now}\n\n{text}\n\n## Cause\n\n## Recovery\n\n## Prevention",
      },
    ],
    example: "Restore the checkout service after the outage",
  },
  {
    name: "Get ready for a meeting when the reading is due",
    trigger: "tasks.scheduled",
    schedule: {
      anchor: "start",
      offset: -60,
      late: "skip",
      estimate: true,
    },
    prompt:
      "Match only tasks to read or review materials in preparation for a meeting.",
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Read the strategy paper before the board meeting",
  },
  {
    name: "Plan a shopping checklist from project notes",
    trigger: "tasks.command",
    command: "/supplies",
    prompt:
      "Write a shopping checklist from the task notes. Use one unchecked box per needed item with quantity. Put supplies already on hand in a separate section and exclude them from the shopping list.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Build a frame · We need four oak strips and eight screws. Glue is already here.",
  },
  {
    name: "Make time for a creative review",
    trigger: "tasks.scheduled",
    schedule: {
      anchor: "start",
      offset: -240,
      late: "skip",
    },
    prompt:
      "Match reviews of visual or creative work that call for comments or feedback, including drawings, photos, films, edits and designs. Exclude exporting or delivering the finished work.",
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Review the first cut of the film and send comments",
  },
  {
    name: "Record a completed repair",
    trigger: "tasks.completed",
    prompt:
      "Match only a hands-on repair or replacement of a faulty physical component.",
    actions: [
      {
        kind: "notes.create",
        title: "Repair log · {title}",
        text: "Recorded {now}\n\n{text}\n\n## Parts used\n\n## Test result",
      },
    ],
    example: "Replace the broken hinge on the study door",
  },
  {
    name: "Save a reusable procedure",
    trigger: "tasks.command",
    command: "/procedure",
    prompt:
      "Write a numbered, repeatable procedure using only the steps actually recorded in the task notes. Retain equipment names. End with the specified success check. Flag any missing verification details without inventing controls, values or instructions.",
    actions: [
      {
        kind: "notes.create",
        title: "Procedure · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Calibrate the Atlas scale · Zero it, add the known weight and check the display.",
  },
  {
    name: "Draft a request for help",
    trigger: "tasks.command",
    command: "/askforhelp",
    prompt:
      "Write a short request to a teammate explaining the blocker and the specific help needed. Mention the missing item by name.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Finish the report · Blocking issue is a missing export from LedgerPro.",
  },
  {
    name: "Make sure a return arrives on time",
    trigger: "tasks.scheduled",
    schedule: {
      anchor: "start",
      offset: -2880,
      late: "skip",
    },
    prompt:
      "Match only a task to return an item to a seller or ship back a purchase before the return window closes.",
    actions: [
      {
        kind: "tasks.urgent",
      },
    ],
    example: "Return the wrong size shoes before the refund deadline",
  },
  {
    name: "Estimate a batch without counting setup twice",
    trigger: "tasks.analysis",
    prompt:
      "Match a task that gives a quantity of repeated identical pieces of work.",
    actions: [
      {
        kind: "tasks.instruction",
        text: "Count setup once, then estimate repeated hands-on work per item and multiply by the stated quantity. Avoid multiplying one-off cleanup.",
      },
    ],
    example: "Print and trim 40 identical badges",
  },
  {
    name: "Prepare a client-ready update in plain English",
    trigger: "tasks.command",
    command: "/clientnote",
    prompt:
      "Write a client update using only public facts explicitly stated in the task notes. Include named milestones and confirmed progress. Omit internal matters and private planning dates. Copy a date only if the notes explicitly say it was communicated to the client.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Website migration · Atlas import finished. Testing continues. Internal staffing is uncertain.",
  },
  {
    name: "Follow up on a booked service",
    trigger: "tasks.completed",
    schedule: {
      anchor: "now",
      offset: 1440,
      late: "now",
    },
    prompt:
      "Match booking a service, arranging a repair, making an appointment or reserving a visit. Exclude attending an existing booking.",
    actions: [
      {
        kind: "tasks.create",
        title: "Check booking confirmation · {title}",
        text: "Check for the written confirmation and save appointment details.",
      },
    ],
    example: "Book the annual boiler service",
  },
  {
    name: "Turn my task into questions for a specialist",
    trigger: "tasks.command",
    command: "/expert",
    prompt:
      "Write four precise questions for a specialist about the decision in the notes. Preserve exact materials and measurements.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Choose an outdoor fixture · Compare aluminum with stainless steel in a coastal setting.",
  },
  {
    name: "Reserve extra review time for long tasks",
    trigger: "tasks.scheduled",
    filters: [
      {
        field: "title",
        operator: "contains",
        value: "#deep",
      },
    ],
    schedule: {
      anchor: "start",
      offset: -60,
      late: "skip",
      estimate: true,
    },
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Write a quarterly strategy report #deep",
  },
  {
    name: "Remember to check a refund after a return",
    trigger: "tasks.completed",
    schedule: {
      anchor: "now",
      offset: 10_080,
      late: "now",
    },
    prompt: "Match a task to send back or return a purchase for a refund.",
    actions: [
      {
        kind: "tasks.create",
        title: "Verify refund for {title}",
        text: "Confirm that the seller received the return and check the refund status.",
      },
    ],
    example: "Post the unwanted lamp back for a refund",
  },
  {
    name: "Create a reading note from a task",
    trigger: "tasks.command",
    command: "/readingnote",
    actions: [
      {
        kind: "notes.create",
        title: "Reading · {title}",
        text: "{text}\n\n## Main argument\n\n## Evidence\n\n## Questions\n\n## Apply this",
      },
    ],
    example:
      "Read The Design of Everyday Things · Focus on feedback and affordances.",
  },
  {
    name: "Check the room before a live session",
    trigger: "tasks.scheduled",
    schedule: {
      anchor: "start",
      offset: -45,
      late: "skip",
    },
    prompt:
      "Match a scheduled teaching or facilitation duty as an instructor, host or workshop leader.",
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Lead the afternoon ceramics workshop",
  },
  {
    name: "Treat an hour as a time budget for practice",
    trigger: "tasks.analysis",
    prompt:
      "Match a task with a specified duration for practicing music, a language or another skill.",
    actions: [
      {
        kind: "tasks.instruction",
        text: "Use the stated practice duration as work time. Exclude travel and breaks. Preserve the scheduled practice time separately if provided.",
      },
    ],
    example: "Practice piano scales for 25 minutes",
  },
  {
    name: "Keep a record of volunteer work",
    trigger: "tasks.completed",
    filters: [
      {
        field: "title",
        operator: "contains",
        value: "#volunteer",
      },
    ],
    actions: [
      {
        kind: "notes.create",
        title: "Volunteering · {title}",
        text: "Recorded {now}\n\n{text}\n\nHours contributed",
      },
    ],
    example: "Serve lunch at community kitchen #volunteer",
  },
  {
    name: "Find tasks marked for escalation",
    trigger: "tasks.changed",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Escalate",
      },
    ],
    actions: [
      {
        kind: "tasks.urgent",
      },
      {
        kind: "tasks.remind",
      },
    ],
    example: "Escalate shipping delay to the supplier",
  },
  {
    name: "Make a schedule from a tight window",
    trigger: "tasks.command",
    command: "/timebox",
    prompt:
      "Write a sequence of short work blocks that fits the exact available time. State the total budget and reserve a final check. Keep the most important outcome first.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Prepare the demo · I have 50 minutes to check the samples and rehearse.",
  },
  {
    name: "Turn a research task into a question log",
    trigger: "tasks.command",
    command: "/researchlog",
    prompt:
      "Write a question-led research outline. Preserve named options, identify claims to verify and leave space to record evidence.",
    actions: [
      {
        kind: "notes.create",
        title: "Research · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Evaluate cork and bamboo for a floor · Compare durability and maintenance.",
  },
  {
    name: "Review unchecked inventory before an event",
    trigger: "tasks.scheduled",
    schedule: {
      anchor: "start",
      offset: -180,
      late: "skip",
    },
    prompt:
      "Match only a task to count, pack or verify supplies for an event or booth.",
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Count the sample kits for the conference booth",
  },
  {
    name: "Make a private risk checklist",
    trigger: "tasks.command",
    command: "/riskcheck",
    prompt:
      "Write a brief risk checklist with one mitigation per risk. Ground the risks in the stated constraints and call out uncertain assumptions.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Install the display outdoors · Only 20 minutes are available and power may be unavailable.",
  },
  {
    name: "Prepare a 30-minute calendar review at the deadline",
    trigger: "tasks.command",
    command: "/reviewblock",
    actions: [
      {
        kind: "calendars.event",
        title: "Review · {title}",
        text: "{text}",
        minutes: 0,
        duration: 30,
      },
    ],
    example:
      "Grant report due on Friday · Review the submission and supporting evidence.",
  },
  {
    name: "Start a project glossary",
    trigger: "tasks.command",
    command: "/glossary",
    prompt:
      "Write a glossary of abbreviations and terms from the task. For each exact term, copy only its supplied definition. State that a definition is needed where none is provided.",
    actions: [
      {
        kind: "notes.create",
        title: "Glossary · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Document the factory workflow · WIP means work in progress. Clarify the local use of QA.",
  },
  {
    name: "Record a change to a publication date",
    trigger: "tasks.scheduled",
    prompt: "Match only a task to publish a named article, issue or recording.",
    actions: [
      {
        kind: "notes.create",
        title: "Publication update · {title}",
        text: "Current deadline {start}\nRecorded {now}\n\n{text}",
      },
    ],
    example: "Publish the autumn issue of our magazine",
  },
  {
    name: "Prepare for an equipment rental return",
    trigger: "tasks.scheduled",
    schedule: {
      anchor: "start",
      offset: -120,
      late: "skip",
    },
    prompt:
      "Match only a task to take hired tools or equipment back to the rental company.",
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Return the hired floor sander to the rental desk",
  },
  {
    name: "Save a purchase comparison",
    trigger: "tasks.command",
    command: "/compare",
    prompt:
      "Write a comparison table with the names, prices, constraints and unknowns stated for each option. Avoid inventing missing values.",
    actions: [
      {
        kind: "notes.create",
        title: "Choices · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Choose office chairs · Lark costs 210 each with delivery. Swift is 180 each plus shipping.",
  },
  {
    name: "Create a project file index",
    trigger: "tasks.command",
    command: "/files",
    prompt:
      "Write a file index as a plain bullet list. For each file or path mentioned, give its exact spelling and extension followed by its role. One file per line.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Package the release · Images are in brand.zip and the layout is in cover.svg.",
  },
  {
    name: "Check in after a trial installation",
    trigger: "tasks.completed",
    schedule: {
      anchor: "now",
      offset: 20_160,
      late: "now",
    },
    prompt:
      "Match only a task to start a free trial or set up software for evaluation.",
    actions: [
      {
        kind: "tasks.create",
        title: "Review the trial for {title}",
        text: "Assess whether to keep the tool and check its actual renewal date.",
      },
    ],
    example: "Activate the new design software trial",
  },
  {
    name: "Remember a plant care follow-up",
    trigger: "tasks.completed",
    schedule: {
      anchor: "now",
      offset: 4320,
      late: "now",
    },
    prompt: "Match a task to repot or transplant a plant.",
    actions: [
      {
        kind: "tasks.create",
        title: "Check plant after {title}",
        text: "Observe how the plant is settling in and decide whether it needs attention.",
        priority: "unimportant",
      },
    ],
    example: "Repot the large fern",
  },
  {
    name: "Start a weekly review from a tagged task",
    trigger: "tasks.completed",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Weekly review",
      },
    ],
    actions: [
      {
        kind: "notes.create",
        title: "{title} · Review",
        text: "Recorded {now}\n\n## Wins\n\n## Unfinished work\n\n## Next week",
      },
    ],
    example: "Weekly review for the design team",
  },
  {
    name: "Make waiting tasks easier to revisit",
    trigger: "tasks.command",
    command: "/waiting",
    prompt:
      "Write a three-line log of the pending delivery using the task notes. Name who owes what, quote the delivery date in its original wording, and suggest a short question asking whether that specific item is ready.",
    actions: [
      {
        kind: "notes.create",
        title: "Waiting · {sourceTitle}",
        text: "{text}",
      },
    ],
    example:
      "Arrange packaging · Waiting for Amara to send the box dimensions by Tuesday.",
  },
  {
    name: "Account for a unit price check",
    trigger: "tasks.analysis",
    prompt:
      "Match tasks comparing prices with explicit unit costs and quantities.",
    actions: [
      {
        kind: "tasks.instruction",
        text: "Estimate only the time needed to check prices and quantities. Treat currency amounts as money, never as durations or times.",
      },
    ],
    example: "Compare 50 tags at $1.50 each with 100 tags at $1.10 each",
  },
  {
    name: "Prepare a library return",
    trigger: "tasks.scheduled",
    schedule: {
      anchor: "start",
      offset: -1440,
      late: "skip",
    },
    prompt:
      "Match a task to renew or return borrowed library books or materials.",
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Renew the three books borrowed from the library",
  },
  {
    name: "Capture equipment settings after a test",
    trigger: "tasks.completed",
    filters: [
      {
        field: "title",
        operator: "contains",
        value: "#bench",
      },
    ],
    actions: [
      {
        kind: "notes.create",
        title: "Bench log · {title}",
        text: "Recorded {now}\n\n{text}\n\n## Settings\n\n## Measurements\n\n## Next run",
      },
    ],
    example: "Check the new motor #bench",
  },
  {
    name: "Prepare an alternate plan for bad weather",
    trigger: "tasks.command",
    command: "/rainplan",
    prompt:
      "Write one indoor alternative and one postponement plan for the named activity. Keep the group size and other stated constraints unchanged.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example: "Outdoor sketch class · Plan for 16 people with folding chairs.",
  },
  {
    name: "Get a final check before handing in a translation",
    trigger: "tasks.scheduled",
    schedule: {
      anchor: "start",
      offset: -45,
      late: "skip",
    },
    prompt:
      "Match submitting or delivering a translated document. Exclude choosing a language or planning future translation work.",
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example: "Submit the Spanish translation of the visitor guide",
  },
  {
    name: "Draft a feedback survey",
    trigger: "tasks.command",
    command: "/survey",
    prompt:
      "Write three neutral feedback questions for the stated audience. Include the name of the service being evaluated. Avoid assuming that the experience was positive.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Review the Beacon tour · Ask first-time visitors about navigation.",
  },
  {
    name: "Track a repair I sent away",
    trigger: "tasks.completed",
    schedule: {
      anchor: "now",
      offset: 10_080,
      late: "now",
    },
    prompt: "Match a task to leave or send an item with a repair service.",
    actions: [
      {
        kind: "tasks.create",
        title: "Check service status · {title}",
        text: "Find the service ticket and check the expected completion date.",
      },
    ],
    example: "Drop the camera off at the repair workshop",
  },
  {
    name: "Extract measurements for a workshop job",
    trigger: "tasks.command",
    command: "/cutlist",
    prompt:
      "Write a Markdown table with one row per physical part and columns for part, quantity and stated measurements. Preserve dimensions and units. Flag missing values as unknown within that part’s row. Never treat a measurement as a separate part.",
    actions: [
      {
        kind: "general.show",
        text: "{sourceTitle}\n\n{text}",
      },
    ],
    example:
      "Make a shelf · Two uprights at 870 mm, one top at 420 mm. Width to be confirmed.",
  },
  {
    name: "Log a personal best",
    trigger: "tasks.completed",
    filters: [
      {
        field: "title",
        operator: "contains",
        value: "#PB",
      },
    ],
    actions: [
      {
        kind: "notes.create",
        title: "Personal best · {title}",
        text: "Recorded {now}\n\n{text}\n\n## Conditions\n\n## What helped",
      },
    ],
    example: "Run the river loop under 25 minutes #PB",
  },
  {
    name: "Save a problem to revisit next month",
    trigger: "tasks.command",
    command: "/incubate",
    schedule: {
      anchor: "now",
      offset: 43_200,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.remind",
      },
    ],
    example:
      "Consider a second workshop location · Check interest after the summer trials.",
  },
];
