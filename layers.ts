import maplibregl, {
  type ExpressionSpecification,
  type Map as RoadMap,
} from "maplibre-gl";
import type { Plan, Checkpoint } from "./main";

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

function inspect(c: Checkpoint, id: string) {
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
    "Route " + id + " · Mile " + c.miles.toFixed(1),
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
) {
  const bounds = new maplibregl.LngLatBounds();
  const pins: maplibregl.Marker[] = [];
  const popup = new maplibregl.Popup({ offset: 12, closeOnClick: false });
  const ids: string[] = [];
  for (const r of plan.routes) {
    const coords = r.geometry.coordinates as [number, number][];
    coords.forEach((p) => bounds.extend(p));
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
  const mobile = innerWidth < 740;
  map.fitBounds(bounds, {
    padding: {
      left: mobile ? 26 : 430,
      right: 60,
      top: mobile ? innerHeight * 0.47 + 30 : 85,
      bottom: mobile ? 132 : 165,
    },
    duration: 500,
  });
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
      popup.setLngLat(c.point).setDOMContent(inspect(c, id)).addTo(map);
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
    map.setPaintProperty(r.id, "line-color", active ? "#0955b0" : "#756698");
    map.setPaintProperty(r.id, "line-width", active ? 7 : 4);
    map.setPaintProperty("dots" + r.id, "circle-radius", active ? 7 : 5);
  }
  map.moveLayer(selected);
  for (const r of plan.routes) map.moveLayer("dots" + r.id);
  map.moveLayer("dots" + selected);
}

export function drawGrid(map: RoadMap, grid: Grid) {
  const [dx, dy] = grid.size.map((v) => v / 2);
  const features: GeoJSON.Feature<GeoJSON.Polygon>[] = grid.cells.map(
    ([x, y], i) => ({
      type: "Feature",
      id: i,
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [x - dx, y - dy],
            [x + dx, y - dy],
            [x + dx, y + dy],
            [x - dx, y + dy],
            [x - dx, y - dy],
          ],
        ],
      },
      properties: Object.fromEntries(
        grid.frames.map((frame, h) => ["h" + h, frame[i]]),
      ),
    }),
  );
  map.addSource("forecast", {
    type: "geojson",
    data: { type: "FeatureCollection", features },
  });
  const first = map
    .getStyle()
    .layers.find(
      (l) =>
        l.type === "symbol" || l.id === "A" || l.id === "B" || l.id === "C",
    );
  map.addLayer(
    {
      id: "forecast",
      source: "forecast",
      type: "fill",
      paint: {
        "fill-color": color("h0"),
        "fill-opacity": 0.32,
        "fill-color-transition": { duration: 0 },
      },
    },
    first?.id,
  );
  return () => {
    map.removeLayer("forecast");
    map.removeSource("forecast");
  };
}
