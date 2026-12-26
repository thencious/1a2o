// Portrait background, pixel ink and the matching light surface. Pair the
// surfaces by OKLab hue and chroma. xterm needs opaque RGB in both modes.
const colors = [
  ["#131E2E", "#92C5FF", "#DAE9FF"],
  ["#221B2F", "#D1AEFF", "#EEE5FF"],
  ["#12201E", "#70DBC2", "#D9ECE9"],
  ["#2A191C", "#FFA8A1", "#FBE2E6"],
  ["#241927", "#F4AEEC", "#F1E2F6"],
  ["#2A1B12", "#FFB478", "#FAE5D8"],
  ["#191C2C", "#B6B5FF", "#E1E6FD"],
  ["#152227", "#8AD9EC", "#DDEEF5"],
  ["#1D2013", "#C7DB80", "#E7EBDA"],
  ["#191F25", "#BDCCE7", "#E2EAF2"],
  ["#13221A", "#8DE2A6", "#DBEEE3"],
  ["#291F13", "#F4CC78", "#F8EADA"],
  ["#281721", "#F49CC9", "#F8DFED"],
  ["#131F29", "#83D1FF", "#DAEAF8"],
] as const;

// Codex assigns a random ID to the conversation. Hash the entire ID because
// adjacent UUIDs can share a timestamp. An explicit choice replaces only the seed.
export function pixelAvatar(id: string) {
  let hash = 2_166_136_261;
  for (const char of id)
    hash = Math.imul(hash ^ char.charCodeAt(0), 16_777_619);
  const [background, foreground, lightBackground] =
    colors[(hash >>> 16) % colors.length];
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
