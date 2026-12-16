import { test, expect } from "@playwright/test";
test("search and navigate", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Find a location").fill("Chicago, IL");
  await page.getByText("Search", { exact: true }).click();
  await page.locator(".result").first().click();
  await expect(page.locator(".maplibregl-marker")).toHaveCount(1);
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: "tmp/search.png" });
});
