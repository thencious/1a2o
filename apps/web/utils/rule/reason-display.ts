import * as he from "he";
import { ActionType } from "@/generated/prisma/enums";

export function getRuleResultReasonDisplay(reason: string): {
  reason: string;
  actionFailureMessages: string[];
} {
  const actionFailureMessages: string[] = [];
  const reasonLines: string[] = [];

  const plainText = stripHtmlTagsFromReason(he.decode(reason));

  for (const line of plainText.split(/\r?\n/)) {
    const trimmedLine = line.replace(/\s+/g, " ").trim();
    if (trimmedLine.startsWith("Action failures:")) {
      actionFailureMessages.push(
        ...getActionFailureMessages(
          trimmedLine.slice("Action failures:".length),
        ),
      );
    } else {
      reasonLines.push(trimmedLine);
    }
  }

  return {
    reason: reasonLines.join("\n").trim(),
    actionFailureMessages,
  };
}

function stripHtmlTagsFromReason(reason: string) {
  let plainText = "";

  for (let index = 0; index < reason.length; index++) {
    const char = reason[index];
    if (char !== "<") {
      plainText += char;
      continue;
    }

    const tagStart = index + (reason[index + 1] === "/" ? 2 : 1);
    const tagName = readTagName(reason, tagStart);
    if (!tagName) {
      plainText += char;
      continue;
    }

    const tagEnd = reason.indexOf(">", tagStart + tagName.length);
    if (tagEnd === -1) {
      plainText += char;
      continue;
    }

    if (BLOCK_REASON_TAGS.has(tagName)) plainText += " ";
    index = tagEnd;
  }

  return plainText;
}

const BLOCK_REASON_TAGS = new Set([
  "p",
  "div",
  "br",
  "li",
  "ul",
  "ol",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
]);

function readTagName(value: string, start: number) {
  let tagName = "";

  for (let index = start; index < value.length; index++) {
    const char = value[index]?.toLowerCase();
    if (!char) break;

    const isTagNameChar =
      (char >= "a" && char <= "z") ||
      (tagName.length > 0 && char >= "0" && char <= "9");
    if (!isTagNameChar) break;

    tagName += char;
  }

  return tagName;
}

function getActionFailureMessages(failures: string): string[] {
  return failures
    .split(",")
    .map((failure) => failure.trim())
    .filter(Boolean)
    .map((failure) => {
      const separatorIndex = failure.indexOf(":");
      if (separatorIndex === -1) return getActionFailureMessage(failure, "");

      return getActionFailureMessage(
        failure.slice(0, separatorIndex),
        failure.slice(separatorIndex + 1),
      );
    });
}

const ACTION_FAILURE_MESSAGES: Partial<
  Record<ActionType, { fallback: string; codes: Record<string, string> }>
> = {
  [ActionType.DRAFT_MESSAGING_CHANNEL]: {
    fallback: "The draft reply action could not be completed.",
    codes: {
      MESSAGING_DELIVERY_FAILED:
        "The draft reply could not be sent to the messaging channel.",
      MISSING_MESSAGING_CHANNEL:
        "The draft reply action needs a messaging channel.",
    },
  },
  [ActionType.NOTIFY_MESSAGING_CHANNEL]: {
    fallback: "The messaging channel notification could not be completed.",
    codes: {
      MESSAGING_DELIVERY_FAILED:
        "The messaging channel notification could not be sent.",
      MISSING_MESSAGING_CHANNEL:
        "The messaging channel notification needs a channel.",
    },
  },
  [ActionType.NOTIFY_SENDER]: {
    fallback: "The sender notification could not be completed.",
    codes: {
      RESEND_NOT_CONFIGURED:
        "The sender notification could not be sent because email sending is not configured.",
      MISSING_SENDER_EMAIL:
        "The sender notification could not be sent because the sender email could not be found.",
      SEND_FAILED: "The sender notification could not be sent.",
    },
  },
  // Only the action type and error code survive in the stored reason, so this
  // copy stays integration-neutral. The executor records a message naming the
  // integration alongside it.
  [ActionType.INTEGRATION]: {
    fallback: "The integration action could not be completed.",
    codes: {
      INTEGRATION_NOT_CONNECTED:
        "The integration isn't connected. Connect it on the Integrations page.",
      MISSING_INTEGRATION_ARGS:
        "The integration action could not run because a required field was empty.",
      INTEGRATION_CALL_FAILED: "The integration action could not be completed.",
    },
  },
};

function getActionFailureMessage(actionType: string, errorCode: string) {
  const entry = Object.hasOwn(ACTION_FAILURE_MESSAGES, actionType)
    ? ACTION_FAILURE_MESSAGES[actionType as ActionType]
    : undefined;
  if (!entry) return "An action could not be completed.";
  return Object.hasOwn(entry.codes, errorCode)
    ? entry.codes[errorCode]
    : entry.fallback;
}
