import "server-only";
import { getAccountRecoveryAction } from "./recovery-action";
import prisma from "@/utils/prisma";
import {
  ACCOUNT_DISCONNECTED_ERROR_TYPE,
  CALENDAR_DISCONNECTED_ERROR_TYPE,
} from "@/utils/config";
import { calendarSettingsPath } from "@/utils/calendar/settings-path";

type Warning = {
  message: string;
  timestamp: string;
  actionUrl: string;
  actionLabel: string;
  affectedMailboxes?: { id: string; actionUrl: string; actionLabel: string }[];
};

export async function readConnectionWarnings(
  userId: string,
  lastMailboxError?: { message: string; actionUrl?: string },
) {
  const [mailboxes, calendars] = await Promise.all([
    prisma.emailAccount.findMany({
      where: {
        userId,
        account: {
          OR: [{ disconnectedAt: { not: null } }, { refresh_token: null }],
        },
      },
      select: {
        id: true,
        email: true,
        account: {
          select: { provider: true, disconnectedAt: true, updatedAt: true },
        },
      },
      orderBy: { email: "asc" },
    }),
    prisma.calendarConnection.findMany({
      where: { emailAccount: { userId } },
      select: {
        email: true,
        emailAccountId: true,
        provider: true,
        isConnected: true,
        updatedAt: true,
        emailAccount: {
          select: { email: true, account: { select: { provider: true } } },
        },
      },
      orderBy: { updatedAt: "desc" },
    }),
  ]);
  const warnings: Record<string, Warning> = {};
  const identity = (entry: { provider: string; email: string }) =>
    JSON.stringify([entry.provider, entry.email.trim().toLowerCase()]);
  const available = new Set(
    calendars.filter((c) => c.isConnected).map(identity),
  );
  const reconnect = new Map(
    mailboxes.map((m) => [
      m.id,
      {
        id: m.id,
        email: m.email,
        updatedAt: m.account.disconnectedAt ?? m.account.updatedAt,
      },
    ]),
  );
  const owners = new Map(
    mailboxes.map((m) => [
      identity({ email: m.email, provider: m.account.provider }),
      m.id,
    ]),
  );
  for (const c of calendars)
    owners.set(
      identity({
        email: c.emailAccount.email,
        provider: c.emailAccount.account.provider,
      }),
      c.emailAccountId,
    );
  // A calendar can have been linked under a different mailbox, even if its
  // own mailbox has never opened Calendar.
  const unresolved = calendars.filter(
    (c) => !available.has(identity(c)) && !owners.has(identity(c)),
  );
  if (unresolved.length) {
    const matches = await prisma.emailAccount.findMany({
      where: {
        userId,
        OR: unresolved.map((c) => ({
          email: { equals: c.email, mode: "insensitive" as const },
          account: { provider: c.provider },
        })),
      },
      select: {
        id: true,
        email: true,
        account: { select: { provider: true } },
      },
    });
    for (const m of matches)
      owners.set(
        identity({ email: m.email, provider: m.account.provider }),
        m.id,
      );
  }
  const broken = new Map<string, (typeof calendars)[number]>();
  for (const c of calendars) {
    const key = identity(c);
    if (available.has(key)) continue;
    const owner = owners.get(key);
    if (!owner) broken.set(key, c);
    else if (!reconnect.has(owner))
      reconnect.set(owner, {
        id: owner,
        email: c.email,
        updatedAt: c.updatedAt,
      });
  }
  const hasCalendarOnly = reconnect.size > mailboxes.length;
  const accounts = Array.from(reconnect.values());
  const mailbox = accounts[0];
  if (mailbox) {
    const affectedMailboxes = accounts.map(({ id }) => ({
      id,
      ...getAccountRecoveryAction(id),
    }));
    const { actionUrl, actionLabel } = affectedMailboxes[0];
    const matchingMessage =
      lastMailboxError?.actionUrl === actionUrl ||
      lastMailboxError?.message.includes(mailbox.email);
    warnings[ACCOUNT_DISCONNECTED_ERROR_TYPE] = {
      affectedMailboxes,
      message:
        accounts.length > 1
          ? `${accounts.length} ${hasCalendarOnly ? "accounts" : "mailboxes"} need to reconnect.`
          : hasCalendarOnly
            ? `${mailbox.email} needs to reconnect to resume calendar sync.`
            : matchingMessage && lastMailboxError
              ? lastMailboxError.message
              : `${mailbox.email} needs to reconnect to resume mail sync.`,
      timestamp: mailbox.updatedAt.toISOString(),
      actionUrl: accounts.length > 1 ? "/accounts" : actionUrl,
      actionLabel: accounts.length > 1 ? "Manage accounts" : actionLabel,
    };
  }

  const calendar = broken.values().next().value;
  if (calendar) {
    warnings[CALENDAR_DISCONNECTED_ERROR_TYPE] = {
      message:
        broken.size > 1
          ? `${broken.size} calendar accounts need to reconnect.`
          : `${calendar.email} needs to reconnect to resume calendar sync.`,
      timestamp: calendar.updatedAt.toISOString(),
      actionUrl: calendarSettingsPath(
        broken.size === 1 ? calendar.emailAccountId : undefined,
      ),
      actionLabel: "Calendar settings",
    };
  }
  return warnings;
}
