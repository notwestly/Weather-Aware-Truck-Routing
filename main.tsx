import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "@fontsource-variable/archivo";
import { Route, Search } from "lucide-react";
import "./style.css";

export type Place = { label: string; point: [number, number] };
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

function App() {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<maplibregl.Map>();
  const [error, setError] = useState("");
  const [options, setOptions] = useState<Place[]>([]);
  const active = useRef<AbortController | null>(null);
  const pin = useRef<maplibregl.Marker | null>(null);
  useEffect(() => {
    const m = new maplibregl.Map({
      container: container.current!,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [-87.63, 41.88],
      zoom: 10,
    });
    m.addControl(new maplibregl.NavigationControl(), "top-right");
    setMap(m);
    return () => m.remove();
  }, []);
  return (
    <main>
      <div ref={container} className="map" />
      <aside>
        <header>
          <span>
            <Route size={26} />
          </span>
          RouteCast
        </header>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            active.current?.abort();
            const ctrl = (active.current = new AbortController());
            setError("");
            setOptions([]);
            try {
              const found = await request<Place[]>(
                "search?q=" +
                  encodeURIComponent(
                    String(new FormData(e.currentTarget).get("q")),
                  ),
                ctrl.signal,
              );
              setOptions(found);
              if (!found.length) setError("No matches. Try a city and state.");
            } catch (err) {
              if (!ctrl.signal.aborted) setError((err as Error).message);
            }
          }}
        >
          <label>
            Find a location
            <input
              name="q"
              placeholder="City or street address"
              required
              minLength={2}
            />
          </label>
          <button className="primary">
            <Search size={18} />
            Search
          </button>
        </form>
        {options.map((o, i) => (
          <button
            className="result"
            key={i}
            onClick={() => {
              if (!map) return;
              pin.current?.remove();
              pin.current = new maplibregl.Marker({ color: "#e9891c" })
                .setLngLat(o.point)
                .addTo(map);
              map.flyTo({ center: o.point, zoom: 12 });
              setOptions([]);
            }}
          >
            {o.label}
          </button>
        ))}
        {error && <p role="alert">{error}</p>}
      </aside>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
