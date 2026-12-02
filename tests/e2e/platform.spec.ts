import { test, expect } from "@playwright/test";

// The seven SOW screens. Each test starts from a clean browser profile.

test("01 dashboard shows fleet status and the map region", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Fleet overview" })).toBeVisible();
  await expect(page.getByText("Devices online")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Fleet map" })).toBeVisible();
  await page.getByLabel("Filter by location").selectOption("MY");
  await expect(page).toHaveURL(/entity=MY/);
  await expect(page.getByRole("heading", { name: "Malaysia overview" })).toBeVisible();
});

test("02 register a device and add a hierarchy level", async ({ page }) => {
  await page.goto("/devices");
  await page.getByRole("button", { name: /Register device/ }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Device name").fill("Compressor Test 1");
  await dialog.getByLabel("Device id (optional)").fill("CMP-901");
  await dialog.getByRole("button", { name: "Register device" }).click();
  await expect(page).toHaveURL(/\/devices\/CMP-901/);
  await expect(page.getByRole("heading", { name: "Compressor Test 1" })).toBeVisible();

  await page.goto("/devices?tab=hierarchy");
  await page.getByRole("button", { name: /Add child/ }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Karnataka");
  await page.getByRole("dialog").getByRole("button", { name: "Add entity" }).click();
  await expect(page.getByRole("treeitem", { name: /Karnataka/ })).toBeVisible();
});

test("03 a temperature simulation raises a critical alert", async ({ page }) => {
  await page.clock.install();
  await page.goto("/devices/GBX-112");
  await expect(page.getByRole("heading", { name: "Gearbox 112" })).toBeVisible();
  await page.getByRole("radio", { name: /Gradual temperature rise/ }).check();
  await page.getByRole("button", { name: /Start simulation/ }).click();
  await expect(page.getByText("Simulation running")).toBeVisible();
  await page.clock.runFor(150_000);
  // The toast auto-dismisses; the device's alert history and health keep the result.
  await expect(page.getByRole("cell", { name: "Gearbox overheating" }).first()).toBeVisible();
  await expect(page.getByText("Critical").first()).toBeVisible();
  await page.getByRole("button", { name: /Stop simulation/ }).click();
  await expect(page.getByRole("button", { name: /Start simulation/ })).toBeVisible();
});

test("04 create a rule", async ({ page }) => {
  await page.goto("/rules");
  await page.getByRole("button", { name: /New rule/ }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Rule name").fill("Pump bearing watch");
  await dialog.getByRole("button", { name: /Create rule/ }).click();
  await expect(dialog.getByRole("alert")).toContainText(/threshold/i);
  await dialog.getByLabel(/^Threshold/).fill("80");
  await dialog.getByRole("button", { name: /Create rule/ }).click();
  await expect(page.getByRole("cell", { name: /Pump bearing watch/ }).first()).toBeVisible();
});

test("05 acknowledge and resolve an alert", async ({ page }) => {
  await page.goto("/alerts?focus=AL-1041");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("AL-1041");
  await dialog.getByRole("button", { name: "Acknowledge" }).click();
  await expect(dialog).toContainText(/Acknowledged/);
  await dialog.getByRole("button", { name: /Resolve/ }).click();
  const resolve = page.getByRole("dialog", { name: /Resolve AL-1041/ });
  await resolve.getByRole("textbox").fill("Bearing re-greased during test.");
  await resolve.getByRole("button", { name: "Resolve" }).click();
  await expect(page.getByText(/Bearing re-greased during test/).first()).toBeVisible();
});

test("06 stress test reports measured throughput", async ({ page }) => {
  await page.goto("/processing");
  await page.getByRole("button", { name: /1,000 devices × 20/ }).click();
  await page.getByRole("button", { name: /^Run .* readings/ }).click();
  await expect(page.getByRole("cell", { name: "20,000" }).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/awaiting server benchmark/).first()).toBeVisible();
});

test("07 analytics answers a suggested question", async ({ page }) => {
  await page.goto("/ai");
  await page.getByRole("button", { name: "Which devices show signs of degradation?" }).click();
  await expect(page.getByRole("article", { name: /degradation/ })).toContainText("MTR-113");
});
