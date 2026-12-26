import { expect } from "@playwright/test";
import { capturePlaywrightCheckpoint } from "../playwright-evidence";
import { test } from "../playwright-test";
import {
  createSecondEmailAccount,
  deleteSecondEmailAccount,
} from "./account-test-helpers";
import { openMail } from "./mail-test-helpers";

test("chooses which accounts appear in All Accounts", async ({
  page,
}, testInfo) => {
  const { emailAccountId } = await openMail(page);
  const secondAccount = await createSecondEmailAccount(emailAccountId);

  try {
    await page.reload();
    await page
      .getByRole("button", { name: /playwright-test\+/i })
      .last()
      .click();
    const chooseAccountsMenuItem = page.getByRole("menuitem", {
      name: "Choose accounts",
    });
    await expect(chooseAccountsMenuItem).toBeVisible();

    await page.locator("nextjs-portal").evaluateAll((portals) => {
      for (const portal of portals) portal.remove();
    });
    await expect(page.getByRole("menu").locator("kbd")).toHaveCount(0);

    await page.addInitScript(() => {
      Object.assign(window, {
        inboxZeroDesktop: { startAuth: async () => {} },
      });
    });
    for (const { userAgent, modifier, checkpoint } of [
      {
        userAgent: "Macintosh",
        modifier: "⌘",
        checkpoint: "account-shortcuts-mac",
      },
      {
        userAgent: "Windows NT 10.0",
        modifier: "Ctrl+",
        checkpoint: "account-shortcuts-windows",
      },
    ]) {
      await page.reload();
      await page.evaluate((userAgent) => {
        Object.defineProperty(navigator, "userAgent", {
          configurable: true,
          get: () => userAgent,
        });
      }, userAgent);
      await page
        .getByRole("button", { name: /playwright-test\+/i })
        .last()
        .click();
      await expect(page.getByRole("menu").locator("kbd")).toHaveText([
        `${modifier}0`,
        `${modifier}1`,
        `${modifier}2`,
      ]);
      await capturePlaywrightCheckpoint(page, testInfo, checkpoint);
    }

    await chooseAccountsMenuItem.click();

    const dialog = page.getByRole("dialog", { name: "Choose accounts" });
    await expect(dialog).toBeVisible();
    await expect(
      page.getByRole("menuitem", { name: "Choose accounts" }),
    ).toBeHidden();
    await expect(
      dialog.getByRole("checkbox", { name: new RegExp(secondAccount.name) }),
    ).toBeChecked();

    await capturePlaywrightCheckpoint(page, testInfo, "all-accounts-selection");

    await dialog
      .getByRole("checkbox", { name: new RegExp(secondAccount.name) })
      .uncheck();
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(
      page.getByText("All Accounts updated", { exact: true }),
    ).toBeVisible();

    await expect
      .poll(async () => {
        const response = await page.request.get("/api/user/email-accounts");
        const data = (await response.json()) as {
          emailAccounts: Array<{
            id: string;
            includeInAllAccounts: boolean;
          }>;
        };
        return data.emailAccounts.find(
          (emailAccount) => emailAccount.id === secondAccount.id,
        )?.includeInAllAccounts;
      })
      .toBe(false);
  } finally {
    await deleteSecondEmailAccount(secondAccount.accountId);
  }
});

test("Manage accounts shows the exact mailboxes named by the reconnect warning", async ({
  page,
}, testInfo) => {
  const failed = ["b", "c", "e"];
  await page.route("**/api/user/email-accounts", async (route) => {
    const response = await route.fetch();
    const accounts = await response.json();
    const template = accounts.emailAccounts[0];
    expect(template).toBeTruthy();
    const ids = [template.id, "b", "c", "d", "e"];
    await route.fulfill({
      json: {
        ...accounts,
        lastEmailAccountId: ids[0],
        emailAccounts: ids.map((id) => ({
          ...template,
          id,
          isPrimary: id === ids[0],
          name: `Mailbox ${id}`,
          email: `${id}@example.test`,
        })),
      },
    });
  });
  await page.route("**/api/user/error-messages", (route) =>
    route.fulfill({
      json: {
        "Account disconnected": {
          message: "3 mailboxes need to reconnect.",
          timestamp: new Date().toISOString(),
          actionUrl: "/accounts",
          actionLabel: "Manage accounts",
          affectedMailboxes: failed.map((id) => ({
            id,
            actionUrl: `/${id}/permissions/consent`,
            actionLabel: "Reconnect account",
          })),
        },
      },
    }),
  );
  await page.goto("/accounts");
  const warningsButton = page.getByRole("button", {
    name: /^Show \d+ warnings?$/,
  });
  const alerts = page.getByRole("dialog", { name: "Workspace warnings" });
  await expect(warningsButton).toContainText("3 mailboxes need to reconnect.");
  await expect(alerts).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Alerts", exact: true }),
  ).toHaveCount(0);
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  await expect(settings).toBeVisible();
  const gear = await settings.boundingBox();
  const triangle = await warningsButton.boundingBox();
  expect(triangle?.y).toBe(gear?.y);
  await expect(warningsButton).toHaveCSS("color", "rgb(246, 122, 100)");
  await warningsButton.click();
  await expect(page).toHaveURL(/\/accounts$/);
  await expect(
    alerts.getByRole("link", { name: "Warnings", exact: true }),
  ).toHaveAttribute("href", "/settings#warnings");
  await expect(alerts).toContainText("3 mailboxes need to reconnect.");
  const actions = page.getByRole("link", {
    name: /^Reconnect account .+@example\.test$/,
  });
  await expect(actions).toHaveCount(failed.length);
  for (const [index, id] of failed.entries()) {
    await expect(actions.nth(index)).toHaveAttribute(
      "href",
      `/${id}/permissions/consent`,
    );
    await expect(actions.nth(index)).toHaveAccessibleName(
      `Reconnect account ${id}@example.test`,
    );
  }
  const before = await actions.first().boundingBox();
  await alerts.getByRole("button", { name: "Dismiss alert" }).click();
  await expect(warningsButton).not.toContainText(
    "3 mailboxes need to reconnect.",
  );
  await expect(alerts.getByText("3 mailboxes need to reconnect.")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(alerts).toHaveCount(0);
  expect(await actions.first().boundingBox()).toEqual(before);
  await expect(actions).toHaveCount(failed.length);
  await capturePlaywrightCheckpoint(
    page,
    testInfo,
    "account-reconnect-targets",
  );
  await settings.click();
  const sections = page.getByRole("navigation", { name: "Settings sections" });
  await expect(
    sections.getByRole("button", { name: "General", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  const details = page.getByRole("region", { name: "Settings content" });
  const headings = details.getByRole("heading");
  await expect(headings.first()).toHaveText("Warnings");
  await expect(headings.nth(1)).toHaveText("Preferences");
  await details.locator("#warnings summary").click();
  await expect(
    details.getByText("3 mailboxes need to reconnect."),
  ).toBeVisible();
});
