import { Map as GoogleMap, useMap, useMapsLibrary } from "@vis.gl/react-google-maps";
import { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import type { Blackspot } from "@/types";
import { GOOGLE_NIGHT_STYLE } from "@/components/map/mapStyle";
import { NORTH_INDIA_CENTER } from "@/services/geocode";
import { GOOGLE_MAP_ID, hasCloudMapId } from "@/services/routing";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import { FIT_EVENT, MAP_PADDING, RECENTER_EVENT } from "@/utils/layout";
import { COLOR_BLACKSPOT, COLOR_BLACKSPOT_BG, COLOR_SEVERE, dangerColor } from "@/utils/physics";
import { buildDangerSegments, buildFogClouds, routeBlackspots, routeTollPlazas } from "@/utils/segments";
import { telemetryAt } from "@/utils/telemetry";

/** Solid navigation puck: dark disc, danger-coloured ring, white arrow. */
function markerElement(): HTMLDivElement {
  const el = document.createElement("div");
  el.style.cssText = "position:relative;width:36px;height:36px;transform:translateY(18px);";
  el.innerHTML = `
    <div style="position:absolute;inset:3px;border-radius:50%;background:#191919;border:2px solid var(--color,#34A853)"></div>
    <div style="position:absolute;inset:0;transform:rotate(var(--heading,0deg));transition:transform .15s linear">
      <svg viewBox="0 0 36 36" width="36" height="36"><path d="M18 7 L25.5 27 L18 22.5 L10.5 27 Z" fill="#EEEEEE"/></svg>
    </div>`;
  return el;
}

function blackspotElement(spot: Blackspot, onHover: (s: Blackspot | null) => void): HTMLDivElement {
  const el = document.createElement("div");
  el.style.cssText = `width:13px;height:13px;background:${COLOR_BLACKSPOT_BG};border:2px solid ${COLOR_SEVERE};transform:rotate(45deg);cursor:pointer;display:flex;align-items:center;justify-content:center;`;
  el.innerHTML = `<span style="width:4px;height:4px;background:${COLOR_BLACKSPOT};display:block;"></span>`;
  el.addEventListener("mouseenter", () => onHover(spot));
  el.addEventListener("mouseleave", () => onHover(null));
  return el;
}

function tollElement(name: string): HTMLDivElement {
  const el = document.createElement("div");
  el.style.cssText =
    "background:#191919;border:1px solid #2E2E2E;color:#9E9E9E;font:500 10px 'IBM Plex Sans',sans-serif;padding:2px 6px;border-radius:4px;white-space:nowrap;pointer-events:none;";
  el.textContent = name;
  return el;
}

function RouteOverlay({ onHoverSpot }: { onHoverSpot: (s: Blackspot | null) => void }) {
  const map = useMap();
  const mapsLib = useMapsLibrary("maps");
  const markerLib = useMapsLibrary("marker");
  const { analysis, departureHourOffset, vehicleClass } = useDrishtiStore(
    useShallow((s) => ({
      analysis: s.analysis,
      departureHourOffset: s.departureHourOffset,
      vehicleClass: s.vehicleClass,
    })),
  );
  const lastFittedId = useRef<number | null>(null);

  // Route casing + danger segments + radial fog clouds + blackspot diamond pins + toll labels
  useEffect(() => {
    if (!map || !mapsLib || !markerLib || !analysis) return;

    const fogCircles = buildFogClouds(analysis, departureHourOffset, vehicleClass, 60).map(
      (f) =>
        new mapsLib.Circle({
          map,
          center: { lat: f.lat, lng: f.lng },
          radius: f.radiusM,
          strokeOpacity: 0,
          fillColor: f.pm2_5 >= 200 ? "#B59B7D" : "#9AA5B4",
          fillOpacity: f.score >= 75 ? 0.22 : 0.14,
          clickable: false,
          zIndex: 0,
        }),
    );

    const casing = new mapsLib.Polyline({
      path: analysis.polyline,
      strokeColor: "#0B0C0E",
      strokeOpacity: 0.92,
      strokeWeight: 9,
      map,
      zIndex: 1,
    });
    const segs = buildDangerSegments(analysis, departureHourOffset, vehicleClass).map(
      (seg) =>
        new mapsLib.Polyline({
          path: seg.path,
          strokeColor: seg.color,
          strokeOpacity: 1,
          strokeWeight: 5,
          map,
          zIndex: 2,
        }),
    );
    const spots = routeBlackspots(analysis).map(
      (b) =>
        new markerLib.AdvancedMarkerElement({
          map,
          position: { lat: b.lat, lng: b.lng },
          content: blackspotElement(b, onHoverSpot),
          title: `${b.name} · ${b.nh}`,
          zIndex: 6,
        }),
    );
    const tolls = routeTollPlazas(analysis).map(
      (tp) =>
        new markerLib.AdvancedMarkerElement({
          map,
          position: { lat: tp.lat, lng: tp.lng },
          content: tollElement(tp.name),
          zIndex: 4,
        }),
    );

    const fit = () => {
      const bounds = new google.maps.LatLngBounds();
      analysis.polyline.forEach((p) => bounds.extend(p));
      map.fitBounds(bounds, MAP_PADDING);
      map.setTilt(0);
      map.setHeading(0);
      useDrishtiStore.getState().setFollowCamera(true);
    };
    if (lastFittedId.current !== analysis.id) {
      lastFittedId.current = analysis.id;
      fit();
    }
    window.addEventListener(FIT_EVENT, fit);
    return () => {
      window.removeEventListener(FIT_EVENT, fit);
      onHoverSpot(null);
      fogCircles.forEach((c) => c.setMap(null));
      casing.setMap(null);
      segs.forEach((p) => p.setMap(null));
      spots.forEach((m) => (m.map = null));
      tolls.forEach((m) => (m.map = null));
    };
  }, [map, mapsLib, markerLib, analysis, departureHourOffset, vehicleClass, onHoverSpot]);

  // Active-position marker + follow camera
  useEffect(() => {
    if (!map || !markerLib) return;
    const el = markerElement();
    const marker = new markerLib.AdvancedMarkerElement({ map, content: el, zIndex: 10 });
    const place = (follow: boolean) => {
      const s = useDrishtiStore.getState();
      if (!s.analysis) {
        marker.position = null;
        return;
      }
      const t = telemetryAt(s.analysis, s.progress, s.departureHourOffset, s.vehicleClass);
      marker.position = { lat: t.lat, lng: t.lng };
      el.style.setProperty("--heading", `${t.heading}deg`);
      el.style.setProperty("--color", dangerColor(t.dangerScore));
      if (follow && s.followCamera) {
        if (s.playing) {
          map.moveCamera({ center: { lat: t.lat, lng: t.lng }, heading: t.heading, tilt: 62, zoom: 15.5 });
        } else {
          map.moveCamera({ center: { lat: t.lat, lng: t.lng } });
        }
      }
    };
    const recenter = () => {
      const s = useDrishtiStore.getState();
      if (!s.analysis) return;
      s.setFollowCamera(true);
      const t = telemetryAt(s.analysis, s.progress, s.departureHourOffset, s.vehicleClass);
      map.panTo({ lat: t.lat, lng: t.lng });
      if ((map.getZoom() ?? 0) < 12) map.setZoom(13);
    };
    const drag = map.addListener("dragstart", () => useDrishtiStore.getState().setFollowCamera(false));
    place(false);
    const unsubs = [
      useDrishtiStore.subscribe((s) => s.progress, () => place(true)),
      useDrishtiStore.subscribe((s) => s.analysis, () => place(false)),
      useDrishtiStore.subscribe((s) => s.departureHourOffset, () => place(false)),
      useDrishtiStore.subscribe((s) => s.vehicleClass, () => place(false)),
    ];
    window.addEventListener(RECENTER_EVENT, recenter);
    return () => {
      unsubs.forEach((u) => u());
      window.removeEventListener(RECENTER_EVENT, recenter);
      drag.remove();
      marker.map = null;
    };
  }, [map, markerLib]);

  return null;
}

export function RouteMap() {
  const [hovered, setHovered] = useState<Blackspot | null>(null);
  return (
    <div className="relative h-full w-full">
      <GoogleMap
        mapId={GOOGLE_MAP_ID}
        defaultCenter={NORTH_INDIA_CENTER}
        defaultZoom={7}
        colorScheme="DARK"
        styles={hasCloudMapId ? undefined : GOOGLE_NIGHT_STYLE}
        renderingType={"VECTOR" as google.maps.RenderingType}
        disableDefaultUI
        gestureHandling="greedy"
        keyboardShortcuts={false}
        style={{ width: "100%", height: "100%" }}
      >
        <RouteOverlay onHoverSpot={setHovered} />
      </GoogleMap>

      {hovered && (
        <div className="pointer-events-none absolute right-4 top-20 z-30 w-[240px] rounded-lg border border-line bg-surface p-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
          <div className="flex items-center justify-between gap-2">
            <span className="rounded bg-blackspot-bg px-1.5 py-0.5 text-[10px] font-medium text-blackspot">
              MoRTH blackspot
            </span>
            <span className="font-mono tnum text-[11px] text-ink-2">{hovered.fatalities} fatalities</span>
          </div>
          <div className="mt-1.5 text-xs font-semibold text-ink">{hovered.name}</div>
          <div className="text-[11px] text-ink-2">
            {hovered.nh} · {hovered.state}
          </div>
          <div className="mt-1 text-[11px] leading-snug text-ink-2">{hovered.note}</div>
        </div>
      )}
    </div>
  );
}
