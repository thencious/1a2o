/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from "vitest";
import { captureRuleInput, captureEditorEvent } from "./field-output";

function textArea() {
  const control = document.createElement("textarea");
  document.body.append(control);
  Object.defineProperty(control, "getClientRects", {
    value: () => [new DOMRect()],
  });
  control.value = "Hello Alex!";
  control.setSelectionRange(6, 10);
  return control;
}
afterEach(() => document.body.replaceChildren());

it("replaces only the bookmarked selection, once, without stealing focus", () => {
  const first = textArea();
  const second = textArea();
  const notify = vi.fn();
  first.addEventListener("input", notify);
  const captured = captureRuleInput(first)!;
  expect(captured).toMatchObject({ input: "Hello Alex!", selection: "Alex" });
  second.focus();
  expect(captured.insert("Sam")).toBe(true);
  expect(captured.insert("Repeat")).toBe(false);
  expect(first.value).toBe("Hello Sam!");
  expect(second.value).toBe("Hello Alex!");
  expect(document.activeElement).toBe(second);
  expect(notify).toHaveBeenCalledTimes(1);
});

it("does not overwrite text even if the user undid an edit while AI was running", () => {
  const control = textArea();
  const captured = captureRuleInput(control)!;
  control.value = "Something else";
  control.dispatchEvent(new InputEvent("input"));
  control.value = captured.input;
  expect(captured.insert("Overwritten")).toBe(false);
  expect(control.value).toBe("Hello Alex!");
});

it.each([
  "detached",
  "hidden",
  "inactive",
  "inert",
  "changed",
  "disabled",
  "readonly",
  "too long",
])("preserves the result for review when the field is %s", (state) => {
  const control = textArea();
  const captured = captureRuleInput(control)!;
  switch (state) {
    case "detached":
      control.remove();
      break;
    case "hidden":
      control.setAttribute("aria-hidden", "true");
      break;
    case "inactive":
      control.dataset.workspaceActive = "false";
      break;
    case "inert":
      control.setAttribute("inert", "");
      break;
    case "changed":
      control.value = "New conversation";
      break;
    case "disabled":
      control.disabled = true;
      break;
    case "readonly":
      control.readOnly = true;
      break;
    case "too long":
      control.maxLength = 12;
      break;
  }
  const original = control.value;
  expect(captured.insert("Christopher")).toBe(false);
  expect(control.value).toBe(original);
});

it("keeps passwords, terminals and opted-out controls out of prompts", () => {
  const password = document.createElement("input");
  password.type = "password";
  expect(captureRuleInput(password)).toBeUndefined();
  const terminal = textArea();
  terminal.className = "xterm";
  expect(captureRuleInput(terminal)).toBeUndefined();
  const ignored = textArea();
  ignored.dataset.slashIgnore = "";
  expect(captureRuleInput(ignored)).toBeUndefined();
});

it("honors a custom editor's own cursor and undo handler", () => {
  const control = textArea();
  const insert = vi.fn(() => true);
  control.addEventListener(captureEditorEvent, (e) => {
    (e as CustomEvent).detail.bookmark = {
      input: "**bold**",
      selection: "bold",
      insert,
    };
  });
  const captured = captureRuleInput(control)!;
  expect(captured.selection).toBe("bold");
  expect(captured.insert("example")).toBe(true);
  expect(insert).toHaveBeenCalledWith("example");
  expect(control.value).toBe("Hello Alex!");
});
