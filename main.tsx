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

export type Line = {
  id: string;
  geometry: GeoJSON.LineString;
  miles: number;
  seconds: number;
  arrival: string;
};
type Plan = { routes: Line[] };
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
  useEffect(() => {
    if (!map || !plan) return;
    pin.current?.remove();
    const bounds = new maplibregl.LngLatBounds();
    const markers: maplibregl.Marker[] = [];
    for (const r of plan.routes) {
      const coords = r.geometry.coordinates as [number, number][];
      coords.forEach((p) => bounds.extend(p));
      map.addSource(r.id, { type: "geojson", data: r.geometry });
      map.addLayer({
        id: r.id,
        type: "line",
        source: r.id,
        paint: { "line-width": 6, "line-color": "#076e69" },
        layout: { "line-join": "round" },
      });
      if (r === plan.routes[0])
        for (const point of [coords[0], coords[coords.length - 1]])
          markers.push(
            new maplibregl.Marker({ color: "#0d4344" })
              .setLngLat(point)
              .addTo(map),
          );
    }
    const mobile = innerWidth < 740;
    map.fitBounds(bounds, {
      padding: {
        left: mobile ? 36 : 430,
        right: 70,
        top: mobile ? innerHeight * 0.5 : 70,
        bottom: 80,
      },
      duration: 500,
    });
    return () => {
      markers.forEach((m) => m.remove());
      for (const r of plan.routes) {
        map.removeLayer(r.id);
        map.removeSource(r.id);
      }
    };
  }, [map, plan]);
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
          !["Chicago, IL", "Indianapolis, IN"].includes(p.label)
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
        departure: new Date(String(data.get("departure"))).toISOString(),
      });
      if (!ctrl.signal.aborted) setPlan(result);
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
        <form onSubmit={submit} onChange={reset}>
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
          <button className="primary" disabled={busy}>
            <Search size={18} />
            {busy ? "Planning…" : "Find routes"}
          </button>
        </form>
        {error && <p role="alert">{error}</p>}
        {plan?.routes.map((r) => (
          <div key={r.id} className="summary">
            <Summary route={r} />
          </div>
        ))}
      </aside>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
