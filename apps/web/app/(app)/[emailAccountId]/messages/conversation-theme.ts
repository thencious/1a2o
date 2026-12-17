import type { CSSProperties } from "react";
import type { Conversation } from "@/utils/beeper/types";
import {
  networkColor,
  networkName,
  networkHue as hue,
} from "@/utils/beeper/network";

export function conversationGradient(
  members: Conversation[],
  sendingNetwork: string,
): string {
  const selected = networkName(sendingNetwork);
  const networks = [
    ...new Set(members.map((member) => networkName(member.network))),
  ].filter((network) => network !== selected);
  networks.push(selected);
  const colors = networks.map((network) => networkColor(network, 18, 12));
  if (colors.length === 1) colors.push(colors[0]);
  return `linear-gradient(to bottom, ${colors.join(", ")})`;
}

export function conversationTheme(network: string): CSSProperties {
  const h = hue(network);
  const saturation = networkName(network) === "SMS" ? 0 : 18;
  return {
    "--background": `${h} ${saturation}% 12%`,
    "--muted": `${h} ${saturation * 0.75}% 19%`,
    "--border": `${h} ${saturation * 0.75}% 24%`,
    "--input": `${h} ${saturation * 0.75}% 24%`,
    "--accent": `${h} ${saturation * 0.75}% 22%`,
  } as CSSProperties;
}
