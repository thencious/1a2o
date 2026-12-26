import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { chromium, expect } from "../../apps/web/node_modules/@playwright/test/index.mjs";
import { basics, bundle, html } from "../screenshots/shared.mjs";

const assets = resolve("apps/web/public/open-todo-zero");
const out = resolve(".context/qa/task-calendar-setup");
mkdirSync(out, { recursive: true });

// Use the real iframe, host bridge, warnings popover and duplicate dialog.
// Only the account, server actions and provider responses are synthetic.
const shell = await bundle({
  mocks: {
    ...basics,
    "@/components/WorkspaceRetention": `
      export const useVisibleWorkspacePathname = () => "/owner/todo";
      export const useWorkspaceHref = href => href;
    `,
    "@/utils/actions/notes": `
      export const saveNotesAction = () => {}, noteToTaskAction = () => {},
        taskToNoteAction = () => {}, analyzeNotesAction = () => {};
    `,
    "@/utils/actions/todo": `
      const ok = async () => ({data:{}});
      export const getTodoPreferencesAction = ok, saveTodoPreferencesAction = ok,
        analyzeTodoAction = ok, runTodoRemindersAction = ok, resolveTodoCalendarAction = ok;
      export const saveTodoAction = async () => ({data:{revision:"saved"}});
      export async function syncTodoCalendarAction({taskId, target}) {
        const result = kind => ({data:{kind,taskId}});
        if(window.scenario === "links") return {data:{kind:"disabled",reason:"timing_or_rules",taskId}};
        if(window.scenario === "retry" && !window.retrying) return {serverError:"Cannot read calendar."};
        if(window.scenario === "duplicate") return {data:{kind:"duplicate",taskId,prompt:{
          taskTitle:"Send project proposal", taskId,
          candidates:[], otherTasks:["Review project proposal"],
          proposal:{hash:"123",title:"Proposal",allDay:true,start:"2026-11-20",timezone:"UTC"}
        }}};
        if(["unchanged","skipped","cleared"].includes(window.scenario)){
          await new Promise(resolve=>window.releaseCheck=resolve);
          return result(window.scenario === "cleared" ? "disabled" : window.scenario);
        }
        if(window.scenario==="retry") return result("unchanged");
        return result(target?"created":"needs-calendar");
      }
    `,
  },
  source: `
    import {createRoot} from "react-dom/client";
    import {TodoWorkspace} from "@/app/(app)/[emailAccountId]/todo/TodoWorkspace";
    import {WorkspaceAlertsProvider, WorkspaceAlerts} from "@/components/workspace/WorkspaceAlerts";
    import {Toaster} from "@/components/Toast";
    window.requests=[];
    addEventListener("message",event=>{
      if(event.origin===location.origin && event.data?.channel==="inbox-todo")window.requests.push(event.data);
    });
    createRoot(document.getElementById("root")).render(
      <WorkspaceAlertsProvider>
        <TodoWorkspace/>
        <WorkspaceAlerts placement="floating"/>
        <Toaster/>
      </WorkspaceAlertsProvider>
    );
  `,
});

