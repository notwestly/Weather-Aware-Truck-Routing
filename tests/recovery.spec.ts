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

test("kilometer spacing and cargo reach the API exactly, no blocked route is endorsed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await mockSearch(page);
  const plan = sample();
  plan.recommended = null;
  plan.reason = "Every option is blocked or lacks required weather.";
  plan.routes.forEach((r, i) => {
    r.eligible = false;
    r.exposure = [0, 0, 0, 0, i === 0 ? 0 : r.miles, i === 0 ? r.miles : 0];
    r.checkpoints.forEach((c) => {
      c.risk = i === 0 ? -1 : 4;
      c.reason = i === 0 ? "Forecast incomplete" : "Wind ≥55 mph";
      c.wind = i === 0 ? null : 57;
    });
  });
  const sent: unknown[] = [];
  await page.route("**/api/plan", (r) => {
    sent.push(r.request().postDataJSON());
    return r.fulfill({ json: plan });
  });
  await page.route("**/api/plans/*/corridor", (r) =>
    r.fulfill({ json: mockGrid(false) }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Units", exact: true }).click();
  for (const unit of ["kg", "km"])
    await page.getByRole("button", { name: unit, exact: true }).click();
  await page.keyboard.press("Escape");
  await page.getByLabel("Load (kg)").fill("13607.7711");
  await page.getByLabel("Checkpoints").fill("17");
  await page.getByRole("button", { name: "Find routes" }).click();
  await expect(page.getByText("No recommendation")).toBeVisible();
  expect(sent[0]).toMatchObject({
    interval: 17,
    interval_unit: "km",
    load: 30000,
  });
  const start = page.getByRole("button", { name: /Start trip/ });
  await expect(start).toBeDisabled();
  await expect(page.locator(".mobileStats")).toContainText("Missing weather");
  await page.locator(".summary").nth(1).click();
  await expect(page.locator(".mobileStats")).toContainText("No Travel");
  await expect(start).toBeDisabled();
  await expect(page.getByLabel("Forecast hour")).toBeVisible({
    timeout: 20000,
  });
  await expect(page.locator(".reason")).toHaveClass(/caution/);
  await expect(page.locator(".map")).toHaveAttribute("data-hour", "0");
  await page.waitForTimeout(800);
  await page.screenshot({ path: "tmp/blocked.png" });
});

test("clicking a checkpoint selects that route and preserves the recommendation", async ({
  page,
}) => {
  await mockSearch(page);
  const plan = sample();
  await page.route("**/api/plan", (r) => r.fulfill({ json: plan }));
  await page.route("**/api/plans/*/corridor", (r) =>
    r.fulfill({ json: mockGrid(false) }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Find routes" }).click();
  await expect(page.locator(".map")).toHaveAttribute("data-hour", "0", {
    timeout: 20000,
  });
  await expect(page.locator(".endpoint")).toHaveCount(2);
  // Use the visible endpoints as references for the unpitched Mercator view.
  const [a, b] = await page.locator(".endpoint").evaluateAll((els) =>
    els.map((e) => {
      const box = e.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.bottom + 10 };
    }),
  );
  const path = plan.routes.find((r) => r.id === "A")!.checkpoints;
  const [lon0, lat0] = path[0].point,
    [lon1, lat1] = path.at(-1)!.point;
  const [x, y] = path[3].point;
  const mercator = (lat: number) => Math.asinh(Math.tan((lat * Math.PI) / 180));
  const screenX = a.x + ((b.x - a.x) * (x - lon0)) / (lon1 - lon0);
  const screenY =
    a.y +
    ((b.y - a.y) * (mercator(y) - mercator(lat0))) /
      (mercator(lat1) - mercator(lat0));
  await expect(async () => {
    await page.mouse.click(screenX, screenY);
    await expect(page.locator(".maplibregl-popup")).toContainText("Route A", {
      timeout: 600,
    });
  }).toPass({ timeout: 5500 });
  await expect(
    page.locator(".summary").filter({ hasText: "Route A" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Route B recommended")).toBeVisible();
  await page.locator(".summary").first().click();
  await expect(page.locator(".maplibregl-popup")).toHaveCount(0);
});

test("changing spacing units cancels a stale plan and preserves accurate history", async ({
  page,
}) => {
  await mockSearch(page);
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const submitted: unknown[] = [];
  await page.route("**/api/plan", async (r) => {
    submitted.push(r.request().postDataJSON());
    const first = submitted.length === 1;
    if (first) await pending;
    await r.fulfill({
      json: {
        ...sample(),
        runner_up: null,
        reason: first ? "Stale response" : "Fresh response",
      },
    });
  });
  await page.route("**/api/plans/*/corridor", (r) =>
    r.fulfill({ json: mockGrid(false) }),
  );
  await page.goto("/");
  const find = page.getByRole("button", { name: "Find routes" });
  await find.click();
  await expect.poll(() => submitted.length).toBe(1);
  await page.getByRole("button", { name: "Units", exact: true }).click();
  await page.getByRole("button", { name: "km", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(find).toBeEnabled();
  await page.getByRole("button", { name: "Recent trips" }).click();
  await expect(page.locator(".recall")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await find.click();
  await expect(page.getByText("Fresh response")).toBeVisible();
  finish();
  await expect(page.getByLabel("Forecast hour")).toBeVisible({
    timeout: 15000,
  });
  await expect(page.getByText("Stale response")).toHaveCount(0);
  expect(submitted).toMatchObject([
    { interval: 5, interval_unit: "mi", load: 10000 },
    { interval: 10, interval_unit: "km", load: 10000 },
  ]);
  await page.getByText("Edit trip").click();
  await page.getByRole("button", { name: "Recent trips" }).click();
  await expect(page.locator(".recall")).toHaveCount(0);
});

test("search ambiguity and unavailable storage do not block a corrected trip", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Denied", "SecurityError");
      },
    }),
  );
  await page.route("**/api/search?*", (r) => {
    const choices =
      new URL(r.request().url()).searchParams.get("q") === "Springfield"
        ? [places[0], places[2]]
        : [places[1]];
    return r.fulfill({ json: choices });
  });
  let plans = 0;
  await page.route("**/api/plan", (r) => {
    plans++;
    return r.fulfill({ json: sample() });
  });
  await page.route("**/api/plans/*/corridor", (r) =>
    r.fulfill({ json: mockGrid(false) }),
  );
  await page.goto("/");
  await page.getByLabel("Origin").fill("Springfield");
  const find = page.getByRole("button", { name: "Find routes" });
  await find.click();
  await expect(page.getByRole("alert")).toContainText(
    "Choose a specific search result",
  );
  expect(plans).toBe(0);
  await page.getByLabel("Origin").focus();
  await page.locator(".result").first().click();
  await find.click();
  await page.getByRole("button", { name: /Start trip/ }).click();
  await page.getByText("End trip").click();
  await page.getByText("Edit trip").click();
  await page.getByRole("button", { name: "Recent trips" }).click();
  await expect(page.locator(".recall")).toHaveCount(1);
  expect(plans).toBe(1);
});
