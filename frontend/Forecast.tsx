import { useState, useEffect, useMemo, useRef } from "react";
import { Pause, Play, CloudSun } from "lucide-react";
import type { Map as RoadMap } from "maplibre-gl";
import { clock, isDemo, request, colors, labels, type Plan } from "./trip";
import { drawGrid, paintGrid, checkGrid, type Grid } from "./layers";

const scales: Record<
  string,
  { title: string; unit: string; limits: number[]; colors: string[] }
> = {
  wind: {
    title: "Wind",
    unit: "mph",
    limits: [0, 10, 25, 35, 55],
    colors: ["#b5e2f5", "#5bbace", "#258cc3", "#6750b7", "#b63589"],
  },
  rain: {
    title: "Rain",
    unit: "in/h",
    limits: [0, 0.05, 0.1, 0.25, 0.5],
    colors: ["#cfeeed", "#44cda8", "#16a4ba", "#2c69ce", "#76349c"],
  },
  snow: {
    title: "Snow",
    unit: "in/h",
    limits: [0, 0.1, 0.5, 1, 2],
    colors: ["#dce6ec", "#9bd9ef", "#5889dc", "#745bb7", "#532573"],
  },
};
function intensity(data: Grid, mode: string): Grid {
  const values = data.values?.[mode],
    scale = scales[mode];
  if (!values || !scale) return data;
  const frames = values.map((row) =>
    row.map((n) => {
      if (n === null) return -1;
      const i = scale.limits.findIndex((v) => v > n);
      if (i === -1) return 4;
      return (
        i -
        1 +
        (n - scale.limits[i - 1]) / (scale.limits[i] - scale.limits[i - 1])
      );
    }),
  );
  return { ...data, frames, palette: [...scale.colors, colors[5]] };
}
// Illustrative storm track only. Never feed these display frames into the ranking.
function demo(grid: Grid): Grid {
  const latitudes = grid.cells.map((p) => p[1]),
    north = Math.max(...latitudes),
    south = Math.min(...latitudes);
  const span = Math.max(north - south, 0.01);
  return {
    ...grid,
    frames: grid.frames.map((_, hour) =>
      grid.cells.map(([x, y]) => {
        const d = Math.abs(
          (y - south) / span - hour / 40 + 0.1 + 0.08 * Math.sin(6 * x),
        );
        return d < 0.04 ? 4 : d < 0.1 ? 3 : d < 0.18 ? 2 : d < 0.29 ? 1 : 0;
      }),
    ),
  };
}

