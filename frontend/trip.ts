export type Place = { label: string; point: [number, number] | null };
import { preview } from "./preview";
export const isDemo = new URLSearchParams(location.search).get("demo") === "1";
export async function request<T>(
  path: string,
  signal: AbortSignal,
  body?: unknown,
): Promise<T> {
  if (isDemo) return preview<T>(path, signal, body);
  const r = await fetch("/api/" + path, {
    signal,
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const data = await r.json().catch(() => null);
  if (!r.ok || !data)
    throw Error(data?.error || "Service unavailable. Check the local server.");
  return data;
}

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

export type Checkpoint = {
  next_vertex: number;
  point: [number, number];
  miles: number;
  eta: string;
  zone: string;
  wind: number | null;
  rain: number | null;
  rain_minimum?: number | null;
  snow: number | null;
  risk: number;
  reason: string;
};
export type Line = {
  checkpoints: Checkpoint[];
  exposure: number[];
  eligible: boolean;
  average: number | null;
  id: string;
  geometry: import("geojson").LineString;
  miles: number;
  seconds: number;
  arrival: string;
};
export type Plan = {
  id: string;
  routes: Line[];
  departure: string;
  recommended: string | null;
  runner_up?: string | null;
  reason: string;
  warnings: string[];
};

export type Stop = "origin" | "destination";

export function weatherCause(route: Line, level: number) {
  const causes = new Set(
    route.checkpoints
      .filter((c) => c.risk === level)
      .map((c) => c.reason.match(/^(wind|rain|snow)/i)?.[0].toLowerCase())
      .filter(Boolean),
  );
  return causes.size ? [...causes].join(" and ") : "weather";
}

export function explain(plan: Plan, km: boolean) {
  const best = plan.routes.find((r) => r.id === plan.recommended);
  const next = plan.routes.find((r) => r.id === plan.runner_up);
  if (!best || !next) return plan.reason;
  const seconds = best.seconds - next.seconds;
  const duration =
    Math.abs(seconds) < 60
      ? "under a minute"
      : Math.round(Math.abs(seconds) / 60) + " min";
  const time =
    seconds === 0
      ? ""
      : ` It takes ${duration} ${seconds > 0 ? "longer" : "less"}.`;
  for (const level of [3, 2]) {
    const difference = next.exposure[level] - best.exposure[level];
    if (difference > 0) {
      const amount =
        difference * (km ? 1.609344 : 1) < 0.05
          ? "<0.1 " + (km ? "km" : "mi")
          : distance(difference, km);
      const hazard = weatherCause(next, level);
      if (!best.exposure[level])
        return `Avoids ${amount} of ${labels[level]} risk from ${hazard} on Route ${next.id}.${time}`;
      return `${amount} less driving at ${labels[level]} weather risk than Route ${next.id}.${time}`;
    }
  }
  if (
    best.average !== null &&
    next.average !== null &&
    best.average < next.average
  ) {
    const a = best.average.toFixed(2),
      b = next.average.toFixed(2);
    return `Lower average weather risk than Route ${next.id}${a === b ? "" : ` (${a} vs ${b} out of 3)`}.${time}`;
  }
  if (seconds < 0)
    return `Weather risk is tied with Route ${next.id}. This route saves ${duration}.`;
  return "Weather risk and travel time are tied. The first route wins the tie.";
}

export const zones = [
  ...new Set([
    "America/Chicago",
    "America/New_York",
    "America/Denver",
    "America/Los_Angeles",
    "America/Phoenix",
    "America/Anchorage",
    "Pacific/Honolulu",
    "Asia/Manila",
    "UTC",
    ...Intl.supportedValuesOf("timeZone"),
  ]),
];
export const spacingMarks = { mi: [0, 5, 10, 25, 50], km: [0, 10, 16, 40, 80] };
export const distance = (miles: number, km: boolean) =>
  (miles * (km ? 1.609344 : 1)).toFixed(1) + (km ? " km" : " mi");
export function clock(iso: string, zone: string): string {
  try {
    return new Date(iso).toLocaleString("en-US", {
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
      timeZone: zone,
      timeZoneName: "short",
    });
  } catch (error) {
    if (error instanceof RangeError && zone !== "UTC") return clock(iso, "UTC");
    throw error;
  }
}
export function localInput(ms: number, zone: string) {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(ms);
  const field = (k: string) => parts.find((p) => p.type === k)!.value;
  return (
    [field("year"), field("month"), field("day")].join("-") +
    "T" +
    field("hour") +
    ":" +
    field("minute")
  );
}
// Validate both offsets around a DST transition. A repeated wall time picks the first occurrence.
export function utcTime(wall: string, zone: string) {
  const target = Date.parse(wall + "Z");
  for (const offset of [-86400000, 86400000]) {
    const probe = target + offset;
    const candidate =
      target + probe - Date.parse(localInput(probe, zone) + "Z");
    if (localInput(candidate, zone) === wall)
      return new Date(candidate).toISOString();
  }
  throw Error("That time is skipped by daylight saving. Choose another time.");
}
