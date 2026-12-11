import assert from "node:assert/strict";
import test from "node:test";
import { createTerminalReplay } from "./terminal-replay.mjs";

const write = (terminal, data) =>
  new Promise((done) => terminal.write(data, done));

test("terminal snapshots preserve scrollback after repeated live repaints", async () => {
  const { terminal, snapshot } = createTerminalReplay(180, 52);
  const output = Array.from({ length: 160 }, (_, i) => `Log line ${i + 1}\r\n`).join("");
  const repaint = `\x1b[1;1H${".".repeat(170)}`;
  try {
    await write(terminal, output);
    for (let i = 0; i < 12; i++) await write(terminal, repaint.repeat(1200));
    assert(repaint.length * 12 * 1200 > 2_000_000);
    const frame = snapshot();
    assert.equal(frame.cols, 180);
    assert.equal(frame.rows, 52);
    const restored = createTerminalReplay(frame.cols, frame.rows).terminal;
    try {
      await write(restored, frame.data);
      assert.equal(restored.buffer.active.baseY, terminal.buffer.active.baseY);
      assert.equal(restored.buffer.active.getLine(0)?.translateToString(true), "Log line 1");
    } finally {
      restored.dispose();
    }
  } finally {
    terminal.dispose();
  }
});
