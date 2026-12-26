/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { handlePhoneBack } from "./phone-back";

beforeEach(() => {
  // jsdom has no layout. Give mounted nodes a box so our visibility
  // checks still have to reject inactive panes and inert content.
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([
    new DOMRect(0, 0, 100, 40),
  ] as unknown as DOMRectList);
});

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function back() {
  const request = new Event("1a2o:back", { cancelable: true });
  handlePhoneBack(request);
  return request.defaultPrevented;
}

it("dismisses the open confirmation before clearing a multi-selection", () => {
  document.body.innerHTML = `
    <button data-mobile-back>Cancel selection</button>
    <div role="dialog" data-state="open"></div>`;
  const clear = vi.fn();
  const keys: string[] = [];
  document.querySelector("button")!.onclick = clear;
  const dialog = document.querySelector("div")!;
  dialog.onkeydown = (event) => {
    keys.push(event.key);
    dialog.remove();
  };
  expect(back()).toBe(true);
  expect(keys).toEqual(["Escape"]);
  expect(clear).not.toHaveBeenCalled();
  expect(back()).toBe(true);
  expect(clear).toHaveBeenCalledOnce();
});

it("allows an active embedded editor to handle Back before leaving its page", () => {
  document.body.innerHTML = `
    <iframe data-workspace-editor></iframe>
    <button data-mobile-back>Return</button>`;
  const leave = vi.fn();
  document.querySelector("button")!.onclick = leave;
  document
    .querySelector("iframe")!
    .contentWindow!.addEventListener(
      "1a2o:back",
      (event) => event.preventDefault(),
      { once: true },
    );
  expect(back()).toBe(true);
  expect(leave).not.toHaveBeenCalled();
  expect(back()).toBe(true);
  expect(leave).toHaveBeenCalledOnce();
});

it("leaves Back to Android when only hidden or inactive panes have controls", () => {
  document.body.innerHTML = `
    <section data-workspace-active="false"><button data-mobile-back></button></section>
    <div inert><div role="menu" data-state="open"></div></div>
    <div hidden><button data-mobile-back></button></div>
    <button disabled data-mobile-back></button>
    <button style="visibility:hidden" data-mobile-back></button>`;
  expect(back()).toBe(false);
});
