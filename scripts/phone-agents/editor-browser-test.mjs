// Use the real APK assets and encrypted channel, with a private in-memory PC.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "../../apps/web/node_modules/@playwright/test/index.mjs";
import { randomKey } from "../../apps/web/utils/agents/phone/protocol.mjs";
import { createHost } from "./host.mjs";
import { issueInstallation } from "./storage.mjs";
const folder = resolve(import.meta.dirname, "../../.context/phone-agents-qa");
const outdir = resolve(
  process.argv[2] || "apps/android/app/build/generated/agentAssets/agents",
);
const origin = "https://appassets.androidplatform.net/agents/";
const config = issueInstallation("wss://relay.example", randomKey());
const device = {
  url: config.url,
  tenant: config.tenant,
  grant: config.grant,
  token: randomKey(),
  key: randomKey(),
};
const model = "gpt-5.4";
const saved = {
  id: randomUUID(),
  title: "Recipe index",
  preview: {
    prompt: "Which recipes use basil?",
    response: "Pesto and tomato salad.",
    working: false,
    at: 2500,
  },
  cwd: "C:/Projects/Demo",
  model,
};
const panels = [],
  tasks = [],
  sent = [];
function add(title, thread = randomUUID()) {
  const p = {
    id: randomUUID(),
    chat_id: thread,
    chat_title: title,
    cwd: saved.cwd,
    model,
    effort: "high",
    taskIds: [],
    taskId: null,
    message: "",
  };
  panels.push(p);
  return p;
}
const design = add("Review the mobile layout");
design.preview = {
  at: 3000,
  prompt:
    "Check the release page on smaller phones and fix the spacing between the title and the buttons.",
  response:
    "I checked three screen sizes and fixed the wrapping in the header.",
  working: false,
};
let prepared = true;
const working = add("Update release notes");
working.preview = {
  at: 2000,
  prompt: "Include the new scheduler controls.",
  response: "Editing files…",
  working: true,
};
add("Website typography").preview = {
  prompt: "Compare the new type with the original.",
  response: "The headings are now easier to scan.",
  working: false,
};
const preview = () => ({
  id: randomUUID(),
  chat_id: design.chat_id,
  chat_title: design.chat_title,
  cwd: saved.cwd,
  model: "",
  effort: "Default",
  message: "",
  status: "draft",
  delay: "1:00",
  due: Date.now() / 1000 + 3600,
  remaining: 3600,
  error: "",
  default_timer: false,
  default_due: null,
});
let downloads = 0;
const agents = {
  panelRelease: async ({ have }) => {
    if (!have) return { id: "upgrade" };
    downloads++;
    return { manifest: "example", files: {}, signature: "example" };
  },
  openSaved: async (thread) => agents.open({ thread, browsing: true }),
  resumePanel: async (thread) => {
    assert.equal(thread, saved.id);
    assert.equal(
      panels.some((p) => p.chat_id === thread),
      false,
    );
    return add(saved.title, thread);
  },
  drafts: async (thread, change) => {
    if (thread !== design.chat_id) return [];
    if (change) {
      assert.equal(change.draftId, "a".repeat(64));
      assert.equal(change.dismiss, false);
      prepared = false;
      return { saved: true };
    }
    return prepared
      ? [
          {
            id: "a".repeat(64),
            target: thread,
            domain: "agents",
            action: "agents.draft",
            name: "Sample automations",
            text: "Test the layout.",
          },
        ]
      : [];
  },
  state: async () => ({ panels, tasks, names: {} }),
  metadata: async () => ({
    chats: [
      saved,
      ...panels.map((p) => ({
        id: p.chat_id,
        title: p.chat_title,
        cwd: p.cwd,
        model,
      })),
    ],
    levels: { [model]: ["low", "medium", "high"] },
    defaultEfforts: { [model]: "medium" },
    weekly: { remainingPercent: 35, resetsAt: Date.now() / 1000 + 200_000 },
    reset: null,
  }),
  command: async (m) => {
    const p = panels.find((x) => x.id === m.id);
    const t = tasks.find((x) => x.id === m.taskId);
    switch (m.op) {
      case "prepare":
        return add("New Codex chat");
      case "add":
        return add("Choose agent", "");
      case "configure": {
        if (m.settings.chat_id === saved.id) p.chat_title = saved.title;
        Object.assign(p, m.settings);
        return p;
      }
      case "remove":
        panels.splice(panels.indexOf(p), 1);
        return { removed: true };
      case "timer": {
        if (t) {
          t.delay = m.delay;
          t.status = t.message ? "scheduled" : "draft";
          return t;
        }
        const call = {
          ...preview(),
          chat_id: p.chat_id,
          chat_title: p.chat_title,
        };
        p.taskIds.push(call.id);
        tasks.push(call);
        return call;
      }
      case "editing":
        return t;
      case "edit_schedule":
        Object.assign(t, m.settings);
        if (t.message) t.status = "scheduled";
        return t;
      case "cancel":
        p.taskIds = p.taskIds.filter((id) => id !== t.id);
        tasks.splice(tasks.indexOf(t), 1);
        return t;
      case "pause":
        t.status = t.status === "paused" ? "scheduled" : "paused";
        return t;
      default:
        throw new Error("bad command");
    }
  },
  open: async (p) => {
    const s = new EventEmitter();
    s.readyState = 1;
    const message = (o) => s.emit("message", JSON.stringify(o));
    s.close = () => {
      s.readyState = 3;
      s.emit("close");
    };
    s.send = (raw) => {
      const m = JSON.parse(raw);
      const result = {};
      if (m.type === "models")
        result.data = [
          {
            id: model,
            model,
            displayName: "GPT-5.4",
            isDefault: true,
            defaultReasoningEffort: "medium",
            supportedReasoningEfforts: ["low", "medium", "high"].map(
              (reasoningEffort) => ({ reasoningEffort }),
            ),
          },
        ];
      if (m.type === "send") {
        assert.ok(
          !p.browsing &&
            panels.some(
              (panel) => panel.id === p.id && panel.chat_id === p.thread,
            ),
        );
        sent.push(m.text);
      }
      message({ type: "result", token: m.token, action: m.type, result });
    };
    setTimeout(
      () =>
        message({
          type: "ready",
          threadId: p.thread,
          model,
          effort: "high",
          cwd: saved.cwd,
          status: { type: "idle" },
          turns:
            p.id === design.id
              ? [
                  {
                    id: "turn",
                    status: "completed",
                    itemsView: "full",
                    items: [
                      {
                        type: "userMessage",
                        id: "prompt",
                        content: [
                          {
                            type: "text",
                            text: "Check the release page on smaller phones.",
                          },
                        ],
                      },
                      {
                        type: "agentMessage",
                        id: "answer",
                        text: "I checked **three screen sizes** and fixed the wrapping in the header.\n\n- The title now fits.\n- The sign-in button stays visible.",
                      },
                    ],
                  },
                ]
              : p.thread === saved.id
                ? [
                    {
                      id: "saved",
                      status: "completed",
                      itemsView: "full",
                      items: [
                        {
                          type: "agentMessage",
                          id: "saved-answer",
                          text: saved.preview.response,
                        },
                      ],
                    },
                  ]
                : [],
        }),
      10,
    );
    return s;
  },
};
let pc, line;
const desktop = createHost({
  config,
  agents,
  devices: [{ ...device, id: randomUUID(), confirmed: true, controls: true }],
  save: async () => {},
  connect() {
    pc = new EventEmitter();
    pc.readyState = 1;
    pc.send = (data) => {
      if (data === ":ping") pc.emit("message", ":pong");
      else line?.send(data);
    };
    pc.terminate = pc.close = () => pc.emit("close");
    return pc;
  },
});
const browser = await chromium.launch({
  channel: process.env.SCREENSHOT_BROWSER || "msedge",
  headless: true,
});
const errors = [];
await mkdir(folder, { recursive: true });
const page = await browser.newPage({
  hasTouch: true,
  isMobile: true,
  viewport: { width: 393, height: 815 },
  colorScheme: "dark",
  serviceWorkers: "block",
});
const shot = (name) =>
  page.screenshot({ path: resolve(folder, `shared-${name}.png`) });
