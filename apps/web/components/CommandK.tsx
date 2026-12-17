"use client";

import dynamic from "next/dynamic";
import { useAtom, useAtomValue } from "jotai";
import { commandDialogAtom, canSnoozeAtom } from "@/store/command-palette";
import { isThreadStarred } from "@/app/(app)/[emailAccountId]/mail/star-state";
import { useComposeModal } from "@/providers/ComposeModalProvider";
import { useDisplayedEmail } from "@/hooks/useDisplayedEmail";
import { useAccount } from "@/providers/EmailAccountProvider";
import { ShortcutsProvider } from "@/lib/shortcuts/ShortcutsProvider";
import { useShortcuts } from "@/lib/shortcuts/useShortcuts";
import {
  MAIL_SHORTCUT_SCOPES,
  type ShortcutHandlers,
} from "@/lib/shortcuts/registry";
import { useThread } from "@/hooks/useThread";
import { useOptionalMailClient } from "@inboxzero/mail-react/MailEngineProvider";
import { mutationPayloadToChange } from "@/utils/mail-engine/mutation-change";
import { submitConversationChange } from "@/utils/mail-engine/submit-conversations";
import { admissionRejectionCopy } from "@/utils/mail-engine/admission-notice";
import { toastError } from "@/components/Toast";

const CommandMenu = dynamic(() =>
  import("./CommandMenu").then((m) => m.CommandMenu),
);
const ShortcutsDialog = dynamic(() =>
  import("@/app/(app)/[emailAccountId]/mail/ShortcutsDialog").then(
    (m) => m.ShortcutsDialog,
  ),
);
const FeedbackDialog = dynamic(() =>
  import("./FeedbackDialog").then((m) => m.FeedbackDialog),
);

// Mounted app-wide. It enables the mail scope everywhere so the side-panel email
// viewer keeps its triage keys on any page. That doesn't collide with the mail
// route's own bindings: these handlers are only defined when the side panel has a
// thread (`side-panel-thread-id`), which the mail list never sets — and the mail
// screen in turn stands down while the side panel is open.
export function CommandK({ feedbackEnabled }: { feedbackEnabled: boolean }) {
  return (
    <ShortcutsProvider scopes={MAIL_SHORTCUT_SCOPES}>
      <WorkspaceShortcuts feedbackEnabled={feedbackEnabled} />
    </ShortcutsProvider>
  );
}

function WorkspaceShortcuts({ feedbackEnabled }: { feedbackEnabled: boolean }) {
  const [dialog, setDialog] = useAtom(commandDialogAtom);
  const canSnooze = useAtomValue(canSnoozeAtom);
  const { emailAccountId } = useAccount();
  const client = useOptionalMailClient();
  const { threadId, showEmail } = useDisplayedEmail();
  const { data: displayedThread, isLoading: isDisplayedThreadLoading } =
    useThread({ id: threadId });
  const { onOpen: onOpenComposeModal } = useComposeModal();

  const shortcutHandlers: ShortcutHandlers = {
    commandPalette: () => setDialog((current) => (current ? null : "root")),
    compose: onOpenComposeModal,
    help: () => setDialog("shortcuts"),
    archive: threadId ? () => changeThread("archive") : undefined,
    star: threadId ? () => changeThread("star") : undefined,
    forward:
      threadId && displayedThread?.thread.id === threadId
        ? () => {
            const messageId = displayedThread.thread.messages.at(-1)?.id;
            if (!messageId) return;
            showEmail({
              threadId,
              autoOpenForwardForMessageId: messageId,
              showReplyButton: true,
            });
          }
        : undefined,

    snooze: !threadId && canSnooze ? () => setDialog("snooze") : undefined,
    backToList: dialog || !threadId ? undefined : () => showEmail(null),
  };
  useShortcuts(shortcutHandlers);
  const close = () =>
    setDialog((current) => (current === dialog ? null : current));
  switch (dialog) {
    case null:
      return null;
    case "feedback":
      return feedbackEnabled ? <FeedbackDialog onClose={close} /> : null;
    case "shortcuts":
      return <ShortcutsDialog onClose={close} />;
    default:
      return (
        <CommandMenu
          key={dialog}
          initialPage={dialog}
          feedbackEnabled={feedbackEnabled}
          shortcutHandlers={shortcutHandlers}
          sidePanelOpen={Boolean(threadId)}
        />
      );
  }

  async function changeThread(action: "archive" | "star") {
    if (!threadId || displayedThread?.thread.id !== threadId) {
      toastError({
        description: isDisplayedThreadLoading
          ? "Email is still loading"
          : "Email is unavailable",
      });
      return;
    }
    const fallback =
      action === "archive"
        ? "Couldn't queue archiving this email"
        : "Couldn’t update the star for this email";
    try {
      const change = mutationPayloadToChange(
        action === "archive"
          ? { kind: "archive" }
          : {
              kind: "set_starred_state",
              starred: !isThreadStarred(displayedThread.thread.messages),
            },
      );
      if (!client || !change) throw new Error("Mail engine is unavailable");
      const { admission } = await submitConversationChange({
        accountId: emailAccountId,
        change,
        client,
        conversationId: threadId,
      });
      if (admission.status === "rejected") {
        toastError({
          description: admissionRejectionCopy(admission.code) ?? fallback,
        });
        return;
      }
      if (action === "archive") showEmail(null);
    } catch {
      toastError({ description: fallback });
    }
  }
}
