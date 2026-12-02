import { test, expect } from "@playwright/test";

// The docked "Overview" walkthrough video on portal pages. Each test starts from a clean profile,
// where the card is open on the first visit.

test("overview video is open on a first visit and serves the video and captions", async ({ page, request }) => {
  await page.goto("/dashboard");
  const card = page.getByRole("region", { name: "Overview video" });
  await expect(card).toBeVisible();
  await expect(card.getByText(/\d+ minutes?/)).toBeVisible();
  await expect(card.locator("video source")).toHaveAttribute("src", "/overview.mp4");
  await expect(card.locator('video track[kind="captions"]')).toHaveAttribute("src", "/overview.vtt");

  const video = await request.get("/overview.mp4", { headers: { Range: "bytes=0-1023" } });
  expect([200, 206]).toContain(video.status());
  expect(video.headers()["content-type"]).toContain("video/mp4");
  const captions = await request.get("/overview.vtt");
  expect(captions.ok()).toBeTruthy();
  expect(await captions.text()).toMatch(/^WEBVTT/);
});

test("overview video collapses, stays collapsed across reloads, and reopens", async ({ page }) => {
  await page.goto("/dashboard");
  const card = page.getByRole("region", { name: "Overview video" });
  await card.getByRole("button", { name: "Minimize overview video" }).click();
  const launcher = page.getByRole("button", { name: "Watch overview" });
  await expect(launcher).toBeVisible();
  await expect(card).toBeHidden();

  await page.goto("/alerts");
  await expect(page.getByRole("button", { name: "Watch overview" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Overview video" })).toBeHidden();

  await page.getByRole("button", { name: "Watch overview" }).click();
  await expect(page.getByRole("region", { name: "Overview video" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", { name: "Overview video" })).toBeHidden();
});
