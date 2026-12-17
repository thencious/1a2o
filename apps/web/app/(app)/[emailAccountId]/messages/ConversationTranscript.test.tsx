// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ChatMessage } from "@/utils/beeper/types";
import { mergeMessageOutbox } from "@/utils/beeper/message-delivery";
import { ConversationTranscript } from "./ConversationTranscript";

const renderMessage = vi.hoisted(() => vi.fn());
vi.mock("./MessageActions", () => ({ MessageActions: () => null }));
vi.mock("./MessageEditor", () => ({ MessageEditor: () => null }));
vi.mock("./MessageLinks", () => ({
  MessageText: ({ text }: { text: string }) => {
    renderMessage(text);
    return <span>{text}</span>;
  },
  MessageLinkCards: () => null,
}));

afterEach(() => {
  cleanup();
  renderMessage.mockClear();
});

function message(chatId: string, id: string, text: string): ChatMessage {
  return {
    chatId,
    id,
    text,
    time: "2026-03-05T12:00:00Z",
    sender: "Demo",
    attachments: [],
    outgoing: false,
    deleted: false,
  };
}

it("scopes quoted replies to the original chat and skips rendering history on composer changes", () => {
  const items = [
    message("a", "100", "Wrong conversation"),
    message("b", "100", "Correct conversation"),
    { ...message("b", "101", "Reply"), replyToMessageId: "100" },
  ];
  const props = {
    messages: mergeMessageOutbox(items, []),
    network: "SMS",
    scroll: { current: null },
    onEdit: vi.fn(),
    onReply: vi.fn(),
    onSaved: vi.fn(),
    onForward: vi.fn(),
    onRecalled: vi.fn(),
    updateMessage: vi.fn(),
  };
  const view = render(<ConversationTranscript {...props} />);
  const quote = screen.getByRole("button", { name: "View replied-to message" });
  expect(quote.textContent).toContain("Correct conversation");
  expect(quote.textContent).not.toContain("Wrong conversation");
  renderMessage.mockClear();
  view.rerender(<ConversationTranscript {...props} />);
  expect(renderMessage).not.toHaveBeenCalled();
  view.rerender(
    <ConversationTranscript
      {...props}
      messages={mergeMessageOutbox(
        [...items, message("b", "102", "Just arrived")],
        [],
      )}
    />,
  );
  expect(screen.getByText("Just arrived")).toBeTruthy();
});
