import { Terminal } from "@xterm/headless";
import { expect, it } from "vitest";
import { lastSentPrompt, promptPreview } from "./terminal-prompt";

function sent(text: string) {
  return `\x1b[48;2;68;68;68m\x1b[1;2m›\x1b[22m ${text}\x1b[0m`;
}

async function scrollback(lines: string[]) {
  const terminal = new Terminal({ rows: 4, cols: 50, allowProposedApi: true });
  await new Promise<void>((resolve) =>
    terminal.write(lines.join("\r\n"), resolve),
  );
  return terminal;
}

it("pins only submitted messages, including wrapped lines, once they leave the viewport", async () => {
  const terminal = await scrollback([
    "› Unstyled output",
    sent("First request\r\n  Second line"),
    "  Assistant output",
    "\x1b[1m›\x1b[22m Unsent draft",
    "› \x1b[2mPlaceholder\x1b[0m",
    "More output",
    "",
    "",
    "",
  ]);
  const buffer = terminal.buffer.active;
  expect(lastSentPrompt(buffer, 0)).toBe(-1);
  expect(lastSentPrompt(buffer, buffer.viewportY)).toBe(1);
  expect(lastSentPrompt(buffer, buffer.viewportY, 2)).toBe(-1);
  expect(promptPreview(buffer, 1)).toBe("› First request Second line");
  terminal.scrollToLine(2);
  expect(promptPreview(buffer, 1)).toBe("› First request");
  terminal.scrollToLine(1);
  expect(promptPreview(buffer, 1)).toBe("");
  terminal.dispose();
});

it("hands the pin off in both directions without duplicating the next prompt", async () => {
  const terminal = await scrollback([
    sent("One"),
    "Output",
    sent("Two"),
    "Output",
    "",
    "",
    "",
  ]);
  const buffer = terminal.buffer.active;
  const preview = () =>
    promptPreview(buffer, lastSentPrompt(buffer, buffer.viewportY));
  expect(preview()).toBe("› Two");
  terminal.scrollLines(-1);
  expect(preview()).toBe("");
  terminal.scrollLines(-1);
  expect(preview()).toBe("› One");
  terminal.scrollToBottom();
  expect(preview()).toBe("› Two");
  terminal.dispose();
});
