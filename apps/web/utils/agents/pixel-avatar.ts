// Panel background, pixel ink, light panel, and two stronger list shades.
// Keep large editor surfaces subdued and opaque for xterm.
const colors = [
  ["#131E2E", "#92C5FF", "#DAE9FF", "#101E36", "#192E4B"],
  ["#221B2F", "#D1AEFF", "#EEE5FF", "#291A39", "#38264A"],
  ["#12201E", "#70DBC2", "#D9ECE9", "#102924", "#153830"],
  ["#2A191C", "#FFA8A1", "#FBE2E6", "#35181B", "#462325"],
  ["#241927", "#F4AEEC", "#F1E2F6", "#331933", "#432541"],
  ["#2A1B12", "#FFB478", "#FAE5D8", "#371E12", "#492B19"],
  ["#191C2C", "#B6B5FF", "#E1E6FD", "#1C1D39", "#282B4B"],
  ["#152227", "#8AD9EC", "#DDEEF5", "#10292E", "#163740"],
  ["#1D2013", "#C7DB80", "#E7EBDA", "#222811", "#30371C"],
  ["#191F25", "#BDCCE7", "#E2EAF2", "#1C232C", "#293340"],
  ["#13221A", "#8DE2A6", "#DBEEE3", "#132A1B", "#1B3926"],
  ["#291F13", "#F4CC78", "#F8EADA", "#32240F", "#423319"],
  ["#281721", "#F49CC9", "#F8DFED", "#351625", "#462136"],
  ["#131F29", "#83D1FF", "#DAEAF8", "#0F2534", "#123547"],
] as const;

// Codex assigns a random ID to the conversation. Hash the entire ID because
// adjacent UUIDs can share a timestamp. An explicit choice replaces only the seed.
export function pixelAvatar(id: string, view: "panel" | "list" = "panel") {
  let hash = 2_166_136_261;
  for (const char of id)
    hash = Math.imul(hash ^ char.charCodeAt(0), 16_777_619);
  const [panel, foreground, lightBackground, deep, soft] =
    colors[(hash >>> 16) % colors.length];
  // Same-hue portraits can differ without changing when the list is filtered.
  const background = view === "panel" ? panel : hash & (1 << 10) ? soft : deep;
  let path = "";
  for (let y = 0; y < 5; y++) {
    const bits = (hash >>> (3 * y)) & 7;
    // Keep both colors on the outside rows, even for sparse or solid seeds.
    const row = y === 0 || y === 4 ? Math.min(6, Math.max(1, bits)) : bits;
    for (let x = 0; x < 5; x++) {
      if (row & (1 << Math.min(x, 4 - x))) path += `M${x + 1} ${y + 1}h1v1h-1z`;
    }
  }
  return { background, foreground, lightBackground, path };
}

export type ConversationAvatar = ReturnType<typeof pixelAvatar>;
