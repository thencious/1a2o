import type { RuleSample } from "./sample";

export const agents: RuleSample[] = [
  {
    name: "Make a task when an agent needs my input",
    trigger: "agents.waiting",
    actions: [
      {
        kind: "tasks.create",
        title: "Answer the agent · {title}",
        text: "Open this panel to review the question before continuing.",
        priority: "important",
      },
    ],
    example: "Prepare the customer import",
  },
  {
    name: "Turn a rough request into a clear prompt",
    trigger: "agents.command",
    command: "/clarify",
    prompt:
      "Rewrite my request as a self-contained agent prompt. Name the target, desired result, constraints and a concrete way to verify it. Preserve file names. Ask for omitted requirements only when essential.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "Make checkout.ts handle an empty basket without changing the payment flow.",
  },
  {
    name: "Ask for a plan before any changes",
    trigger: "agents.command",
    command: "/planfirst",
    actions: [
      {
        kind: "general.input",
        text: "Inspect the relevant material for this goal and propose an ordered plan. Identify assumptions, dependencies, risks and one useful verification per step. Wait for my review before changing anything.\n\nGoal · {text}",
      },
    ],
    asArgument: true,
    example: "Move the dashboard filters into the toolbar",
  },
  {
    name: "Review the result when a marked panel finishes",
    trigger: "agents.completed",
    filters: [
      {
        field: "title",
        operator: "contains",
        value: "#review",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "Review the agent’s result · {title}",
        text: "Check the output against the requested outcome and verify any untested claims.",
      },
    ],
    example: "New customer import #review",
  },
  {
    name: "Find the root cause of an intermittent problem",
    trigger: "agents.command",
    command: "/diagnose",
    actions: [
      {
        kind: "general.input",
        text: "Investigate the observed behavior below. Reproduce it with the smallest realistic input, trace the first point where reality diverges from expectation and record the evidence. Propose a fix and a regression check before editing.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "The calendar sometimes opens blank after a tab switch.",
  },
  {
    name: "Check a finished change independently",
    trigger: "agents.command",
    command: "/verify",
    actions: [
      {
        kind: "general.input",
        text: "Verify the outcome below independently. Derive checks from the original requirements, include a failure case and report what you observed, what remains unverified and how to reproduce the checks. Leave the work unchanged.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "The new search should find accented names and preserve sorting.",
  },
  {
    name: "Turn a finished research panel into reading notes",
    trigger: "agents.completed",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Research",
      },
    ],
    actions: [
      {
        kind: "notes.create",
        title: "Review · {title}",
        text: "The panel finished a turn at {now}.\n\n## Findings to keep\n\n## Sources to verify\n\n## Open questions",
      },
    ],
    example: "Research reusable shipping crates",
  },
  {
    name: "Save a request as a regular task",
    trigger: "agents.command",
    command: "/backlog",
    actions: [
      {
        kind: "tasks.create",
        title: "{text}",
        text: "Captured in the agent panel “{title}”.",
      },
    ],
    asArgument: true,
    example: "Check the keyboard shortcuts on the small laptop layout.",
  },
  {
    name: "Keep a coding patch small",
    trigger: "agents.command",
    command: "/minimal",
    actions: [
      {
        kind: "general.input",
        text: "Implement the smallest complete change that solves this request. Reuse the existing abstractions, preserve unrelated behavior and avoid new dependencies unless essential. Run focused checks and state exactly what changed.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Support keyboard shortcuts in the note picker.",
  },
  {
    name: "Summarize selected output for a teammate",
    trigger: "agents.command",
    command: "/handover",
    prompt:
      "Write a brief handover from the supplied text. Include completed work, evidence, outstanding issues and the next step. Keep exact references to files and tests. Separate verified claims from guesses.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "Parser.ts handles empty input now. Four tests passed. Emoji cases are still untested.",
  },
  {
    name: "Check an agent request after 30 minutes",
    trigger: "agents.waiting",
    schedule: {
      anchor: "now",
      offset: 30,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.create",
        title: "Check the agent request · {title}",
        text: "Check if the panel’s earlier request has already been answered before taking action.",
      },
    ],
    example: "Login form review",
  },
  {
    name: "Write a test-first implementation request",
    trigger: "agents.command",
    command: "/testfirst",
    prompt:
      "Write an agent instruction to reproduce the issue in a failing test before editing. Include the exact reported symptom, affected component, regression scope and success condition. Name the component in the text.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "The Oak picker drops the final item when filtering by date.",
  },
  {
    name: "Save a prompt for reuse",
    trigger: "agents.command",
    command: "/saveprompt",
    actions: [
      {
        kind: "notes.create",
        title: "Prompt · {title}",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "Compare the old and new layouts using the same set of sample accounts.",
  },
  {
    name: "Ask for a read-only code review",
    trigger: "agents.command",
    command: "/review",
    actions: [
      {
        kind: "general.input",
        text: "Review the change below without editing. Prioritize correctness, data loss, regressions and missing tests. Cite the relevant files and lines, explain impact and separate confirmed findings from questions.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Recent changes to note synchronization",
  },
  {
    name: "Make an agent brief from a bug report",
    trigger: "agents.command",
    command: "/repro",
    prompt:
      "Write a self-contained debugging prompt with reproduction steps, expected and observed results, environment and exact error identifier. Preserve any unknowns as open questions.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "The app shows E204 on Android when I rotate the screen during upload.",
  },
  {
    name: "Track a finished build",
    trigger: "agents.completed",
    prompt:
      "Match only an agent panel title describing compilation, packaging or a software build.",
    actions: [
      {
        kind: "tasks.create",
        title: "Check the build result · {title}",
        text: "Review actual build status, artifacts and warnings in the panel. Confirm the intended version before installing.",
      },
    ],
    example: "Build the Android release package",
  },
  {
    name: "Ask what is still missing",
    trigger: "agents.command",
    command: "/gaps",
    actions: [
      {
        kind: "general.input",
        text: "Compare this goal with the current implementation. For each requirement, cite working evidence or identify the smallest missing piece. Check empty, error and recovery states. Do not modify files.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Complete the calendar onboarding flow.",
  },
  {
    name: "Prepare an agent handoff for another session",
    trigger: "agents.command",
    command: "/checkpoint",
    actions: [
      {
        kind: "general.input",
        text: "Produce a concise checkpoint for continuing this work in another session. Include the objective, decisions, relevant paths, changes made, checks run and remaining steps. Omit secrets and personal data.\n\nFocus · {text}",
      },
    ],
    asArgument: true,
    example: "The order importer and duplicate check",
  },
  {
    name: "Keep a record of a long-running investigation",
    trigger: "agents.command",
    command: "/log",
    actions: [
      {
        kind: "notes.create",
        title: "Investigation · {title}",
        text: "{now}\n\n{text}\n\n## What to test next",
      },
    ],
    asArgument: true,
    example: "The preview fails only after switching accounts twice.",
  },
  {
    name: "Require a review for release decisions",
    trigger: "agents.waiting",
    filters: [
      {
        field: "title",
        operator: "contains",
        value: "release",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "Review release decision · {title}",
        text: "Inspect the agent’s question, verify the scope and respond in the panel.",
        priority: "urgent",
      },
    ],
    example: "Prepare the desktop release",
  },
  {
    name: "Generate edge cases from a requirement",
    trigger: "agents.command",
    command: "/edges",
    prompt:
      "Write a testing request for an agent. Ask for normal cases, exact boundaries, invalid input and recovery for the supplied feature. Include the specific numeric limits and the expected behavior.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "Uploads accept up to 12 files with a total budget of 30 MB.",
  },
  {
    name: "Request a performance investigation",
    trigger: "agents.command",
    command: "/measure",
    actions: [
      {
        kind: "general.input",
        text: "Measure the current behavior below before proposing changes. Separate startup, network, rendering and background work where relevant. Use repeatable inputs, report units and compare the same scenario after any approved change.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Switching between the two largest tabs feels slow.",
  },
  {
    name: "Make a task from an agent’s suggested next step",
    trigger: "agents.command",
    command: "/nexttask",
    prompt:
      "Write a concise action title and a task body with the next step, relevant file or feature and a verifiable end condition. Keep exact references in the body.",
    actions: [
      {
        kind: "tasks.create",
        title: "{title}",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "The next step is to check offline.ts after a cold restart without an internet connection.",
  },
  {
    name: "Review design output on phone and desktop",
    trigger: "agents.completed",
    prompt:
      "Match when the panel title concerns user interface design work such as visual styling, screen layouts or adapting a page to multiple screen sizes.",
    actions: [
      {
        kind: "tasks.create",
        title: "Inspect layouts · {title}",
        text: "Review narrow and wide widths, text overflow and touch targets in the resulting design.",
      },
    ],
    example: "Redesign the mobile settings layout",
  },
  {
    name: "Ask for source-backed research",
    trigger: "agents.command",
    command: "/evidence",
    actions: [
      {
        kind: "general.input",
        text: "Research this question using original sources where available. Date time-sensitive findings, link each important claim to its source and explain any disagreements. Separate observations from estimates and leave unsupported claims open.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Compare public transit passes for a weeklong visit.",
  },
  {
    name: "Prepare a decision instead of a solution",
    trigger: "agents.command",
    command: "/choices",
    actions: [
      {
        kind: "general.input",
        text: "Give me up to three realistic options for this goal. Evaluate each against the same constraints, compare cost, time and reversibility, then recommend one with a reason. Do not take action yet.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Choose storage for an offline notebook.",
  },
  {
    name: "Collect an answer I need to give tomorrow",
    trigger: "agents.command",
    command: "/answerlater",
    schedule: {
      anchor: "now",
      offset: 1440,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.create",
        title: "Return to {title}",
        text: "Pending decision · {text}",
      },
    ],
    asArgument: true,
    example: "Choose whether to use the compact or wide layout.",
  },
  {
    name: "Turn an error into a support summary",
    trigger: "agents.command",
    command: "/support",
    prompt:
      "Write a support request with the observed error, exact version or code, steps already tried and impact. Remove personal paths and account details.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "Desktop sync shows ERR-74 after update. Rebooting did not help. Changes remain local.",
  },
  {
    name: "Keep a deployment checklist",
    trigger: "agents.completed",
    filters: [
      {
        field: "title",
        operator: "contains",
        value: "#deploy",
      },
    ],
    actions: [
      {
        kind: "notes.create",
        title: "Deployment review · {title}",
        text: "Turn finished {now}\n\n## Build and environment\n\n## Health checks\n\n## Rollback status\n\n## Remaining actions",
      },
    ],
    example: "Deploy dashboard #deploy",
  },
  {
    name: "Improve a prompt without widening scope",
    trigger: "agents.command",
    command: "/tighten",
    prompt:
      "Rewrite the input as a shorter imperative agent request. Preserve every explicit constraint and exact target name. Add no new tasks, tools or permissions.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "I really just want you to look at OrderList.tsx and remove the extra gap, keeping all colors exactly as they are.",
  },
  {
    name: "Request a data-preserving migration plan",
    trigger: "agents.command",
    command: "/migration",
    actions: [
      {
        kind: "general.input",
        text: "Plan this migration without applying it. Identify the source of truth, invariants, backups, validation queries, restart behavior and rollback criteria. Describe how to detect missing or duplicate records.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Combine two contact directories.",
  },
  {
    name: "Prepare a customer-facing release summary",
    trigger: "agents.command",
    command: "/releasecopy",
    prompt:
      "Write concise release notes from the supplied changes. Explain the visible benefit in everyday language and retain feature names. Exclude internal-only work.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "The Atlas view now remembers filters on restart. Renamed three internal files.",
  },
  {
    name: "Investigate an accessibility concern",
    trigger: "agents.command",
    command: "/access",
    actions: [
      {
        kind: "general.input",
        text: "Audit this interaction using keyboard navigation, meaningful names, reading order, contrast and reduced motion. Check touch access to hover-only actions. Give concrete findings and an order for repairs.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "The new event editor on mobile and desktop",
  },
  {
    name: "Log an agent request for a decision",
    trigger: "agents.waiting",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Decision",
      },
    ],
    actions: [
      {
        kind: "notes.create",
        title: "Decision needed · {title}",
        text: "Requested {now}\n\n## Options\n\n## Choice\n\n## Reason\n\n## Follow-up",
      },
    ],
    example: "Decision on the supplier shortlist",
  },
  {
    name: "Get an independent check on calculations",
    trigger: "agents.command",
    command: "/mathcheck",
    actions: [
      {
        kind: "general.input",
        text: "Recompute the following result from the supplied inputs. Show units and intermediate values, state assumptions, try one independent check and explain the size of any discrepancy.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Cost per finished unit including 8% scrap",
  },
  {
    name: "Convert a wish list into milestones",
    trigger: "agents.command",
    command: "/milestones",
    prompt:
      "Write an ordered list of milestones. Each must have an observable outcome. Keep the names of the requested features and place prerequisites before dependent work.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "The Atlas rollout needs a small pilot, participant feedback and then a wider release.",
  },
  {
    name: "Save a short summary of supplied results",
    trigger: "agents.command",
    command: "/findings",
    prompt:
      "Write a reference note separating observed results from hypotheses. Keep the exact measurements, units and test conditions that were supplied.",
    actions: [
      {
        kind: "notes.create",
        title: "Findings · {title}",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "Opening the panel took 860 ms cold and 110 ms warm. Caching might explain the difference.",
  },
  {
    name: "Ask an agent to look for data loss",
    trigger: "agents.command",
    command: "/integrity",
    actions: [
      {
        kind: "general.input",
        text: "Trace how this data is created, updated, persisted and restored. Exercise interrupted writes, stale clients and conflicting edits with disposable fixtures. Report any lost or duplicated records and the step where that happened. Leave live data untouched.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Notes edited on two devices",
  },
  {
    name: "Compare old and new behavior",
    trigger: "agents.command",
    command: "/parity",
    actions: [
      {
        kind: "general.input",
        text: "Build a behavior checklist for the versions described below. Run comparable cases with the same inputs, include defaults and error paths and explain any differences. Do not assume that the older version is correct.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Old and new import dialogs",
  },
  {
    name: "Create a task to review completed analysis",
    trigger: "agents.completed",
    filters: [
      {
        field: "title",
        operator: "contains",
        value: "#numbers",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "Check the figures · {title}",
        text: "Open the analysis and verify units, denominators, totals and assumptions.",
      },
    ],
    example: "Quarterly signup analysis #numbers",
  },
  {
    name: "Generate a mobile usability brief",
    trigger: "agents.command",
    command: "/mobile",
    prompt:
      "Write a mobile usability brief for an agent. Keep the supplied product, screen and platform names in the brief. Cover touch interaction, keyboard visibility, rotation and the expected result for the main action on a narrow phone screen.",
    actions: [
      {
        kind: "general.input",
        text: "Workflow · {argument}\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Adding a participant from the Atlas meeting editor on Android.",
  },
  {
    name: "Prepare a human-readable change log",
    trigger: "agents.command",
    command: "/changes",
    actions: [
      {
        kind: "general.input",
        text: "Summarize only the changes made for this task. Group them by what users can now do. Include compatibility notes and any remaining manual step. Avoid exposing local paths or internal identifiers.\n\nTask · {text}",
      },
    ],
    asArgument: true,
    example: "The new calendar views",
  },
  {
    name: "Turn product feedback into acceptance tests",
    trigger: "agents.command",
    command: "/accept",
    prompt:
      "Write given, when and then scenarios for the supplied feedback. Include an ordinary path, a failure and recovery. Retain exact control names and numeric limits.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "The Pin button should keep up to 8 notes at the top after restart.",
  },
  {
    name: "Identify a safe stopping point",
    trigger: "agents.command",
    command: "/stopplan",
    actions: [
      {
        kind: "general.input",
        text: "Review current progress on this task. Explain what can be paused safely, which operations are still running, what data remains unsaved and how to resume. Do not interrupt or cancel anything.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "The imported photo index",
  },
  {
    name: "Create a reproducible test dataset request",
    trigger: "agents.command",
    command: "/fixtures",
    actions: [
      {
        kind: "general.input",
        text: "Design a small synthetic dataset for this feature. Cover common cases, edge cases, duplicates and missing fields. Use fictitious identities and example domains. Provide expected outputs independently from implementation details.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Matching customers by normalized phone numbers",
  },
  {
    name: "Prompt a second look at automation changes",
    trigger: "agents.completed",
    prompt:
      "Match only an agent panel title describing edits to workflow automations, triggers or scheduled actions.",
    actions: [
      {
        kind: "tasks.create",
        title: "Check automations and side effects · {title}",
        text: "Confirm a matching event works once and a similar nonmatch leaves everything alone.",
      },
    ],
    example: "Fix duplicate triggers in workflow automations",
  },
  {
    name: "Plan a safe rollback",
    trigger: "agents.command",
    command: "/rollback",
    actions: [
      {
        kind: "general.input",
        text: "Describe a rollback for the change below. Identify compatible versions, data that would need preserving, the order of operations and checks for success. Explain when rollback would be unsafe. Do not run it.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Changing the task database format",
  },
  {
    name: "Prepare a comparison table from findings",
    trigger: "agents.command",
    command: "/compare",
    prompt:
      "Write a comparison table using only the supplied evidence. Preserve names and numeric values. Show unknowns and one trade-off per option.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "Maple is $12 per month with offline access. Coral is free but needs a connection.",
  },
  {
    name: "Ask for a plain-language explanation of a failure",
    trigger: "agents.command",
    command: "/why",
    actions: [
      {
        kind: "general.input",
        text: "Explain why this happened for a non-technical reader. Trace the cause, give one concrete example, describe impact and distinguish a confirmed cause from your best hypothesis. Do not change anything yet.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "The search returned old results after switching workspaces.",
  },
  {
    name: "Collect risks for a launch",
    trigger: "agents.command",
    command: "/preflight",
    prompt:
      "Write a launch checklist using Markdown checkboxes grouped by responsible role. For each role pose a question that informs a go or stop decision. Include how to roll back. Leave the actual decision open. Start with the product name, target audience and exact rollout numbers from the request.",
    actions: [
      {
        kind: "notes.create",
        title: "Launch preflight",
        text: "Goal · {argument}\n\n{text}",
      },
    ],
    asArgument: true,
    example:
      "Release the Pine desktop app to 25 pilot users before the public listing.",
  },
  {
    name: "Test a single failure mode",
    trigger: "agents.command",
    command: "/failure",
    actions: [
      {
        kind: "general.input",
        text: "Design and run a controlled test of the failure below using an isolated fixture. Verify the visible error, data integrity and recovery after the cause is removed. Avoid live external side effects.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "The network drops during the second upload.",
  },
  {
    name: "Save a decision with reasons",
    trigger: "agents.command",
    command: "/decision",
    actions: [
      {
        kind: "notes.create",
        title: "Decision · {title}",
        text: "{text}\n\n## Revisit if",
      },
    ],
    asArgument: true,
    example: "Keep a local copy because the app must open offline.",
  },
  {
    name: "Improve the wording of a technical question",
    trigger: "agents.command",
    command: "/ask",
    prompt:
      "Rewrite the supplied observation as one concise question to a maintainer. Ask why the observed behavior occurs. Preserve the exact file name or technical term and essential context. End with a question mark.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "I wonder why cache.ts returns the old revision even after a successful refresh.",
  },
  {
    name: "Follow up on a waiting design choice",
    trigger: "agents.waiting",
    filters: [
      {
        field: "title",
        operator: "contains",
        value: "#design",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "Choose a design direction · {title}",
        text: "Inspect both alternatives in the agent panel and record the reason for your choice.",
      },
    ],
    example: "Header options #design",
  },
  {
    name: "Ask for a navigation audit",
    trigger: "agents.command",
    command: "/navigation",
    actions: [
      {
        kind: "general.input",
        text: "Walk through the main journey below from a new user’s perspective. Count steps, identify dead ends and test Back, Escape and keyboard focus. Describe the smallest changes that would make the path clearer.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Connecting a second mailbox",
  },
  {
    name: "Compare a screenshot with a target",
    trigger: "agents.command",
    command: "/visualdiff",
    actions: [
      {
        kind: "general.input",
        text: "Compare the supplied visual reference with the current view at the same dimensions. Check hierarchy, alignment, typography, color and clipping. Identify measurable differences and flag anything a static image cannot prove.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Notification drawer open at 390 px",
  },
  {
    name: "Turn a feature idea into a small pilot",
    trigger: "agents.command",
    command: "/pilot",
    prompt:
      "Write an agent prompt for a reversible pilot. Keep the named feature and target audience, define the smallest useful scope and give measurable success criteria. Require a plan before rollout.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "Try the Focus inbox with a small group of support staff.",
  },
  {
    name: "Create a review note after an audit",
    trigger: "agents.completed",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Audit",
      },
    ],
    actions: [
      {
        kind: "notes.create",
        title: "Audit review · {title}",
        text: "Turn ended {now}\n\n## Evidence\n\n## Findings to confirm\n\n## Decision and owner",
      },
    ],
    example: "Audit of folder permissions",
  },
  {
    name: "Check a handoff after two days",
    trigger: "agents.command",
    command: "/return",
    schedule: {
      anchor: "now",
      offset: 2880,
      late: "now",
    },
    actions: [
      {
        kind: "tasks.create",
        title: "Revisit the agent handoff · {title}",
        text: "Check whether the handoff note still needs action. {text}",
      },
    ],
    asArgument: true,
    example: "Confirm whether the reviewer accepted the sample export.",
  },
  {
    name: "Record a test plan for a recurring regression",
    trigger: "agents.command",
    command: "/regression",
    prompt:
      "Write a regression test plan with preconditions, reproduction steps, a pass criterion and a negative control. Include the supplied component name in the checks.",
    actions: [
      {
        kind: "notes.create",
        title: "Regression plan · {sourceTitle}",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "Compass panel scroll jumps to the top when a photo finishes loading.",
  },
  {
    name: "Convert a technical finding into an executive brief",
    trigger: "agents.command",
    command: "/executive",
    prompt:
      "Write a three-sentence executive brief stating impact, evidence and the decision needed. Quote the original numbers with units and sample size. Keep to the reported measurements and omit additional calculations.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "Average opening time fell from 6 seconds to 2 seconds on 30 test files. We need approval for a wider trial.",
  },
  {
    name: "Prepare a document review request",
    trigger: "agents.command",
    command: "/copyedit",
    actions: [
      {
        kind: "general.input",
        text: "Read the document for structure, consistency, unsupported claims and audience fit. Give the most important edits first with short examples. Preserve the author’s voice and leave the original file untouched.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "New customer welcome guide",
  },
  {
    name: "Ask for exact build timings",
    trigger: "agents.command",
    command: "/buildtime",
    actions: [
      {
        kind: "general.input",
        text: "Measure this build from the start of compilation until the updated app is usable. Record compilation, packaging, installation and readiness separately. Compare a clean build with a repeat using the same machine and state what was cached.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Desktop calendar update",
  },
  {
    name: "Create a review task for a finished import",
    trigger: "agents.completed",
    prompt:
      "Match a panel title about importing, merging or migrating a set of records into an application.",
    actions: [
      {
        kind: "tasks.create",
        title: "Validate imported records · {title}",
        text: "Check counts, duplicates, missing fields and any rows rejected by the import.",
        priority: "important",
      },
    ],
    example: "Import contacts from a spreadsheet",
  },
  {
    name: "Make a task list from audit notes",
    trigger: "agents.command",
    command: "/auditlist",
    prompt:
      "Write one remediation task with a concise title and a checklist grouped by impact. Preserve exact finding identifiers and suggested checks in the body.",
    actions: [
      {
        kind: "tasks.create",
        title: "{title}",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "A11 covers clipping in the dialog. B07 covers a lost selection after refresh.",
  },
  {
    name: "Get a compatibility matrix",
    trigger: "agents.command",
    command: "/compat",
    actions: [
      {
        kind: "general.input",
        text: "Prepare a compatibility matrix for this change. Cover the supported versions, platform differences and fallback behavior. Mark tested, documented and inferred results separately and include one check for unknown combinations.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Clipboard image paste on desktop and Android",
  },
  {
    name: "Check for unnecessary complexity",
    trigger: "agents.command",
    command: "/simplify",
    actions: [
      {
        kind: "general.input",
        text: "Look for two or more paths performing the same job in this area. Identify the invariant they should share and propose the smallest coherent design. Explain how to preserve behavior and test it before changing code.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Message display names in previews and notifications",
  },
  {
    name: "Create sample copy without personal data",
    trigger: "agents.command",
    command: "/demo",
    actions: [
      {
        kind: "general.input",
        text: "Prepare realistic fictional examples for this workflow. Use synthetic names, reserved example domains and invented identifiers. Show the initial state, action and result. Include an empty state and a recoverable error.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "A sales lead creating a meeting invitation",
  },
  {
    name: "Turn one metric into a measurement brief",
    trigger: "agents.command",
    command: "/metric",
    prompt:
      "Write a measurement specification with a clear start and stop, units, denominator, comparison group and a warning about confounders. Keep the named metric.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "Measure checkout latency from the Pay tap to receipt visibility.",
  },
  {
    name: "Ask for a usability test script",
    trigger: "agents.command",
    command: "/usertest",
    actions: [
      {
        kind: "general.input",
        text: "Write a user test script for this feature with a neutral scenario, observable success criteria, follow-up questions and a way to record mistakes. Avoid hinting which controls to use.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Finding and moving a note into a folder",
  },
  {
    name: "Create a pre-meeting prep task",
    trigger: "agents.command",
    command: "/prebrief",
    actions: [
      {
        kind: "tasks.create",
        title: "Prepare agent findings · {title}",
        text: "{text}",
        minutes: 60,
      },
    ],
    asArgument: true,
    example: "Review the three supplier options before our call.",
  },
  {
    name: "Create a task for agent approval requests",
    trigger: "agents.waiting",
    filters: [
      {
        field: "text",
        operator: "contains",
        value: "waitingOnApproval",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "Review requested access · {title}",
        text: "Read the request and its scope before making any permission decision.",
      },
    ],
    example: "Prepare the update · waitingOnApproval",
  },
  {
    name: "Organize future cleanup work",
    trigger: "agents.command",
    command: "/cleanupplan",
    actions: [
      {
        kind: "general.input",
        text: "Inventory obsolete and redundant material for this scope. Give evidence of current use or disuse and an estimate of the size or maintenance savings. Flag uncertain items and propose a reversible cleanup plan. Do not remove anything.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Unused assets under the editor package",
  },
  {
    name: "Build a concise list of open decisions",
    trigger: "agents.command",
    command: "/decisions",
    prompt:
      "Write the unresolved decisions from the supplied notes. Include named options, explicit constraints and any stated owner. Leave decided matters out.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "Choose Iris or Moss for launch. Lee owns that call. The budget has already been approved.",
  },
  {
    name: "Evaluate a proposed integration",
    trigger: "agents.command",
    command: "/integration",
    actions: [
      {
        kind: "general.input",
        text: "Assess how this integration would work for a first-time user. Separate officially supported capabilities from workarounds. Check permissions, setup friction, data portability, failure recovery and ongoing costs. Do not connect an account.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Connecting a shared calendar provider",
  },
  {
    name: "Get a local-first data design",
    trigger: "agents.command",
    command: "/offline",
    actions: [
      {
        kind: "general.input",
        text: "Design offline behavior for the supplied feature. Explain local persistence, startup without a network, conflict handling, retry order and how the user sees unsynced work. Include a test for two clients editing the same record.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Shared shopping lists",
  },
  {
    name: "Prepare documentation for a new contributor",
    trigger: "agents.command",
    command: "/onboard",
    actions: [
      {
        kind: "general.input",
        text: "Write a concise contributor walkthrough for this feature. Point to the entry point, important types, storage, tests and a small safe starter change. Verify commands and paths against the project.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "The timer queue and deadline alerts",
  },
  {
    name: "Recheck completed translation work",
    trigger: "agents.completed",
    filters: [
      {
        field: "title",
        operator: "contains",
        value: "#localization",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "Review localization · {title}",
        text: "Check names, placeholders, line wrapping and layout in a longer language.",
      },
    ],
    example: "Translate settings #localization",
  },
  {
    name: "Ask for a hard-to-reproduce timing test",
    trigger: "agents.command",
    command: "/race",
    actions: [
      {
        kind: "general.input",
        text: "Trace the order of reads and writes for this interaction. Use controlled delays in a test to exercise reversed response order, canceled requests and fast repeated actions. Explain how to keep the latest valid state.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Switching conversations while a draft is saving",
  },
  {
    name: "Create a list of assumptions from an estimate",
    trigger: "agents.command",
    command: "/assumptions",
    prompt:
      "Write a list of the explicit and implied assumptions behind this estimate. Keep the stated values and separate the two groups. Identify the assumption with the greatest uncertainty.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "The supplier estimate assumes 500 units per batch and no delays at inspection.",
  },
  {
    name: "Ask for an architecture diagram",
    trigger: "agents.command",
    command: "/diagram",
    actions: [
      {
        kind: "general.input",
        text: "Map the system boundary, components and data flow for the scope below. Draw a compact Mermaid diagram and explain each connection in plain language. Mark inferences, external dependencies and the source of truth.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "How calendar edits reach the provider",
  },
  {
    name: "Prepare a research reading list",
    trigger: "agents.command",
    command: "/reading",
    prompt:
      "Write a Markdown reading list, one bullet per supplied source. Include the title or description, exact URL and any publication date. Mark missing dates or titles as unknown. Use the text alone without visiting links.",
    actions: [
      {
        kind: "notes.create",
        title: "Sources · {sourceTitle}",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "Guide to grids at https://example.org/grids and typography notes at https://example.org/type",
  },
  {
    name: "Set up a review of an export",
    trigger: "agents.completed",
    filters: [
      {
        field: "title",
        operator: "contains",
        value: "#export",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "Open and verify exported files · {title}",
        text: "Check the files open, preserve the expected fields and contain no personal data meant to stay private.",
      },
    ],
    example: "Prepare public demo exports #export",
  },
  {
    name: "Request a useful test failure report",
    trigger: "agents.command",
    command: "/testreport",
    actions: [
      {
        kind: "general.input",
        text: "For each failing check in the supplied output, group failures by likely cause, keep the first actionable error, separate infrastructure issues and propose a narrow way to reproduce it. Preserve passing checks and leave assertions intact.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "The latest mobile integration run",
  },
  {
    name: "Write a concise product experiment brief",
    trigger: "agents.command",
    command: "/hypothesis",
    prompt:
      "Write a testable product hypothesis from the supplied goal. Include the specific target audience, proposed change, measurable outcome and one way to disprove it.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "A shorter form may help teachers finish class registration on phones.",
  },
  {
    name: "Inspect a multilingual layout",
    trigger: "agents.command",
    command: "/languages",
    actions: [
      {
        kind: "general.input",
        text: "Review this interface with longer translations, right-to-left text, mixed scripts, local date formats and enlarged type. Check wrapping, clipping and keyboard navigation. Report the exact control and width for each issue.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "The two-column Automation menu",
  },
  {
    name: "Prepare a reproducible benchmark",
    trigger: "agents.command",
    command: "/benchmark",
    actions: [
      {
        kind: "general.input",
        text: "Design a benchmark for the following operation. Define representative dataset sizes, baseline, warm-up, repeats, median and tail measurements. Identify confounders and explain how to reproduce results on another machine.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Searching 50,000 saved contacts",
  },
  {
    name: "Make a short technical glossary",
    trigger: "agents.command",
    command: "/glossary",
    prompt:
      "Write plain-language definitions for the technical terms present in the supplied excerpt. Retain the original terms and flag project-specific meanings that are uncertain.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "The database uses a transaction and caches reads until a revision changes.",
  },
  {
    name: "Plan a small visual refresh",
    trigger: "agents.command",
    command: "/polish",
    actions: [
      {
        kind: "general.input",
        text: "Suggest a focused visual polish pass for the area below. Preserve the interaction model and existing design language. Check spacing, alignment, contrast, focus states and narrow layouts. Show the changes in priority order.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "The compact time picker",
  },
  {
    name: "Record a postponed design trade-off",
    trigger: "agents.command",
    command: "/parkinglot",
    actions: [
      {
        kind: "tasks.create",
        title: "Reconsider · {text}",
        text: "Deferred while working on “{title}”.",
        priority: "unimportant",
      },
    ],
    asArgument: true,
    example: "Should the sidebar expose keyboard shortcuts?",
  },
  {
    name: "Get an explanation of a confusing function",
    trigger: "agents.command",
    command: "/walkthrough",
    actions: [
      {
        kind: "general.input",
        text: "Explain the function or workflow below with one ordinary input and one edge case. Track values through each decision, identify external side effects and give the final result. Link to the relevant code where available.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "The duplicate resolution logic",
  },
  {
    name: "Make a lab-style reproducibility note",
    trigger: "agents.command",
    command: "/labnote",
    prompt:
      "Write a compact experiment record containing environment, inputs, steps, measured output and uncertainty. Retain version numbers and units.",
    actions: [
      {
        kind: "notes.create",
        title: "Test record · {sourceTitle}",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "Version 5.2 on Windows processed 300 photos in 44 seconds. Only one run so far.",
  },
  {
    name: "Draft a prompt for a writing critique",
    trigger: "agents.command",
    command: "/writing",
    prompt:
      "Write a prompt for a writing coach to review the piece described in my input. Quote the supplied topic and target audience exactly. Ask for line-level improvements to structure, voice and audience fit, with the proposed changes left for my review.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "A short introduction to bicycle repair for teenagers.",
  },
  {
    name: "Keep a record of finished prototype panels",
    trigger: "agents.completed",
    filters: [
      {
        field: "title",
        operator: "starts",
        value: "Prototype",
      },
    ],
    actions: [
      {
        kind: "notes.create",
        title: "Prototype review · {title}",
        text: "Turn finished {now}\n\n## What to try\n\n## Evidence to capture\n\n## Keep or discard",
      },
    ],
    example: "Prototype keyboard navigation",
  },
  {
    name: "Ask for a file size breakdown",
    trigger: "agents.command",
    command: "/size",
    actions: [
      {
        kind: "general.input",
        text: "Measure the size of the deliverable below. Separate shipped content from caches, source, development dependencies and duplicate copies. Identify the largest contributors and explain safe ways to shrink them without removing features.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "The Windows release bundle",
  },
  {
    name: "Check a change across two time zones",
    trigger: "agents.command",
    command: "/timezones",
    actions: [
      {
        kind: "general.input",
        text: "Verify this workflow across two distinct time zones. Test local midnight, a daylight-saving boundary, date-only input and reopening after the device zone changes. State the expected instant and displayed local time in each timed case.\n\n{text}",
      },
    ],
    asArgument: true,
    example: "Scheduling a reminder while traveling",
  },
  {
    name: "Write a data dictionary from sample fields",
    trigger: "agents.command",
    command: "/dictionary",
    prompt:
      "Write a Markdown data dictionary table with columns for field name, observed type, sample value and possible meaning. Keep exact names and values. Clearly label unconfirmed interpretations as tentative.",
    actions: [
      {
        kind: "general.show",
        text: "{text}",
      },
    ],
    asArgument: true,
    example: "Sample fields are order_count 12, active true and region North.",
  },
  {
    name: "Turn a design discussion into a critique brief",
    trigger: "agents.command",
    command: "/designbrief",
    prompt:
      "Write an agent request to review the named design against its stated goal and constraints. Ask for evidence and prioritized recommendations. Keep the exact screen name.",
    actions: [
      {
        kind: "general.input",
        text: "{text}",
      },
    ],
    asArgument: true,
    example:
      "The Compass dashboard should be readable at a glance while standing in a workshop.",
  },
  {
    name: "Plan a review for a translation choice",
    trigger: "agents.waiting",
    filters: [
      {
        field: "title",
        operator: "contains",
        value: "#language",
      },
    ],
    actions: [
      {
        kind: "tasks.create",
        title: "Check terminology · {title}",
        text: "Review the proposed translation in context and choose a term consistently.",
      },
    ],
    example: "Translate the welcome flow #language",
  },
  {
    name: "Archive an experiment idea manually",
    trigger: "agents.command",
    command: "/idea",
    actions: [
      {
        kind: "notes.create",
        title: "Experiment · {title}",
        text: "{text}\n\n## Question\n\n## Smallest useful test\n\n## Result that would change my mind",
      },
    ],
    asArgument: true,
    example: "Would grouping panels by project reduce tab switching?",
  },
];
