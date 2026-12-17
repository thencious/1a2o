import { NextResponse } from "next/server";
import { withEmailAccount } from "@/utils/middleware";
import { getEmailAccountWithAi } from "@/utils/user/get";
import { toVoiceStatus } from "@/utils/voice/factory";
import { actionVoiceRuntime, getVoiceStatus } from "@/utils/voice/runtime";

export type GetVoiceStatusResponse = Awaited<ReturnType<typeof getData>>;

export const GET = withEmailAccount("voice/status", async (request) => {
  const { emailAccountId } = request.auth;
  const result = await getData({ emailAccountId });
  return NextResponse.json(result);
});

async function getData({ emailAccountId }: { emailAccountId: string }) {
  const user = await getEmailAccountWithAi({ emailAccountId });
  if (!user) return getVoiceStatus();
  const [stt, tts, live] = await Promise.all(
    ["Voice dictation", "Spoken reply", "Live voice"].map(async (action) =>
      toVoiceStatus(await actionVoiceRuntime(user.userId, action, user.user)),
    ),
  );
  return {
    ...stt,
    enabled: stt.enabled || tts.enabled || live.enabled,
    synthesize: tts.synthesize,
    ttsVoice: tts.ttsVoice,
    live: live.live,
    liveVoice: live.liveVoice,
  };
}
