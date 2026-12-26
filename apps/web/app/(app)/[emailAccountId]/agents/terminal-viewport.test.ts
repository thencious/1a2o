import { Terminal } from "@xterm/headless";
import { expect, it } from "vitest";
import {
  readTerminalAnchor,
  terminalAnchorTop,
  terminalPlace,
  replayTerminalPlace,
} from "./terminal-viewport";

function write(terminal: Terminal, text: string) {
  return new Promise<void>((done) => terminal.write(text, done));
}

async function example() {
  const term = new Terminal({ cols: 32, rows: 6, allowProposedApi: true });
  await write(
    term,
    Array.from(
      { length: 35 },
      (_, i) =>
        `Line ${i.toString().padStart(2, "0")} · 界面 begins here and has more words and numbers. The end.`,
    ).join("\r\n"),
  );
  return term;
}

it("can remount on a saved CLI row without writing any terminal text to storage", async () => {
  const original = await example();
  expect(terminalPlace(original)).toBeUndefined();
  original.scrollToLine(24);
  const place = terminalPlace(original)!;
  expect(Object.values(place).every(Number.isInteger)).toBe(true);
  const resumed = await example();
  await write(resumed, "unseen output\r\n".repeat(40));
  const anchor = replayTerminalPlace(resumed, place);
  expect(terminalAnchorTop(resumed, anchor)).toBe(24);
  const initial = resumed.buffer.active
    .getLine(29)
    ?.translateToString(true)
    .trim();
  resumed.resize(18, 9);
  resumed.scrollToLine(terminalAnchorTop(resumed, anchor));
  const last = resumed.buffer.active.viewportY + resumed.rows - 1;
  expect(
    resumed.buffer.active.getLine(last)?.translateToString(true).trim(),
  ).toContain(initial!.slice(-4));
  original.dispose();
  resumed.dispose();
});

it("reopens a wrapped CLI line when the host now has a different width", async () => {
  const original = await example();
  original.scrollToLine(25);
  const place = terminalPlace(original)!;
  const live = readTerminalAnchor(original)!;
  const resumed = await example();
  for (const terminal of [original, resumed]) terminal.resize(55, 7);
  const restored = replayTerminalPlace(resumed, place);
  expect(terminalAnchorTop(resumed, restored)).toBe(
    terminalAnchorTop(original, live),
  );
  original.dispose();
  resumed.dispose();
});

it("keeps the same character of a wrapped line through multiple terminal shapes", async () => {
  const term = await example();
  expect(readTerminalAnchor(term)).toBeUndefined();
  term.scrollToLine(25);
  const buffer = term.buffer.active;
  const line = buffer
    .getLine(buffer.viewportY + term.rows - 1)!
    .translateToString(true)
    .trimEnd();
  const saved = readTerminalAnchor(term)!;
  expect(line).toContain("Line 10");
  for (const [cols, rows] of [
    [18, 9],
    [72, 5],
    [25, 11],
    [32, 6],
  ]) {
    term.resize(cols, rows);
    term.scrollToLine(terminalAnchorTop(term, saved));
    const end = buffer.viewportY + term.rows - 1;
    let start = end;
    while (start > 0 && buffer.getLine(start)?.isWrapped) start--;
    const prefix = Array.from({ length: end - start }, (_, i) =>
      buffer.getLine(start + i)!.translateToString(true),
    ).join("");
    expect(line.length).toBeGreaterThan(prefix.length);
    expect(prefix + buffer.getLine(end)!.translateToString(true)).toContain(
      line,
    );
  }
  expect(buffer.viewportY).toBe(25);
  term.dispose();
});

it("distinguishes repeated prefixes when a reconnect rewraps the output", async () => {
  const terminal = new Terminal({ cols: 32, rows: 6, allowProposedApi: true });
  const output = Array.from(
    { length: 40 },
    (_, i) => `Repeated output that wraps on narrow panels. Row ${i}.`,
  ).join("\r\n");
  await write(terminal, output);
  terminal.scrollToLine(15);
  const anchor = readTerminalAnchor(terminal)!;
  // The bottom is the first half of row 10, before its distinguishing number.
  anchor.marker?.dispose();
  terminal.reset();
  terminal.resize(80, 6);
  await write(terminal, output);
  terminal.scrollToLine(terminalAnchorTop(terminal, anchor));
  const buffer = terminal.buffer.active;
  expect(
    buffer
      .getLine(buffer.viewportY + terminal.rows - 1)
      ?.translateToString(true),
  ).toContain("Row 10.");
  terminal.dispose();
});

it("recovers the text on replay even when output was appended and prior lines have changed", async () => {
  const term = await example();
  term.scrollToLine(24);
  const position = readTerminalAnchor(term)!;
  term.reset();
  term.resize(60, 8);
  await write(
    term,
    "Added context\r\n" +
      "New context\r\n".repeat(6) +
      "Line 09 · 界面 begins here and has\r\n  more words and numbers. The end.\r\n" +
      "More output\r\n".repeat(100),
  );
  term.scrollToLine(terminalAnchorTop(term, position));
  const buffer = term.buffer.active;
  expect(
    buffer.getLine(buffer.viewportY + term.rows - 1)?.translateToString(true),
  ).toContain("The end.");
  term.dispose();
});

it("keeps blank rows below the last visible character and respects the live bottom", async () => {
  const term = await example();
  await write(
    term,
    `\r\nBottom of the answer\r\n\r\n\r\n${"next\r\n".repeat(10)}`,
  );
  term.scrollLines(-11);
  const position = readTerminalAnchor(term)!;
  term.resize(20, 10);
  term.scrollToLine(terminalAnchorTop(term, position));
  const buffer = term.buffer.active;
  expect(
    buffer.getLine(buffer.viewportY + term.rows - 3)?.translateToString(true),
  ).toBe("Bottom of the answer");
  expect(terminalAnchorTop(term, undefined)).toBe(buffer.baseY);
  term.dispose();
});
