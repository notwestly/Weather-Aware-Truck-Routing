import { useEffect, useMemo, useState, type RefObject } from "react";
import { Pause, Play, RotateCcw, StepForward } from "lucide-react";
import { journey, origin } from "./journey";
import { clock, colors, distance, labels, type Line } from "./trip";
import type { MapActions } from "./MapPanel";

type Props = {
  route: Line;
  km: boolean;
  collapsed: boolean;
  view: RefObject<MapActions | null>;
  onHour: (hour: number) => void;
  end: () => void;
};

export function TripPlayer({ route, km, collapsed, view, onHour, end }: Props) {
  const drive = useMemo(() => journey(route), [route]);
  const [progress, setProgress] = useState(origin);
  const [speed, setSpeed] = useState(4);
  const [paused, setPaused] = useState(false);
  const { stop, seconds, hold } = progress;
  const arrived = stop === route.checkpoints.length - 1;
  const position = useMemo(() => drive.position(progress), [drive, progress]);
  const hour = Math.floor(seconds / 3600);
  useEffect(() => {
    onHour(hour);
  }, [hour, onHour]);
  useEffect(() => {
    view.current?.moveTruck(position);
  }, [view, position]);
  useEffect(() => {
    if (paused || arrived) return;
    let last = performance.now();
    let id: number;
    function tick(now: number) {
      if (now - last >= 32) {
        const delta = Math.min((now - last) / 1000, 0.25);
        last = now;
        if (!document.hidden)
          setProgress((p) => drive.advance(p, delta, speed));
      }
      id = requestAnimationFrame(tick);
    }
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [drive, speed, paused, arrived]);
  const index = arrived || hold > 0 ? stop : stop + 1;
  const check = route.checkpoints[index];
  if (collapsed) return null;
  return (
    <section className="comparison run" aria-label="Trip simulation">
      <div className="runProgress">
        <div className="row">
          <b>
            {arrived
              ? "Arrived"
              : paused
                ? "Paused"
                : hold > 0
                  ? "At checkpoint"
                  : "Driving"}
          </b>
          <span>
            {distance(position.miles, km)} / {distance(route.miles, km)}
          </span>
        </div>
        <progress
          aria-label="Trip progress"
          value={position.miles}
          max={route.miles}
        />
      </div>
      <div className="driveControls">
        <button
          className="primary"
          onClick={() => {
            if (arrived) {
              setProgress(origin);
              setPaused(false);
            } else setPaused(!paused);
          }}
        >
          {arrived ? (
            <RotateCcw size={15} />
          ) : paused ? (
            <Play size={15} />
          ) : (
            <Pause size={15} />
          )}
          {arrived ? "Replay" : paused ? "Resume" : "Pause"}
        </button>
        <select
          aria-label="Simulation speed"
          value={speed}
          onChange={(e) => setSpeed(+e.target.value)}
        >
          {[1, 2, 4, 8, 16, 32].map((s) => (
            <option key={s} value={s}>
              {s}×
            </option>
          ))}
        </select>
        <button
          className="edit"
          disabled={arrived}
          aria-label="Next checkpoint"
          onClick={() => setProgress(drive.next)}
        >
          <StepForward size={16} /> Next
        </button>
      </div>
      <div className="driveStop">
        <div className="row">
          <b>
            {index === stop ? "Checkpoint" : "Next stop"} {index + 1} /{" "}
            {route.checkpoints.length}
          </b>
          <span>{distance(check.miles, km)}</span>
        </div>
        <span>Local ETA {clock(check.eta, check.zone)}</span>
        <b>
          <i style={{ background: colors.at(check.risk) }} />
          {labels.at(check.risk)} · {check.reason}
        </b>
        <span>
          Wind {check.wind?.toFixed(1)} mph · Rain {check.rain?.toFixed(2)} in/h
          · Snow {check.snow?.toFixed(2)} in/h
        </span>
      </div>
      <small>
        {speed}× · {speed} trip {speed === 1 ? "minute" : "minutes"} per second.
        {hour > 48 ? " Forecast ends at +48h." : ""}
      </small>
      <button className="edit endTrip" onClick={end}>
        End trip
      </button>
    </section>
  );
}
