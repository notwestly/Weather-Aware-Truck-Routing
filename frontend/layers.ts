import maplibregl, {
  type ExpressionSpecification,
  type Map as RoadMap,
} from "maplibre-gl";
import type { Plan, Checkpoint } from "./trip";
import { clock, colors, labels, distance } from "./trip";

export type Grid = {
  cells: [number, number][];
  size: [number, number];
  frames: number[][];
  palette?: string[];
  values?: Record<string, (number | null)[][]>;
};
export const color = (key: string): ExpressionSpecification => [
  "match",
  ["get", key],
  0,
  colors[0],
  1,
  colors[1],
  2,
  colors[2],
  3,
  colors[3],
  4,
  colors[4],
  colors[5],
];

function inspect(c: Checkpoint, id: string, km: boolean, zone: string) {
  const card = document.createElement("div");
  const value = (n: number | null, unit: string) =>
    n === null ? "Unknown" : n.toFixed(2) + " " + unit;
  const time = clock(c.eta, c.zone);
  const tripTime = clock(c.eta, zone);
  const lines = [
    "Route " + id + " · " + distance(c.miles, km),
    "Local ETA " + time,
    ...(tripTime === time ? [] : ["Trip ETA " + tripTime]),
    "Wind " + value(c.wind, "mph"),
    "Rain " +
      (c.rain_minimum != null
        ? "≥" + value(c.rain_minimum, "in/hr") + " (partial)"
        : value(c.rain, "in/hr")),
    "Snow " + value(c.snow, "in/hr"),
    labels.at(c.risk) + " · " + c.reason,
  ];
  lines.forEach((s, i) => {
    const line = document.createElement(
      i === 0 || i === lines.length - 1 ? "strong" : "div",
    );
    line.textContent = s;
    card.append(line);
  });
  return card;
}

export function drawRoutes(
  map: RoadMap,
  plan: Plan,
  choose: (id: string) => void,
  zone: string,
) {
  let km = false;
  let inspected: { checkpoint: Checkpoint; id: string } | undefined;
  const pins: maplibregl.Marker[] = [];
  const popup = new maplibregl.Popup({ offset: 12, closeOnClick: false });
  const ids: string[] = [];
  for (const r of plan.routes) {
    const coords = r.geometry.coordinates as [number, number][];

    map.addSource(r.id, { type: "geojson", data: r.geometry });
    map.addLayer({
      id: r.id,
      type: "line",
      source: r.id,
      paint: { "line-width": 5, "line-color": "#636b8f" },
      layout: { "line-join": "round", "line-cap": "round" },
    });
    const dots = "dots" + r.id;
    map.addSource(dots, {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: r.checkpoints.map((c, index) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: c.point },
          properties: { index, risk: c.risk },
        })),
      },
    });
    map.addLayer({
      id: dots,
      source: dots,
      type: "circle",
      paint: {
        "circle-radius": 6,
        "circle-stroke-width": 2,
        "circle-stroke-color": "#fff",
        "circle-color": color("risk"),
      },
    });
    ids.push(r.id, dots);
    if (r === plan.routes[0])
      for (const [i, p] of [coords[0], coords.at(-1)!].entries()) {
        const el = document.createElement("div");
        el.className = "endpoint";
        el.textContent = i ? "End" : "Start";
        pins.push(
          new maplibregl.Marker({
            element: el,
            anchor: "bottom",
            offset: [0, -10],
          })
            .setLngLat(p)
            .addTo(map),
        );
      }
  }
  function hit(e: maplibregl.MapMouseEvent) {
    const { x, y } = e.point;
    const features = map.queryRenderedFeatures(
      [
        [x - 4, y - 4],
        [x + 4, y + 4],
      ],
      { layers: ids },
    );
    return features.find((f) => f.layer.id.startsWith("dots")) || features[0];
  }
  function click(e: maplibregl.MapMouseEvent) {
    popup.remove();
    const feature = hit(e);
    if (!feature) return;
    const id = feature.layer.id.replace("dots", "");
    choose(id);
    if (feature.layer.id !== id) {
      const c = plan.routes.find((r) => r.id === id)!.checkpoints[
        feature.properties.index
      ];
      inspected = { checkpoint: c, id };
      popup
        .setLngLat(c.point)
        .setDOMContent(inspect(c, id, km, zone))
        .addTo(map);
    }
  }
  let frame = 0;
  function hover(e: maplibregl.MapMouseEvent) {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      map.getCanvas().style.cursor = hit(e) ? "pointer" : "";
    });
  }
  map.on("click", click);
  map.on("mousemove", hover);
  return {
    setUnits(metric: boolean) {
      km = metric;
      if (inspected && popup.isOpen())
        popup.setDOMContent(
          inspect(inspected.checkpoint, inspected.id, km, zone),
        );
    },
    close() {
      popup.remove();
    },
    dispose() {
      cancelAnimationFrame(frame);
      map.getCanvas().style.cursor = "";
      map.off("click", click);
      map.off("mousemove", hover);
      popup.remove();
      pins.forEach((m) => m.remove());
      ids.forEach((id) => {
        map.removeLayer(id);
        map.removeSource(id);
      });
    },
  };
}