const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  for (const scenario of [
    "default",
    "ask",
    "empty",
    "links",
    "unchanged",
    "skipped",
    "cleared",
    "retry",
    "duplicate",
    "off",
    "priorities",
    "editor",
  ]) {
    const task = {
      id: "fixture",
      title: "Send project proposal",
      confirmedTitle: "Send project proposal",
      createdAt: Date.now(),
      notes: "Fictional task",
      aiState: "success",
      completedAt: null,
      priority: "important",
      aiEvidence: {
        arguments: {
          calendar_kind: "deadline",
          calendar_explicit_time: true,
          calendar_title: "Send project proposal",
          calendar_start_local: "2026-11-20T14:00:00",
          calendar_end_local: null,
        },
        timeContext: { sender_timezone: "America/Los_Angeles" },
      },
    };
    if (scenario === "editor") {
      task.aiEvidence = undefined;
      task.estimatedSeconds = 5400;
    }
    if (scenario === "cleared") {
      task.deadlineOverride = true;
      task.deadline = null;
    }
    const bootstrap = {
      revision: "base",
      tasks: [task],
      workspace: "tasks",
      aiAvailable: false,
      preferences: {
        defaultCalendar: null,
        calendarMode: ["off", "editor", "priorities"].includes(scenario) ? "off" : null,
        policy: {
          autoAnalyze: false,
          estimateWork: false,
          calendarTimed: true,
          calendarAllDay: true,
          remindersEnabled: false,
        },
      },
    };
    if (scenario === "priorities") {
      task.order = 0;
      task.deadline = { at: Date.now() - 75_000, source: "manual" };
      bootstrap.tasks.push({
        ...task,
        id: "urgent",
        title: "Review the figures",
        confirmedTitle: "Review the figures",
        priority: "urgent",
        order: 1,
        deadline: { at: Date.now() + 7_200_000, source: "manual" },
      });
    }
    const context = await browser.newContext({
      viewport: { width: 1280, height: 850 },
      colorScheme: "dark",
    });
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://localhost:3999") return route.abort();
      if (url.pathname === "/owner/todo")
        return route.fulfill({
          contentType: "text/html",
          body: html(
            shell,
            "#root{height:100dvh;display:flex}",
            `<script>window.scenario=${JSON.stringify(scenario)}</script>`,
          ),
        });
      if (url.pathname === "/api/user/todo/app")
        return route.fulfill({
          contentType: "text/html",
          body: readFileSync(resolve(assets, "index.html"), "utf8").replace(
            "<!--INBOX_TODO_BOOTSTRAP-->",
            `<script id="inbox-todo-bootstrap" type="application/json">${JSON.stringify(bootstrap)}</script>`,
          ),
        });
      if (url.pathname === "/api/user/todo/state") return route.fulfill({ json: bootstrap });
      if (url.pathname === "/api/user/calendar/catalog")
        return route.fulfill({
          json: {
            calendars:
              scenario === "empty"
                ? []
                : [
                    {
                      name: "Personal",
                      accountEmail: "owner@example.com",
                      connectionId: "connected",
                      calendarId: "primary",
                      writable: true,
                    },
                    { name: "Read only", writable: false },
                  ],
            warnings: [],
          },
        });
      if (url.pathname.startsWith("/open-todo-zero/"))
        return route.fulfill({
          body: readFileSync(resolve(assets, url.pathname.slice("/open-todo-zero/".length))),
          contentType:
            { ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css" }[
              extname(url.pathname)
            ] || "application/octet-stream",
        });
      return route.fulfill({ json: { enabled: false } });
    });

    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    const errors = [];
    page.on("pageerror", (error) => {
      errors.push(error.message);
      console.error(error.message);
    });
    await page.goto("http://localhost:3999/owner/todo");
    const frame = page.frameLocator("iframe");
    const trigger = page.getByRole("button", { name: /^Show \d+ warnings?$/ });
    const warning = page.getByRole("dialog", { name: "Workspace warnings" });
    const editor = frame.locator(".editor-box");
    await expect(editor).toBeVisible();
    if (scenario === "priorities") {
      const urgent = frame.getByRole("region", { name: "Urgent tasks" });
      await expect(urgent.locator(".task-row")).toHaveCount(2);
      await expect(frame.getByRole("region", { name: "Overdue tasks" })).toHaveCount(0);
      await expect(urgent.locator("[data-due-part=second]")).toHaveCount(0);
      await expect(frame.locator("#deadline-countdown")).toHaveText(/^−00:01:\d\d$/);
      const saved = () => frame.locator("#detail-pane").evaluate(() =>
        JSON.parse(localStorage.getItem(window.WorkspaceRuntime.storage.tasks.key))[0],
      );
      await frame.locator("#edit-deadline").click();
      await expect(frame.locator("#due-time")).toHaveValue(/^\d\d:\d\d$/);
      await frame.locator("#deadline-dialog").getByRole("button", { name: "Save" }).click();
      assert.equal((await saved()).deadline.at, task.deadline.at);
      await urgent.getByRole("button", { name: `Reorder ${task.title}` }).press("ArrowDown");
      await expect(urgent.locator(".task-row").last()).toHaveAttribute("data-task-id", task.id);
      assert.equal((await saved()).priority, "important");
    } else if (scenario === "editor") {
      await checkTaskEditor(page, frame);
    } else if (scenario === "links") {
      await trigger.click();
      await expect(warning).toContainText("No calendar event was added");
      await expect(warning).toContainText(task.title);
      await expect(warning.getByRole("link", { name: "Automation" })).toHaveAttribute(
        "href",
        "/showcase-account/automation?domain=tasks",
      );
      await page.screenshot({ path: resolve(out, "warning.png") });
      await warning.getByRole("button", { name: "Task timing" }).click();
      await expect(warning).toBeHidden();
      await expect(frame.locator("#due-date")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(frame.locator("#deadline-dialog")).not.toBeVisible();
      await expect(frame.locator("#detail-content")).toBeVisible();
      await trigger.click();
      await warning.getByRole("button", { name: "Default calendar" }).click();
      await expect(warning).toBeHidden();
      await expect(frame.locator("#settings-dialog")).toBeVisible();
      await expect(frame.locator("#todo-calendar-mode")).toBeFocused();
    } else if (["unchanged", "skipped", "cleared"].includes(scenario)) {
      await page.waitForFunction(() => typeof window.releaseCheck === "function");
      const before = await editor.boundingBox();
      await page.evaluate(() => window.releaseCheck());
      await frame
        .locator("body")
        .evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            ),
        );
      assert.deepEqual(await editor.boundingBox(), before);
      await expect(trigger).toHaveCount(0);
      await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
      await expect(frame.getByText("Calendar checked.")).toHaveCount(0);
      await page.screenshot({ path: resolve(out, `${scenario}.png`) });
    } else if (scenario === "retry") {
      await trigger.click();
      await expect(warning).toContainText("Cannot read calendar.");
      await page.keyboard.press("Escape");
      await page.evaluate(() => (window.retrying = true));
      await frame
        .locator("body")
        .evaluate(() =>
          window.InboxTodoHost.save(JSON.parse(localStorage.getItem("still.tasks.v1"))),
        );
      await expect(trigger).toHaveCount(0);
      assert.equal(
        await page.evaluate(() => window.requests.filter((r) => r.type === "calendar").length),
        2,
      );
    } else if (scenario === "duplicate") {
      await expect(
        page.getByRole("dialog", { name: "Update an existing calendar event?" }),
      ).toBeVisible();
      await expect(trigger).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Keep existing" })).toHaveCount(0);
      await page.getByRole("button", { name: "Skip this task" }).click();
      await expect(page.getByText("Calendar suggestion skipped.")).toBeVisible();
    } else if (scenario === "off") {
      assert.equal(
        await page.evaluate(() => window.requests.filter((r) => r.type === "calendar").length),
        0,
      );
      await expect(trigger).toHaveCount(0);
    } else {
      const dialog = frame.getByRole("dialog", { name: "Choose a calendar for this task" });
      await expect(dialog).toBeVisible();
      if (scenario === "empty") {
        await expect(dialog).toContainText("No editable calendars found");
        await expect(
          dialog.getByRole("button", { name: "Add to calendar", exact: true }),
        ).toBeDisabled();
        await dialog.getByRole("button", { name: "Not now", exact: true }).click();
      } else {
        const select = dialog.getByRole("combobox", { name: "Calendar for this task" });
        await expect(select.locator("option")).toHaveCount(2);
        await select.selectOption({ index: 1 });
        if (scenario === "ask") await dialog.getByRole("checkbox").uncheck();
        await page.screenshot({ path: resolve(out, `${scenario}.png`) });
        await dialog.getByRole("button", { name: "Add to calendar", exact: true }).click();
        await expect(dialog).not.toBeVisible();
        await expect(page.getByText("Calendar event saved.")).toBeVisible();
        const requests = await page.evaluate(() => window.requests),
          prefs = requests.find((x) => x.type === "preferences-save").input;
        assert.equal(prefs.calendarMode, scenario);
        if (scenario === "default") assert.equal(prefs.defaultCalendar.calendarId, "primary");
        else assert.equal(prefs.defaultCalendar, undefined);
        assert.equal(
          requests.filter((x) => x.type === "calendar").at(-1).input.target.calendarId,
          "primary",
        );
      }
    }
    await expect(frame.locator("#todo-calendar-status")).toHaveCount(0);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ scenario, passed: true }));
    await context.close();
  }
} finally {
  await browser.close();
}

