// Inspect the rendered status line, never raw PTY bytes. A redraw can split
// the ID across packets or change just the last few characters on /resume.
const sessionLabel = /^ {2}[\w. -]+[·•]\s+([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\s*$/i;

// Codex also emits the session ID as an OSC window title. This remains
// visible to the host even when the user narrows the CLI to a few columns.
// Some builds ellipsize the title. Only the daemon can resolve a prefix.
export function sessionTitlePrefix(title) {
  return title.trim().match(/^([\da-f]{8}(?:-[\da-f]{4}){3}-(?:[\da-f]{12}|[\da-f]{1,11}(?=\.\.\.|…)))(?:\.\.\.|…)?$/i)?.[1]?.toLowerCase();
}

export function terminalSessionId(terminal) {
  const buffer = terminal.buffer.active;
  const cursor = buffer.baseY + buffer.cursorY;
  for (let row = cursor + 1; row < buffer.baseY + terminal.rows - 1; row++) {
    const divider = buffer.getLine(row)?.translateToString(true);
    if (!divider || divider.length < terminal.cols - 1 || !/^[─━]+$/u.test(divider))
      continue;
    const footer = buffer.getLine(row + 1)?.translateToString(true);
    return footer?.match(sessionLabel)?.[1]?.toLowerCase();
  }
}


// Codex may emit a new title while a previous daemon lookup is still pending.
// A late response must never move the panel back to its previous thread.
export function watchSession(terminal, {currentId, lookup, select, failed}) {
  let pending, retry;
  let disposed = false;
  let hasTitle = false;
  function observe(prefix) {
    if (!prefix || disposed) return;
    if (currentId()?.startsWith(prefix)) {
      clearTimeout(retry);
      pending = undefined;
      return;
    }
    if (pending?.prefix === prefix) return;
    clearTimeout(retry);
    const change = {prefix};
    pending = change;
    async function confirm(attempt) {
      let found;
      try {
        found = await lookup(prefix);
      } catch {
        // The terminal can paint before the daemon lists the new thread.
      }
      if (disposed || change !== pending) return;
      if (found?.id?.startsWith(prefix)) {
        pending = undefined;
        if (currentId() !== found.id) select(found);
      } else if (attempt < 5) {
        retry = setTimeout(() => confirm(attempt + 1), 100 * 2 ** attempt);
      } else {
        pending = undefined;
        failed();
      }
    }
    confirm(0);
  }
  const titles = terminal.onTitleChange(title => {
    const prefix = sessionTitlePrefix(title);
    if (!prefix) return;
    hasTitle = true;
    observe(prefix);
  });
  // Older CLIs only expose the ID in their status line.
  const footer = terminal.onWriteParsed(() => {
    if (!hasTitle) observe(terminalSessionId(terminal));
  });
  return () => {
    disposed = true;
    clearTimeout(retry);
    titles.dispose();
    footer.dispose();
  };
}
