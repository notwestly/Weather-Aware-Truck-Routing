import { test, expect, type Page } from "@playwright/test";
import { makePlan, places, mockGrid } from "../frontend/preview";

async function mockSearch(page: Page) {
  await page.route("**/api/search?*", (r) => {
    const q = new URL(r.request().url()).searchParams.get("q")!;
    return r.fulfill({ json: places.filter((p) => p.label.includes(q)) });
  });
}
const sample = () =>
  makePlan({
    origin: places[0].point!,
    destination: places[1].point!,
    departure: new Date(Date.now() + 3600000).toISOString(),
    interval: 25,
    load: 35000,
  });

test("invalid or expired forecasts keep the comparison usable and allow retry", async ({
  page,
}) => {
  const issues: string[] = [];
  page.on("pageerror", (e) => issues.push(e.message));
  await mockSearch(page);
  let plans = 0,
    calls = 0;
  await page.route("**/api/plan", (route) => {
    plans++;
    return route.fulfill({ json: sample() });
  });
  await page.route("**/api/plans/*/corridor", (r) => {
    calls++;
    if (calls === 1) return r.fulfill({ json: { cells: [], frames: [] } });
    if (calls === 2)
      return r.fulfill({
        status: 410,
        json: { error: "Plan expired. Find routes again." },
      });
    return r.fulfill({ json: mockGrid(false) });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Find routes" }).click();
  await expect(page.getByRole("alert")).toHaveText(/Incomplete corridor/, {
    timeout: 20000,
  });
  await expect(page.locator(".summary")).toHaveCount(3);
  await page.locator(".summary").last().click();
  await expect(page.locator(".endpoint")).toHaveCount(2);
  const retry = page.getByRole("button", { name: "Retry weather" });
  await retry.click();
  await expect(page.getByRole("alert")).toHaveText(/expired/);
  await retry.click();
  await expect(page.getByLabel("Forecast hour")).toBeVisible();
  await expect(page.locator(".summary").last()).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(plans).toBe(1);
  expect(calls).toBe(3);
  expect(issues).toEqual([]);
});
