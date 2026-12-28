import "server-only";
import { env } from "@/env";
import { readChatGPTAccount, type ChatGPTAccount } from "@/utils/chatgpt/store";
import { chatGPTStatus } from "@/utils/chatgpt/service";
import {
  actions,
  isVoiceAction,
  preferConnectedModel,
  type TextActionRoute,
} from "./catalog";
import { connectedCodex } from "./codex";
import { readActionRoute } from "./store";

export async function textActionRoute(
  userId: string | undefined,
  action: string,
  useChatSelection?: boolean,
): Promise<TextActionRoute | undefined> {
  if (!userId) return;
  return (await textRoutes(userId).resolve(action, useChatSelection)).route;
}

// One request-local snapshot for the settings list. Real invocations check
// connections afresh, and saved choices never depend on a recommended route.
export function textRoutes(userId: string) {
  let codexLookup: ReturnType<typeof connectedCodex> | undefined;
  let chatLookup: ReturnType<typeof readChatGPTAccount> | undefined;
  let newLogin: ReturnType<typeof chatGPTStatus> | undefined;
  function codex() {
    codexLookup ??= connectedCodex(userId);
    return codexLookup;
  }
  async function resolve(
    action: string,
    useChatSelection = action === "assistant-chat",
  ): Promise<{ route?: TextActionRoute; explicit?: boolean }> {
    if (!actions.has(action) || isVoiceAction(action)) return {};
    const saved = await readActionRoute(userId, action);
    if (
      saved?.provider === "free" ||
      saved?.provider === "agents" ||
      saved?.provider === "codex" ||
      saved?.provider === "openrouter" ||
      saved?.provider === "chatgpt"
    )
      return { route: saved, explicit: true };

    const complex = preferConnectedModel.has(action);
    if (complex && (await codex())) return { route: { provider: "codex" } };
    if (complex || (useChatSelection && action === "assistant-chat")) {
      chatLookup ??= readChatGPTAccount(userId);
      const account = await chatLookup;
      if (account?.enabled) {
        // Keep Chat's own model selection and reconnect behavior independent.
        if (!complex && account.model)
          return { route: { provider: "chatgpt", model: account.model } };
        if (complex && hasPlanAccess(account)) {
          if (!account.model) newLogin ??= chatGPTStatus(userId);
          const model = account.model ?? (await newLogin)?.model;
          if (model) return { route: { provider: "chatgpt", model } };
        }
      }
    }
    if (
      /^http:\/\/(?:127\.0\.0\.1|localhost):3010\/api\/v1\/?$/.test(
        env.OPENROUTER_BASE_URL ?? "",
      )
    )
      return { route: { provider: "free" } };
    return {};
  }
  return { codex, resolve };
}

function hasPlanAccess(account: ChatGPTAccount) {
  return (
    !!account.accessToken &&
    account.scopes.includes("chatgpt.tokens.use.direct") &&
    ((account.expiresAt ?? 0) > Date.now() + 60_000 ||
      !!(account.refreshToken && account.clientId))
  );
}
