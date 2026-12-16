import { test, expect } from "@playwright/test";
test("select places and swap", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Origin").fill("Milwaukee, WI");
  await page.locator(".result").first().click({ timeout: 15000 });
  await page.getByLabel("Swap locations").click();
  await expect(page.getByLabel("Destination")).toHaveValue(/Milwaukee/);
});
test("truck trip", async ({ page }) => {
  page.on("pageerror", (e) => console.log(e.message));
  await page.goto("/");
  const response = page.waitForResponse((r) => r.url().endsWith("/api/plan"));
  await page.getByText("Find routes").click();
  const r = await response;
  const data = await r.json();
  console.log(
    r.status(),
    data.error,
    data.routes?.map((a: any) => [a.miles, a.seconds]),
  );
  expect(r.ok()).toBeTruthy();
  await expect(page.locator(".summary").first()).toContainText("Arrive");
  await expect(page.locator(".maplibregl-marker")).toHaveCount(2, {
    timeout: 20000,
  });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: "tmp/trip.png" });
});