export function emphasize(map: RoadMap, plan: Plan, selected: string) {
  for (const r of plan.routes) {
    const active = r.id === selected;
    map.setPaintProperty(r.id, "line-color", active ? "#134dcd" : "#7b678e");
    map.setPaintProperty(r.id, "line-width", active ? 5 : 3);
    // Keep five-mile stops individually inspectable on short, zoomed screens.
    const dense = (r.checkpoints[1]?.miles ?? 25) < 12;
    const close = active ? 5.5 : 3.5;
    const far = dense ? (active ? 2.2 : 1.6) : active ? 4 : 2.8;
    const layer = "dots" + r.id;
    map.setPaintProperty(layer, "circle-radius", [
      "interpolate",
      ["linear"],
      ["zoom"],
      5,
      far,
      9,
      close,
    ]);
    map.setPaintProperty(layer, "circle-stroke-width", [
      "interpolate",
      ["linear"],
      ["zoom"],
      5,
      dense ? 0.8 : 1.4,
      9,
      2,
    ]);
  }
  map.moveLayer(selected);
  for (const r of plan.routes) map.moveLayer("dots" + r.id);
  map.moveLayer("dots" + selected);
}

const planBounds = new WeakMap<Plan, maplibregl.LngLatBounds>();
export function fitTrip(map: RoadMap, plan: Plan, tilt: boolean) {
  let bounds = planBounds.get(plan);
  if (!bounds) {
    bounds = new maplibregl.LngLatBounds();
    for (const r of plan.routes)
      for (const p of r.geometry.coordinates)
        bounds.extend(p as [number, number]);
    planBounds.set(plan, bounds);
  }
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  if (w < 40 || h < 40 || bounds.isEmpty()) return;
  const margin = Math.min(52, Math.round(h * 0.2), Math.round(w * 0.15));
  map.stop();
  map.jumpTo({ pitch: 0, bearing: 0 });
  const camera = map.cameraForBounds(bounds, {
    padding: {
      top: margin + 8,
      bottom: margin,
      left: margin,
      right: margin + 12,
    },
    maxZoom: 14,
  });
  if (camera && camera.zoom != null)
    map.jumpTo({
      ...camera,
      zoom: camera.zoom - (tilt ? 0.55 : 0),
      pitch: tilt ? 50 : 0,
    });
}

export function checkGrid(grid: Grid) {
  const validPair = (p: number[]) =>
    Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  const invalid = () => {
    throw Error("Incomplete corridor forecast.");
  };
  if (
    !Array.isArray(grid?.cells) ||
    !grid.cells.length ||
    grid.cells.length > 4096 ||
    !grid.cells.every(
      (p) => validPair(p) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90,
    ) ||
    !validPair(grid.size) ||
    grid.size.some((d) => d <= 0)
  )
    invalid();
  const matrix = (
    rows: (number | null)[][],
    valid: (n: number | null) => boolean,
  ) =>
    Array.isArray(rows) &&
    rows.length === 49 &&
    rows.every(
      (row) =>
        Array.isArray(row) &&
        row.length === grid.cells.length &&
        row.every(valid),
    );
  if (
    !matrix(
      grid.frames,
      (n) => n !== null && Number.isInteger(n) && n >= -1 && n <= 4,
    )
  )
    invalid();
  if (
    grid.values &&
    !["wind", "rain", "snow"].every((k) =>
      matrix(
        grid.values![k],
        (n) => n === null || (Number.isFinite(n) && n >= 0),
      ),
    )
  )
    invalid();
  layout(grid);
  return grid;
}

