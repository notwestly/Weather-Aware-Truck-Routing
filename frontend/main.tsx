import { places, makePlan } from "./preview";
import { createRoot } from "react-dom/client";
import { useState, useRef, lazy, Suspense, useCallback } from "react";
import {
  Route,
  ArrowDownUp,
  ArrowRight,
  ChevronDown,
  Truck,
  MapPin,
  CheckCircle2,
  SlidersHorizontal,
  Weight,
  Ruler,
} from "lucide-react";
import type { MapActions } from "./MapPanel";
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
  spacingMarks,
  explain,
  type Stop,
  type Place,
  type Plan,
} from "./trip";
import { CheckpointSlider, RecentTrips, useTripHistory } from "./TripControls";

import { LocationField } from "./LocationField";

import { colors, labels } from "./trip";
const MapPanel = lazy(() => import("./MapPanel"));
const zoneLabels: Record<string, string> = {
  "America/Los_Angeles": "Pacific · Los Angeles",
  "America/Chicago": "Central · Chicago",
  "America/New_York": "Eastern · New York",
  "America/Denver": "Mountain · Denver",
  UTC: "UTC · Universal time",
  "Asia/Manila": "Manila · Philippines",
};
function App() {
  const view = useRef<MapActions>(null);
  const [zone, setZone] = useState("America/Los_Angeles");
  const [wall, setWall] = useState(() =>
    localInput(Date.now() + 3600000, zone),
  );
  const [kg, setKg] = useState(false);
  const [km, setKm] = useState(false);
  const [weight, setWeight] = useState("10000");
  const [spacing, setSpacing] = useState({ mi: 0, km: 0 });
  const unit = km ? "km" : "mi";
  const history = useTripHistory();
  const [collapsed, collapse] = useState(false);

  const [error, setError] = useState("");
  const [picking, setPicking] = useState<Stop | null>(null);
  const [step, setStep] = useState<number | null>(null);
  const [from, setFrom] = useState<Place>(
    isDemo
      ? places[0]
      : {
          label: "Chicago, IL",
          point: null,
        },
  );
  const [to, setTo] = useState<Place>(
    isDemo
      ? places[1]
      : {
          label: "Indianapolis, IN",
          point: null,
        },
  );
  const [plan, setPlan] = useState<Plan | undefined>(() =>
    isDemo
      ? makePlan({
          origin: places[0].point!,
          destination: places[1].point!,
          load: 10000,
          interval: spacingMarks.mi[1],
          departure: utcTime(wall, zone),
        })
      : undefined,
  );
  const [selected, choose] = useState(
    plan?.recommended ?? plan?.routes[0].id ?? "A",
  );
  const current = plan?.routes.find((r) => r.id === selected);
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  const placeStop = useCallback(
    (place: Place | null, field?: Stop) => {
      const key = field ?? picking;
      if (place && key) {
        active.current?.abort();
        setBusy(false);
        setError("");
        if (key === "origin") setFrom(place);
        else setTo(place);
      }
      setPicking(null);
    },
    [picking],
  );
  function pickStop(key: Stop) {
    reset();
    if (picking !== key) setPicking(key);
  }
  function startTrip() {
    if (!current?.eligible) return;
    history.remember([from, to]);
    view.current?.closePopup();
    setStep(0);
  }
  function focus(p: Place) {
    view.current?.focus(p);
  }
  function recall([a, b]: [Place, Place]) {
    reset();
    setFrom(a);
    setTo(b);
    setWall(localInput(Date.now() + 3600000, zone));
    view.current?.fitStops(a, b);
  }
  function reset() {
    setStep(null);
    setPicking(null);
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
        interval: spacing[unit] || spacingMarks[unit][1],
        interval_unit: unit,
        departure: utcTime(wall, zone),
      });
      if (!ctrl.signal.aborted) {
        choose(result.recommended || result.routes[0].id);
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
                  onClick={() => {
                    if (km !== !!i && busy) reset();
                    setKm(!!i);
                  }}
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
            {step !== null
              ? "Route " + selected + " · Simulation"
              : plan
                ? "Routes (" + plan.routes.length + ")"
                : "Plan a trip"}
            <ChevronDown size={18} />
          </button>
          {!plan && !collapsed && (
            <RecentTrips
              trips={history.trips}
              clear={history.clear}
              recall={recall}
            />
          )}
          {plan && step === null && (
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
            <div className="places">
              <LocationField
                title="Origin"
                picking={picking === "origin"}
                onMap={() => pickStop("origin")}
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
                picking={picking === "destination"}
                onMap={() => pickStop("destination")}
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
            <CheckpointSlider
              unit={unit}
              value={spacing[unit]}
              change={(next) => {
                reset();
                setSpacing({ ...spacing, [unit]: next });
              }}
            />
          </div>
          <div className="actions">
            <small>
              {isDemo
                ? "Sample trips only · Simulated routes and weather"
                : "Truck routing by TomTom · Roads only"}
            </small>
            {error && <p role="alert">{error}</p>}
            <button className="primary" disabled={busy || !!picking}>
              {busy ? "Checking routes…" : "Find routes"}
              <ArrowRight size={17} />
            </button>
          </div>
        </form>
        {step !== null && current && !collapsed && (
          <section className="comparison run" aria-label="Trip simulation">
            <b>
              {from.label} → {to.label}
            </b>
            <p>
              Checkpoint {step + 1} of {current.checkpoints.length} ·{" "}
              {distance(current.checkpoints[step].miles, km)}
            </p>
            <span>
              {clock(
                current.checkpoints[step].eta,
                current.checkpoints[step].zone,
              )}
            </span>
            <span>
              {labels.at(current.checkpoints[step].risk)} ·{" "}
              {current.checkpoints[step].reason}
            </span>
            <button
              className="primary"
              disabled={step === current.checkpoints.length - 1}
              onClick={() => setStep(step + 1)}
            >
              Next checkpoint
            </button>
            <button className="edit" onClick={() => setStep(null)}>
              End trip
            </button>
          </section>
        )}
        {plan && !collapsed && step === null && (
          <>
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
                  <p>{explain(plan, km)}</p>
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
                        view.current?.closePopup();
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
                        {distance(r.miles, km)} · Arrive{" "}
                        {clock(r.arrival, zone)}
                      </div>
                      {!r.eligible && (
                        <span className="compactStatus">
                          {r.exposure[4] > 0 ? "No Travel" : "Incomplete"}
                        </span>
                      )}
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
                    {current.exposure[4] > 0 &&
                      " · " + distance(current.exposure[4], km) + " No Travel"}
                    {current.exposure[5] > 0 &&
                      " · Missing weather " + distance(current.exposure[5], km)}
                  </span>
                </div>
              )}
              <small>
                High and Severe miles estimate how far you’ll drive in hazardous
                wind, rain or snow at each stop’s ETA. Tap a dot for the
                forecast.
              </small>
            </section>
            {current && (
              <div className="tripStart">
                <button
                  disabled={!current.eligible}
                  className="primary"
                  onClick={startTrip}
                >
                  <Truck size={16} /> Start trip <span>Route {current.id}</span>
                </button>
                <small>
                  {current.eligible
                    ? "Simulated drive · No GPS tracking"
                    : current.exposure[4] > 0
                      ? "No Travel warning. Choose an eligible route."
                      : "Trip unavailable. Forecast incomplete."}
                </small>
              </div>
            )}
          </>
        )}
      </aside>
      <Suspense
        fallback={<section className="workspace">Loading map…</section>}
      >
        <MapPanel
          ref={view}
          plan={plan}
          from={from}
          to={to}
          km={km}
          zone={zone}
          selected={selected}
          choose={choose}
          picking={picking}
          placeStop={placeStop}
          step={step}
        />
      </Suspense>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
