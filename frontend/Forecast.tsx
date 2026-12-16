import { useState, useEffect, useMemo } from "react";
import { Pause, Play, CloudSun } from "lucide-react";
import type { Map } from "maplibre-gl";
import { clock, isDemo, request, type Plan } from "./trip";
import { drawGrid, paintGrid, colors, labels, type Grid } from "./layers";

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
  map,
  plan,
  zone,
}: {
  map: Map;
  plan: Plan;
  zone: string;
}) {
  const [data, setData] = useState<Grid>();
  const [hour, setHour] = useState(0);
  const [failure, setFailure] = useState("");
  const [mode, modeSet] = useState("risk");
  const [playing, play] = useState(false);
  const grid = useMemo(
    () => (data && mode === "demo" ? demo(data) : data),
    [data, mode],
  );
  useEffect(() => {
    const ctrl = new AbortController();
    request<Grid>("plans/" + plan.id + "/corridor", ctrl.signal)
      .then(setData)
      .catch((e) => {
        if (!ctrl.signal.aborted) setFailure(e.message);
      });
    return () => ctrl.abort();
  }, [plan]);
  useEffect(() => {
    if (grid) return drawGrid(map, grid);
  }, [grid, map]);
  useEffect(() => {
    if (!grid) return;
    map.setLayoutProperty(
      "forecast",
      "visibility",
      mode === "off" ? "none" : "visible",
    );
    const id = requestAnimationFrame(() => paintGrid(map, grid, hour));
    return () => cancelAnimationFrame(id);
  }, [grid, hour, map, mode]);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setHour((h) => (h + 1) % 49), 650);
    return () => clearInterval(timer);
  }, [playing]);
  const when = clock(
    new Date(+new Date(plan.departure) + hour * 3600000).toISOString(),
    zone,
  );
  const peak = grid ? Math.max(...grid.frames[hour]) : -1;
  const allLow = grid?.frames[hour].every((n) => n === 0);
  return (
    <section className="forecast" aria-label="Weather forecast">
      <div className="row">
        <div className="mode">
          <CloudSun size={18} />
          <select
            aria-label="Weather layer"
            value={mode}
            onChange={(e) => {
              modeSet(e.target.value);
              play(false);
            }}
          >
            <option value="risk">Risk forecast</option>
            {isDemo && <option value="demo">Storm front</option>}
            <option value="off">Layer off</option>
          </select>
        </div>
        <strong>
          {grid ? "+" + hour + "h · " + when : failure || "Loading forecast…"}
        </strong>
      </div>
      {grid && mode !== "off" && (
        <>
          <div className="slider">
            <button
              aria-label={playing ? "Pause forecast" : "Play forecast"}
              onClick={() => play(!playing)}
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
                setHour(+e.target.value);
              }}
            />
            <span>48h</span>
          </div>
          <div className="row details">
            <div className="legend">
              {labels.map((label, i) => (
                <span key={label}>
                  <i style={{ background: colors[i] }} />
                  {label}
                </span>
              ))}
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
              {mode === "demo"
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