const layouts = new WeakMap<Grid["cells"], ReturnType<typeof createLayout>>();
function layout(grid: Grid) {
  let value = layouts.get(grid.cells);
  if (!value) {
    value = createLayout(grid);
    layouts.set(grid.cells, value);
  }
  return value;
}
const parseColors = (list: string[]) =>
  list.map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));

function createLayout(grid: Grid) {
  const [dx, dy] = grid.size;
  const xs = grid.cells.map((p) => p[0]),
    ys = grid.cells.map((p) => p[1]);
  const west = Math.min(...xs) - dx,
    east = Math.max(...xs) + dx,
    south = Math.min(...ys) - dy,
    north = Math.max(...ys) + dy;
  const cols = 1 + Math.round((east - west) / dx),
    rows = 1 + Math.round((north - south) / dy);
  if (
    !Number.isFinite(cols * rows) ||
    cols > 512 ||
    rows > 512 ||
    cols * rows > 65536
  )
    throw Error("Weather grid exceeds the display limit.");
  const index = new Int32Array(cols * rows).fill(-1);
  grid.cells.forEach(([x, y], i) => {
    index[Math.round((north - y) / dy) * cols + Math.round((x - west) / dx)] =
      i;
  });
  // Every channel shares the same cell geometry, including the transparent gaps.
  const pixels = new ImageData((cols - 1) * 7, (rows - 1) * 7);
  return { west, east, north, south, cols, index, pixels };
}

// Interpolate between adjacent samples. Unsampled cells fade out, missing data stays gray.
function raster(grid: Grid, hour: number) {
  const palette = parseColors(grid.palette ?? colors);
  const { cols, index, pixels: img } = layout(grid);
  const { width, height } = img;
  const frame = grid.frames[hour];
  for (let py = 0; py < height; py++)
    for (let px = 0; px < width; px++) {
      const x = px / 7,
        y = py / 7,
        a = Math.floor(x),
        b = Math.floor(y),
        u = x - a,
        v = y - b;
      let weight = 0,
        sum = 0,
        missing = 0;
      for (let j = 0; j < 2; j++)
        for (let i = 0; i < 2; i++) {
          const id = index[(b + j) * cols + a + i];
          if (id === -1) continue;
          const w = (i ? u : 1 - u) * (j ? v : 1 - v);
          weight += w;
          if (frame[id] < 0) missing += w;
          else sum += frame[id] * w;
        }
      if (!weight) continue;
      const value =
        missing >= weight * 0.5 ? 5 : Math.min(4, sum / (weight - missing));
      const low = Math.floor(value),
        high = Math.ceil(value),
        offset = (py * width + px) * 4;
      for (let c = 0; c < 3; c++)
        img.data[offset + c] =
          palette[low][c] +
          (palette[high][c] - palette[low][c]) * (value - low);
      img.data[offset + 3] = weight * (value === 5 ? 128 : 85 + value * 24);
    }
  return img;
}
export function paintGrid(
  map: RoadMap,
  grid: Grid,
  hour: number,
  mode: string,
) {
  const source = map.getSource<maplibregl.CanvasSource>("forecast");
  if (!source) return;
  source.getCanvas().getContext("2d")!.putImageData(raster(grid, hour), 0, 0);
  source.play();
  source.pause();
  map.triggerRepaint();
  map.getContainer().dataset.hour = String(hour);
  map.getContainer().dataset.layer = mode;
}
export function drawGrid(map: RoadMap, grid: Grid) {
  const { west: w, south: s, east: e, north: n } = layout(grid);
  const canvas = document.createElement("canvas");
  const { pixels } = layout(grid);
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  map.addSource("forecast", {
    type: "canvas",
    canvas,
    animate: false,
    coordinates: [
      [w, n],
      [e, n],
      [e, s],
      [w, s],
    ],
  });
  const first = map
    .getStyle()
    .layers.find((l) => l.type === "symbol" || l.id === "A");
  map.addLayer(
    {
      id: "forecast",
      source: "forecast",
      type: "raster",
      paint: { "raster-fade-duration": 0 },
    },
    first?.id,
  );
  return () => {
    delete map.getContainer().dataset.hour;
    delete map.getContainer().dataset.layer;
    map.removeLayer("forecast");
    map.removeSource("forecast");
  };
}
