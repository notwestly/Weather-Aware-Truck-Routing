import { test, expect } from "@playwright/test";

test("49 local forecast frames keep trip scores fixed", async ({ page }) => {
  const api: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/")) api.push(r.url());
  });
  await page.goto("/?demo=1");
  const slider = page.getByLabel("Forecast hour");
  await expect(slider).toBeVisible({ timeout: 20000 });
  const scores = await page.locator(".summary").allTextContents();
  await expect(page.locator(".map")).toHaveAttribute("data-hour", "0");
  await page.waitForTimeout(600);
  for (const channel of ["risk", "rain", "wind", "snow"]) {
    await page.getByLabel("Weather layer").selectOption(channel);
    await expect(page.locator(".map")).toHaveAttribute("data-layer", channel);
    const times = await slider.evaluate(async (input) => {
      const set = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!;
      const container = document.querySelector<HTMLElement>(".map")!;
      const times: number[] = [];
      for (let i = 1; i <= 49; i++) {
        const value = String(i % 49);
        const start = performance.now();
        set.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        while (container.dataset.hour !== value) {
          if (performance.now() - start > 2000)
            throw Error("Frame stalled at " + value);
          await new Promise(requestAnimationFrame);
        }
        times.push(performance.now() - start);
      }
      return times.sort((a, b) => a - b).map(Math.round);
    });
    console.log(
      channel,
      "input to canvas ms, p50 / p95 / max",
      times[24],
      times[46],
      times[48],
    );
    expect(times).toHaveLength(49);
    await expect(page.locator(".summary")).toHaveText(scores);
  }
  expect(api).toEqual([]);
});