export function Forecast({
  tripHour,
  map,
  plan,
  zone,
}: {
  tripHour: number | null;
  map: RoadMap;
  plan: Plan;
  zone: string;
}) {
  const [data, setData] = useState<Grid>();
  const [hour, setHour] = useState(0);
  const [failure, setFailure] = useState("");
  const [mode, modeSet] = useState("risk");
  const [playing, play] = useState(false);
  const lastMode = useRef("risk");
  const [sync, setSync] = useState(true);
  useEffect(() => {
    if (tripHour === null) {
      setSync(true);
      return;
    }
    if (sync) {
      play(false);
      setHour(Math.min(48, tripHour));
    }
  }, [tripHour, sync]);
  const [retry, setRetry] = useState(0);
  const channels = useMemo(() => new Map<string, Grid>(), [data]);
  const grid = useMemo(() => {
    if (!data || mode === "off") return data;
    if (!channels.has(mode))
      channels.set(mode, mode === "demo" ? demo(data) : intensity(data, mode));
    return channels.get(mode)!;
  }, [data, mode, channels]);
  function selectLayer(next: string) {
    if (next === "off") {
      lastMode.current = mode;
      play(false);
    }
    modeSet(next);
  }
  function overlayError() {
    play(false);
    setData(undefined);
    setFailure("Weather overlay unavailable.");
  }
  useEffect(() => {
    const ctrl = new AbortController();
    request<Grid>("plans/" + plan.id + "/corridor", ctrl.signal)
      .then((result) => {
        if (!ctrl.signal.aborted) setData(checkGrid(result));
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setFailure(e.message);
      });
    return () => ctrl.abort();
  }, [plan, retry]);
  // The canvas belongs to the corridor. Changing channels only updates its pixels.
  useEffect(() => {
    if (!data) return;
    try {
      return drawGrid(map, data);
    } catch {
      overlayError();
    }
  }, [data, map]);
  const visible = mode !== "off";
  useEffect(() => {
    if (data && map.getLayer("forecast"))
      map.setLayoutProperty(
        "forecast",
        "visibility",
        visible ? "visible" : "none",
      );
  }, [data, map, visible]);
  useEffect(() => {
    if (!grid || mode === "off") return;
    const id = requestAnimationFrame(() => {
      try {
        paintGrid(map, grid, hour, mode);
      } catch {
        overlayError();
      }
    });
    return () => cancelAnimationFrame(id);
  }, [grid, hour, map, mode]);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setHour((h) => (h + 1) % 49), 650);
    return () => clearInterval(timer);
  }, [playing]);
  if (failure)
    return (
      <section className="forecast row" aria-label="Weather forecast">
        <span role="alert">{failure}</span>
        <button
          className="edit"
          onClick={() => {
            setFailure("");
            setRetry((n) => n + 1);
          }}
        >
          Retry weather
        </button>
      </section>
    );
  const when = clock(
    new Date(+new Date(plan.departure) + hour * 3600000).toISOString(),
    zone,
  );
  const scale = scales[mode];
  const peakReading = Math.max(
    -1,
    ...(data?.values?.[mode]?.[hour] ?? []).map((v) => v ?? -1),
  );
  const peak = grid ? Math.max(...grid.frames[hour]) : -1;
  const allLow = grid?.frames[hour].every((n) => n === 0);
  return (
    <section className="forecast" aria-label="Weather forecast">
      <div className="row">
        <div className="mode">
          <button
            className="layerToggle"
            aria-label="Show weather"
            aria-pressed={mode !== "off"}
            onClick={() => {
              selectLayer(mode === "off" ? lastMode.current : "off");
            }}
          >
            <CloudSun size={17} />
          </button>
          <select
            title="Select risk, wind, rain or snow"
            aria-label="Weather layer"
            value={mode}
            onChange={(e) => {
              selectLayer(e.target.value);
            }}
          >
            <option value="risk">Risk forecast</option>
            {data?.values &&
              Object.entries(scales).map(([key, s]) => (
                <option key={key} value={key}>
                  {s.title} ({s.unit})
                </option>
              ))}
            {isDemo && <option value="demo">Storm front</option>}
            <option value="off">Layer off</option>
          </select>
        </div>
        <strong>
          {grid ? "+" + hour + "h · " + when : "Loading forecast…"}
        </strong>
      </div>
      {grid && mode !== "off" && (
        <>
          <div className="slider">
            <button
              aria-label={playing ? "Pause forecast" : "Play forecast"}
              onClick={() => {
                if (tripHour !== null) setSync(false);
                play(!playing);
              }}
            >
              {playing ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <span>0h</span>
            <input
              type="range"
              aria-label="Forecast hour"
              aria-valuetext={when}
              min={0}
              max={48}
              value={hour}
              onChange={(e) => {
                play(false);
                if (tripHour !== null) setSync(false);
                setHour(+e.target.value);
              }}
            />
            <span>48h</span>
            {tripHour !== null && !sync && (
              <button
                className="syncTime"
                aria-label="Sync forecast to truck"
                title="Sync forecast to truck"
                onClick={() => setSync(true)}
              >
                Sync
              </button>
            )}
          </div>
          <div className="row details">
            <div className="legend">
              {(scale ? [...scale.limits.map(String), "Unknown"] : labels).map(
                (label, i) => (
                  <span key={label}>
                    <i style={{ background: grid.palette?.[i] ?? colors[i] }} />
                    {label}
                  </span>
                ),
              )}
            </div>
            <small role="status">
              {!isDemo && (
                <a
                  href="https://open-meteo.com/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Open-Meteo
                </a>
              )}
              {scale
                ? peakReading < 0
                  ? "Forecast unavailable"
                  : "Peak " + peakReading.toFixed(2) + " " + scale.unit
                : mode === "demo"
                  ? "Simulated storm"
                  : peak === -1
                    ? "Forecast unavailable"
                    : allLow
                      ? "Low risk across corridor"
                      : "Peak: " +
                        labels[peak] +
                        (grid.frames[hour].includes(-1) ? " · partial" : "")}
            </small>
          </div>
        </>
      )}
    </section>
  );
}
