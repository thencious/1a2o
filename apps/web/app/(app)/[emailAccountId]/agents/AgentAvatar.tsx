import { memo, useMemo } from "react";
import { useLocalStorage } from "usehooks-ts";
import { useTheme } from "next-themes";

import {
  pixelAvatar,
  type ConversationAvatar,
} from "@/utils/agents/pixel-avatar";
export { pixelAvatar, type ConversationAvatar };

export function agentSurface(
  avatar: ConversationAvatar | null,
  light: boolean,
) {
  return light
    ? (avatar?.lightBackground ?? "#e7e7e7")
    : (avatar?.background ?? "#171717");
}

export function nextAvatarSeed(previous: ConversationAvatar) {
  for (;;) {
    const seed = crypto.randomUUID();
    const next = pixelAvatar(seed);
    if (next.background !== previous.background && next.path !== previous.path)
      return seed;
  }
}

type PictureSeeds = Record<string, string>;

export type AgentPictures = ReturnType<typeof useAgentPictures>;

export function useAgentPictures() {
  const { resolvedTheme } = useTheme();
  const light = resolvedTheme === "light";
  // Only overridden thread IDs need storing. Both pickers and all open panels
  // resolve them here, including another panel showing the same thread.
  const [seeds, setSeeds] = useLocalStorage<PictureSeeds>(
    "1a2o.agent-pictures.v1",
    {},
  );
  return useMemo(
    () => ({
      light,
      surface: (avatar: ConversationAvatar | null) =>
        agentSurface(avatar, light),
      get: (id: string, view?: "panel" | "list") =>
        pixelAvatar(seeds[id] || id, view),
      change: (id: string) =>
        setSeeds((current: PictureSeeds) => ({
          ...current,
          [id]: nextAvatarSeed(pixelAvatar(current[id] || id)),
        })),
      reset: (id: string) =>
        setSeeds((current: PictureSeeds) => {
          const updated = { ...current };
          delete updated[id];
          return updated;
        }),
      customized: (id: string) => !!seeds[id],
    }),
    [seeds, setSeeds, light],
  );
}

export const AgentAvatar = memo(function AgentAvatar({
  avatar: { background, foreground, path },
  size = 21,
}: {
  avatar: ConversationAvatar;
  size?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      data-agent-avatar=""
      className="pointer-events-none shrink-0"
      width={size}
      height={size}
      viewBox="0 0 7 7"
    >
      <rect width="7" height="7" rx="1" fill={background} />
      <path fill={foreground} d={path} shapeRendering="crispEdges" />
    </svg>
  );
});
