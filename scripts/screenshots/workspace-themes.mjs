import assert from "node:assert/strict";

// Measure the rendered foreground over the painted stack, including translucent
// prompt bubbles. These checks target solid surfaces, not media or gradients.
async function readable(locator, label) {
  const ratio = await locator.evaluate((node) => {
    const ctx = document.createElement("canvas").getContext("2d");
    function luminance() {
      const rgb = ctx.getImageData(0, 0, 1, 1).data;
      return [0.2126, 0.7152, 0.0722].reduce((sum, weight, index) => {
        const c = rgb[index] / 255;
        return (
          sum +
          weight * (c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
        );
      }, 0);
    }
    const parents = [];
    for (let el = node; el; el = el.parentElement) parents.unshift(el);
    for (const el of parents) {
      ctx.fillStyle = getComputedStyle(el).backgroundColor;
      ctx.fillRect(0, 0, 1, 1);
    }
    const bg = luminance();
    ctx.fillStyle = getComputedStyle(node).color;
    ctx.fillRect(0, 0, 1, 1);
    const fg = luminance();
    return (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05);
  });
  console.log(`${label} contrast ${ratio.toFixed(2)}:1`);
  assert.ok(ratio >= 4.5, `${label} contrast is ${ratio.toFixed(2)}:1`);
}

export async function checkWorkspaceThemes(page, snapshot) {
  const navigate = (name) =>
    page.evaluate((tab) => {
      const path = `/showcase-account/${tab}`;
      history.replaceState({}, "", path);
      window.navigate(path);
    }, name);
  async function both(name, verify) {
    await page.mouse.move(0, 1);
    for (const mode of ["light", "dark"]) {
      await page.evaluate((theme) => {
        localStorage.setItem("theme", theme);
        window.dispatchEvent(
          new StorageEvent("storage", {
            key: "theme",
            newValue: theme,
            storageArea: localStorage,
          }),
        );
      }, mode);
      await page.waitForFunction(
        (theme) => document.documentElement.classList.contains(theme),
        mode,
      );
      await snapshot(`${name}-${mode}`, 1120, 680);
      await verify?.(mode);
    }
  }

  await page
    .locator('[data-home-section="todo"]')
    .getByText("Important", { exact: true })
    .waitFor();
  await both("home");
  const mail = page.locator('[data-home-section="mail"]');
  await mail.getByText("Avery Reed", { exact: true }).first().click();
  await both("mail-reader", async (mode) => {
    await mail.getByRole("button", { name: "Reply", exact: true }).first().hover();
    const tip = page.getByRole("tooltip");
    await tip.waitFor();
    assert.ok(
      await tip.evaluate(
        (el) =>
          getComputedStyle(el).backgroundColor ===
          getComputedStyle(document.body).backgroundColor,
      ),
      `${mode} tooltip should use the workspace background`,
    );
    await readable(tip.getByText("Reply", { exact: true }), `${mode} shortcut label`);
    await readable(tip.locator("kbd").first(), `${mode} shortcut key`);
    await snapshot(`mail-tooltip-${mode}`, 1120, 680);
    await page.keyboard.press("Escape");
    await page.mouse.move(0, 1);
  });
  await navigate("agents");
  const panel = (id) => page.locator(`[data-agent-panel=${id}]:visible`);
  const prompt = panel("p1").locator(
    "textarea[data-agent-input]:visible:enabled",
  );
  const response = panel("p1")
    .getByText(/drawing.*event schedule/)
    .first();
  const draft = "Can you review the list before our meeting?";
  await prompt.fill(draft);
  await response.waitFor();
  const connected = await prompt.elementHandle();
  const verifyAgent = async (mode) => {
    assert.ok(
      await connected.evaluate((el) => el.isConnected),
      "Theme change remounted composer",
    );
    assert.equal(await prompt.inputValue(), draft);
    await readable(response, `${mode} agent response`);
    await readable(prompt, `${mode} agent draft`);
    await readable(
      panel("p1").getByRole("combobox", { name: "Reasoning effort" }),
      `${mode} reasoning selector`,
    );
    await readable(
      page.getByRole("button", { name: "Add agent", exact: true }).first(),
      `${mode} primary action`,
    );
  };
  await both("agents", verifyAgent);
  await panel("p0").getByRole("button", { name: "Show CLI editor" }).click();
  await panel("p0").locator(".xterm:visible").waitFor();
  await both("terminal", verifyAgent);
  await panel("p0").getByRole("button", { name: "Show Chat editor" }).click();
  const group = page.getByRole("group", { name: "Agents view" });
  await group.getByRole("button", { name: /Scheduler/ }).click();
  await page
    .getByRole("searchbox", { name: "Search scheduled tasks" })
    .waitFor();
  await both("scheduler");
  await group.getByRole("button", { name: /Panels/ }).click();
  await page
    .getByRole("button", { name: "Add agent", exact: true })
    .first()
    .click();
  await page.getByText("New agent", { exact: true }).first().waitFor();
  await both("picker", (mode) =>
    readable(
      page
        .getByRole("option")
        .filter({ hasText: "Studio launch" })
        .getByText("Studio launch"),
      `${mode} agent picker`,
    ),
  );
  await page.keyboard.press("Escape");
  for (const name of ["todo", "notes"]) {
    await navigate(name);
    const editor = page.frameLocator("iframe[data-workspace-editor]:visible");
    const item = editor
      .locator(name === "todo" ? ".task-title" : ".note-row")
      .first();
    await item.click();
    await editor.locator(".cm-editor").first().waitFor();
    await both(name, async (mode) => {
      await editor.locator(`html.${mode}`).waitFor({ state: "attached" });
      await readable(item, `${mode} ${name}`);
      if (name === "todo") {
        await readable(
          editor.getByRole("button", { name: "Active", exact: true }),
          `${mode} active task filter`,
        );
      }
    });
  }
  await navigate("calendars");
  await page
    .getByRole("group", { name: "Calendar view" })
    .getByRole("button", { name: "Week" })
    .click();
  await both("calendar");
  await page.getByRole("button", { name: "New event", exact: true }).click();
  await page.getByRole("dialog").waitFor();
  await both("event", (mode) =>
    readable(
      page.getByRole("dialog").locator("select").first(),
      `${mode} calendar field`,
    ),
  );
  await page.keyboard.press("Escape");
  await navigate("messages");
  await page
    .getByText("Mina Park", { exact: true })
    .filter({ visible: true })
    .first()
    .click();
  const text = page
    .getByText("Can you send me the design files?", { exact: true })
    .first();
  await text.waitFor();
  await both("messages", (mode) => readable(text, `${mode} message`));
  console.log(
    "Workspace light and dark screenshots, draft retention and contrast checks passed.",
  );
}
