import { test, expect, type Page } from "@playwright/test";
import type { Plan } from "../frontend/trip";
import type { Grid } from "../frontend/layers";

async function verifyRanking(page: Page, plan: Plan) {
  const eligible = plan.routes
    .filter((r) => r.eligible)
    .map((r) => {
      // Rebuild exposure from the distances at adjacent stops.
      const miles = [0, 0, 0, 0];
      r.checkpoints.forEach((p, i, stops) => {
        const span =
          ((stops[i + 1]?.miles ?? p.miles) -
            (stops[i - 1]?.miles ?? p.miles)) /
          2;
        expect(p.risk).toBeGreaterThanOrEqual(0);
        expect(p.risk).toBeLessThan(4);
        miles[p.risk] += span;
      });
      const avg = (miles[1] + 2 * miles[2] + 3 * miles[3]) / r.miles;
      expect(avg).toBeCloseTo(r.average!, 9);
      expect(miles[3]).toBeCloseTo(r.exposure[3], 9);
      expect(miles[2]).toBeCloseTo(r.exposure[2], 9);
      return r;
    });
  eligible.sort(
    (a, b) =>
      a.exposure[3] - b.exposure[3] ||
      a.exposure[2] - b.exposure[2] ||
      a.average! - b.average! ||
      a.seconds - b.seconds ||
      a.id.localeCompare(b.id),
  );
  expect(plan.recommended).toBe(eligible[0]?.id ?? null);
  expect(plan.runner_up).toBe(eligible[1]?.id ?? null);
  const ordered = [...eligible, ...plan.routes.filter((r) => !r.eligible)];
  await expect(page.locator(".summary strong")).toHaveText(
    ordered.map((r) => "Route " + r.id),
  );
}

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
    if (name === "Chicago") {
      await page.getByLabel("Load (lb)").fill("35000");
      await page.getByRole("button", { name: "25 mi", exact: true }).click();
    } else {
      for (const [input, value] of [
        ["Origin", "Bag-ong Baroy, Sominot, PH"],
        ["Destination", "Marawi City, PH"],
      ]) {
        await page.getByLabel(input).fill(value);
        await page.locator(".result").first().click();
      }
    }
    const corridorRequest = page.waitForResponse((r) =>
      r.url().endsWith("/corridor"),
    );
    const planRequest = page.waitForResponse((r) => r.url().endsWith("/plan"));
    await page
      .getByRole("button", { name: "Find routes", exact: true })
      .click();
    const response = await planRequest;
    const plan = (await response.json()) as Plan;
    expect(response.ok(), JSON.stringify(plan).slice(0, 100)).toBeTruthy();
    await verifyRanking(page, plan);
    const corridor = await corridorRequest;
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
    const durations = await slider.evaluate(async (input) => {
      const set = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!;
      const times = [];
      for (const hour of [1, 12, 24, 36, 48, 0]) {
        const start = performance.now();
        set.call(input, String(hour));
        input.dispatchEvent(new Event("input", { bubbles: true }));
        while (
          document.querySelector<HTMLElement>(".map")?.dataset.hour !==
          String(hour)
        ) {
          if (performance.now() - start > 2000)
            throw Error("Missing frame " + hour);
          await new Promise(requestAnimationFrame);
        }
        times.push(Math.round(performance.now() - start));
      }
      return times;
    });
    console.log("Input to canvas update (ms)", durations);
    await page.getByLabel("Play forecast").click();
    for (const field of ["rain", "snow", "wind"]) {
      const startHour = await slider.inputValue();
      await page.getByLabel("Weather layer").selectOption(field);
      await expect(page.getByLabel("Pause forecast")).toBeVisible();
      await expect(slider).not.toHaveValue(startHour);
      await expect(page.locator(".map")).toHaveAttribute("data-layer", field);
      await expect(page.getByRole("status")).toContainText(/Peak|unavailable/);
    }
    await page.getByLabel("Pause forecast").click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: "tmp/wind-" + name.slice(0, 2) + ".png" });
    await page.getByLabel("Show weather").click();
    await expect(slider).toBeHidden();
    await page.getByLabel("Show weather").click();
    await expect(slider).toBeVisible();
    await page.waitForTimeout(300);
    if (name === "Chicago" && plan.recommended) {
      const best = plan.routes[0];
      await page
        .getByRole("button", { name: "Start trip Route " + best.id })
        .click();
      await page.getByRole("button", { name: "Pause", exact: true }).click();
      await expect(
        page.getByRole("img", { name: "Simulated truck" }),
      ).toBeVisible();
      await page.getByLabel("Next checkpoint").click();
      await expect(page.locator(".runProgress")).toContainText("25.0 mi");
      await page.waitForTimeout(900);
      await page.screenshot({ path: "tmp/live-truck.png" });
      await page.getByLabel("Simulation speed").selectOption("32");
      await page.getByRole("button", { name: "Resume", exact: true }).click();
      await expect(page.locator(".runProgress")).toContainText("Arrived", {
        timeout: 40000,
      });
      await expect(page.locator(".runProgress")).toContainText(
        best.miles.toFixed(1) + " mi",
      );
      await page.getByRole("button", { name: "End trip" }).click();
      await verifyRanking(page, plan);
    }
    expect(calls).toBe(count);
    expect(errors).toEqual([]);
  });
}

test("road geometry stays visible in a zoomed laptop viewport", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 805, height: 370 });
  const issues: string[] = [];
  page.on("pageerror", (e) => issues.push(e.message));
  await page.goto("/");
  for (const [label, place] of [
    ["Origin", "Redding, CA"],
    ["Destination", "San Francisco, CA"],
  ]) {
    await page.getByLabel(label).fill(place);
    await page.locator(".result").first().click();
  }
  const pending = page.waitForResponse((r) => r.url().endsWith("/plan"));
  await page.getByRole("button", { name: "Find routes" }).click();
  const response = await pending;
  const plan = (await response.json()) as Plan;
  expect(response.ok()).toBeTruthy();
  await verifyRanking(page, plan);
  for (const route of plan.routes) expect(route.checkpoints[1].miles).toBe(5);
  await expect(page.getByLabel("Forecast hour")).toBeVisible({
    timeout: 30000,
  });
  const fitted = async () => {
    await expect
      .poll(() =>
        page.evaluate(() => {
          const box = document.querySelector(".map")!.getBoundingClientRect();
          const pins = Array.from(document.querySelectorAll(".endpoint"), (p) =>
            p.getBoundingClientRect(),
          );
          return (
            pins.length === 2 &&
            pins.every(
              (p) =>
                p.left >= box.left &&
                p.right <= box.right &&
                p.top >= box.top &&
                p.bottom <= box.bottom,
            )
          );
        }),
      )
      .toBe(true);
  };
  await fitted();
  await page.waitForTimeout(700);
  await page.screenshot({ path: "tmp/redding.png" });
  await page.getByLabel("Toggle 3D").click();
  await page.getByLabel("Fit trip").click();
  await fitted();
  await page.setViewportSize({ width: 402, height: 874 });
  await fitted();
  await page.getByLabel("Toggle 3D").click();
  await fitted();
  await page.setViewportSize({ width: 1340, height: 820 });
  await fitted();
  expect(issues).toEqual([]);
});
