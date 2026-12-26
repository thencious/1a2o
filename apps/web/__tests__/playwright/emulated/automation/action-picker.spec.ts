import { expect } from "@playwright/test";
import { test } from "../playwright-test";
import { getEmailAccountId } from "../account-test-helpers";
import { markAutomationOnboardingViewed } from "./automation-tabs-test-helpers";

test("keeps the action menu anchored when switching between long and short lists", async ({
  page,
}) => {
  const accountId = await getEmailAccountId(page);
  await markAutomationOnboardingViewed(page);
  await page.setViewportSize({ width: 1080, height: 760 });
  await page.goto(`/${accountId}/automation`);
  await page
    .getByRole("button", { name: "Add Automation", exact: true })
    .click();
  const trigger = page
    .getByRole("combobox", { name: "Action type", exact: true })
    .first();
  await trigger.click();

  const tabs = page.getByRole("listbox", { name: "Destination tab" });
  const tab = (name: string) => tabs.getByRole("option", { name, exact: true });
  await tab("Notes").hover();
  await expect(tab("Notes")).toHaveAttribute("aria-selected", "true");
  const original = await tabs.boundingBox();
  expect(original).not.toBeNull();

  for (const name of ["Tasks", "Agents", "Messages", "Mail"]) {
    await tab(name).hover();
    await expect(tab(name)).toHaveAttribute("aria-selected", "true");
    await expect(
      page.getByRole("listbox", { name: `${name} actions` }),
    ).toBeVisible();
    expect(await tabs.boundingBox()).toEqual(original);
  }

  const actions = page.getByRole("listbox", { name: "Mail actions" });
  const last = actions.getByRole("option").last();
  await expect(last).not.toBeInViewport();
  await actions.hover();
  await page.mouse.wheel(0, 1600);
  await expect(last).toBeInViewport();
  expect(await tabs.boundingBox()).toEqual(original);
  await page.keyboard.press("Escape");
  await expect(tabs).toBeHidden();
  await expect(trigger).toBeFocused();
});
