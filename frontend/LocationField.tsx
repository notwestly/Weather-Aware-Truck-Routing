import { useState, useEffect } from "react";
import { request, type Place } from "./trip";
export function LocationField({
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
