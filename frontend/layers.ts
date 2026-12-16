import maplibregl, {
  type ExpressionSpecification,
  type Map as RoadMap,
} from "maplibre-gl";
import type { Plan, Checkpoint } from "./trip";
import { distance } from "./trip";

export const colors = [
  "#158560",
  "#d6a112",
  "#ef721d",
  "#dc3940",
  "#77254f",
  "#87949f",
];
export const labels = [
  "Low",
  "Moderate",
  "High",
  "Severe",
  "No Travel",
  "Unknown",
];
export type Grid = {
  cells: [number, number][];
  size: [number, number];
  frames: number[][];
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

function inspect(c: Checkpoint, id: string, km: boolean) {
  const card = document.createElement("div");
  const value = (n: number | null, unit: string) =>
    n === null ? "Unknown" : n.toFixed(2) + " " + unit;
  const time = new Date(c.eta).toLocaleString("en-US", {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: c.zone,
    timeZoneName: "short",
  });
  const lines = [
    "Route " + id + " · " + distance(c.miles, km),
    "ETA " + time,
    "Wind " + value(c.wind, "mph"),
    "Rain " + value(c.rain, "in/hr"),
    "Snow " + value(c.snow, "in/hr"),
    labels.at(c.risk) + " · " + c.reason,
  ];
  lines.forEach((s, i) => {
    const line = document.createElement(i === 0 || i === 5 ? "strong" : "div");
    line.textContent = s;
    card.append(line);
  });
  return card;
}

export function drawRoutes(
  map: RoadMap,
  plan: Plan,
  choose: (id: string) => void,
  km: boolean,
) {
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
      popup
        .setLngLat(c.point)
        .setDOMContent(inspect(c, id, km))
        .addTo(map);
    }
  }
  function hover(e: maplibregl.MapMouseEvent) {
    map.getCanvas().style.cursor = hit(e) ? "pointer" : "";
  }
  map.on("click", click);
  map.on("mousemove", hover);
  return () => {
    map.off("click", click);
    map.off("mousemove", hover);
    popup.remove();
    pins.forEach((m) => m.remove());
    ids.forEach((id) => {
      map.removeLayer(id);
      map.removeSource(id);
    });
  };
}

export function emphasize(map: RoadMap, plan: Plan, selected: string) {
  for (const r of plan.routes) {
    const active = r.id === selected;
    map.setPaintProperty(r.id, "line-color", active ? "#134dcd" : "#7b678e");
    map.setPaintProperty(r.id, "line-width", active ? 5 : 3);
    map.setPaintProperty("dots" + r.id, "circle-radius", active ? 5.5 : 3.5);
  }
  map.moveLayer(selected);
  for (const r of plan.routes) map.moveLayer("dots" + r.id);
  map.moveLayer("dots" + selected);
}

export function fitTrip(map: RoadMap, plan: Plan, tilt: boolean) {
  const bounds = new maplibregl.LngLatBounds();
  for (const r of plan.routes)
    for (const p of r.geometry.coordinates)
      bounds.extend(p as [number, number]);
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  if (!w || !h || bounds.isEmpty()) return;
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

const palette = colors.map((hex) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)),
);
// Interpolate the sample grid for display only. Checkpoint risk stays discrete.
function raster(grid: Grid, hour: number) {
  const n = Math.round(Math.sqrt(grid.cells.length));
  const side = n * 6;
  const img = new ImageData(side, side);
  const frame = grid.frames[hour];
  for (let i = 0; i < side * side; i++) {
    const x = ((i % side) / side) * (n - 1),
      y = (1 - (Math.floor(i / side) + 0.5) / side) * (n - 1);
    const a = Math.floor(x),
      b = Math.floor(y),
      u = x - a,
      v = y - b,
      k = b * n + a;
    const blend = (k: number) => frame[k] * (1 - u) + frame[k + 1] * u;
    const value = blend(k) * (1 - v) + blend(k + n) * v;
    const low = Math.floor(value),
      high = Math.ceil(value);
    for (let c = 0; c < 3; c++)
      img.data[4 * i + c] =
        palette[low][c] + (palette[high][c] - palette[low][c]) * (value - low);
    img.data[4 * i + 3] =
      Math.min(1, Math.min(x, y, n - 1 - x, n - 1 - y) / 3) * (54 + value * 30);
  }
  return img;
}
export function paintGrid(map: RoadMap, grid: Grid, hour: number) {
  const source = map.getSource<maplibregl.CanvasSource>("forecast");
  if (!source) return;
  source.getCanvas().getContext("2d")!.putImageData(raster(grid, hour), 0, 0);
  source.play();
  source.pause();
  map.triggerRepaint();
}
export function drawGrid(map: RoadMap, grid: Grid) {
  const [w, s] = grid.cells[0],
    [e, n] = grid.cells.at(-1)!;
  const canvas = document.createElement("canvas");
  const image = raster(grid, 0);
  canvas.width = canvas.height = image.width;
  canvas.getContext("2d")!.putImageData(image, 0, 0);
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
    map.removeLayer("forecast");
    map.removeSource("forecast");
  };
}
