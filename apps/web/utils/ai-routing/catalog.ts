// Keep the existing routing key so saved mail model choices still apply.
export const mailRuleAction = "Choose rule";
export const actionGroups = {
  "Commands and chat": {
    "AI slash command": "AI commands entered with /",
    "Messages /draft reply": "Write with conversation history",
    "Messages /add contact extraction": "/add · Extract contact details",
    "Messages /invite meeting extraction": "/invite · Extract meeting details",
    "assistant-chat": "Assistant conversation",
    "chat-compaction": "Summarize long chats",
    "chat-memory-extraction": "Extract chat memories",
    "MCP Agent": "MCP assistant",
  },
  "Tasks and notes": {
    "Todo deadline and work estimate": "Evaluate task timing and effort",
    "Note to task summary and deadline": "Turn a note into a task",
  },
  "Messages and calendars": {
    "Messages classification": "Apply conversation automations",
    "Calendars classification": "Apply calendar automations",
    "Calendar availability analysis": "Find calendar availability",
  },
  "Mail and automation": {
    "Workspace rule prompt": "Match or write content for an automation",
    [mailRuleAction]: "Match mail to automations and labels",
    "Bulk inbox tags (up to 10)": "Tag older mail in batches",
    "Args for rule": "Generate action details for an automation",
    "Cold email check": "Detect cold email",
    Clean: "Clean up the inbox",
    "Categorize sender": "Categorize a sender",
    "Categorize senders bulk": "Categorize senders in bulk",
    "Detect recurring pattern": "Detect recurring patterns",
    "Prompt to rules": "Create automations from a description",
    "Prompt to split": "Create inbox splits from a description",
    "Unsubscribe page state": "Interpret an unsubscribe page",
    "Document filing": "Choose where to file a document",
    "Parse filing reply": "Interpret a filing reply",
  },
  "Writing and summaries": {
    "Draft reply": "Draft an email reply",
    "Draft follow-up": "Draft a follow-up",
    Reply: "Generate a reply nudge",
    "Compose auto complete": "Autocomplete an email",
    "Draft attachment selection": "Select draft attachments",
    "Reply context collector": "Gather reply context",
    "Reply memory selection": "Select relevant reply memories",
    "Reply memory extraction": "Extract reply memories",
    "Learned writing style compaction": "Consolidate learned writing style",
    "Writing Style Analysis": "Analyze writing style",
    Summarise: "Summarize mail",
    "Summarize email": "Summarize an email for a digest",
    "Translate email": "Translate an email",
    "Automation check-in message": "Write an automation check-in",
  },
  "Meetings and research": {
    "Meeting Briefing": "Prepare a meeting briefing",
    "Summarize meeting": "Summarize a meeting",
    "Draft meeting follow-up": "Draft a meeting follow-up",
    "Web Search": "Meeting web research",
    "Perplexity Search": "Meeting research via Perplexity",
    "Public contact research": "Research a contact",
    "Knowledge extraction": "Extract knowledge",
    "Email history extraction": "Extract knowledge from mail history",
    "Persona Analysis": "Analyze a persona",
  },
  Voice: {
    "Voice dictation": "Transcribe a recording",
    "Spoken reply": "Read a reply aloud",
    "Live voice": "Live voice conversation",
  },
  "Email reports": {
    "email-report-actionable-recommendations": "Actionable recommendations",
    "email-report-email-behavior": "Email behavior",
    "email-report-executive-summary": "Executive summary",
    "email-report-label-analysis": "Label analysis",
    "email-report-response-patterns": "Response patterns",
    "email-report-summary-generation": "Summary generation",
    "email-report-user-persona": "User persona",
  },
} as const;
export type ActionGroup = keyof typeof actionGroups;

export function isActionGroup(group: string): group is ActionGroup {
  return Object.hasOwn(actionGroups, group);
}

export const actions = new Map<string, string>(
  Object.values(actionGroups).flatMap((group) => Object.entries(group)),
);
// Only occasional requests that need planning, synthesis or structured writing.
// Keep high-volume work (including the batches behind reports) on its usual route.
type TextAction = {
  [Group in Exclude<ActionGroup, "Voice">]: keyof (typeof actionGroups)[Group];
}[Exclude<ActionGroup, "Voice">];
export const preferConnectedModel = new Set<string>([
  "Prompt to rules",
  "Prompt to split",
  "AI slash command",
  "Messages /draft reply",
  "Messages /add contact extraction",
  "Messages /invite meeting extraction",
  "MCP Agent",
  "Todo deadline and work estimate",
  "Note to task summary and deadline",
  "Calendar availability analysis",
  "Draft reply",
  "Draft follow-up",
  "Writing Style Analysis",
  "Meeting Briefing",
  "Summarize meeting",
  "Draft meeting follow-up",
  "Persona Analysis",
  "email-report-actionable-recommendations",
  "email-report-email-behavior",
  "email-report-executive-summary",
  "email-report-label-analysis",
  "email-report-response-patterns",
  "email-report-user-persona",
] satisfies TextAction[]);

export const isVoiceAction = (action: string) =>
  Object.hasOwn(actionGroups.Voice, action);
export type VoiceRoute = {
  provider: "openai-audio" | "groq-audio";
  model: string;
};
export type TextActionRoute =
  | { provider: "free" | "agents" | "codex" }
  | { provider: "openrouter"; model: string }
  | { provider: "chatgpt"; model: string };
export type ActionRoute = TextActionRoute | VoiceRoute | { provider: "off" };