async function checkTaskEditor(page, frame) {
  const field = (selector) => frame.locator(selector);
  const dialog = frame.getByRole("dialog", { name: "Due date" });
  const storedTask = () =>
    field("#detail-pane").evaluate(() => {
      const key = window.WorkspaceRuntime.storage.tasks.key;
      return JSON.parse(localStorage.getItem(key))[0];
    });

  await field("#edit-deadline").click();
  await dialog.getByRole("button", { name: "Tomorrow" }).click();
  const date = await field("#due-date").inputValue();
  await field("#due-time").fill("16:45");
  assert.equal((await storedTask()).deadline ?? null, null);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(field("#deadline-label")).toContainText("Tomorrow 16:45");
  await expect(field("#estimate-label")).toHaveText("1h 30m");
  const countdown = field("#deadline-countdown");
  assert.ok(
    await countdown.evaluate(
      (el) => el.textContent === document.querySelector("[data-countdown]").textContent,
    ),
  );
  const first = await countdown.textContent();
  await expect(countdown).not.toHaveText(first);
  assert.equal((await storedTask()).deadline.local, `${date}T16:45:00`);

  // A failed update must leave the saved deadline and reminder lead intact.
  const update = field(".editor-toolbar #update-ai");
  await expect(update).toHaveAccessibleName("Update task");
  await expect(update).toHaveText("Update task");
  await update.hover();
  await expect(update).toHaveAttribute("title", "Update task details with context");
  await page.screenshot({ path: resolve(out, "update-task.png") });
  const notes = field(".cm-content");
  await notes.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.insertText("    ");
  await expect(update).toBeDisabled();
  await page.keyboard.press("Control+a");
  await page.keyboard.insertText("Fictional task");
  await expect(update).toBeEnabled();
  await update.evaluate(() => {
    window.StillOpenRouter.isConnected = () => true;
    window.StillOpenRouter.detect = () =>
      new Promise((_, reject) => {
        window.rejectTiming = () => reject(new Error("Timing unavailable"));
      });
  });
  await update.click();
  await expect(update).toBeDisabled();
  await expect(field("#deadline-label")).toContainText("Tomorrow 16:45");
  await expect(field("#estimate-label")).toHaveText("1h 30m");
  const pending = await storedTask();
  assert.equal(pending.deadline.local, `${date}T16:45:00`);
  assert.equal(pending.deadlineOverride, true);
  assert.equal(pending.estimatedSeconds, 5400);
  await update.evaluate(() => window.rejectTiming());
  await expect(update).toBeEnabled();
  await expect(field("#toast-message")).toHaveText("Timing unavailable");
  await field("#dismiss-toast").click();
  assert.deepEqual((await storedTask()).deadline, pending.deadline);
  assert.equal((await storedTask()).estimatedSeconds, 5400);

  await field("#edit-deadline").click();
  await dialog.getByRole("button", { name: "Today" }).click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  assert.equal((await storedTask()).deadline.local, `${date}T16:45:00`);
  await field("#edit-deadline").click();
  await dialog.getByRole("button", { name: "Clear deadline" }).click();
  await expect(field("#deadline-label")).toHaveText("Set due date");
  assert.equal((await storedTask()).deadline, null);
  await expect(countdown).toHaveText("—");
  await expect(field("#estimate-label")).toHaveText("1h 30m");
  await field("#edit-deadline").click();
  await dialog.getByRole("button", { name: "Tomorrow" }).click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(field("#deadline-label")).toHaveText("Tomorrow 23:59");
  assert.equal((await storedTask()).deadline.local, `${date}T23:59:59`);
  await field("#edit-deadline").click();
  await dialog.getByRole("button", { name: "Clear deadline" }).click();
  // Edits feed reminders immediately and take precedence over an older AI response.
  const estimate = field("#edit-estimate");
  const estimateDialog = field("#estimate-dialog");
  await estimate.click();
  await field("#estimate-hours").fill("2");
  await field("#estimate-minutes").fill("15");
  await field("#estimate-minutes").press("Enter");
  await expect(estimate).toContainText("2h 15m");
  assert.equal((await storedTask()).estimatedSeconds, 8100);
  await estimate.click();
  await estimateDialog.getByText("30m", { exact: true }).click();
  await estimateDialog.getByRole("button", { name: "Cancel" }).click();
  assert.equal((await storedTask()).estimatedSeconds, 8100);
  await update.evaluate(() => {
    window.StillOpenRouter.detect = () => new Promise((resolve) => {
      window.resolveTiming = () => resolve({estimatedSeconds: 300, deadline: null});
    });
  });
  await update.click();
  await estimate.click();
  await estimateDialog.getByRole("button", { name: "Clear estimate" }).click();
  await expect(estimate).toContainText("Set estimate");
  await expect.poll(() => update.evaluate(() => typeof window.resolveTiming)).toBe("function");
  await update.evaluate(() => window.resolveTiming());
  await expect(update).toBeEnabled();
  assert.equal((await storedTask()).estimatedSeconds, null);
  await field("#priority").selectOption("unimportant");
  assert.equal((await storedTask()).priority, "unimportant");

  await page.setViewportSize({ width: 810, height: 660 });
  const title = "Review the launch checklist and confirm final edits with the design team";
  await field("#detail-title").fill(title);
  assert.ok(
    await field("#detail-title").evaluate(
      (el) => {
        const title = el.getBoundingClientRect();
        const due = document.getElementById("edit-deadline").getBoundingClientRect();
        return el.scrollWidth > el.clientWidth && title.right <= due.left && title.bottom > due.top;
      },
    ),
  );
  await expect(field(".editor-toolbar #add-to-notes")).toHaveText("Add to notes");
  await field("#detail-title").press("Enter");
  await expect(field(".cm-editor [contenteditable=true]")).toBeFocused();
  assert.equal((await storedTask()).title, title);
  await field("#source-toggle").click();
  await expect(field("#source-toggle")).toHaveAttribute("aria-pressed", "true");
  await field("#source-toggle").click();
  await expect(field("#source-toggle")).toHaveAttribute("aria-pressed", "false");
  assert.equal((await storedTask()).notes, "Fictional task");

  await page.setViewportSize({ width: 390, height: 820 });
  await field("#back-to-tasks").click();
  await expect(field("#detail-pane")).toBeHidden();
  await frame.getByRole("button", { name: title, exact: true }).click();
  await expect(field("#detail-title")).toHaveValue(title);
  assert.ok(
    await field("#detail-pane").evaluate(
      (el) => el.clientHeight >= innerHeight - 1 && el.scrollWidth <= el.clientWidth,
    ),
  );
}
