import "server-only";
import { env } from "@/env";
import { readChatGPTAccount } from "@/utils/chatgpt/store";
import { actions, isVoiceAction, type TextActionRoute } from "./catalog";
import { readActionRoute } from "./store";

export async function textActionRoute(
  userId: string | undefined,
  action: string,
  useChatSelection = action === "assistant-chat",
): Promise<TextActionRoute | undefined> {
  if (!userId || !actions.has(action) || isVoiceAction(action)) return;
  const saved = await readActionRoute(userId, action);
  if (
    saved?.provider === "free" ||
    saved?.provider === "agents" ||
    saved?.provider === "openrouter" ||
    saved?.provider === "chatgpt"
  )
    return saved;
  if (useChatSelection && action === "assistant-chat") {
    const account = await readChatGPTAccount(userId);
    if (account?.enabled && account.model)
      return { provider: "chatgpt", model: account.model };
  }
  if (
    /^http:\/\/(?:127\.0\.0\.1|localhost):3010\/api\/v1\/?$/.test(
      env.OPENROUTER_BASE_URL ?? "",
    )
  )
    return { provider: "free" };
}
