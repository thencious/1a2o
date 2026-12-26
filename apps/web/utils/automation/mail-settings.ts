import "server-only";
import { SafeError } from "@/utils/error";
import {
  discoverMailboxRules,
  ownsWorkspace,
  saveWorkflowConfig,
} from "./workspace-store";
import { saveWorkflows, type Workflow } from "./workspace";

type Setting =
  | { kind: "all"; enabled: boolean }
  | { kind: "enabled" | "draft"; id: string; enabled: boolean };

// Settings are shortcuts to the same definitions as the editor. No secondary
// flag is consulted at dispatch, and a deleted workflow is never recreated.
export async function changeMailboxSetting(
  userId: string,
  mailboxId: string,
  setting: Setting,
) {
  if (!ownsWorkspace(userId)) return;
  const book = await discoverMailboxRules(userId);
  if (setting.kind !== "all" && book.mailOrigins?.[setting.id] !== mailboxId)
    return;
  const eligible = (r: Workflow) =>
    r.mailboxId === mailboxId &&
    (setting.kind === "all" || r.id === setting.id);
  if (setting.kind !== "all" && !book.rules.some(eligible)) {
    throw new SafeError(
      "This automation was removed or moved. Edit it in Tools → Automation.",
    );
  }
  const rules = book.rules.map((rule): Workflow => {
    if (!eligible(rule)) return rule;
    if (rule.promptReview) {
      if (setting.kind !== "all")
        throw new SafeError("Review this prompt in Tools → Automation first.");
      return {
        ...rule,
        promptReview: {
          ...rule.promptReview,
          enable: setting.enabled && rule.promptReview.enable,
        },
      };
    }
    if (setting.kind !== "draft") return { ...rule, enabled: setting.enabled };
    const hasDraft = rule.actions.some(
      (a) => a.kind === "mail.draftReply" && !a.target,
    );
    if (setting.enabled) {
      if (!rule.enabled)
        throw new SafeError(
          "Enable this mailbox automation in Tools → Automation before adding a draft.",
        );
      return hasDraft
        ? rule
        : {
            ...rule,
            actions: [
              ...rule.actions,
              { kind: "mail.draftReply", threadDraft: true },
            ],
          };
    }
    if (!hasDraft) return rule;
    const actions = rule.actions.filter(
      (a) => a.kind !== "mail.draftReply" || a.target,
    );
    if (
      !actions.length ||
      rule.actions.some(
        (a) => a.kind === "mail.draftReply" && !a.target && !a.threadDraft,
      ) ||
      rule.actions.at(-1)?.kind !== "mail.draftReply"
    ) {
      throw new SafeError(
        "This automation has a custom draft or later steps. Edit its actions in Tools → Automation.",
      );
    }
    return { ...rule, actions };
  });
  return saveWorkflowConfig(
    userId,
    saveWorkflows.parse({ ...book, domain: "mail", rules }),
  );
}
