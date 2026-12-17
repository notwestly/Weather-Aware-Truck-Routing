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
      await page.getByLabel("Origin").fill("Bag-ong Baroy, Sominot, PH");
      await page.getByLabel("Destination").fill("Marawi City, PH");
      await expect(page.getByLabel("Time zone")).toHaveValue(
        "America/Los_Angeles",
      );
      await page.getByRole("button", { name: "Units", exact: true }).click();
      await page.waitForTimeout(1700);
      await page.screenshot({ path: "tmp/units.png" });
      await page.getByRole("button", { name: "km", exact: true }).click();
      await page.getByRole("button", { name: "kg", exact: true }).click();
      await page.keyboard.press("Escape");
      await expect(page.getByLabel("Load (kg)")).toHaveValue("4535.9237");
      await page.getByLabel("Checkpoints").press("Home");
      await expect(page.getByText("Auto · 10 km")).toBeVisible();
    }
    await page
      .getByRole("button", { name: "Find routes", exact: true })
      .click();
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
  await page.getByRole("button", { name: "Units", exact: true }).click();
  await page.getByRole("button", { name: "km", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".maplibregl-popup")).toContainText("km");
  await expect(page.locator(".map")).toHaveAttribute("data-hour", "0");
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
  await page.getByRole("button", { name: "Find routes", exact: true }).click();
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
  await expect(page.getByLabel("Load (lb)")).toHaveValue("10000");
  await when.fill("2027-03-14T02:30");
  await page.getByRole("button", { name: "Find routes", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("daylight saving");
});

test("checkpoint rail supports every whole unit, presets and drag", async ({
  page,
}) => {
  await page.goto("/?demo=1");
  await page.getByText("Edit trip").click();
  const slider = page.getByLabel("Checkpoints");
  for (const [unit, marks] of [
    ["mi", [0, 5, 10, 25, 50]],
    ["km", [0, 10, 16, 40, 80]],
  ] as const) {
    if (unit === "km") {
      await page.getByRole("button", { name: "Units", exact: true }).click();
      await page.getByRole("button", { name: "km", exact: true }).click();
      await page.keyboard.press("Escape");
    }
    await expect(slider).toHaveValue("0");
    await slider.press("ArrowRight");
    await expect(slider).toHaveValue(String(marks[1]));
    await slider.press("ArrowLeft");
    await expect(slider).toHaveValue("0");
    await expect(page.locator(".marks button")).toHaveText(marks.map(String));
    for (const n of marks.slice(1)) {
      await page
        .getByRole("button", { name: n + " " + unit, exact: true })
        .click();
      await expect(slider).toHaveValue(String(n));
      await expect(page.locator(".spacing b")).toHaveText(
        "Every " + n + " " + unit,
      );
    }
    await slider.press("ArrowLeft");
    await expect(slider).toHaveValue(String(marks[4] - 1));
    await slider.press("Home");
    const r = (await slider.boundingBox())!;
    await page.mouse.move(r.x + 8, r.y + r.height / 2);
    await page.mouse.down();
    await page.mouse.move(r.x + 8 + (r.width - 16) * 0.66, r.y + r.height / 2, {
      steps: 8,
    });
    await page.mouse.up();
    expect(
      Math.abs(Number(await slider.inputValue()) - marks[4] * 0.66),
    ).toBeLessThan(2);
    await slider.fill("17");
    await expect(page.locator(".spacing b")).toHaveText("Every 17 " + unit);
  }
});

test("only started trips enter history and can be cleared", async ({
  page,
}) => {
  await page.goto("/?demo=1");
  const edit = page.getByText("Edit trip");
  await edit.click();
  const recent = page.getByRole("button", { name: "Recent trips" });
  await recent.click();
  await expect(page.getByText(/Trips will appear/)).toBeVisible();
  await page.keyboard.press("Escape");
  const find = page.getByRole("button", { name: "Find routes", exact: true });
  await find.click();
  await edit.click();
  await recent.click();
  await expect(page.locator(".recall")).toHaveCount(0);
  await page.keyboard.press("Escape");
  const start = page.getByRole("button", { name: /Start trip/ });
  await find.click();
  await start.click();
  await page.getByText("End trip").click();
  await edit.click();
  await page.getByLabel("Swap locations").click();
  await find.click();
  await start.click();
  await page.reload();
  await edit.click();
  await recent.click();
  const choices = page.locator(".recall");
  await expect(choices).toHaveCount(2);
  await expect(choices.first()).toContainText(/^Indianapolis/);
  await choices.first().click();
  await expect(page.getByLabel("Origin")).toHaveValue(/Indianapolis/);
  await expect(page.getByLabel("Destination")).toHaveValue(/Chicago/);
  await expect(find).toBeVisible();
  await recent.click();
  await page.getByRole("button", { name: "Clear all" }).click();
  await expect(choices).toHaveCount(0);
  await page.reload();
  await edit.click();
  await recent.click();
  await expect(choices).toHaveCount(0);
});

test("unreachable map style offers retry without losing the trip", async ({
  page,
}) => {
  const style = "**/styles/positron";
  await page.route(style, (route) => route.abort());
  await page.goto("/?demo=1");
  await expect(page.getByRole("button", { name: "Retry map" })).toBeVisible({
    timeout: 15000,
  });
  await expect(page.locator(".summary")).toHaveCount(3);
  await page.unroute(style);
  await page.getByRole("button", { name: "Retry map" }).click();
  await expect(page.getByLabel("Toggle 3D")).toBeEnabled({ timeout: 25000 });
  await expect(page.locator(".endpoint")).toHaveCount(2);
});

test("playback continues across layers, wraps at 48h, and stops when hidden", async ({
  page,
}) => {
  await page.goto("/?demo=1");
  const layer = page.getByLabel("Weather layer"),
    slider = page.getByLabel("Forecast hour");
  await expect(slider).toBeVisible({ timeout: 20000 });
  const cards = await page.locator(".summary").allTextContents();
  await slider.fill("48");
  await page.getByLabel("Play forecast").click();
  await expect(slider).toHaveValue("0", { timeout: 2500 });
  for (const mode of ["demo", "wind", "rain", "snow", "risk", "rain"]) {
    const before = await slider.inputValue();
    await layer.selectOption(mode);
    await expect(page.getByLabel("Pause forecast")).toBeVisible({
      timeout: 1000,
    });
    await expect(slider).not.toHaveValue(before, { timeout: 2300 });
    await expect(page.locator(".map")).toHaveAttribute("data-layer", mode);
    await expect(page.locator(".summary")).toHaveText(cards);
  }
  await page.getByLabel("Show weather").click();
  await expect(slider).toBeHidden();
  await page.getByLabel("Show weather").click();
  await expect(layer).toHaveValue("rain");
  await expect(page.getByLabel("Play forecast")).toBeVisible();
  await page.getByLabel("Play forecast").click();
  await slider.fill("31");
  await expect(page.getByLabel("Play forecast")).toBeVisible();
  await expect(slider).toHaveValue("31");
});
