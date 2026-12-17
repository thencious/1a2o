import type { ActionRoute, VoiceRoute } from "@/utils/ai-routing/catalog";
import {
  DEFAULT_GROQ_STT_MODEL,
  DEFAULT_OPENAI_STT_MODEL,
  DEFAULT_OPENAI_TTS_MODEL,
  DEFAULT_OPENAI_LIVE_MODEL,
} from "./limits";
import { readActionRoute } from "@/utils/ai-routing/store";
import { env } from "@/env";
import type { UserAIFields } from "@/utils/llms/types";
import {
  createVoiceProvider,
  resolveVoiceRuntime,
  toVoiceStatus,
} from "@/utils/voice/factory";

export function getVoiceRuntime(userAi?: UserAIFields | null) {
  return resolveVoiceRuntime({
    env: {
      NEXT_PUBLIC_VOICE_ENABLED: env.NEXT_PUBLIC_VOICE_ENABLED,
      VOICE_PROVIDER: env.VOICE_PROVIDER,
      VOICE_STT_MODEL: env.VOICE_STT_MODEL,
      VOICE_TTS_MODEL: env.VOICE_TTS_MODEL,
      VOICE_TTS_VOICE: env.VOICE_TTS_VOICE,
      VOICE_LIVE_MODEL: env.VOICE_LIVE_MODEL,
      VOICE_LIVE_VOICE: env.VOICE_LIVE_VOICE,
      OPENAI_API_KEY: env.OPENAI_API_KEY,
      GROQ_API_KEY: env.GROQ_API_KEY,
    },
    userAi,
  });
}

export async function actionVoiceRuntime(
  userId: string,
  action: string,
  userAi: UserAIFields | null | undefined,
) {
  return applyVoiceRoute(
    getVoiceRuntime(userAi),
    action,
    await readActionRoute(userId, action),
  );
}

function applyVoiceRoute(
  runtime: ReturnType<typeof getVoiceRuntime>,
  action: string,
  route?: ActionRoute,
) {
  if (route?.provider === "off")
    return { ...runtime, enabled: false, providerId: null };
  if (route?.provider !== "openai-audio" && route?.provider !== "groq-audio")
    return runtime;
  const providerId = route.provider === "openai-audio" ? "openai" : "groq";
  return {
    ...runtime,
    providerId: providerId as "openai" | "groq",
    enabled:
      env.NEXT_PUBLIC_VOICE_ENABLED !== false &&
      !!(providerId === "openai" ? runtime.openaiApiKey : runtime.groqApiKey),
    [action === "Voice dictation"
      ? "sttModel"
      : action === "Spoken reply"
        ? "ttsModel"
        : "liveModel"]: route.model || undefined,
  };
}
export function getVoiceStatus(userAi?: UserAIFields | null) {
  return toVoiceStatus(getVoiceRuntime(userAi));
}

export function getConfiguredVoiceProvider(userAi?: UserAIFields | null) {
  return createVoiceProvider(getVoiceRuntime(userAi));
}

export async function voiceActionRoute(
  userId: string,
  action: string,
  userAi?: UserAIFields | null,
): Promise<VoiceRoute | { provider: "off" }> {
  const saved = await readActionRoute(userId, action);
  if (saved?.provider === "off") return saved;
  const runtime = applyVoiceRoute(getVoiceRuntime(userAi), action, saved);
  const provider =
    saved?.provider === "groq-audio" || saved?.provider === "openai-audio"
      ? saved.provider
      : runtime.enabled &&
          (runtime.providerId === "openai" ||
            (runtime.providerId === "groq" && action === "Voice dictation"))
        ? runtime.providerId === "groq"
          ? "groq-audio"
          : "openai-audio"
        : null;
  if (!provider) return { provider: "off" };
  return { provider, model: voiceUsage(runtime, action).model };
}

export function voiceUsage(
  runtime: ReturnType<typeof getVoiceRuntime>,
  action: string,
) {
  const type =
    runtime.providerId === "groq"
      ? ("groq-audio" as const)
      : ("openai-audio" as const);
  const model =
    action === "Voice dictation"
      ? runtime.sttModel ||
        (type === "groq-audio"
          ? DEFAULT_GROQ_STT_MODEL
          : DEFAULT_OPENAI_STT_MODEL)
      : action === "Spoken reply"
        ? runtime.ttsModel || DEFAULT_OPENAI_TTS_MODEL
        : runtime.liveModel || DEFAULT_OPENAI_LIVE_MODEL;
  return { type, model, feature: action };
}
