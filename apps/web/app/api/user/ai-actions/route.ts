import { NextResponse } from "next/server";
import { z } from "zod";
import { withAuth } from "@/utils/middleware";
import {
  actions,
  actionGroups,
  isActionGroup,
  isVoiceAction,
  type ActionGroup,
  type ActionRoute,
} from "@/utils/ai-routing/catalog";
import { readActionRoute, saveActionRoutes } from "@/utils/ai-routing/store";
import prisma from "@/utils/prisma";
import { textActionRoute } from "@/utils/ai-routing/text-route";
import { voiceActionRoute } from "@/utils/voice/runtime";
import {
  DEFAULT_OPENAI_STT_MODEL,
  DEFAULT_OPENAI_TTS_MODEL,
  DEFAULT_OPENAI_LIVE_MODEL,
} from "@/utils/voice/limits";
import { chatGPTStatus } from "@/utils/chatgpt/service";

const model = z
  .string()
  .max(180)
  .regex(/^[a-zA-Z0-9][\w.:/-]*$/);
const route = z.union([
  z.object({ provider: z.enum(["off", "free", "agents"]) }),
  z.object({
    provider: z.enum(["openrouter", "chatgpt", "openai-audio", "groq-audio"]),
    model,
  }),
]);
const update = z.union([
  z.object({ action: z.string().refine((key) => actions.has(key)), route }),
  z.object({
    section: z.preprocess(
      (section) =>
        section === "Mail and rules" ? "Mail and automation" : section,
      z.custom<ActionGroup>(
        (value) => typeof value === "string" && isActionGroup(value),
      ),
    ),
    route: z.union([
      route,
      z.object({
        provider: z.literal("openai-audio"),
        model: z.undefined().optional(),
      }),
    ]),
  }),
]);
const openAiAudioModel = {
  "Voice dictation": DEFAULT_OPENAI_STT_MODEL,
  "Spoken reply": DEFAULT_OPENAI_TTS_MODEL,
  "Live voice": DEFAULT_OPENAI_LIVE_MODEL,
};
export const GET = withAuth("ai-actions/get", async (req) => {
  const userId = req.auth.userId;
  const userAi = await prisma.user.findUnique({
    where: { id: userId },
    select: { aiApiKey: true, aiProvider: true, aiModel: true },
  });
  const rows = await Promise.all(
    [...actions.keys()].map(
      async (key) =>
        [
          key,
          isVoiceAction(key)
            ? await voiceActionRoute(userId, key, userAi)
            : await textActionRoute(userId, key),
        ] as const,
    ),
  );
  return NextResponse.json(
    {
      routes: Object.fromEntries(rows.filter(([, value]) => value)),
      agents:
        process.env.LOCAL_AGENTS_ENABLED === "true" &&
        process.env.LOCAL_AGENTS_OWNER_ID === userId,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
});
export const POST = withAuth("ai-actions/save", async (req) => {
  const result = update.safeParse(await req.json());
  if (!result.success)
    return NextResponse.json(
      { error: "Choose a valid action and model." },
      { status: 400 },
    );
  const input = result.data;
  const { route } = input;
  const selected =
    "action" in input
      ? [input.action]
      : Object.keys(actionGroups[input.section]);

  const userId = req.auth.userId;
  const audio =
    route.provider === "off" ||
    route.provider === "openai-audio" ||
    route.provider === "groq-audio";
  if (
    selected.some(
      (action) =>
        audio !== isVoiceAction(action) ||
        (route.provider === "groq-audio" && action !== "Voice dictation"),
    ) ||
    ("section" in input &&
      input.section === "Voice" &&
      route.provider === "openai-audio" &&
      route.model !== undefined)
  )
    return NextResponse.json(
      { error: "Choose a provider that supports this action." },
      { status: 400 },
    );
  if (
    route.provider === "agents" &&
    (process.env.LOCAL_AGENTS_ENABLED !== "true" ||
      process.env.LOCAL_AGENTS_OWNER_ID !== userId)
  )
    return NextResponse.json(
      { error: "Agents is unavailable on this installation." },
      { status: 400 },
    );
  if (route.provider === "chatgpt") {
    const account = await chatGPTStatus(userId);
    if (
      !account.connected ||
      !account.models.some((model) => model.id === route.model)
    )
      return NextResponse.json(
        { error: "Sign in and choose an available ChatGPT model." },
        { status: 400 },
      );
  }
  const entries = await Promise.all(
    selected.map(async (action): Promise<[string, ActionRoute]> => {
      if (route.provider === "openai-audio" && route.model === undefined) {
        const previous = await readActionRoute(userId, action);
        const model =
          previous?.provider === "openai-audio" && previous.model
            ? previous.model
            : openAiAudioModel[action as keyof typeof openAiAudioModel];
        return [action, { provider: "openai-audio", model }];
      }
      return [action, route as ActionRoute];
    }),
  );
  const routes = Object.fromEntries(entries);
  await saveActionRoutes(userId, routes);
  return NextResponse.json({ routes });
});