page.setDefaultTimeout(8500);
page.on("pageerror", (e) => {
  errors.push(e.message);
  console.log("Browser error", e.message.slice(0, 200));
});
page.on("console", (m) => {
  if (m.type() === "error") console.log("Page", m.text().slice(0, 210));
});
page.on("dialog", (d) => d.accept());
await page.route("**/*", async (route) => {
  const url = route.request().url();
  if (!url.startsWith(origin)) return route.abort();
  const relative = url.slice(origin.length);
  if (!/^(assets\/)?[\w+.-]+$/.test(relative)) return route.abort();
  await route.fulfill({ path: resolve(outdir, relative) });
});
await page.routeWebSocket("**/*", (ws) => {
  line = ws;
  ws.onMessage((data) => pc.emit("message", data));
  ws.onClose(() => {
    if (line === ws) {
      pc.emit("message", ":left");
      line = undefined;
    }
  });
  pc.emit("message", ":joined");
});
const button = (name) => page.getByRole("button", { name, exact: true });
const pick = (name) => page.getByRole("option", { name }).first().tap();
const check = async (name) => {
  await page.waitForTimeout(250);
  await shot(name);
  assert.match(
    await page
      .locator("#root")
      .evaluate((el) => getComputedStyle(el).fontFamily),
    /Inter/,
  );
  for (const field of await page.locator(".ui-search:visible").all()) {
    assert.ok(
      (await field.boundingBox()).height < 65,
      "Search field must not stretch vertically.",
    );
  }
  const bad = await page.evaluate(() =>
    Array.from(
      document.querySelectorAll(
        'body, #root, [data-agent-panel], [data-agent-editor], [data-phone-agents], [role="dialog"],[role="group"][aria-label="Chat editor"]',
      ),
    )
      .filter((n) => n.clientWidth && n.scrollWidth > n.clientWidth + 2)
      .map((n) => [n.ariaLabel || n.className, n.scrollWidth, n.clientWidth]),
  );
  assert.deepEqual(bad, []);
  if (name === "list" || name === "narrow") {
    const entries = await page
      .locator(".agent-index button")
      .evaluateAll((buttons) =>
        buttons.map((button) => {
          const rect = button.getBoundingClientRect();
          const avatar = button.querySelector("[data-agent-avatar] rect");
          const prompt = button.querySelector('[data-preview="prompt"]');
          return {
            background: getComputedStyle(button).backgroundColor,
            avatar: getComputedStyle(avatar).fill,
            quotes: ["::before", "::after"].map((part) =>
              JSON.parse(getComputedStyle(prompt, part).content),
            ),
            width: rect.width,
            screen: document.documentElement.clientWidth,
          };
        }),
      );
    assert.equal(entries.length, 4);
    assert.equal(
      await page
        .locator(
          ".agent-preview :is(.lucide-arrow-up-right, .lucide-arrow-down-left)",
        )
        .count(),
      0,
    );
    for (const entry of entries) {
      assert.deepEqual(entry.quotes, ['"', '"']);
      assert.equal(entry.background, entry.avatar, "Row must match its avatar");
      assert.equal(
        entry.width,
        entry.screen,
        "Agent rows must run edge to edge",
      );
    }
    const rows = page.locator(".agent-index [data-preview] > .truncate");
    assert.equal(await rows.count(), 8);
    const metrics = await rows.evaluateAll((nodes) =>
      nodes.map((n) => ({
        lines:
          n.offsetHeight / Number.parseFloat(getComputedStyle(n).lineHeight),
        overflow: getComputedStyle(n).textOverflow,
        clipped: n.scrollWidth > n.clientWidth,
      })),
    );
    assert.ok(
      metrics.every((row) => row.lines === 1 && row.overflow === "ellipsis"),
    );
    assert.ok(
      metrics.some(
        (row, i) => row.clipped && i % 2 === 0 && metrics[i + 1].clipped,
      ),
    );
  }
};
try {
  await page.goto(`${origin}index.html`);
  await page.evaluate((device) => {
    const channel = new MessageChannel();
    const drafts = new Map();
    window.native = channel.port1;
    window.actions = [];
    window.native.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (m.type === "workspaceTab" || m.type === "panelUpdate")
        window.actions.push(m);
      if (m.type === "panelUpdate") window.native.postMessage("updateFailed");
      if (m.type === "readDocument")
        window.native.postMessage(
          JSON.stringify({
            type: "document",
            id: m.id,
            text: drafts.get(m.thread) || "",
          }),
        );
      if (m.type === "document") drafts.set(m.thread, m.text);
    };
    window.postMessage(
      JSON.stringify({
        device,
        tabs: "mail,messages,calendars,todo,notes,agents,more",
        panel: { current: { id: "old" }, have: [] },
      }),
      location.origin,
      [channel.port2],
    );
  }, device);
  await button(design.chat_title).waitFor();
  await button(saved.title).waitFor();
  const dock = page.locator("[data-mobile-tabs]");
  assert.equal(await dock.locator("button").count(), 7);
  assert.equal(await dock.getByRole("button",{name:"Home"}).count(), 0);
  assert.equal(await dock.getByRole("button",{name:"Contacts"}).count(), 0);
  assert.equal(
    await dock.locator("[aria-current=page]").getAttribute("aria-label"),
    "Agents",
  );
  await button("Update available").waitFor();
  assert.equal(downloads, 0);
  await shot("update");
  await button("Update available").tap();
  await page.getByText(/Couldn’t update Agents/).waitFor();
  assert.equal(downloads, 1);
  await button("Dismiss").tap();
  await button("Dismiss update").tap();
  await dock.getByRole("button", { name: "Messages" }).tap();
  await page.waitForFunction(() => window.actions.length === 2);
  assert.deepEqual(
    await page.evaluate(() =>
      window.actions.map((a) => [a.type, a.tab || a.apply]),
    ),
    [
      ["panelUpdate", true],
      ["workspaceTab", "messages"],
    ],
  );
  await check("list");
  const list = page.locator(".agent-index button");
  for (const row of await list.all()) {
    const picture = await row.locator("[data-agent-avatar]").boundingBox();
    const outline = row.locator("svg:has(rect[stroke])");
    assert.equal(await outline.count(), 1);
    assert.ok(picture && picture.width > 0);
    assert.deepEqual(await outline.boundingBox(), picture);
  }
  assert.deepEqual(
    await list.evaluateAll((nodes) => nodes.map((n) => n.dataset.status)),
    ["Connected", "Offline", "Working", "Connected"],
  );
  const stroke = (item) =>
    item
      .locator("svg:not([data-agent-avatar]) rect[stroke]")
      .first()
      .evaluate((rect) => getComputedStyle(rect).stroke);
  const idleColor = await stroke(button(design.chat_title));
  const offlineColor = await stroke(button(saved.title));
  assert.equal(idleColor, "rgb(34, 197, 94)");
  assert.equal(await stroke(button(working.chat_title)), "rgb(251, 191, 36)");
  assert.notEqual(offlineColor, idleColor);
  assert.equal(
    await button(working.chat_title)
      .locator('[data-preview="working"] .truncate')
      .textContent(),
    "Editing files…",
  );
  working.preview = {
    ...working.preview,
    at: 4000,
    working: false,
    response: "The release notes are ready.",
  };
  await button(working.chat_title)
    .getByText("The release notes are ready.")
    .waitFor();
  assert.equal(
    await list.first().getAttribute("aria-label"),
    working.chat_title,
  );
  assert.equal(
    await button(working.chat_title)
      .locator('[data-preview="working"]')
      .count(),
    0,
  );
  await button(design.chat_title).tap();
  await page.getByText("three screen sizes", { exact: true }).waitFor();
  const input = page.getByRole("textbox", { name: "Message Codex" });
  await button("Insert").tap();
  await page.waitForFunction(
    () =>
      document.querySelector('textarea[aria-label="Message Codex"]')?.value ===
      "Test the layout.",
  );
  await button("Insert").waitFor({ state: "hidden" });
  assert.equal(prepared, false);
  await input.fill("Keep my draft.");
  await input.evaluate((field) => {
    const data = new DataTransfer();
    data.items.add(
      new File(["sample"], "mobile-example.txt", { type: "text/plain" }),
    );
    field.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
  });
  await page.getByTitle("Remove mobile-example.txt").waitFor();
  await check("chat");
  assert.equal(await stroke(button("Agent profile picture")), idleColor);
  const composerStyle = await page
    .locator("[data-agent-input-border]")
    .evaluate((el) => ({
      border: getComputedStyle(el).borderWidth,
      stroke: getComputedStyle(el, "::after").boxShadow,
    }));
  assert.equal(composerStyle.border, "0px");
  assert.ok(composerStyle.stroke.includes(idleColor));
  await button("All agents").tap();
  await button(design.chat_title).tap();
  await page.waitForFunction(
    () =>
      document.querySelector('textarea[aria-label="Message Codex"]')?.value ===
      "Keep my draft.",
  );
  await page.getByTitle("Remove mobile-example.txt").tap();
  await page
    .getByTitle("Remove mobile-example.txt")
    .waitFor({ state: "detached" });
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.waitForFunction(
    () =>
      document.querySelector('textarea[aria-label="Message Codex"]')?.value ===
      "Keep my draft.",
  );
  await button("Timer and agent settings").tap();
  const prompt = page.getByRole("textbox", { name: "Message for call 1" });
  await prompt.fill("Check the narrow screen again.");
  await page.waitForFunction(() =>
    document.querySelector('button[aria-label="Pause scheduled call 1"]'),
  );
  await check("timer");
  await button("Pause scheduled call 1").tap();
  await button("Resume scheduled call 1").waitFor();
  await button("Resume scheduled call 1").tap();
  await button("Pause scheduled call 1").waitFor();
  await button("Hide scheduler").tap();
  await button("All agents").tap();
  await page
    .getByRole("button", { name: /Scheduler/ })
    .first()
    .tap();
  await page
    .getByText("Check the narrow screen again.", { exact: false })
    .first()
    .waitFor();
  await check("schedules");
  await page
    .getByText("Check the narrow screen again.", { exact: false })
    .first()
    .tap();
  await prompt.waitFor();
  await check("edit");
  await button("Cancel scheduled call 1").tap();
  await page.getByText("No scheduled tasks").waitFor();
  await button("New task").tap();
  await pick("New agent");
  await prompt.waitFor();
  await prompt.fill("One more test schedule");
  await button("Pause scheduled call 1").waitFor();
  assert.equal(panels.length, 4);
  assert.equal(tasks.at(-1).chat_id, panels.at(-1).chat_id);
  await button("Cancel scheduled call 1").tap();
  await page.getByText("No scheduled tasks").waitFor();
  await page
    .getByRole("button", { name: /Panels/ })
    .first()
    .tap();
  await button("New Codex chat").tap();
  await input.waitFor();
  await button("Close agent panel").tap();
  await button("Add agent").tap();
  await page.getByText("New agent", { exact: true }).waitFor();
  await check("picker");
  await pick("New agent");
  await input.waitFor();
  await input.fill("Sample prompt for a synthetic agent");
  await input.press("Control+Enter");
  await page.waitForTimeout(500);
  assert.deepEqual(sent, ["Sample prompt for a synthetic agent"]);
  await button("Close agent panel").tap();
  await button("Add agent").tap();
  await pick(/Recipe index/);
  await input.waitFor();
  await check("resume");
  await button("Close agent panel").tap();
  await button(design.chat_title).waitFor();
  await page.setViewportSize({ width: 320, height: 600 });
  await check("narrow");
  await button(design.chat_title).tap();
  await input.waitFor();
  await check("compact");
  await page.evaluate(() => window.native.postMessage("back"));
  await button(design.chat_title).waitFor();
  await button(saved.title).tap();
  await page
    .getByText(saved.preview.response, { exact: true })
    .filter({ visible: true })
    .waitFor();
  assert.equal(await stroke(button("Agent profile picture")), offlineColor);
  await input.fill("Add the basil recipes.");
  assert.equal(
    panels.length,
    3,
    "Reading and drafting must not create a PC panel.",
  );
  await input.press("Control+Enter");
  await page.waitForFunction(
    () => document.querySelector("textarea[data-agent-input]")?.value === "",
  );
  await button("Close agent panel").waitFor();
  assert.deepEqual(sent, [
    "Sample prompt for a synthetic agent",
    "Add the basil recipes.",
  ]);
  assert.equal(panels.length, 4);
  assert.equal(panels.at(-1).chat_id, saved.id);
  assert.equal(await stroke(button("Agent profile picture")), idleColor);
  await button("Close agent panel").tap();
  await button(saved.title).waitFor();
  assert.equal(panels.length, 3);
  assert.equal(tasks.length, 0);
  assert.deepEqual(errors, []);
  console.log(
    "PASS: APK UI, encrypted session, rule drafts, attachment retention, reconnect, sending, scheduling a new agent, resume, close and Android Back.",
  );
} catch (e) {
  await shot("failure").catch(() => {});
  console.log((await page.locator("body").innerText()).slice(0, 400));
  throw e;
} finally {
  desktop.close();
  await browser.close();
}
