import { useEffect, useState, type RefObject } from "react";
import maplibregl from "maplibre-gl";
import type { Plan } from "./trip";
import { fitTrip } from "./layers";

function enhance(m: maplibregl.Map) {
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
          "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6],
          "fill-extrusion-opacity": 0.76,
        },
      },
      layers.find((l) => l.type === "symbol")?.id,
    );
}

export function useRoadMap(
  container: RefObject<HTMLDivElement | null>,
  plan: Plan | undefined,
  tilt: boolean,
) {
  const [map, setMap] = useState<maplibregl.Map>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setError("");
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
        container: container.current!,
        style: "https://tiles.openfreemap.org/styles/positron",
        center: [-86.65, 40.86],
        zoom: 6.55,
      });
    } catch {
      setError(
        "Map graphics unavailable. Check WebGL support in your browser.",
      );
      return;
    }
    m.addControl(new maplibregl.NavigationControl(), "top-right");
    let ready = false;
    const timer = setTimeout(() => {
      if (!ready) setError("The map is taking longer than usual to load.");
    }, 12000);
    m.on("error", () => {
      if (!ready && !m.isStyleLoaded())
        setError("Map unavailable. Check your connection and retry.");
    });
    m.on("webglcontextlost", () =>
      setError(
        "Map graphics interrupted. Waiting for your browser to restore the view.",
      ),
    );
    m.on("webglcontextrestored", () => setError(""));
    m.once("load", () => {
      ready = true;
      clearTimeout(timer);
      setError("");
      setMap(m);
      enhance(m);
    });
    return () => {
      clearTimeout(timer);
      m.remove();
    };
  }, [container, attempt]);

  useEffect(() => {
    if (!map) return;
    const element = map.getContainer();
    let width = 0,
      height = 0,
      frame = 0;
    function resize() {
      if (
        !map ||
        !element.clientWidth ||
        !element.clientHeight ||
        (width === element.clientWidth && height === element.clientHeight)
      )
        return;
      width = element.clientWidth;
      height = element.clientHeight;
      map.resize();
      if (plan) fitTrip(map, plan, tilt);
      else if (map.getPitch() !== (tilt ? 52 : 0))
        map.easeTo({ pitch: tilt ? 52 : 0, duration: 300 });
    }
    resize();
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(resize);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [map, plan, tilt]);
  return { map, mapError: error, retryMap: () => setAttempt((n) => n + 1) };
}
