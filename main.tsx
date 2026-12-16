import {
  colors,
  labels,
  color,
  drawRoutes,
  emphasize,
  drawGrid,
  type Grid,
} from "./layers";
import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "@fontsource-variable/archivo";
import { Route, Search, ArrowDownUp, Truck } from "lucide-react";
import "./style.css";

export type Place = { label: string; point: [number, number] | null };
export async function request<T>(
  path: string,
  signal: AbortSignal,
  body?: unknown,
): Promise<T> {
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

export type Checkpoint = {
  point: [number, number];
  miles: number;
  eta: string;
  zone: string;
  wind: number | null;
  rain: number | null;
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
  geometry: GeoJSON.LineString;
  miles: number;
  seconds: number;
  arrival: string;
};
export type Plan = {
  id: string;
  routes: Line[];
  departure: string;
  recommended: string | null;
  reason: string;
  warnings: string[];
};
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const clock = (date: string) =>
  new Date(date).toLocaleString("en-US", {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
const future = new Date(Date.now() + 3600000);
const initial = new Date(+future - future.getTimezoneOffset() * 60000)
  .toISOString()
  .slice(0, 16);

function LocationField({
  title,
  value,
  change,
  pick,
}: {
  title: string;
  value: Place;
  change: (place: Place) => void;
  pick: (place: Place) => void;
}) {
  const [choices, setChoices] = useState<Place[]>([]);
  const [message, setMessage] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setChoices([]);
    setMessage("");
    if (!open || value.label.trim().length < 2 || value.point) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setMessage("Searching…");
      try {
        const items = await request<Place[]>(
          "search?q=" + encodeURIComponent(value.label),
          ctrl.signal,
        );
        if (!ctrl.signal.aborted) {
          setChoices(items);
          setMessage(items.length ? "" : "No matches. Try a city and state.");
        }
      } catch (err) {
        if (!ctrl.signal.aborted) setMessage((err as Error).message);
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [value, open]);
  return (
    <div
      className="lookup"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <label>
        {title}
        <input
          value={value.label}
          autoComplete="off"
          placeholder="City or street address"
          required
          maxLength={120}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
          }}
          onChange={(e) => {
            setOpen(true);
            change({ label: e.target.value, point: null });
          }}
        />
      </label>
      {open && (
        <div className="matches">
          {message && <small>{message}</small>}
          {choices.map((item, i) => (
            <button
              className="result"
              type="button"
              key={i}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setOpen(false);
                change(item);
                pick(item);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
function Summary({ route: r }: { route: Line }) {
  const minutes = Math.round(r.seconds / 60);
  return (
    <>
      <strong>Route {r.id}</strong>
      <b>
        {Math.floor(minutes / 60)}h {minutes % 60}m
      </b>
      <div>
        {r.miles.toFixed(1)} mi · Arrive {clock(r.arrival)}
      </div>
    </>
  );
}

function Forecast({ map, plan }: { map: maplibregl.Map; plan: Plan }) {
  const [grid, setGrid] = useState<Grid>();
  const [hour, setHour] = useState(0);
  const [failure, setFailure] = useState("");
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const ctrl = new AbortController();
    request<Grid>("plans/" + plan.id + "/corridor", ctrl.signal)
      .then(setGrid)
      .catch((err) => {
        if (!ctrl.signal.aborted) setFailure(err.message);
      });
    return () => ctrl.abort();
  }, [plan]);
  useEffect(() => {
    if (grid) return drawGrid(map, grid);
  }, [map, grid]);
  useEffect(() => {
    if (!grid) return;
    map.setLayoutProperty(
      "forecast",
      "visibility",
      visible ? "visible" : "none",
    );
    const frame = requestAnimationFrame(() =>
      map.setPaintProperty("forecast", "fill-color", color("h" + hour)),
    );
    return () => cancelAnimationFrame(frame);
  }, [grid, visible, hour, map]);
  const when = clock(
    new Date(+new Date(plan.departure) + hour * 3600000).toISOString(),
  );
  return (
    <section className="forecast">
      <div className="row">
        <label>
          <input
            type="checkbox"
            checked={visible}
            onChange={(e) => setVisible(e.target.checked)}
          />
          Corridor weather
        </label>
        <b>
          {grid ? "+" + hour + "h · " + when : failure || "Loading forecast…"}
        </b>
      </div>
      {grid && visible && (
        <div className="slider">
          <span>0h</span>
          <input
            type="range"
            aria-label="Forecast hour"
            aria-valuetext={when}
            min={0}
            max={48}
            value={hour}
            onChange={(e) => setHour(+e.target.value)}
          />
          <span>48h</span>
        </div>
      )}
      <div className="legend">
        {labels.map((label, i) => (
          <span key={label}>
            <i style={{ background: colors[i] }} />
            {label}
          </span>
        ))}
      </div>
      {grid && grid.frames[hour].includes(-1) && (
        <small>Gray cells have no complete forecast.</small>
      )}
    </section>
  );
}

function App() {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<maplibregl.Map>();
  const [error, setError] = useState("");
  const [from, setFrom] = useState<Place>({
    label: "Chicago, IL",
    point: null,
  });
  const [to, setTo] = useState<Place>({
    label: "Indianapolis, IN",
    point: null,
  });
  const [plan, setPlan] = useState<Plan>();
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  const pin = useRef<maplibregl.Marker | null>(null);
  useEffect(() => {
    const m = new maplibregl.Map({
      container: container.current!,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [-86.65, 40.86],
      zoom: 6.55,
    });
    m.addControl(new maplibregl.NavigationControl(), "top-right");
    m.once("load", () => setMap(m));
    return () => m.remove();
  }, []);
  function focus(p: Place) {
    if (!map || !p.point) return;
    pin.current?.remove();
    pin.current = new maplibregl.Marker({ color: "#e9891c" })
      .setLngLat(p.point)
      .addTo(map);
    map.flyTo({ center: p.point, zoom: 11 });
  }
  const [selected, choose] = useState("A");
  useEffect(() => {
    if (!map || !plan) return;
    pin.current?.remove();
    return drawRoutes(map, plan, choose);
  }, [map, plan]);
  useEffect(() => {
    if (map && plan) emphasize(map, plan, selected);
  }, [map, plan, selected]);
  function reset() {
    active.current?.abort();
    setPlan(undefined);
    setError("");
    setBusy(false);
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    reset();
    const data = new FormData(e.currentTarget);
    const ctrl = (active.current = new AbortController());
    setBusy(true);
    try {
      async function resolve(p: Place) {
        if (p.point) return p;
        const items = await request<Place[]>(
          "search?q=" + encodeURIComponent(p.label),
          ctrl.signal,
        );
        if (!items.length)
          throw Error("No match for " + p.label + ". Try another address.");
        if (
          items.length > 1 &&
          items[0].label.toLowerCase() !== p.label.toLowerCase() + ", us"
        )
          throw Error("Choose a specific search result for " + p.label + ".");
        return items[0];
      }
      const [a, b] = await Promise.all([resolve(from), resolve(to)]);
      if (ctrl.signal.aborted) return;
      setFrom(a);
      setTo(b);
      const result = await request<Plan>("plan", ctrl.signal, {
        origin: a.point,
        destination: b.point,
        load: Number(data.get("load")),
        interval: Number(data.get("interval")),
        departure: new Date(String(data.get("departure"))).toISOString(),
      });
      if (!ctrl.signal.aborted) {
        choose(result.recommended || "A");
        setPlan(result);
      }
    } catch (err) {
      if (!ctrl.signal.aborted) setError((err as Error).message);
    } finally {
      if (!ctrl.signal.aborted) setBusy(false);
    }
  }
  return (
    <main>
      <div ref={container} className="map" />
      <aside>
        <header>
          <span>
            <Route size={26} />
          </span>
          RouteCast
          <small>
            <Truck size={16} />
            Truck planner
          </small>
        </header>
        <form hidden={!!plan} onSubmit={submit} onChange={reset}>
          <div className="places">
            <LocationField
              title="Origin"
              value={from}
              change={(p) => {
                reset();
                setFrom(p);
              }}
              pick={focus}
            />
            <button
              className="swap"
              type="button"
              aria-label="Swap locations"
              onClick={() => {
                reset();
                setFrom(to);
                setTo(from);
              }}
            >
              <ArrowDownUp size={17} />
            </button>
            <LocationField
              title="Destination"
              value={to}
              change={(p) => {
                reset();
                setTo(p);
              }}
              pick={focus}
            />
          </div>
          <label>
            Departure · {zone}
            <input
              name="departure"
              type="datetime-local"
              required
              defaultValue={initial}
            />
          </label>
          <div className="pair">
            <label>
              Load (lb)
              <input
                name="load"
                type="number"
                min="0"
                required
                defaultValue="35000"
              />
            </label>
            <label>
              Checkpoints
              <select name="interval" defaultValue="25">
                {[10, 25, 50].map((n) => (
                  <option key={n} value={n}>
                    Every {n} mi
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button className="primary" disabled={busy}>
            <Search size={18} />
            {busy ? "Planning…" : "Find routes"}
          </button>
        </form>
        {error && <p role="alert">{error}</p>}

        {plan && (
          <div className="comparison">
            <div className="row">
              <strong>
                {from.label.replace(/, US$/, "")} →{" "}
                {to.label.replace(/, US$/, "")}
              </strong>
              <button onClick={reset}>Edit trip</button>
            </div>
            <div className="reason">
              <strong>
                {plan.recommended
                  ? "Route " + plan.recommended + " recommended"
                  : "No recommendation"}
              </strong>
              <p>{plan.reason}</p>
            </div>
            {plan.warnings.map((w) => (
              <p key={w}>{w}</p>
            ))}
            {plan.routes.map((r) => (
              <button
                key={r.id}
                className="summary"
                aria-pressed={selected === r.id}
                onClick={() => {
                  map
                    ?.getContainer()
                    .querySelector<HTMLButtonElement>(
                      ".maplibregl-popup-close-button",
                    )
                    ?.click();
                  choose(r.id);
                }}
              >
                <Summary route={r} />
                <div className="bar">
                  {r.exposure.map((m, i) => (
                    <span
                      key={i}
                      style={{
                        width: (100 * m) / r.miles + "%",
                        background: colors[i],
                      }}
                      title={labels[i] + " " + m.toFixed(2) + " mi"}
                    />
                  ))}
                </div>
                <div>
                  {r.exposure[3].toFixed(1)} mi Severe ·{" "}
                  {r.exposure[2].toFixed(1)} mi High
                </div>
                {r.exposure[4] > 0 && (
                  <div className="blocked">
                    No Travel · {r.exposure[4].toFixed(1)} mi
                  </div>
                )}
                {r.exposure[5] > 0 && (
                  <div className="blocked">
                    Missing weather · {r.exposure[5].toFixed(1)} mi
                  </div>
                )}
              </button>
            ))}
            <small>
              Choose a dot for its local ETA and risk. Route scores stay fixed
              as you scrub the forecast. Weather by{" "}
              <a
                href="https://open-meteo.com/"
                target="_blank"
                rel="noreferrer"
              >
                Open-Meteo
              </a>
              .
            </small>
          </div>
        )}
      </aside>
      {map && plan && <Forecast key={plan.id} map={map} plan={plan} />}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
