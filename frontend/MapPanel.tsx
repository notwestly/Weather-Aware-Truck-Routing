import maplibregl from "maplibre-gl";
import {
  useEffect,
  useMemo,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { Scan } from "lucide-react";
import { useRoadMap } from "./useRoadMap";
import { Forecast } from "./Forecast";
import { drawRoutes, emphasize, fitTrip } from "./layers";
import { isDemo, type Place, type Plan, type Stop } from "./trip";
import { places } from "./preview";

export type MapActions = {
  focus: (place: Place) => void;
  fitStops: (a: Place, b: Place) => void;
  closePopup: () => void;
};

type Props = {
  ref: Ref<MapActions>;
  plan?: Plan;
  from: Place;
  to: Place;
  km: boolean;
  zone: string;
  selected: string;
  choose: (id: string) => void;
  picking: Stop | null;
  placeStop: (place: Place | null, field?: Stop) => void;
  step: number | null;
};

export default function MapPanel({
  ref,
  plan,
  from,
  to,
  km,
  zone,
  selected,
  choose,
  picking,
  placeStop,
  step,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState(false);
  const overlay = useRef<ReturnType<typeof drawRoutes> | null>(null);
  const driving = step !== null;
  const visible = useMemo(
    () =>
      driving && plan
        ? { ...plan, routes: plan.routes.filter((r) => r.id === selected) }
        : plan,
    [plan, driving, driving ? selected : null],
  );
  const { map, mapError, retryMap } = useRoadMap(container, visible, tilt);

  function fitStops(a: Place, b: Place) {
    if (a.point && b.point)
      map?.stop().fitBounds([a.point, b.point], {
        padding: 35,
        maxZoom: 12,
        duration: 300,
      });
    else
      map?.stop().easeTo({
        center: a.point ?? b.point ?? [-86.65, 40.86],
        zoom: a.point || b.point ? 11 : 6.55,
      });
  }
  useImperativeHandle(ref, () => ({
    focus(p) {
      if (!map || !p.point) return;

      map.stop().easeTo({ center: p.point, zoom: 11, duration: 350 });
    },
    fitStops,
    closePopup() {
      overlay.current?.close();
    },
  }));
  useEffect(() => {
    if (!map || !visible) return;
    const routes = drawRoutes(map, visible, choose, zone);
    overlay.current = routes;
    return () => {
      routes.dispose();
      overlay.current = null;
    };
  }, [map, visible, choose, zone]);
  useEffect(() => {
    overlay.current?.setUnits(km);
  }, [map, visible, km]);
  useEffect(() => {
    if (map && visible) emphasize(map, visible, selected);
  }, [map, visible, selected]);
  useEffect(() => {
    if (!map || !plan || step === null) return;
    const stop = plan.routes.find((r) => r.id === selected)?.checkpoints[step];
    if (stop)
      map.stop().easeTo({ center: stop.point, zoom: 10, duration: 400 });
  }, [step, plan, map, selected]);

  return (
    <section className="workspace">
      <div className="mapPane">
        <div ref={container} className="map" />
        {map && !plan && (
          <MapStops
            map={map}
            from={from}
            to={to}
            picking={picking}
            placeStop={placeStop}
          />
        )}
        {mapError && (
          <div className="mapMessage" role="alert">
            {mapError}
            {!map && <button onClick={retryMap}>Retry map</button>}
          </div>
        )}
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
              if (map && visible) fitTrip(map, visible, tilt);
              else fitStops(from, to);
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
  );
}

function MapStops({
  map,
  from,
  to,
  picking,
  placeStop,
}: Pick<Props, "from" | "to" | "picking" | "placeStop"> & {
  map: maplibregl.Map;
}) {
  function select(point: maplibregl.LngLat) {
    const { lat, lng } = point.wrap();
    placeStop({
      label: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      point: [lng, lat],
    });
  }
  useEffect(() => {
    const demoPicking = !!picking && isDemo;
    // Keep both sample stops clear of the instructions and map controls.
    if (demoPicking) {
      const region = (from.point ?? to.point)?.[0] ?? -1;
      const index = region > 0 ? 2 : 0;
      map.stop().fitBounds([places[index].point!, places[index + 1].point!], {
        padding: {
          top: Math.min(110, map.getContainer().clientHeight * 0.4),
          bottom: 44,
          left: 62,
          right: 92,
        },
        duration: 0,
        pitch: 0,
      });
    }
    const pins: maplibregl.Marker[] = [];
    (demoPicking ? places : [from, to]).forEach((place, i) => {
      if (!place.point) return;
      const el = document.createElement(demoPicking ? "button" : "div");
      el.className = demoPicking ? "demoStop" : "mapStop";
      el.textContent = demoPicking
        ? place.label.split(",")[0]
        : i
          ? "End"
          : "Start";
      if (demoPicking)
        el.onclick = (event) => {
          event.stopPropagation();
          placeStop(place);
        };
      const marker = new maplibregl.Marker({
        element: el,
        anchor: "bottom",
        draggable: !isDemo && !picking,
      })
        .setLngLat(place.point)
        .addTo(map);
      pins.push(marker);
      if (!isDemo && !picking)
        marker.on("dragend", () => {
          const { lat, lng } = marker.getLngLat().wrap();
          placeStop(
            {
              label: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
              point: [lng, lat],
            },
            i ? "destination" : "origin",
          );
        });
    });
    return () => pins.forEach((marker) => marker.remove());
  }, [map, from, to, picking, placeStop]);
  useEffect(() => {
    if (!picking) return;
    function click(e: maplibregl.MapMouseEvent) {
      select(e.lngLat);
    }
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") placeStop(null);
    }
    if (!isDemo) {
      map.on("click", click);
      map.getCanvas().style.cursor = "crosshair";
    }
    window.addEventListener("keydown", key);
    return () => {
      map.off("click", click);
      map.getCanvas().style.cursor = "";
      window.removeEventListener("keydown", key);
    };
  }, [map, picking, placeStop]);
  if (!picking) return null;
  return (
    <div className="pinHint">
      <span role="status">
        {isDemo
          ? `Choose a demo ${picking} pin or go live for any location`
          : `Tap the map to set your ${picking}`}
      </span>
      <button onClick={() => placeStop(null)}>Cancel</button>
    </div>
  );
}
