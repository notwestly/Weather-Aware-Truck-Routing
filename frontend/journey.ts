import type { Line } from "./trip";

type Point = [number, number];
export type Position = { point: Point; bearing: number; miles: number };
export type Progress = { stop: number; seconds: number; hold: number };
export const origin: Progress = { stop: 0, seconds: 0, hold: 0 };

function longitude(delta: number) {
  return ((delta + 540) % 360) - 180;
}

// Build once. Between checkpoints, follow every road vertex in provider order.
export function journey(route: Line) {
  const stops = route.checkpoints;
  const times = stops.map(
    (c) => (Date.parse(c.eta) - Date.parse(stops[0].eta)) / 1000,
  );
  const legs = stops.slice(1).map((to, i) => {
    const from = stops[i];
    const points = [
      from.point,
      ...(route.geometry.coordinates.slice(
        from.next_vertex,
        to.next_vertex,
      ) as Point[]),
      to.point,
    ].filter(
      ([x, y], index, path) =>
        !index || x !== path[index - 1][0] || y !== path[index - 1][1],
    );
    if (points.length === 1) points.push(to.point);
    const lengths = [0];
    const bearings: number[] = [];
    for (let j = 1; j < points.length; j++) {
      const [x, y] = points[j - 1],
        [lon, lat] = points[j];
      const east = longitude(lon - x) * Math.cos(((y + lat) * Math.PI) / 360);
      const north = lat - y;
      lengths.push(lengths[j - 1] + Math.hypot(east, north));
      bearings.push((Math.atan2(east, north) * 180) / Math.PI);
    }
    return { points, lengths, bearings };
  });
  function position({ stop, seconds }: Progress): Position {
    const i = Math.min(stop, legs.length - 1);
    const { points, lengths, bearings } = legs[i];
    const t =
      stop > i ? 1 : (seconds - times[i]) / (times[i + 1] - times[i] || 1);
    const target = lengths.at(-1)! * t;
    let lo = 0,
      hi = points.length - 1;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (lengths[mid] <= target) lo = mid;
      else hi = mid;
    }
    const [x, y] = points[lo],
      [lon, lat] = points[hi];
    const f = (target - lengths[lo]) / (lengths[hi] - lengths[lo] || 1);
    const point: Point =
      t === 0
        ? stops[i].point
        : t === 1
          ? stops[i + 1].point
          : [longitude(x + longitude(lon - x) * f), y + (lat - y) * f];
    return {
      point,
      bearing: bearings[lo],
      miles: stops[i].miles + (stops[i + 1].miles - stops[i].miles) * t,
    };
  }
  function next(p: Progress): Progress {
    const stop = Math.min(p.stop + 1, times.length - 1);
    return { stop, seconds: times[stop], hold: 0.6 };
  }
  function advance(p: Progress, delta: number, speed: number): Progress {
    if (p.stop === times.length - 1) return p;
    if (p.hold > 0) return { ...p, hold: Math.max(0, p.hold - delta) };
    // One real second represents one minute of driving at 1×.
    const seconds = p.seconds + delta * 60 * speed;
    return seconds >= times[p.stop + 1] ? next(p) : { ...p, seconds };
  }
  return { advance, next, position };
}
