import { test, expect } from "@playwright/test";
test("select places and swap", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Origin").fill("Milwaukee, WI");
  await page.locator(".result").first().click({ timeout: 15000 });
  await page.getByLabel("Swap locations").click();
  await expect(page.getByLabel("Destination")).toHaveValue(/Milwaukee/);
});
test("truck trip", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 100));
  });
  let requests = 0;
  page.on("request", (r) => {
    if (r.url().includes("/api/")) requests++;
  });
  await page.goto("/");
  const corridor = page.waitForResponse((r) => r.url().endsWith("/corridor"));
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
  expect(data.routes.length).toBeGreaterThan(0);
  expect(data.routes[0].checkpoints.length).toBeGreaterThan(2);
  const slider = page.getByRole("slider");
  await expect(slider).toBeVisible({ timeout: 25000 });
  const grid = await (await corridor).json();
  expect(grid.frames).toHaveLength(49);
  expect(
    grid.frames.every((row: number[]) => row.length === grid.cells.length),
  ).toBeTruthy();
  const count = requests;
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "tmp/start.png" });
  const pin = await page.locator(".endpoint").first().boundingBox();
  await page.mouse.click(pin!.x + pin!.width / 2, pin!.y + pin!.height + 10);
  await expect(page.locator(".maplibregl-popup")).toContainText("ETA");
  await page.screenshot({ path: "tmp/checkpoint.png" });
  await page.locator(".maplibregl-popup-close-button").click();
  if (data.routes.length > 1) {
    await page.locator(".summary").nth(1).click();
    await expect(page.locator(".summary").nth(1)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  }
  await slider.focus();
  await slider.press("End");
  await expect(slider).toHaveValue("48");
  await page.waitForTimeout(400);
  await page.screenshot({ path: "tmp/end.png" });
  await slider.press("Home");
  for (let i = 0; i < 24; i++) await slider.press("ArrowRight");
  await expect(slider).toHaveValue("24");
  await page.waitForTimeout(400);
  expect(requests).toBe(count);
  expect(errors).toEqual([]);
  await page.screenshot({ path: "tmp/trip.png" });
  await page.getByText("Edit trip").click();
  await expect(page.locator(".maplibregl-marker")).toHaveCount(0);
  await expect(page.getByLabel("Origin")).toBeVisible();
  expect(errors).toEqual([]);
});
