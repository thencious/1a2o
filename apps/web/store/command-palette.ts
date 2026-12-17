import { atom } from "jotai";

// Keyboard shortcuts and menu actions share one dialog. Switching to
// feedback or help closes the palette and its focus trap in the same update.
export const commandDialogAtom = atom<
  "root" | "snooze" | "shortcuts" | "feedback" | null
>(null);
export const commandDialogOpenAtom = atom(
  (get) => get(commandDialogAtom) !== null,
);

export type MailCommandContext = {
  actions: {
    archive: () => void;
    moveToInbox?: () => void;
    forward?: () => void;
    label?: () => void;
    star?: () => void;
    markRead?: () => void;
    markSpam?: () => void;
    markUnread?: () => void;
    move?: () => void;
    openExternal?: () => void;
    snooze?: (until: Date) => void;
    translate?: () => void;
    comment?: () => void;
    trash?: () => void;
  };
  allStarred?: boolean;
  hasRead: boolean;
  hasUnread: boolean;
  openExternalLabel?: string;
  target?: { emailAccountId: string; threadId: string };
  targetCount: number;
};

export type SenderCommandContext = {
  emailAccountId: string;
  isAutoArchived: boolean;
  isAutoArchiveDisabled: boolean;
  isUnsubscribeDisabled: boolean;
  unsubscribeLabel: string;
  threadId: string;
  toggleAutoArchive: () => void;
  unsubscribe: () => void;
};

/**
 * The active mail list owns its selection state and actions. This bridge lets
 * the app-wide palette consume them without duplicating that state.
 */
export const mailCommandContextAtom = atom<MailCommandContext | null>(null);
export const canSnoozeAtom = atom((get) =>
  Boolean(get(mailCommandContextAtom)?.actions.snooze),
);

/** Sender actions are resolved inside the active target's account provider. */
export const senderCommandContextAtom = atom<SenderCommandContext | null>(null);
