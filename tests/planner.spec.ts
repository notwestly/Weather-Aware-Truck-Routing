import { test, expect, type Page } from "@playwright/test";
const failures = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const issues: string[] = [];
  failures.set(page, issues);
  page.on("pageerror", (e) => issues.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 110));
  });
  await page.route("**/api/**", (route) => {
    issues.push("Unexpected API request");
    return route.abort();
  });
});
test.afterEach(({ page }) => {
  expect(failures.get(page)).toEqual([]);
});
async function layout(page: Page) {
  const result = await page.evaluate(() => {
    const controls = Array.from(
      document.querySelectorAll("form input,form select,form button"),
      (el) => {
        const r = el.getBoundingClientRect();
        const clip = el.closest(".fields")?.getBoundingClientRect();
        return {
          left: r.left,
          right: r.right,
          top: Math.max(r.top, clip?.top ?? 0),
          bottom: Math.min(r.bottom, clip?.bottom ?? innerHeight),
        };
      },
    ).filter((r) => r.right > r.left && r.bottom > r.top);
    const collision = controls.some((a, i) =>
      controls
        .slice(i + 1)
        .some(
          (b) =>
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1,
        ),
    );
    const map = document.querySelector(".map")!.getBoundingClientRect();
    const pane = document.querySelector("aside")!.getBoundingClientRect();
    return {
      collision,
      overflow: document.documentElement.scrollWidth > innerWidth,
      cut: controls.some((r) => r.left < 0 || r.right > innerWidth),
      overlap: map.left + 1 < pane.right && map.bottom > pane.top + 1,
      h: map.height,
    };
  });
  expect(result.collision).toBe(false);
  expect(result.cut || result.overflow || result.overlap).toBe(false);
  expect(result.h).toBeGreaterThan(180);
}

for (const [name, width, height] of [
  ["laptop", 1366, 768],
  ["zoom", 805, 370],
  ["mobile", 402, 874],
  ["small", 360, 680],
] as const) {
  test(name + " responsive mock trip", async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?demo=1");
    await expect(page.getByLabel("Toggle 3D")).toBeEnabled({ timeout: 25000 });
    await page.getByText("Edit trip").click();
    await page.waitForTimeout(700);
    await page.screenshot({ path: "tmp/" + name + "-form.png" });
    await layout(page);
    for (const control of await page
      .locator("form input,form button,form select")
      .all()) {
      await control.scrollIntoViewIfNeeded();
      await control.click({ trial: true, timeout: 3000 });
    }
    await page.locator(".fields").evaluate((e) => e.scrollTo(0, 0));
    await expect(page.getByLabel("Time zone")).toHaveValue(
      "America/Los_Angeles",
    );
    if (name === "mobile") {
      await page.getByText("Sominot – Marawi").click();
      await expect(page.getByLabel("Time zone")).toHaveValue(
        "America/Los_Angeles",
      );
      await page.getByRole("button", { name: "Units", exact: true }).click();
      await page.waitForTimeout(1700);
      await page.screenshot({ path: "tmp/units.png" });
      await page.getByRole("button", { name: "km", exact: true }).click();
      await page.getByRole("button", { name: "kg", exact: true }).click();
      await page.keyboard.press("Escape");
      await expect(page.getByLabel("Load (kg)")).toHaveValue("15875.73295");
      await page.getByLabel("Checkpoints").press("Home");
      await expect(page.getByText("Every 8.0 km")).toBeVisible();
    }
    await page.getByText("Find routes").click();
    await expect(page.locator(".summary")).toHaveCount(3);
    const slider = page.getByLabel("Forecast hour");
    await expect(slider).toBeVisible();
    await page.waitForTimeout(1400);
    await layout(page);
    await page.screenshot({ path: "tmp/" + name + ".png" });
    const scores = await page.locator(".summary").allTextContents();
    await page.locator(".summary").nth(2).click();
    await expect(page.locator(".summary").nth(2)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByText("Route B recommended")).toBeVisible();
    await slider.press("End");
    await expect(slider).toHaveValue("48");
    await page.waitForTimeout(350);
    if (name === "laptop") await page.screenshot({ path: "tmp/end4.png" });
    await slider.press("Home");
    for (let i = 0; i < 24; i++) await slider.press("ArrowRight");
    await expect(slider).toHaveValue("24");
    await expect(page.locator(".summary")).toHaveText(scores);
    await page.getByLabel("Play forecast").click();
    await expect(slider).not.toHaveValue("24");
    await page.getByLabel("Pause forecast").click();
    await page.getByLabel("Toggle 3D").click();
    await expect(page.getByLabel("Toggle 3D")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.locator(".toggle").click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: "tmp/" + name + "-tilt.png" });
    await page.getByLabel("Fit trip").click();
    await page.locator(".toggle").click();
    await page.getByText("Edit trip").click();
    await expect(page.locator(".endpoint")).toHaveCount(0);
  });
}

test("inspect checkpoints and verify forecast repaint", async ({ page }) => {
  await page.goto("/?demo=1");
  const slider = page.getByLabel("Forecast hour");
  await expect(slider).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(1700);
  const pin = await page.locator(".endpoint").first().boundingBox();
  await page.mouse.click(pin!.x + pin!.width / 2, pin!.y + pin!.height + 10);
  await expect(page.locator(".maplibregl-popup")).toContainText("ETA");
  await page.screenshot({ path: "tmp/checkpoint4.png" });
  await page.locator(".maplibregl-popup-close-button").click();
  const canvas = page.locator(".maplibregl-canvas");
  const at = async (hour: number) => {
    await slider.fill(String(hour));
    await page.waitForTimeout(400);
    return canvas.screenshot();
  };
  const zero = await at(0),
    mid = await at(24),
    end = await at(48);
  expect(mid.equals(zero) || end.equals(mid) || end.equals(zero)).toBe(false);
  await page.getByLabel("Weather layer").selectOption("off");
  await expect(slider).toBeHidden();
  await page.getByLabel("Weather layer").selectOption("demo");
  await expect(slider).toBeVisible();
  await page.getByText("Edit trip").click();
  await page.getByLabel("Origin").fill("Chi");
  await page.locator(".result").first().click();
  await page.getByLabel("Swap locations").click();
  await expect(page.getByLabel("Destination")).toHaveValue(/Chicago/);
  await page.getByLabel("Time zone").selectOption("UTC");
  await page.getByText("Find routes").click();
  await expect(page.locator(".summary").first()).toContainText(/UTC/);
});

test("time zone round trip, DST gap, and switching units twice", async ({
  page,
}) => {
  await page.goto("/?demo=1");
  await page.getByText("Edit trip").click();
  const zone = page.getByLabel("Time zone");
  const when = page.locator('[name="departure"]');
  await when.fill("2027-07-06T08:00");
  await zone.selectOption("UTC");
  await expect(when).toHaveValue("2027-07-06T15:00");
  await zone.selectOption("America/Los_Angeles");
  await expect(when).toHaveValue("2027-07-06T08:00");
  await page.getByRole("button", { name: "Units", exact: true }).click();
  for (const name of ["kg", "km", "lb", "mi"])
    await page.getByRole("button", { name, exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Load (lb)")).toHaveValue("35000");
  await when.fill("2027-03-14T02:30");
  await page.getByText("Find routes").click();
  await expect(page.getByRole("alert")).toContainText("daylight saving");
});
