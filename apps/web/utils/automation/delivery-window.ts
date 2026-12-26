// New automatic events have a short window. An admitted action can span
// multiple daily quota resets, up to the mailbox draft catch-up limit.
export const eventWindow = 86_400_000;
export const recoveryWindow = 14 * eventWindow;
