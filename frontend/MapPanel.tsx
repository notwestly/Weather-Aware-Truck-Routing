import maplibregl from "maplibre-gl";
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { Scan } from "lucide-react";
import { useRoadMap } from "./useRoadMap";
import { Forecast } from "./Forecast";
import { drawRoutes, emphasize, fitTrip } from "./layers";
import type { Place, Plan } from "./trip";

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
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState(false);
  const pin = useRef<maplibregl.Marker | null>(null);
  const overlay = useRef<ReturnType<typeof drawRoutes> | null>(null);
  const { map, mapError, retryMap } = useRoadMap(container, plan, tilt);

  function fitStops(a: Place, b: Place) {
    pin.current?.remove();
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
      pin.current?.remove();
      pin.current = new maplibregl.Marker({ color: "#e9891c" })
        .setLngLat(p.point)
        .addTo(map);
      map.stop().easeTo({ center: p.point, zoom: 11, duration: 350 });
    },
    fitStops,
    closePopup() {
      overlay.current?.close();
    },
  }));
  useEffect(() => {
    if (!map || !plan) return;
    pin.current?.remove();
    const routes = drawRoutes(map, plan, choose, zone);
    overlay.current = routes;
    return () => {
      routes.dispose();
      overlay.current = null;
    };
  }, [map, plan, choose, zone]);
  useEffect(() => {
    overlay.current?.setUnits(km);
  }, [map, plan, km]);
  useEffect(() => {
    if (map && plan) emphasize(map, plan, selected);
  }, [map, plan, selected]);
  return (
    <section className="workspace">
      <div className="mapPane">
        <div ref={container} className="map" />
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
              if (map && plan) fitTrip(map, plan, tilt);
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
