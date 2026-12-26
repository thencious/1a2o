import type { Terminal } from "@xterm/xterm";

type Position = [number, number] | undefined;
type Selection = [start: Position, end: Position, column: boolean];
type RenderService = {
  handleSelectionChanged: (...args: Selection) => void;
};

// xterm 6.0 has no public hook for the first viewport sync or selection
// invalidation. Keep its version-specific behavior isolated to this instance.
function attachRenderer(terminal: Terminal, visible: () => boolean) {
  const { _core } = terminal as unknown as {
    _core?: {
      _renderService?: RenderService;
      _viewport?: { queueSync: () => void };
    };
  };
  // Scrollback can predate the DOM. Initialize the scrollbar from the
  // current buffer position before handling the first wheel or jump.
  _core?._viewport?.queueSync?.();
  // xterm requests a full DOM repaint on every scroll, even with no
  // selection. This path bypasses its normal visibility check.
  const renderer = _core?._renderService;
  if (!renderer?.handleSelectionChanged) return;
  const draw = renderer.handleSelectionChanged.bind(renderer);
  let selected = false;
  let pending: Selection | undefined;
  renderer.handleSelectionChanged = (...args) => {
    if (!visible()) {
      pending = args;
      return;
    }
    pending = undefined;
    const next = !!(args[0] && args[1]);
    if (!selected && !next) return;
    selected = next;
    draw(...args);
  };
  return () => {
    if (pending) renderer.handleSelectionChanged(...pending);
  };
}

// The parser and scrollback work before open(). A Chat-only panel needs
// them for prompt handoff and activity, but never needs a DOM terminal.
export function terminalDisplay(terminal: Terminal, host: HTMLElement) {
  let visible = false;
  let restoreSelection: (() => void) | undefined;
  return (show: boolean) => {
    visible = show;
    if (!show) return;
    if (!terminal.element) {
      terminal.open(host);
      if (terminal.textarea) terminal.textarea.dataset.agentInput = "";
      restoreSelection = attachRenderer(terminal, () => visible);
    }
    restoreSelection?.();
  };
}
