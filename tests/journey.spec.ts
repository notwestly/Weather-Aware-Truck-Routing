import { test, expect } from "@playwright/test";
import { journey, origin } from "../frontend/journey";
import { makePlan, places } from "../frontend/preview";

const sample = makePlan({
  origin: places[0].point!,
  destination: places[1].point!,
  load: 10000,
  interval: 25,
  departure: "2026-12-17T12:00:00Z",
});

test("follow a bend between timed stops and pause at each checkpoint", () => {
  const route = sample.routes[0];
  const point = (x: number, y: number): [number, number] => [x, y];
  const bend = journey({
    ...route,
    geometry: {
      type: "LineString",
      coordinates: [
        [0, 0],
        [0, 1],
        [1, 1],
        [1, 1],
      ],
    },
    checkpoints: [
      { ...route.checkpoints[0], point: point(0, 0), next_vertex: 1 },
      {
        ...route.checkpoints[1],
        point: point(1, 1),
        next_vertex: 4,
        eta: "2026-12-17T12:02:00Z",
      },
    ],
  });
  const halfway = bend.position(bend.advance(origin, 1, 1));
  expect(halfway.point[0]).toBeCloseTo(0, 3);
  expect(halfway.point[1]).toBeCloseTo(1, 3);
  expect(bend.position(bend.next(origin)).bearing).toBeCloseTo(90);
  for (const route of sample.routes) {
    const drive = journey(route);
    let progress = origin;
    for (const c of route.checkpoints) {
      expect(drive.position(progress).point).toEqual(c.point);
      expect(drive.position(progress).miles).toBeCloseTo(c.miles);
      expect(progress.seconds).toBeCloseTo(
        (Date.parse(c.eta) - Date.parse(route.checkpoints[0].eta)) / 1000,
      );
      if (progress.stop)
        expect(drive.advance(progress, 0.2, 32).seconds).toBe(progress.seconds);
      progress = drive.advance({ ...progress, hold: 0 }, 300, 32);
    }
    expect(drive.position(progress).point).toEqual(
      route.geometry.coordinates.at(-1),
    );
  }
});

for (const [width, height] of [
  [1340, 820],
  [360, 680],
])
  test(
    "truck view, forecast, arrival and replay at " + width + "px",
    async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("request", (r) => {
        if (r.url().includes("/api/")) errors.push("Unexpected API request");
      });
      await page.setViewportSize({ width, height });
      await page.goto("/?demo=1");
      await expect(page.getByLabel("Forecast hour")).toBeVisible({
        timeout: 25000,
      });
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      await button("Edit trip").click();
      await button("25 mi").click();
      await button("Find routes").click();
      const reason = await page.locator(".reason").innerText();
      await button("Start trip Route B").click();
      const follow = button("Follow truck");
      const truck = page.getByRole("img", { name: "Simulated truck" });
      await expect(truck).toBeVisible();
      await expect(follow).toHaveAttribute("aria-pressed", "true");
      await button("Pause").click();
      const speed = page.getByLabel("Simulation speed");
      for (const s of [1, 2, 4, 8, 16, 32]) await speed.selectOption(String(s));
      await page.waitForTimeout(650);
      await page.screenshot({ path: "tmp/drive-" + width + ".png" });
      await button("Next checkpoint").click();
      await expect(page.locator(".runProgress")).toContainText("25.0 mi");
      await button("Next checkpoint").click();
      await button("Next checkpoint").click();
      const slider = page.getByLabel("Forecast hour");
      await expect(slider).toHaveValue("1");
      for (const layer of ["wind", "rain", "snow", "demo", "off", "risk"]) {
        await page.getByLabel("Weather layer").selectOption(layer);
        await expect(slider).toBeVisible({ visible: layer !== "off" });
      }
      await slider.fill("48");
      await button("Sync forecast to truck").click();
      await expect(slider).toHaveValue("1");
      await follow.click();
      await expect(follow).toHaveAttribute("aria-pressed", "false");
      await button("Toggle 3D").click();
      await button("Fit trip").click();
      await expect(truck).toBeVisible();
      await follow.click();
      await expect(follow).toHaveAttribute("aria-pressed", "true");
      await button("Resume").click();
      await expect(page.locator(".runProgress")).toContainText("Arrived", {
        timeout: 23000,
      });
      await expect(slider).toHaveValue("4");
      await expect(page.locator("progress")).toHaveJSProperty("position", 1);
      await button("Replay").click();
      await expect(slider).toHaveValue("0");
      await button("End trip").click();
      await expect(truck).toHaveCount(0);
      await expect(page.locator(".reason")).toHaveText(reason, {
        useInnerText: true,
      });
      await expect(page.locator(".summary")).toHaveCount(3);
      expect(errors).toEqual([]);
    },
  );
