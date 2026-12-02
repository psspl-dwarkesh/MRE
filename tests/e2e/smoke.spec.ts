import { test, expect } from "@playwright/test";

// Core rehearsal path. Run against a production build (npm run start).
test("welcome → platform → GEN-07 case → explain", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await page.getByRole("link", { name: /Open the platform/i }).first().click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByRole("heading", { name: "Fleet overview" })).toBeVisible();

  await page.goto("/assets");
  await expect(page.getByRole("heading", { name: "Asset Performance" })).toBeVisible();

  await page.goto("/investigations/INV-2007");
  await expect(page.getByText(/0\.4 MWh/).first()).toBeVisible();

  await page.getByRole("button", { name: /Explain finding/i }).click();
  await expect(page.getByRole("dialog")).toContainText("€30");
});

test("tariff change updates exposure to €40", async ({ page }) => {
  await page.goto("/investigations/INV-2007");
  // Role queries skip hidden nodes: while the case streams in, React briefly keeps a hidden copy
  // of the streamed segment beside the visible one, which made a label query match twice.
  const tariff = page.getByRole("spinbutton", { name: /Tariff in euro per MWh/i });
  await tariff.fill("100");
  await expect(page.getByText("€40", { exact: false }).first()).toBeVisible();
});
