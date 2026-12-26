import type { CSSProperties } from "react";
import type { Conversation } from "@/utils/beeper/types";
import { networkName, networkHue as hue } from "@/utils/beeper/network";

export function conversationGradient(
  members: Conversation[],
  sendingNetwork: string,
): string {
  const selected = networkName(sendingNetwork);
  const networks = [
    ...new Set(members.map((member) => networkName(member.network))),
  ].filter((network) => network !== selected);
  networks.push(selected);
  const colors = networks.map(
    (network) =>
      `hsl(${hue(network)} ${chroma(network)} var(--conversation-l))`,
  );
  if (colors.length === 1) colors.push(colors[0]);
  return `linear-gradient(to bottom, ${colors.join(", ")})`;
}

export function conversationTheme(network: string): CSSProperties {
  return {
    "--ui-hue": hue(network),
    "--ui-chroma": chroma(network),
  } as CSSProperties;
}

function chroma(network: string) {
  return networkName(network) === "SMS" ? "0%" : "var(--conversation-chroma)";
}
