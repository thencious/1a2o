import type { SlackAdapter } from "@chat-adapter/slack";
import type { TeamsAdapter } from "@chat-adapter/teams";
import type { TelegramAdapter } from "@chat-adapter/telegram";
import type { Adapter } from "chat";
import { env } from "@/env";
import { isTeamsBotConfigured } from "@/utils/messaging/chat-sdk/teams-config";

const loadAdapter = {
  slack: () => import("@chat-adapter/slack"),
  teams: () => import("@chat-adapter/teams"),
  telegram: () => import("@chat-adapter/telegram"),
};

export type MessagingAdapters = {
  slack?: SlackAdapter;
  teams?: TeamsAdapter;
  telegram?: TelegramAdapter;
};

type MessagingAdapterRegistry = {
  adapters: Record<string, Adapter>;
  typedAdapters: MessagingAdapters;
};

declare global {
  var inboxZeroMessagingAdapterRegistry:
    | Promise<MessagingAdapterRegistry>
    | undefined;
}

// A first workspace action can touch all notification modules. Do not load
// bot SDKs until a configured connection is actually needed. Concurrent
// webhooks share the same initialization and a transient failure can retry.
export function getMessagingAdapterRegistry() {
  global.inboxZeroMessagingAdapterRegistry ??=
    createMessagingAdapterRegistry().catch((error) => {
      global.inboxZeroMessagingAdapterRegistry = undefined;
      throw error;
    });
  return global.inboxZeroMessagingAdapterRegistry;
}

async function createMessagingAdapterRegistry(): Promise<MessagingAdapterRegistry> {
  const [slack, teams, telegram] = await Promise.all([
    initSlack(),
    initTeams(),
    initTelegram(),
  ]);
  const typedAdapters: MessagingAdapters = {};
  if (slack) typedAdapters.slack = slack;
  if (teams) typedAdapters.teams = teams;
  if (telegram) typedAdapters.telegram = telegram;

  if (!Object.keys(typedAdapters).length) {
    throw new Error(
      "No messaging adapters configured. Configure Slack, Teams, or Telegram credentials.",
    );
  }
  return { adapters: typedAdapters, typedAdapters };
}

async function initSlack() {
  if (!env.SLACK_SIGNING_SECRET) return;
  const { createSlackAdapter } = await loadAdapter.slack();
  return createSlackAdapter({
    signingSecret: env.SLACK_SIGNING_SECRET,
    ...(env.SLACK_CLIENT_ID && env.SLACK_CLIENT_SECRET
      ? { clientId: env.SLACK_CLIENT_ID, clientSecret: env.SLACK_CLIENT_SECRET }
      : {}),
  });
}

async function initTeams() {
  if (!isTeamsBotConfigured()) return;
  const { createTeamsAdapter } = await loadAdapter.teams();
  return createTeamsAdapter({
    appId: env.TEAMS_BOT_APP_ID,
    appPassword: env.TEAMS_BOT_APP_PASSWORD,
    appTenantId: env.TEAMS_BOT_APP_TENANT_ID,
    appType: "SingleTenant",
  });
}

async function initTelegram() {
  if (!env.TELEGRAM_BOT_TOKEN) return;
  const { createTelegramAdapter } = await loadAdapter.telegram();
  return createTelegramAdapter({
    botToken: env.TELEGRAM_BOT_TOKEN,
    secretToken: env.TELEGRAM_BOT_SECRET_TOKEN,
  });
}
