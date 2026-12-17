import type { Place, Plan, Line, Checkpoint } from "./trip";
import type { Grid } from "./layers";

type Point = [number, number];
type Input = {
  origin: Point;
  destination: Point;
  load: number;
  interval: number;
  interval_unit?: "mi" | "km";
  departure: string;
};
export const places: Place[] = [
  { label: "Chicago, IL", point: [-87.63, 41.88] },
  { label: "Indianapolis, IN", point: [-86.16, 39.77] },
  { label: "Bag-ong Baroy, Sominot, PH", point: [123.41665, 8.02002] },
  { label: "Marawi City, PH", point: [124.28482, 8.0011] },
];

// Schematic paths for interface review. These are not navigable road geometries.
const indiana: Point[][] = [
  [
    [-87.63, 41.79],
    [-87.58, 41.73],
    [-87.55, 41.61],
    [-87.52, 41.58],
    [-87.31, 41.57],
    [-87.31, 41.47],
    [-87.32, 41.22],
    [-87.29, 41.15],
    [-87.28, 40.98],
    [-87.12, 40.81],
    [-87.08, 40.73],
    [-86.99, 40.65],
    [-86.86, 40.5],
    [-86.8, 40.43],
    [-86.79, 40.36],
    [-86.68, 40.26],
    [-86.55, 40.16],
    [-86.48, 40.04],
    [-86.37, 39.97],
    [-86.3, 39.89],
    [-86.25, 39.87],
  ],
  [
    [-87.66, 41.84],
    [-87.79, 41.79],
    [-87.95, 41.69],
    [-88.11, 41.57],
    [-88.16, 41.48],
    [-88.06, 41.46],
    [-87.91, 41.44],
    [-87.83, 41.18],
    [-87.87, 41.1],
    [-87.86, 40.99],
    [-87.83, 40.76],
    [-87.8, 40.54],
    [-87.67, 40.46],
    [-87.62, 40.35],
    [-87.59, 40.13],
    [-87.46, 40.13],
    [-87.32, 40.08],
    [-86.95, 40.06],
    [-86.87, 40.02],
    [-86.75, 39.93],
    [-86.54, 39.88],
    [-86.36, 39.8],
  ],
  [
    [-87.63, 41.79],
    [-87.58, 41.73],
    [-87.55, 41.61],
    [-87.52, 41.58],
    [-87.31, 41.57],
    [-87.18, 41.59],
    [-87.06, 41.6],
    [-86.95, 41.55],
    [-86.4, 41.56],
    [-86.26, 41.51],
    [-86.24, 41.34],
    [-86.24, 41.2],
    [-86.18, 41.08],
    [-86.12, 40.84],
    [-86.09, 40.69],
    [-86.06, 40.51],
    [-86.11, 40.42],
    [-86.12, 40.06],
    [-86.16, 39.94],
  ],
];
const mindanao: Point[][] = [
  [
    [123.48, 7.99],
    [123.59, 7.97],
    [123.67, 8.04],
    [123.78, 8.02],
    [123.81, 8.06],
    [123.84, 8.09],
    [123.94, 8.15],
    [124.04, 8.19],
    [124.17, 8.18],
    [124.24, 8.15],
    [124.28, 8.1],
  ],
  [
    [123.48, 7.99],
    [123.48, 7.9],
    [123.54, 7.84],
    [123.65, 7.81],
    [123.82, 7.71],
    [123.92, 7.68],
    [124.06, 7.74],
    [124.13, 7.84],
    [124.15, 7.94],
    [124.23, 8.02],
  ],
  [
    [123.48, 7.99],
    [123.54, 8.08],
    [123.71, 8.1],
    [123.78, 8.05],
    [123.81, 8.06],
    [123.84, 8.09],
    [123.94, 8.15],
    [124.04, 8.19],
    [124.17, 8.18],
    [124.24, 8.15],
    [124.28, 8.1],
  ],
];

