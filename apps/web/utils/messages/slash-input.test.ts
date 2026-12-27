// @vitest-environment jsdom
import { expect, it } from "vitest";
import {
  slashAtBoundary,
  slashInput,
  pastedCommandStart,
  slashOrigin,
} from "./slash-input";

it("recognizes a leading slash after spaces, including a pasted prefix replacing selected text", () => {
  const field = document.createElement("textarea");
  field.value = "  previous draft";
  field.setSelectionRange(2, field.value.length);
  expect(slashAtBoundary(field)).toBe(true);
  expect(pastedCommandStart(field, " /find")).toBe(true);
  field.setSelectionRange(5, 5);
  expect(slashAtBoundary(field)).toBe(false);
  expect(pastedCommandStart(field, "/find")).toBe(false);
});

it("recognizes a new paragraph in a rich editor and preserves its labeled origin", () => {
  document.body.innerHTML =
    '<main data-workspace-page="/account/mail"><div contenteditable="plaintext-only" aria-label="Reply"><p>Existing draft</p><p>  </p></div></main>';
  const block = document.querySelectorAll("p")[1];
  const editor = slashInput(block)!;
  const range = document.createRange();
  range.setStart(block.firstChild!, 2);
  range.collapse(true);
  const selection = document.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  expect(slashAtBoundary(editor)).toBe(true);
  expect(slashOrigin(editor, "/previous/messages")).toMatchObject({
    pathname: "/account/mail",
    tab: "mail",
    field: "Reply",
  });
});

it.each([
  ["", true],
  ["hello ", true],
  ["a  ", true],
  ["hello", false],
  ["hello.", false],
  ["hello\t", false],
  ["hello\n", false],
])("checks the immediate character before the insertion point in %j", (prefix, expected) => {
  const field = document.createElement("textarea");
  field.value = `${prefix}suffix`;
  field.setSelectionRange(String(prefix).length, String(prefix).length);
  expect(slashAtBoundary(field)).toBe(expected);
});

it("leaves slash menus and slashes in their arguments on the original Messages field", () => {
  const field = document.createElement("textarea");
  field.dataset.slashNative = "";
  expect(slashInput(field)).toBeNull();
  field.value = "/draft keep this ";
  field.setSelectionRange(field.value.length, field.value.length);
  expect(slashInput(field)).toBeNull();
  field.value = "existing message ";
  field.setSelectionRange(field.value.length, field.value.length);
  expect(slashInput(field)).toBe(field);
});
