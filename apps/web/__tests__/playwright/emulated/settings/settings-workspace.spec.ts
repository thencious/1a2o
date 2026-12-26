import { expect } from "@playwright/test";
import { test } from "../playwright-test";
import { getEmailAccount } from "../account-test-helpers";
import { capturePlaywrightCheckpoint } from "../playwright-evidence";

test("opens Settings in the workspace, preserves deep links and navigates back", async ({
  page,
}, testInfo) => {
  const { id } = await getEmailAccount(page);
  await page.goto(`/${id}/mail?settings=open`);
  await expect(page).toHaveURL(/\/settings$/);
  const nav = page.getByRole("navigation", { name: "Settings sections" });
  await nav.getByRole("button", { name: "Mail", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Email Accounts", exact: true }),
  ).toBeVisible();
  await nav.getByRole("button", { name: "Agents", exact: true }).click();
  await expect(
    page.getByRole("combobox", { name: "Default agent editor" }),
  ).toBeVisible();
  await page.goBack();
  await expect(
    nav.getByRole("button", { name: "Mail", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.goto("/settings#calendar-settings");
  await expect(
    page.getByRole("combobox", { name: "Default calendar view" }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const calendarMailbox = page.getByRole("combobox", {
    name: "Mailbox for calendar settings",
  });
  await expect(calendarMailbox).toBeVisible();
  await nav.getByRole("button", { name: "General", exact: true }).click();
  await expect(calendarMailbox).toBeHidden();
  await nav.getByRole("button", { name: "Calendars", exact: true }).click();
  await expect(calendarMailbox).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Timezone", exact: true }),
  ).toBeVisible();
  await capturePlaywrightCheckpoint(
    page,
    testInfo,
    "workspace-settings-calendar",
  );
});

test("opens the Settings workspace from the sidebar", async ({ page }) => {
  const { id } = await getEmailAccount(page);
  await page.goto(`/${id}/mail`);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const sections = page.getByRole("navigation", { name: "Settings sections" });
  await expect(sections).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "Workspace warnings" }),
  ).toHaveCount(0);
  await expect(
    sections.getByRole("button", { name: "Warnings", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Preferences" }),
  ).toBeVisible();
  await expect(
    sections.getByRole("button", { name: "General", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/${id}/mail$`));
});

test("opens the Settings workspace from Command K", async ({ page }) => {
  const { id } = await getEmailAccount(page);
  await page.goto(`/${id}/mail`);
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  await page.keyboard.press(`${modifier}+KeyK`);
  await page.getByPlaceholder("Type a command or search...").fill("settings");
  await page
    .getByRole("option")
    .filter({ has: page.getByText("Settings", { exact: true }) })
    .click();
  await expect(
    page.getByRole("navigation", { name: "Settings sections" }),
  ).toBeVisible();
});

test("opens mail from Command K", async ({ page }, testInfo) => {
  const { id: emailAccountId } = await getEmailAccount(page);
  await page.goto("/settings");
  await expect(
    page.getByRole("heading", { name: "Settings", exact: true }),
  ).toBeVisible({ timeout: 60_000 });

  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  await page.keyboard.press(`${modifier}+KeyK`);
  const search = page.getByPlaceholder("Type a command or search...");
  await expect(search).toBeVisible();
  await search.fill("go to mail");
  await page.getByRole("option", { name: "Go to Mail", exact: true }).click();

  await expect(page).toHaveURL(new RegExp(`/${emailAccountId}/mail$`));
  await expect(
    page.getByRole("listbox", { name: "Conversations" }),
  ).toBeVisible({ timeout: 60_000 });
  await capturePlaywrightCheckpoint(page, testInfo, "command-k-go-to-mail");
});
