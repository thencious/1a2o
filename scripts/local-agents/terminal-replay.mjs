import { createRequire } from "node:module";

const require = createRequire(new URL("../../apps/web/package.json", import.meta.url));
const { Terminal } = require("@xterm/headless");
const { SerializeAddon } = require("@xterm/addon-serialize");

export function createTerminalReplay(cols, rows) {
  const terminal = new Terminal({ cols, rows, scrollback: 10_000, allowProposedApi: true });
  const serialize = new SerializeAddon();
  terminal.loadAddon(serialize);
  return {
    terminal,
    snapshot: () => ({
      type: "output",
      cols: terminal.cols,
      rows: terminal.rows,
      data: serialize.serialize(),
    }),
  };
}
