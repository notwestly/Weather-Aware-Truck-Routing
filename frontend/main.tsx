import { places, makePlan } from "./preview";
import { createRoot } from "react-dom/client";
import { useState, useEffect, useRef } from "react";
import {
  Route,
  ArrowDownUp,
  ArrowRight,
  ChevronDown,
  Scan,
  Truck,
  MapPin,
  CheckCircle2,
  SlidersHorizontal,
  Weight,
  Ruler,
} from "lucide-react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "@fontsource-variable/archivo";
import "./style.css";
import {
  clock,
  request,
  isDemo,
  distance,
  zones,
  localInput,
  utcTime,
  intervals,
  type Place,
  type Plan,
} from "./trip";
import { LocationField } from "./LocationField";
import { Forecast } from "./Forecast";
import { colors, labels, drawRoutes, emphasize, fitTrip } from "./layers";
const zoneLabels: Record<string, string> = {
  "America/Los_Angeles": "Pacific · Los Angeles",
  "America/Chicago": "Central · Chicago",
  "America/New_York": "Eastern · New York",
  "America/Denver": "Mountain · Denver",
  UTC: "UTC · Universal time",
  "Asia/Manila": "Manila · Philippines",
};
function App() {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<maplibregl.Map>();
  const [zone, setZone] = useState("America/Los_Angeles");
  const [wall, setWall] = useState(() =>
    localInput(Date.now() + 3600000, zone),
  );
  const [kg, setKg] = useState(false);
  const [km, setKm] = useState(false);
  const [weight, setWeight] = useState("35000");
  const [step, setStep] = useState(2);
  const [collapsed, collapse] = useState(false);
  const [tilt, setTilt] = useState(false);
  const [error, setError] = useState("");
  const [from, setFrom] = useState<Place>({
    label: "Chicago, IL",
    point: null,
  });
  const [to, setTo] = useState<Place>({
    label: "Indianapolis, IN",
    point: null,
  });
  const [plan, setPlan] = useState<Plan | undefined>(() =>
    isDemo
      ? makePlan({
          origin: places[0].point!,
          destination: places[1].point!,
          load: 35000,
          interval: 25,
          departure: utcTime(wall, zone),
        })
      : undefined,
  );
  const [selected, choose] = useState("B");
  const current = plan?.routes.find((r) => r.id === selected);
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  const pin = useRef<maplibregl.Marker | null>(null);
  useEffect(() => {
    const m = new maplibregl.Map({
      container: container.current!,
      style: "https://tiles.openfreemap.org/styles/positron",
      center: [-86.65, 40.86],
      zoom: 6.55,
    });
    m.addControl(new maplibregl.NavigationControl(), "top-right");
    m.once("load", () => {
      const layers = m.getStyle().layers;
      for (const layer of layers) {
        if (layer.type === "fill" && layer["source-layer"] === "water")
          m.setPaintProperty(layer.id, "fill-color", "#abd7ed");
      }
      const buildings = layers.find(
        (l) => l.type === "fill" && l["source-layer"] === "building",
      );
      if (buildings && "source" in buildings)
        m.addLayer(
          {
            id: "building-height",
            type: "fill-extrusion",
            source: buildings.source,
            "source-layer": "building",
            minzoom: 14,
            paint: {
              "fill-extrusion-color": "#b8cad3",
              "fill-extrusion-height": [
                "coalesce",
                ["get", "render_height"],
                6,
              ],
              "fill-extrusion-opacity": 0.76,
            },
          },
          layers.find((l) => l.type === "symbol")?.id,
        );
      setMap(m);
    });
    const observer = new ResizeObserver(() => m.resize());
    observer.observe(container.current!);
    return () => {
      observer.disconnect();
      m.remove();
    };
  }, []);
  function focus(p: Place) {
    if (!map || !p.point) return;
    pin.current?.remove();
    pin.current = new maplibregl.Marker({ color: "#e9891c" })
      .setLngLat(p.point)
      .addTo(map);
    map.stop().easeTo({ center: p.point, zoom: 11, duration: 350 });
  }

  useEffect(() => {
    if (!map || !plan) return;
    pin.current?.remove();
    return drawRoutes(map, plan, choose, km);
  }, [map, plan, km]);
  useEffect(() => {
    if (map && plan) emphasize(map, plan, selected);
  }, [map, plan, selected, km]);
  useEffect(() => {
    if (!map) return;
    function fit() {
      if (map && plan) fitTrip(map, plan, tilt);
      else map?.easeTo({ pitch: tilt ? 52 : 0, duration: 300 });
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map, plan, tilt]);
  function sample(ph: boolean) {
    reset();
    const i = ph ? 2 : 0;
    setFrom(isDemo ? places[i] : { label: places[i].label, point: null });
    setTo(isDemo ? places[i + 1] : { label: places[i + 1].label, point: null });

    pin.current?.remove();
    map?.easeTo({
      center: ph ? [123.85, 7.96] : [-87.1, 40.85],
      zoom: ph ? 8.7 : 6.55,
      duration: 250,
    });
  }
  function reset() {
    active.current?.abort();
    setPlan(undefined);
    setError("");
    setBusy(false);
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    reset();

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
          ![p.label.toLowerCase(), p.label.toLowerCase() + ", us"].includes(
            items[0].label.toLowerCase(),
          )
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
        load: Math.ceil(Number(weight) / (kg ? 0.45359237 : 1) - 1e-8),
        interval: intervals[step],
        departure: utcTime(wall, zone),
      });
      if (!ctrl.signal.aborted) {
        choose(result.recommended || "A");
        setPlan(result);
        collapse(false);
      }
    } catch (err) {
      if (!ctrl.signal.aborted) setError((err as Error).message);
    } finally {
      if (!ctrl.signal.aborted) setBusy(false);
    }
  }

  return (
    <main className={collapsed ? "collapsed" : ""}>
      <header>
        <div className="brand">
          <Route size={23} />
          RouteCast
        </div>
        <span className="tag">
          <Truck size={16} /> Truck route planner
        </span>
        <a
          className="badge"
          href={isDemo ? "./" : "?demo=1"}
          title={
            isDemo ? "Switch to live routing" : "Open the simulated example"
          }
        >
          {isDemo ? "Demo · Go live" : "Try demo"}
        </a>
        <button className="unitTrigger" popoverTarget="unitSettings">
          <SlidersHorizontal size={15} />
          Units
          <ChevronDown size={13} />
        </button>
        <div className="unitMenu" id="unitSettings" popover="auto">
          <div className="row">
            <span>
              <Weight size={16} />
              Load
            </span>
            <div role="group" aria-label="Weight units">
              {["lb", "kg"].map((unit, i) => (
                <button
                  key={unit}
                  aria-pressed={kg === !!i}
                  onClick={() => {
                    if (kg === !!i) return;
                    if (weight !== "")
                      setWeight(
                        String(
                          +(
                            Number(weight) * (kg ? 1 / 0.45359237 : 0.45359237)
                          ).toFixed(8),
                        ),
                      );
                    setKg(!!i);
                  }}
                >
                  {unit}
                </button>
              ))}
            </div>
          </div>
          <div className="row">
            <span>
              <Ruler size={16} />
              Distance
            </span>
            <div role="group" aria-label="Distance units">
              {["mi", "km"].map((unit, i) => (
                <button
                  key={unit}
                  aria-pressed={km === !!i}
                  onClick={() => setKm(!!i)}
                >
                  {unit}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>
      <aside>
        <div className="panelTitle">
          <button
            className="toggle"
            aria-expanded={!collapsed}
            onClick={() => collapse(!collapsed)}
          >
            {plan ? "Routes (" + plan.routes.length + ")" : "Plan a trip"}
            <ChevronDown size={18} />
          </button>
          {plan && (
            <button
              className="edit"
              onClick={() => {
                reset();
                collapse(false);
              }}
            >
              Edit trip
            </button>
          )}
        </div>
        <form hidden={!!plan || collapsed} onSubmit={submit} onChange={reset}>
          <div className="fields">
            <div className="samples">
              <button
                type="button"
                aria-pressed={
                  from.label.includes("Chicago") ||
                  from.label.includes("Indianapolis")
                }
                onClick={() => sample(false)}
              >
                Chicago
              </button>
              <button
                type="button"
                aria-pressed={
                  from.label.includes("Sominot") ||
                  from.label.includes("Marawi")
                }
                onClick={() => sample(true)}
              >
                Sominot – Marawi
              </button>
            </div>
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
              Departure ·{" "}
              {zoneLabels[zone]?.split(" · ")[0] ?? zone.replaceAll("_", " ")}
              <input
                required
                name="departure"
                type="datetime-local"
                value={wall}
                onChange={(e) => setWall(e.target.value)}
              />
            </label>
            <label>
              Time zone
              <select
                value={zone}
                onChange={(e) => {
                  const next = e.target.value;
                  if (wall) {
                    try {
                      setWall(
                        localInput(Date.parse(utcTime(wall, zone)), next),
                      );
                    } catch {
                      /* Allow correcting an invalid time. */
                    }
                  }
                  setZone(next);
                }}
              >
                {zones.map((z) => (
                  <option key={z} value={z}>
                    {zoneLabels[z] ?? z.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Load ({kg ? "kg" : "lb"})
              <input
                required
                type="number"
                name="load"
                min="0"
                step="any"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
              />
            </label>
            <div className="spacing">
              <label htmlFor="interval">
                Checkpoints{" "}
                <b>
                  Every{" "}
                  {km
                    ? distance(intervals[step], true)
                    : intervals[step] + " mi"}
                </b>
              </label>
              <input
                id="interval"
                type="range"
                min="0"
                max="3"
                step="1"
                value={step}
                aria-valuetext={distance(intervals[step], km)}
                onChange={(e) => setStep(+e.target.value)}
              />
              <div>
                {intervals.map((n, i) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={i === step}
                    onClick={() => setStep(i)}
                  >
                    {km ? +(n * 1.609344).toFixed(1) : n}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="actions">
            <small>
              {isDemo
                ? "Sample trips only · Simulated routes and weather"
                : "Truck routing by TomTom · Roads only"}
            </small>
            {error && <p role="alert">{error}</p>}
            <button className="primary" disabled={busy}>
              {busy ? "Checking routes…" : "Find routes"}
              <ArrowRight size={17} />
            </button>
          </div>
        </form>
        {plan && !collapsed && (
          <section className="comparison">
            <div className="journey">
              <MapPin size={15} />
              <span>
                {from.label} → {to.label}
              </span>
            </div>
            <div className={"reason " + (!plan.recommended ? "caution" : "")}>
              {plan.recommended && <CheckCircle2 size={16} />}
              <div>
                <strong>
                  {plan.recommended
                    ? "Route " + plan.recommended + " recommended"
                    : "No recommendation"}
                </strong>
                <p>
                  {km
                    ? plan.reason.replace(
                        /([\d.]+) fewer (High|Severe) miles/,
                        (_, n, r) =>
                          distance(+n, true) + " less " + r + " exposure",
                      )
                    : plan.reason}
                </p>
              </div>
            </div>
            {plan.warnings.map((w) => (
              <p key={w}>{w}</p>
            ))}
            <div className="choices">
              {plan.routes.map((r) => {
                const duration = Math.round(r.seconds / 60);
                return (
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
                    <div className="row">
                      <strong>Route {r.id}</strong>
                      <b>
                        {Math.floor(duration / 60)}h {duration % 60}m
                      </b>
                    </div>
                    <div className="routeStats">
                      {distance(r.miles, km)} · Arrive {clock(r.arrival, zone)}
                    </div>
                    <div className="bar">
                      {r.exposure.map((m, i) => (
                        <span
                          key={i}
                          style={{
                            width: (100 * m) / r.miles + "%",
                            background: colors[i],
                          }}
                          title={labels[i] + " " + distance(m, km)}
                        />
                      ))}
                    </div>
                    <div className="routeStats">
                      {distance(r.exposure[3], km)} Severe ·{" "}
                      {distance(r.exposure[2], km)} High
                    </div>
                    {r.exposure[4] > 0 && (
                      <div className="blocked">
                        No Travel · {distance(r.exposure[4], km)}
                      </div>
                    )}
                    {r.exposure[5] > 0 && (
                      <div className="blocked">
                        Missing weather · {distance(r.exposure[5], km)}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
            {current && (
              <div className="mobileStats">
                <strong>
                  {distance(current.miles, km)} · Arrive{" "}
                  {clock(current.arrival, zone)}
                </strong>
                <span>
                  {distance(current.exposure[3], km)} Severe ·{" "}
                  {distance(current.exposure[2], km)} High
                  {current.exposure[4] > 0
                    ? " · " + distance(current.exposure[4], km) + " No Travel"
                    : ""}
                </span>
              </div>
            )}
            <small>
              Tap a checkpoint for its local ETA and weather. Route scores use
              arrival times.
            </small>
          </section>
        )}
      </aside>
      <section className="workspace">
        <div className="mapPane">
          <div ref={container} className="map" />
          <div className="tools">
            <button
              disabled={!map}
              aria-label="Toggle 3D"
              aria-pressed={tilt}
              onClick={() => setTilt(!tilt)}
            >
              {tilt ? "2D" : "3D"}
            </button>
            <button
              disabled={!map}
              title="Fit trip"
              aria-label="Fit trip"
              onClick={() => {
                if (map && plan) fitTrip(map, plan, tilt);
                else
                  map?.easeTo({
                    center:
                      from.point && from.point[0] > 0
                        ? [123.85, 7.96]
                        : [-87.1, 40.85],
                    zoom: from.point && from.point[0] > 0 ? 8.7 : 6.55,
                  });
              }}
            >
              <Scan size={17} />
            </button>
          </div>
        </div>
        {map && plan && (
          <Forecast key={plan.id} map={map} plan={plan} zone={zone} />
        )}
      </section>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
