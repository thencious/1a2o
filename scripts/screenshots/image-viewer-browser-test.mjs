import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "../../apps/web/node_modules/@playwright/test/index.mjs";
import { basics, bundle, html } from "./shared.mjs";

const script = await bundle({
  source: `
    import {createRoot} from "react-dom/client";
    import {MessageMedia} from "./apps/web/app/(app)/[emailAccountId]/messages/MessageMedia";
    import {PendingMessageAttachment} from "./apps/web/app/(app)/[emailAccountId]/messages/PendingMessageAttachment";
    import {CodexMedia} from "./apps/web/app/(app)/[emailAccountId]/agents/CodexMedia";
    import {PreviewAttachment} from "@/components/assistant-chat/preview-attachment";
    import {EmailAttachments} from "@/components/email-list/EmailAttachments";
    import {HtmlEmail} from "@/components/email-list/EmailContents";
    const canvas=document.createElement("canvas");
    canvas.width=640;canvas.height=480;
    const ctx=canvas.getContext("2d");
    ctx.fillStyle="#24597a";ctx.fillRect(0,0,640,480);
    ctx.fillStyle="#cfc977";ctx.fillRect(128,96,384,288);
    ctx.fillStyle="#b66369";ctx.fillRect(320,96,192,288);
    ctx.fillStyle="#191919";ctx.font="20px system-ui";ctx.fillText("1a2o",286,222);
    const url=canvas.toDataURL();
    window.sample=url;
    canvas.toBlob(blob=>{
      const file=new File([blob],"draft.png",{type:"image/png"});
      window.sampleBlob=blob;
      createRoot(document.querySelector("#root")).render(<>
        <MessageMedia name="message.png" url={url}/>
        <CodexMedia kind="image" name="agent.png" src={url}/>
        <PendingMessageAttachment file={file} onRemove={()=>{throw new Error("unexpected deletion")}}/>
        <PreviewAttachment attachment={{name:"chat.png",contentType:"image/png",url}}/>
        <EmailAttachments message={{id:"one",attachments:[{attachmentId:"two",mimeType:"image/png",size:blob.size,filename:"mail.png"}]}}/>
        <HtmlEmail messageId="mail" html={'<img width="180" alt="Inline photo" src="'+url+'"><a href="https://example.test/"><img alt="Linked photo" width="90" src="'+url+'"></a>'}/>
      </>);
    });
  `,
  mocks: {
    ...basics,
    "@/components/Toast":
      'export const toastError=()=>{throw new Error("unexpected toast")};',
    "@/utils/attachments/download": `
      export const getAttachmentUrl=()=>"/attachment";
      export const saveBlob=(blob,name)=>{window.savedOriginal=blob === window.sampleBlob && name==="mail.png"};
      export const fetchAttachment=async()=>window.sampleBlob;
    `,
    "./OpenedConversationAttachments":
      "export const useOpenedConversationAttachments=()=>null;",
  },
});

const fixture = html(
  script,
  "#root{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem;align-content:start;height:200vh}",
);
const output = ".context/qa/image-viewer";
mkdirSync(output, { recursive: true });
const channel = process.argv[2] || "chrome";
const browser = await chromium.launch({ channel, headless: true });
const errors = [];
async function open(mobile = false) {
  const page = await browser.newPage({
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1060, height: 694 },
    isMobile: mobile,
    hasTouch: mobile,
    colorScheme: process.env.SCREENSHOT_THEME === "light" ? "light" : "dark",
  });
  page.setDefaultTimeout(5000);
  page.on("pageerror", (error) => {
    console.error(error.message);
    errors.push(error.message);
  });
  await page.route("**/*", (route) =>
    route.request().url() === "http://localhost:3996/test"
      ? route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: fixture,
        })
      : route.abort(),
  );
  await page.goto("http://localhost:3996/test");
  const dialog = page.getByRole("dialog");
  const viewport = dialog.locator("[data-image-viewport]");
  const img = viewport.locator("img");
  const read = () =>
    img.evaluate((el) => {
      const { a, e, f } = new DOMMatrix(getComputedStyle(el).transform);
      return { zoom: a, x: e, y: f };
    });
  const wait = async () => {
    await img.waitFor();
    await page.waitForFunction(
      () =>
        document.querySelector("[data-image-viewport] img")?.naturalWidth > 0,
    );
    assert.deepEqual(await read(), { zoom: 1, x: 0, y: 0 });
    const box = await viewport.boundingBox();
    assert.ok(box.height > 160 && box.width > 290);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const show = async (name) => {
    const trigger = page.getByRole("button", { name, exact: true });
    if (mobile) await trigger.tap();
    else await trigger.click();
    return wait();
  };
  const screen = (name) =>
    page.screenshot({ path: `${output}/${channel}-${name}.png` });
  const close = async () => {
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  };
  return { page, dialog, viewport, img, show, wait, read, screen, close };
}