function route(input: Input, index: number): Line {
  const { origin: a, destination: b, load, departure } = input;
  const interval =
    input.interval / (input.interval_unit === "km" ? 1.609344 : 1);
  const ph = a[0] > 0;
  const via = (ph ? mindanao : indiana)[index];
  const points = [a, ...(a[0] < b[0] ? via : [...via].reverse()), b];
  const lengths = [0];
  points.slice(1).forEach(([x, y], i) => {
    const [u, v] = points[i];
    lengths.push(
      lengths[i] +
        Math.hypot((x - u) * Math.cos((y * Math.PI) / 180), y - v) * 69,
    );
  });
  const miles = lengths.at(-1)!;
  const seconds = Math.round((miles * 3600) / (ph ? 34 : 57));
  const at = (m: number) =>
    new Date(
      Date.parse(departure) + (seconds * 1000 * m) / miles,
    ).toISOString();
  const offsets = Array.from(
    { length: Math.ceil(miles / interval) },
    (_, i) => i * interval,
  ).concat(miles);
  const exposure = [0, 0, 0, 0, 0, 0];
  const checkpoints = offsets.map((m, i): Checkpoint => {
    const j = lengths.findIndex((l, k) => k > 0 && l >= m);
    const f = (m - lengths[j - 1]) / (lengths[j] - lengths[j - 1]);
    const point = points[j - 1].map(
      (n, d) => n + (points[j][d] - n) * f,
    ) as Point;
    const t = m / miles;
    const wind = Math.round(
      12 + [35, 19, 28][index] * Math.exp(-((t - 0.55) ** 2) / 0.039),
    );
    const rain = +Math.max(0, 0.18 - Math.abs(t - 0.4) * 0.6).toFixed(2);
    const risk =
      wind >= 45
        ? load > 30000
          ? 4
          : 3
        : wind >= 35
          ? load > 40000
            ? 3
            : 2
          : wind >= 25 || rain >= 0.1
            ? 1
            : 0;
    exposure[risk] += ((offsets[i + 1] ?? m) - (offsets[i - 1] ?? m)) / 2;
    const reason =
      risk === 4
        ? "Wind ≥45 mph with load above 30,000 lb"
        : risk === 3 && wind < 45
          ? "Wind ≥35 mph with load above 40,000 lb"
          : wind >= 25
            ? `Wind ≥${wind >= 45 ? 45 : wind >= 35 ? 35 : 25} mph`
            : rain >= 0.1
              ? "Rain ≥0.10 in/hr"
              : "Light wind and precipitation";
    return {
      point,
      miles: m,
      next_vertex: i === offsets.length - 1 ? points.length : j,
      eta: at(m),
      wind,
      rain,
      snow: 0,
      risk,
      reason,
      zone: ph
        ? "Asia/Manila"
        : point[1] > 41
          ? "America/Chicago"
          : "America/Indiana/Indianapolis",
    };
  });
  return {
    id: "ABC"[index],
    checkpoints,
    exposure,
    eligible: !exposure[4],
    average: exposure[4]
      ? null
      : (exposure[1] + 2 * exposure[2] + 3 * exposure[3]) / miles,
    miles,
    seconds,
    arrival: at(miles),
    geometry: { type: "LineString", coordinates: points },
  };
}
export function makePlan(input: Input): Plan {
  if (input.origin[0] === input.destination[0])
    throw Error("Choose two different locations.");
  const endpoints = [input.origin[0], input.destination[0]]
    .sort((a, b) => a - b)
    .join(",");
  if (!["-87.63,-86.16", "123.41665,124.28482"].includes(endpoints))
    throw Error("Choose a sample trip for this preview.");
  const routes = [0, 1, 2].map((i) => route(input, i));
  // The demo never calls Django. Apply the same ordering to its simulated data.
  const eligible = routes
    .filter((r) => r.eligible)
    .sort(
      (a, b) =>
        a.exposure[3] - b.exposure[3] ||
        a.exposure[2] - b.exposure[2] ||
        a.average! - b.average! ||
        a.seconds - b.seconds,
    );
  const [best, next] = eligible;
  return {
    id: input.origin[0] > 0 ? "ph" : "us",
    routes: [...eligible, ...routes.filter((r) => !r.eligible)],
    recommended: best?.id ?? null,
    runner_up: next?.id,
    reason: best
      ? "Lowest weather risk among eligible demo routes."
      : "All sample routes are blocked.",
    warnings: [],
    departure: input.departure,
  };
}

export function mockGrid(ph: boolean): Grid {
  const cells: Point[] = [];
  const size: Point = ph ? [0.035, 0.024] : [0.088, 0.088];
  for (let row = 0; row < 31; row++)
    for (let col = 0; col < 31; col++)
      cells.push([
        (ph ? 123.34 : -88.45) + col * size[0],
        (ph ? 7.57 : 39.52) + row * size[1],
      ]);
  const frames = Array.from({ length: 49 }, (_, h) =>
    cells.map((_, i) => {
      const x = i % 31,
        y = Math.floor(i / 31);
      const dist = Math.min(
        Math.hypot(x - 13 - h * 0.47, (y - 15 - 4 * Math.sin(h / 8)) * 0.65),
        Math.hypot(x + 10 - h * 0.65, y - 23) * 1.15,
      );
      return dist < 1.7 ? 4 : dist < 4 ? 3 : dist < 6 ? 2 : dist < 9 ? 1 : 0;
    }),
  );
  // Illustrative weather channels for testing playback without contacting providers.
  const readings = (levels: number[]) =>
    frames.map((row) => row.map((r) => levels[r]));
  return {
    frames,
    cells,
    size,
    values: {
      wind: readings([8, 27, 39, 48, 57]),
      rain: readings([0, 0.12, 0.32, 0.68, 1.1]),
      snow: readings(ph ? [0, 0, 0, 0, 0] : [0, 0.6, 1.3, 2.4, 3.2]),
    },
  };
}

export async function preview<T>(
  path: string,
  signal: AbortSignal,
  body?: unknown,
): Promise<T> {
  signal.throwIfAborted();
  if (path === "plan") return makePlan(body as Input) as T;
  if (path.endsWith("/corridor")) return mockGrid(path.includes("/ph/")) as T;
  const q =
    new URLSearchParams(path.split("?")[1]).get("q")?.toLowerCase() || "";
  return places.filter((p) => p.label.toLowerCase().includes(q)) as T;
}
