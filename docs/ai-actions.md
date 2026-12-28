# AI actions in 1a2o

Open **Settings → AI actions** to see the provider that will handle each action. A saved selection takes priority. To return to automatic selection, choose **Restore recommendation** in the provider menu for an action, or **Restore recommendations** for a section.

**Create with AI** and other occasional, complex requests prefer a signed-in Codex subscription. When Codex is unavailable, 1a2o checks for a connected, enabled ChatGPT model. With neither available, these requests follow the installation’s usual route, OpenRouter Free on the local installation. An explicit choice stays pinned even if the provider disconnects. Once a request starts, 1a2o does not retry it through a different provider.

The same preference applies to slash commands, conversation drafts, contact and invite extraction, the MCP assistant, task timing, note conversion, calendar availability, creating inbox splits, email replies and follow-ups, writing style and persona analysis, meeting briefings, meeting summaries and follow-ups, and the six email report analyses. Chat retains its own model. Background tagging, autocomplete, routine automation matching and the batches used to prepare reports keep their existing providers.

Use the provider selector next to a section title to change every action in that section, including rows hidden by search. OpenRouter and ChatGPT model selections use the same model for the whole section. Voice keeps a separate model for each audio action.

| Choice | What runs |
| --- | --- |
| OpenRouter Free | OpenRouter chooses a free model through the local quota gateway. |
| OpenRouter model | The selected model runs through the same gateway. Paid models can use credits. |
| ChatGPT model | The model selected from the signed-in ChatGPT account runs the action. |
| Codex | A temporary, tool-free request uses the local owner's signed-in Codex model and plan. It leaves no panel or saved thread. A Codex API key alone does not enable this choice. |
| Agents | Each inference request starts a conversation in a new Agents panel and returns its result to the originating feature. Multi-step actions can create several panels. |

Models must support the inputs and tools the action needs. Dictation supports OpenAI and Groq audio APIs. Spoken replies and live voice use the OpenAI audio API. These services require their own configured credentials.

## Commands and chat

- AI commands entered with /
- Write with conversation history (including /draft)
- /add · Extract contact details
- /invite · Extract meeting details
- Assistant conversation
- Summarize long chats
- Extract chat memories
- MCP assistant

## Tasks and notes

- Evaluate task timing and effort
- Turn a note into a task

## Messages and calendars

- Apply conversation automations
- Apply calendar automations
- Find calendar availability

## Mail and automation

- Match or write content for an automation
- Match mail to automations and labels
- Tag older mail in batches
- Generate action details for an automation
- Detect cold email
- Clean up the inbox
- Categorize a sender
- Categorize senders in bulk
- Detect recurring patterns
- Create automations from a description
- Create inbox splits from a description
- Interpret an unsubscribe page
- Choose where to file a document
- Interpret a filing reply

## Writing and summaries

- Draft an email reply
- Draft a follow-up
- Generate a reply nudge
- Autocomplete an email
- Select draft attachments
- Gather reply context
- Select relevant reply memories
- Extract reply memories
- Consolidate learned writing style
- Analyze writing style
- Summarize mail
- Summarize an email for a digest
- Translate an email
- Write an automation check-in

## Meetings and research

- Prepare a meeting briefing
- Summarize a meeting
- Draft a meeting follow-up
- Meeting web research
- Meeting research via Perplexity
- Research a contact
- Extract knowledge
- Extract knowledge from mail history
- Analyze a persona

## Voice

- Transcribe a recording
- Read a reply aloud
- Live voice conversation

## Email reports

- Actionable recommendations
- Email behavior
- Executive summary
- Label analysis
- Response patterns
- Summary generation
- User persona

## Direct sessions

Prompts typed or scheduled in the Agents tab go directly to the chosen Codex session. **Open in ChatGPT** hands the conversation to ChatGPT. The provider and model for those sessions are controlled in their respective editors.
