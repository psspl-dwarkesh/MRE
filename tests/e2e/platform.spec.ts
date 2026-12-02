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

test("03 a device page shows its readings and alert history", async ({ page }) => {
  await page.goto("/devices/GBX-002");
  await expect(page.getByRole("heading", { name: "Gearbox 002" })).toBeVisible();
  // GBX-002's seeded critical alert comes from the "Gearbox overheating" rule.
  await expect(page.getByText("Gearbox overheating").first()).toBeVisible();
  await expect(page.getByText("Critical").first()).toBeVisible();
  // The portal exposes no simulation controls.
  await expect(page.getByRole("button", { name: /simulation/i })).toHaveCount(0);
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

test("06 processing shows the ingestion pipeline and failed records", async ({ page }) => {
  await page.goto("/processing");
  await expect(page.getByRole("heading", { name: "Processing & performance" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ingestion pipeline" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Failed records" })).toBeVisible();
  await expect(page.getByText("Ingestion rate").first()).toBeVisible();
});

test("07 analytics answers a suggested question", async ({ page }) => {
  await page.goto("/ai");
  await page.getByRole("button", { name: "Which devices show signs of degradation?" }).click();
  await expect(page.getByRole("article", { name: /degradation/ })).toContainText("MTR-113");
});
