import { History, Trash2, ArrowRight } from "lucide-react";
import { useRef, useState, type CSSProperties } from "react";
import { isDemo, spacingMarks, type Place } from "./trip";

type Trip = [Place, Place];
const key = isDemo ? "routecast.demo.started" : "routecast.started";
const limit = 5;

function validPlace(p: Place) {
  return (
    typeof p?.label === "string" &&
    p.label.length > 0 &&
    Array.isArray(p.point) &&
    p.point.length === 2 &&
    p.point.every(Number.isFinite) &&
    Math.abs(p.point[0]) <= 180 &&
    Math.abs(p.point[1]) <= 90
  );
}

function loadHistory(): Trip[] {
  try {
    const data = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(data)
      ? data
          .filter(
            (t) => Array.isArray(t) && t.length === 2 && t.every(validPlace),
          )
          .slice(0, limit)
      : [];
  } catch {
    return [];
  }
}

export function useTripHistory() {
  const [trips, setTrips] = useState(loadHistory);
  function save(next: Trip[]) {
    setTrips(next);
    try {
      if (next.length) localStorage.setItem(key, JSON.stringify(next));
      else localStorage.removeItem(key);
    } catch {
      // Private browsing can restrict storage. The open tab still keeps its history.
    }
  }
  function remember(pair: Trip) {
    const id = (trip: Trip) => trip.map((p) => p.point?.join(",")).join("/");
    save([pair, ...trips.filter((t) => id(t) !== id(pair))].slice(0, limit));
  }
  return { trips, remember, clear: () => save([]) };
}

export function RecentTrips({
  trips,
  clear,
  recall,
}: {
  trips: Trip[];
  clear: () => void;
  recall: (trip: Trip) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  return (
    <div className="history">
      <button
        className="recent"
        popoverTarget="recents"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const style = menu.current!.style;
          const above =
            innerHeight - rect.bottom < 248 &&
            rect.top > innerHeight - rect.bottom;
          style.top = above ? "auto" : rect.bottom + 5 + "px";
          style.bottom = above ? innerHeight - rect.top + 5 + "px" : "auto";
          style.left = Math.max(8, rect.right - 285) + "px";
          style.maxHeight =
            (above ? rect.top - 14 : innerHeight - rect.bottom - 14) + "px";
        }}
      >
        <History size={15} /> Recent trips
      </button>
      <div
        id="recents"
        ref={menu}
        className="tripList"
        popover="auto"
        aria-label="Recent trips"
      >
        <div className="row">
          <strong>Recent trips</strong>
          {trips.length > 0 && (
            <button className="clear" onClick={clear}>
              <Trash2 size={13} />
              Clear all
            </button>
          )}
        </div>
        {trips.map((t, i) => (
          <button
            className="recall"
            key={i}
            onClick={() => {
              menu.current?.hidePopover();
              recall(t);
            }}
          >
            <span>{t[0].label}</span>
            <ArrowRight size={14} />
            <span>{t[1].label}</span>
          </button>
        ))}
        <small>
          {trips.length
            ? "Saved in this browser. Select a trip to reuse its stops."
            : "Trips will appear here after you start a trip."}
        </small>
      </div>
    </div>
  );
}

type Unit = keyof typeof spacingMarks;
export function CheckpointSlider({
  unit,
  value,
  change,
}: {
  unit: Unit;
  value: number;
  change: (next: number) => void;
}) {
  const marks = spacingMarks[unit];
  const first = marks[1],
    last = marks[marks.length - 1];
  const label = value ? `Every ${value} ${unit}` : `Auto · ${first} ${unit}`;
  const position = (n: number) =>
    ({ "--pos": (100 * n) / last + "%" }) as CSSProperties;
  return (
    <div className="spacing">
      <label htmlFor="interval">
        Checkpoints <b>{label}</b>
      </label>
      <div className="track" style={position(value)}>
        <div className="rail" aria-hidden="true">
          {marks.map((n) => (
            <i
              key={n}
              style={position(n)}
              className={value >= n ? "filled" : ""}
            />
          ))}
        </div>
        <input
          id="interval"
          type="range"
          min="0"
          max={last}
          step="1"
          value={value}
          aria-label="Checkpoints"
          aria-valuetext={label}
          onChange={(e) => {
            const next = e.currentTarget.valueAsNumber;
            change(next === 0 ? 0 : Math.max(next, first));
          }}
          onKeyDown={(e) => {
            if (value === first && ["ArrowDown", "ArrowLeft"].includes(e.key)) {
              e.preventDefault();
              change(0);
            }
          }}
        />
      </div>
      <div className="marks">
        {marks.map((n) => (
          <button
            key={n}
            type="button"
            style={position(n)}
            aria-label={
              n ? `${n} ${unit}` : `Automatic spacing, ${first} ${unit}`
            }
            aria-pressed={n === value}
            onClick={() => change(n)}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}
