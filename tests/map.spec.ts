import { test, expect, type Page } from "@playwright/test";

async function waitForMap(page: Page) {
  await expect(page.getByRole("button", { name: "Toggle 3D" })).toBeEnabled({
    timeout: 25000,
  });
}

test("pin both stops, cancel, drag and swap without geocoding", async ({
  page,
}) => {
  const searches: string[] = [];
  await page.route("**/api/search?*", (r) => {
    searches.push(r.request().url());
    return r.fulfill({ json: [] });
  });
  await page.route("**/api/plan", (r) =>
    r.fulfill({ status: 400, json: { error: "Pin test complete" } }),
  );
  await page.goto("/");
  await waitForMap(page);
  const choose = (field: string) =>
    page.getByRole("button", { name: "Choose " + field + " on map" });
  await choose("origin").click();
  await page.keyboard.press("Escape");
  await expect(choose("origin")).toHaveAttribute("aria-pressed", "false");
  await choose("destination").click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByLabel("Destination", { exact: true })).toHaveValue(
    "Indianapolis, IN",
  );
  const canvas = page.locator(".maplibregl-canvas");
  for (const [i, field] of ["origin", "destination"].entries()) {
    await choose(field).click();
    await expect(page.locator(".pinHint")).toContainText(field);
    await canvas.click({ position: { x: 290 + i * 295, y: 230 + i * 210 } });
    await expect(page.locator(".mapStop")).toHaveCount(i + 1);
  }
  const value = (id: string) => page.locator("#" + id).inputValue();
  const old = await value("Origin");
  const marker = page.locator(".mapStop").filter({ hasText: "Start" });
  const rect = (await marker.boundingBox())!;
  await page.mouse.move(rect.x + 12, rect.y + 8);
  await page.mouse.down();
  await page.mouse.move(rect.x + 70, rect.y + 80, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator("#Origin")).not.toHaveValue(old);
  const a = await value("Origin"),
    b = await value("Destination");
  await page.getByRole("button", { name: "Swap locations" }).click();
  await expect(page.locator("#Origin")).toHaveValue(b);
  const req = page.waitForRequest((r) => r.url().endsWith("/plan"));
  await page.getByRole("button", { name: "Find routes" }).click();
  const payload = (await req).postDataJSON();
  for (const [field, label] of [
    ["origin", b],
    ["destination", a],
  ]) {
    const [lat, lon] = label.split(",").map(Number);
    expect(payload[field][0]).toBeCloseTo(lon, 4);
    expect(payload[field][1]).toBeCloseTo(lat, 4);
  }
  await expect(page.getByText("Pin test complete")).toBeVisible();
  expect(searches).toEqual([]);
});

test("the best route comes first and the chosen letter starts the trip", async ({
  page,
}) => {
  await page.goto("/?demo=1");
  await waitForMap(page);
  const cards = page.locator(".summary");
  await expect(cards.locator("strong")).toHaveText([
    "Route B",
    "Route C",
    "Route A",
  ]);
  await expect(page.locator(".reason")).toContainText(
    /High risk from wind on Route C/,
  );
  for (const id of ["C", "A", "B"]) {
    await cards.filter({ hasText: "Route " + id }).click();
    await expect(page.locator(".reason strong")).toHaveText(
      "Route B recommended",
    );
    await page.getByRole("button", { name: "Start trip Route " + id }).click();
    await expect(page.locator(".toggle")).toContainText("Route " + id);
    await page.getByRole("button", { name: "Next checkpoint" }).click();
    await page.getByRole("button", { name: "End trip" }).click();
    await expect(cards.first()).toContainText("Route B");
  }
  await page.getByRole("button", { name: "Edit trip" }).click();
  await page.getByRole("button", { name: "Fit trip" }).click();
  await page.getByRole("button", { name: "Choose origin on map" }).click();
  await page.locator(".demoStop").filter({ hasText: "Indianapolis" }).click();
  await page.getByRole("button", { name: "Choose destination on map" }).click();
  await page.locator(".demoStop").filter({ hasText: "Chicago" }).click();
  await page.locator("#Origin").blur();
  await page.getByLabel("Load (lb)").fill("30001");
  await page.getByRole("button", { name: "Find routes" }).click();
  await expect(cards.last()).toContainText("No Travel");
  await cards.last().click();
  await expect(page.getByRole("button", { name: /Start trip/ })).toBeDisabled();
});

for (const [width, height] of [
  [320, 568],
  [360, 680],
  [402, 874],
]) {
  test("weather details stay readable at " + width + "px", async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?demo=1");
    await waitForMap(page);
    await expect(page.getByLabel("Forecast hour")).toBeVisible();
    const pin = page.locator(".endpoint").filter({ hasText: "Start" });
    const popup = page.locator(".maplibregl-popup-content");
    await expect(async () => {
      const box = (await pin.boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height + 10);
      await expect(popup).toContainText("Local ETA", { timeout: 600 });
    }).toPass({ timeout: 7000 });
    const visible = await popup.evaluate((el) => {
      const lines = Array.from(el.firstElementChild!.children);
      return lines.every((line) => {
        const rect = line.getBoundingClientRect();
        return (
          rect.left >= 0 &&
          rect.top >= 0 &&
          rect.right <= innerWidth &&
          rect.bottom <= innerHeight &&
          line.contains(document.elementFromPoint(rect.left + 5, rect.top + 5))
        );
      });
    });
    await page.screenshot({ path: "tmp/phone-checkpoint-" + width + ".png" });
    expect(visible).toBe(true);
    await page.locator(".maplibregl-popup-close-button").click();
    await expect(popup).toHaveCount(0);
  });
}
