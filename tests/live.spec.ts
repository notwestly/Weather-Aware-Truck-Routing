import { test, expect } from "@playwright/test";
import type { Plan } from "../frontend/trip";
import type { Grid } from "../frontend/layers";

for (const name of ["Chicago", "Sominot – Marawi"]) {
  test("live truck route " + name, async ({ page }) => {
    test.setTimeout(120000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let calls = 0;
    page.on("request", (r) => {
      if (r.url().includes("/api/")) calls++;
    });
    await page.goto("/");
    await page.getByRole("button", { name, exact: true }).click();
    if (name !== "Chicago") await page.getByLabel("Checkpoints").press("Home");
    const planRequest = page.waitForResponse((r) => r.url().endsWith("/plan"));
    await page.getByText("Find routes").click();
    const response = await planRequest;
    const plan = (await response.json()) as Plan;
    expect(response.ok(), JSON.stringify(plan).slice(0, 100)).toBeTruthy();
    const corridor = await page.waitForResponse((r) =>
      r.url().endsWith("/corridor"),
    );
    const grid = (await corridor.json()) as Grid;
    expect(grid.frames).toHaveLength(49);
    expect(grid.values?.wind).toHaveLength(49);
    expect(grid.frames[0].some((n) => n >= 0)).toBeTruthy();
    console.log(
      name,
      "cells",
      grid.cells.length,
      plan.routes.map((r) => [
        r.id,
        r.miles.toFixed(1),
        r.seconds,
        r.checkpoints.length,
        r.eligible,
      ]),
      plan.reason,
    );
    expect(plan.routes.length).toBeGreaterThan(0);
    expect(
      plan.routes.some((r) => r.checkpoints.some((c) => c.wind !== null)),
    ).toBeTruthy();
    expect(
      new Set(plan.routes.map((r) => JSON.stringify(r.geometry))).size,
    ).toBe(plan.routes.length);
    for (const r of plan.routes) {
      expect(r.exposure.reduce((a, b) => a + b, 0)).toBeCloseTo(r.miles);
      expect(r.checkpoints[1].miles).toBe(name === "Chicago" ? 25 : 5);
      expect(Date.parse(r.checkpoints.at(-1)!.eta)).toBe(Date.parse(r.arrival));
    }
    const slider = page.getByLabel("Forecast hour");
    await expect(slider).toBeVisible();
    await page.waitForTimeout(1200);
    const count = calls;
    await page.screenshot({ path: "tmp/live-" + name.slice(0, 2) + ".png" });
    for (const h of [24, 48, 0]) await slider.fill(String(h));
    await page.waitForTimeout(300);
    expect(calls).toBe(count);
    expect(errors).toEqual([]);
  });
}