async function desktop() {
  const { page, dialog, show, wait, read, screen, close } = await open();
  const center = await show("Open image: message.png");
  await screen("fit");
  const closeButton = dialog.getByRole("button", { name: "Close", exact: true });
  await closeButton.hover();
  const corner = await closeButton.evaluate((button) => {
    const viewer = button.closest('[role="dialog"]');
    const outer = viewer.getBoundingClientRect();
    const inner = button.getBoundingClientRect();
    const radius = (node) =>
      Number.parseFloat(getComputedStyle(node).borderTopRightRadius);
    return {
      top: inner.top - outer.top,
      right: outer.right - inner.right,
      inset: radius(viewer) - radius(button),
    };
  });
  assert.ok(corner.top > 0);
  assert.equal(corner.top, corner.right);
  assert.equal(corner.inset, corner.top);
  await screen("close-hover");
  assert.equal(
    await page.evaluate(() =>
      document.activeElement?.hasAttribute("data-image-viewport"),
    ),
    true,
  );
  await page.keyboard.press("=");
  assert.equal((await read()).zoom, 1.25);
  await page.keyboard.press("0");
  const scroll = await page.evaluate(() => window.scrollY);
  const x = Math.round(center.x + 93),
    y = Math.round(center.y + 45);
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, -450);
  await page.waitForFunction(() =>
    document.querySelector('[data-image-viewport][data-zoomed="true"]'),
  );
  const first = await read();
  assert.ok(first.zoom > 2);
  assert.ok(Math.abs(first.x - (x - center.x) * (1 - first.zoom)) < 2);
  assert.ok(Math.abs(first.y - (y - center.y) * (1 - first.zoom)) < 2);
  await page.mouse.down();
  await page.mouse.move(x + 85, y - 50, { steps: 6 });
  await page.mouse.up();
  const afterDrag = await read();
  assert.ok(
    Math.abs(afterDrag.x - first.x - 85) < 1 &&
      Math.abs(afterDrag.y - first.y + 50) < 1,
  );
  assert.equal(await page.evaluate(() => window.scrollY), scroll);
  await screen("drag");
  await page.mouse.dblclick(x, y);
  assert.equal((await read()).zoom, 1);
  await page.mouse.move(x, y);
  for (let i = 0; i < 16; i++) await page.mouse.wheel(0, -400);
  await page.waitForFunction(
    () =>
      new DOMMatrix(
        getComputedStyle(document.querySelector("[data-image-viewport] img"))
          .transform,
      ).a > 100_000,
  );
  await screen("deep");
  await dialog.getByRole("button", { name: "Reset zoom" }).click();
  await close();
  console.log(
    "Wheel anchoring, panning, deep zoom, Escape and keyboard reset passed",
  );
  for (const name of [
    "Open image: message.png",
    "Preview agent.png",
    "Preview draft.png",
    "Preview chat.png",
    "Preview mail.png",
  ]) {
    await show(name);
    await dialog.getByRole("button", { name: "Zoom in", exact: true }).click();
    assert.ok((await read()).zoom > 1);
    await dialog.getByRole("button", { name: "Zoom out", exact: true }).click();
    assert.equal((await read()).zoom, 1);
    if (name.endsWith("mail.png")) {
      await dialog.getByRole("button", { name: "Download mail.png" }).click();
      assert.equal(await page.evaluate(() => window.savedOriginal), true);
    }
    await close();
  }
  const frame = page.frameLocator("iframe").first();
  assert.equal(
    await frame
      .getByAltText("Linked photo")
      .evaluate((el) => getComputedStyle(el).cursor),
    "pointer",
  );
  await frame.getByAltText("Inline photo").click();
  await wait();
  await close();
  await page.close();
  console.log(
    "Messages, Agents, both composers, Mail download and inline Mail passed",
  );
}

async function phone() {
  const { page, show, dialog, screen, read } = await open(true);
  const { x, y } = await show("Open image: message.png");
  const session = await page.context().newCDPSession(page);
  const point = (id, xOffset, yOffset = 0) => ({
    id,
    x: x + xOffset,
    y: y + yOffset,
    radiusX: 3,
    radiusY: 3,
  });
  const touch = (type, touchPoints) =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints });
  await touch("touchStart", [point(1, -25), point(2, 25)]);
  for (let d = 35; d <= 115; d += 10)
    await touch("touchMove", [point(1, -d), point(2, d)]);
  await page.waitForFunction(
    () =>
      new DOMMatrix(
        getComputedStyle(document.querySelector("[data-image-viewport] img"))
          .transform,
      ).a > 4.5,
  );
  const zoomed = await read();
  assert.ok(Math.abs(zoomed.zoom - 4.6) < 0.1, JSON.stringify(zoomed));
  await touch("touchEnd", [point(2, 115)]);
  await touch("touchMove", [point(1, -70, 35)]);
  await page.waitForFunction(
    () =>
      new DOMMatrix(
        getComputedStyle(document.querySelector("[data-image-viewport] img"))
          .transform,
      ).e > 40,
  );
  await touch("touchEnd", []);
  const panned = await read();
  assert.ok(
    Math.abs(panned.x - zoomed.x - 45) < 1,
    JSON.stringify({ zoomed, panned }),
  );
  assert.ok(Math.abs(panned.y - zoomed.y - 35) < 1);
  assert.equal(await page.evaluate(() => window.visualViewport.scale), 1);
  await screen("phone");
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForFunction(
    () => document.querySelector("[data-image-viewport]").clientWidth > 800,
  );
  assert.ok(Math.abs((await read()).zoom - 4.6) < 0.1);
  await screen("landscape");
  await page.touchscreen.tap(375, 190);
  await page.touchscreen.tap(375, 190);
  assert.equal((await read()).zoom, 1);
  await page.setViewportSize({ width: 320, height: 600 });
  await screen("narrow");
  const rect = await dialog
    .getByRole("button", { name: "Close" })
    .boundingBox();
  assert.ok(rect.x + rect.width <= 320);
  await dialog.getByRole("button", { name: "Close" }).tap();
  await dialog.waitFor({ state: "hidden" });
  await page.close();
  console.log(
    "Touch pinch, pan after release, orientation, double tap and narrow controls passed",
  );
}

try {
  await desktop();
  await phone();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
