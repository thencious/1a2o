export function networkHue(network: string) {
  const value = network.trim().toLowerCase();
  if (value.includes("whatsapp")) return 135;
  if (value.includes("wechat")) return 105;
  if (value.includes("discord")) return 260;
  if (value.includes("linkedin")) return 220;
  if (value === "x" || value.includes("twitter")) return 207;
  if (value === "line") return 115;
  if (value === "instagram") return 330;
  if (value === "messenger") return 233;
  if (value === "slack") return 305;
  if (value === "telegram" || value === "groupme") return 197;
  if (value === "reddit") return 17;
  if (value === "google chat" || value === "google voice") return 155;
  if (value === "tumblr") return 211;
  return 45;
}
export function networkName(network: string) {
  const value = network.trim().toLowerCase();
  if (value === "x" || value.includes("twitter")) return "X";
  if (["google messages", "googlemessages", "gmessages", "sms"].includes(value))
    return "SMS";
  if (value.startsWith("beeper")) return "Beeper";
  return network;
}
export function networkColor(
  network: string,
  saturation: number,
  lightness: number,
) {
  return `hsl(${networkHue(network)} ${networkName(network) === "SMS" ? 0 : saturation}% ${lightness}%)`;
}
export function networkText(network: string) {
  return `light-dark(${networkColor(network, 55, 24)}, ${networkColor(network, 50, 80)})`;
}

export function networkBadge(network: string, selected = false) {
  return {
    color: networkText(network),
    backgroundColor: `light-dark(${networkColor(network, 43, 85)}, ${networkColor(network, 22, 22)})`,
    boxShadow: selected
      ? `inset 0 0 0 1px ${networkColor(network, 50, 55)}`
      : undefined,
  };
}
