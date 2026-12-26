export function nonemptyLines(text: string) {
  return text.split(/\r?\n/).filter((line) => line.trim());
}

// Take the latest lines of a chronological chat without losing the sender,
// timestamp or message boundary when the cutoff falls inside a message.
export function recentChatLines<T extends { text: string }>(
  messages: readonly T[],
  limit: number,
) {
  let remaining = limit;
  const entries: T[] = [];
  for (let i = messages.length - 1; i >= 0 && remaining > 0; i--) {
    const message = messages[i];
    const lines = nonemptyLines(message.text).slice(-remaining);
    if (!lines.length) continue;
    entries.push({ ...message, text: lines.join("\n") });
    remaining -= lines.length;
  }
  return { entries: entries.reverse(), full: remaining === 0 };
}
