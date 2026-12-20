import { LngLatBounds, Map as MapLibreMap, Marker } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import type { Blackspot } from "@/types";
import { ensureMapLibreWorker } from "@/components/map/maplibreWorker";
import { setMapMoving } from "@/components/three/previewFrames";
import { CORRIDOR_SHIELDS, NIGHT_VECTOR_STYLE } from "@/components/map/mapStyle";
import { NORTH_INDIA_CENTER } from "@/services/geocode";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import { FIT_EVENT, RECENTER_EVENT, routeFitPadding } from "@/utils/layout";
import { COLOR_BLACKSPOT, COLOR_BLACKSPOT_BG, COLOR_SEVERE, dangerColor } from "@/utils/physics";
import {
  allTollPlazas,
  buildDangerSegments,
  buildFogClouds,
  routeBlackspots,
} from "@/utils/segments";
import { telemetryAt } from "@/utils/telemetry";

interface HoveredSpot {
  spot: Blackspot;
  x: number;
  y: number;
}

/** Generate a crisp crimson diamond icon for MoRTH accident blackspot markers. */
function makeDiamondSprite(size = 28): { width: number; height: number; data: Uint8Array } {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  const half = size / 2;
  const r = size * 0.34;
  ctx.translate(half, half);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = COLOR_BLACKSPOT_BG;
  ctx.strokeStyle = COLOR_SEVERE;
  ctx.lineWidth = 3;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.strokeRect(-r, -r, r * 2, r * 2);
  // inner dot for crisp readability
  ctx.fillStyle = COLOR_BLACKSPOT;
  ctx.fillRect(-2.5, -2.5, 5, 5);
  const img = ctx.getImageData(0, 0, size, size);
  return { width: size, height: size, data: new Uint8Array(img.data.buffer) };
}

/**
 * Fallback dark basemap (no Google key): OpenFreeMap vector tiles + Google Night Mode palette.
 * Includes radial fog clouds (danger > 60), crimson diamond MoRTH blackspots w/ hover tooltips,
 * major toll plaza markers, and highway corridor shields.
 */
export function TacticalMap() {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const [hoveredSpot, setHoveredSpot] = useState<HoveredSpot | null>(null);
  const { analysis, departureHourOffset, vehicleClass } = useDrishtiStore(
    useShallow((s) => ({
      analysis: s.analysis,
      departureHourOffset: s.departureHourOffset,
      vehicleClass: s.vehicleClass,
    })),
  );
  const lastFittedId = useRef<number | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    ensureMapLibreWorker();
    const map = new MapLibreMap({
      container: containerRef.current,
      style: NIGHT_VECTOR_STYLE,
      center: [NORTH_INDIA_CENTER.lng, NORTH_INDIA_CENTER.lat],
      zoom: 6.4,
      attributionControl: { compact: true },
      maxPitch: 70,
    });

    map.on("movestart", () => setMapMoving(true));
    map.on("moveend", () => setMapMoving(false));
    map.on("load", () => {
      if (!map.hasImage("blackspot-diamond")) {
        map.addImage("blackspot-diamond", makeDiamondSprite(28), { pixelRatio: 2 });
      }

      // Static highway shield pills + major toll junction markers for geographic grounding
      map.addSource("corridor-shields", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: CORRIDOR_SHIELDS.map((s) => ({
            type: "Feature",
            properties: { label: s.label },
            geometry: { type: "Point", coordinates: [s.lng, s.lat] },
          })),
        },
      });
      map.addLayer({
        id: "corridor-shields",
        type: "symbol",
        source: "corridor-shields",
        minzoom: 5.5,
        maxzoom: 12.5,
        layout: {
          "text-field": ["get", "label"],
          "text-font": ["Noto Sans Bold"],
          "text-size": 9.5,
          "text-padding": 14,
          "text-allow-overlap": false,
        },
        paint: {
          "text-color": "#9E9380",
          "text-halo-color": "#0F0E0C",
          "text-halo-width": 2.4,
        },
      });

      map.addSource("toll-plazas", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: allTollPlazas().map((tp) => ({
            type: "Feature",
            properties: { name: tp.name, highway: tp.highway },
            geometry: { type: "Point", coordinates: [tp.lng, tp.lat] },
          })),
        },
      });
      map.addLayer({
        id: "toll-dots",
        type: "circle",
        source: "toll-plazas",
        minzoom: 7.2,
        paint: {
          "circle-radius": 3.5,
          "circle-color": "#171512",
          "circle-stroke-color": "#9E9380",
          "circle-stroke-width": 1.2,
        },
      });
      map.addLayer({
        id: "toll-labels",
        type: "symbol",
        source: "toll-plazas",
        minzoom: 8,
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans Regular"],
          "text-size": 9.5,
          "text-offset": [0, 1.15],
          "text-anchor": "top",
          "text-optional": true,
        },
        paint: {
          "text-color": "#9E9380",
          "text-halo-color": "#0D0C0B",
          "text-halo-width": 1.5,
        },
      });

      setReady(true);
    });

    mapRef.current = map;
    return () => {
      map.remove();
      setMapMoving(false);
      mapRef.current = null;
    };
  }, []);

  // Route, radial fog/smog clouds (danger > 60), & crimson diamond blackspot layers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !analysis) return;

    const segs = buildDangerSegments(analysis, departureHourOffset, vehicleClass);
    const fogPts = buildFogClouds(analysis, departureHourOffset, vehicleClass, 60);
    const spots = routeBlackspots(analysis);
    const spotMap = new Map(spots.map((b) => [b.id, b]));

    // Subtle translucent radial fog/smog clouds over waypoints with danger > 60
    map.addSource("fog-clouds", {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: fogPts.map((f) => ({
          type: "Feature",
          properties: {
            score: f.score,
            isDense: f.score >= 75 ? 1 : 0,
            isSmog: f.pm2_5 >= 200 ? 1 : 0,
          },
          geometry: { type: "Point", coordinates: [f.lng, f.lat] },
        })),
      },
    });
    map.addLayer({
      id: "fog-clouds-outer",
      type: "circle",
      source: "fog-clouds",
      paint: {
        "circle-radius": [
          "interpolate",
          ["exponential", 1.7],
          ["zoom"],
          6,
          24,
          9,
          56,
          12,
          120,
        ],
        "circle-color": [
          "case",
          ["==", ["get", "isSmog"], 1],
          "#B59B7D",
          "#8B8B93",
        ],
        "circle-opacity": [
          "interpolate",
          ["linear"],
          ["get", "score"],
          60,
          0.13,
          100,
          0.28,
        ],
        "circle-blur": 0.95,
      },
    });
    map.addLayer({
      id: "fog-clouds-core",
      type: "circle",
      source: "fog-clouds",
      paint: {
        "circle-radius": [
          "interpolate",
          ["exponential", 1.7],
          ["zoom"],
          6,
          12,
          9,
          28,
          12,
          62,
        ],
        "circle-color": [
          "case",
          ["==", ["get", "isDense"], 1],
          "#E5484D",
          "#FBBC04",
        ],
        "circle-opacity": 0.14,
        "circle-blur": 0.9,
      },
    });

    // Route polyline with dark casing
    map.addSource("route", {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: segs.map((s) => ({
          type: "Feature",
          properties: { color: s.color },
          geometry: { type: "LineString", coordinates: s.path.map((p) => [p.lng, p.lat]) },
        })),
      },
    });
    map.addLayer({
      id: "route-casing",
      type: "line",
      source: "route",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#0B0C0E", "line-width": 9, "line-opacity": 0.92 },
    });
    map.addLayer({
      id: "route-line",
      type: "line",
      source: "route",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ["get", "color"], "line-width": 5 },
    });

    // Crimson diamond pins for MoRTH blackspots
    map.addSource("blackspots", {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: spots.map((b) => ({
          type: "Feature",
          properties: { id: b.id, name: b.name, nh: b.nh },
          geometry: { type: "Point", coordinates: [b.lng, b.lat] },
        })),
      },
    });
    map.addLayer({
      id: "blackspots",
      type: "symbol",
      source: "blackspots",
      layout: {
        "icon-image": "blackspot-diamond",
        "icon-size": 1,
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    });

    const onEnter = (e: { features?: Array<{ properties?: { id?: string } }>; point: { x: number; y: number } }) => {
      map.getCanvas().style.cursor = "pointer";
      const id = e.features?.[0]?.properties?.id;
      const spot = id ? spotMap.get(id) : undefined;
      if (spot) setHoveredSpot({ spot, x: e.point.x, y: e.point.y });
    };
    const onMove = (e: { features?: Array<{ properties?: { id?: string } }>; point: { x: number; y: number } }) => {
      const id = e.features?.[0]?.properties?.id;
      const spot = id ? spotMap.get(id) : undefined;
      if (spot) setHoveredSpot({ spot, x: e.point.x, y: e.point.y });
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = "";
      setHoveredSpot(null);
    };
    map.on("mouseenter", "blackspots", onEnter);
    map.on("mousemove", "blackspots", onMove);
    map.on("mouseleave", "blackspots", onLeave);

    const fit = () => {
      const b = new LngLatBounds();
      analysis.polyline.forEach((p) => b.extend([p.lng, p.lat]));
      map.fitBounds(b, { padding: routeFitPadding(map.getContainer()), pitch: 0, bearing: 0, duration: 700 });
      useDrishtiStore.getState().setFollowCamera(true);
    };
    // Only auto-fit when a *new* route is analyzed (dragging departure hour slider keeps camera put!)
    if (lastFittedId.current !== analysis.id) {
      lastFittedId.current = analysis.id;
      fit();
    }
    window.addEventListener(FIT_EVENT, fit);

    return () => {
      window.removeEventListener(FIT_EVENT, fit);
      map.off("mouseenter", "blackspots", onEnter);
      map.off("mousemove", "blackspots", onMove);
      map.off("mouseleave", "blackspots", onLeave);
      setHoveredSpot(null);
      for (const id of ["blackspots", "route-line", "route-casing", "fog-clouds-core", "fog-clouds-outer"]) {
        if (map.getLayer(id)) map.removeLayer(id);
      }
      for (const id of ["blackspots", "route", "fog-clouds"]) {
        if (map.getSource(id)) map.removeSource(id);
      }
    };
  }, [ready, analysis, departureHourOffset, vehicleClass]);

  // Active marker + follow camera
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const el = document.createElement("div");
    el.style.cssText = "width:36px;height:36px;position:relative;";
    el.innerHTML = `
      <div data-ring style="position:absolute;inset:3px;border-radius:50%;background:#0F0E0C;border:2px solid #34A853"></div>
      <svg viewBox="0 0 36 36" width="36" height="36" style="position:absolute;inset:0"><path d="M18 7 L25.5 27 L18 22.5 L10.5 27 Z" fill="#E8DEC8"/></svg>`;
    const ring = el.querySelector<HTMLDivElement>("[data-ring]")!;
    const marker = new Marker({ element: el, rotationAlignment: "map", pitchAlignment: "map" });
    let added = false;
    const place = (follow: boolean) => {
      const s = useDrishtiStore.getState();
      if (!s.analysis) {
        if (added) marker.remove();
        added = false;
        return;
      }
      const t = telemetryAt(s.analysis, s.progress, s.departureHourOffset, s.vehicleClass);
      marker.setLngLat([t.lng, t.lat]).setRotation(t.heading);
      if (!added) {
        marker.addTo(map);
        added = true;
      }
      ring.style.borderColor = dangerColor(t.dangerScore);
      if (follow && s.followCamera) {
        if (s.playing) map.jumpTo({ center: [t.lng, t.lat], bearing: t.heading, pitch: 60, zoom: 14.8 });
        else map.jumpTo({ center: [t.lng, t.lat] });
      }
    };
    const recenter = () => {
      const s = useDrishtiStore.getState();
      if (!s.analysis) return;
      s.setFollowCamera(true);
      const t = telemetryAt(s.analysis, s.progress, s.departureHourOffset, s.vehicleClass);
      map.easeTo({ center: [t.lng, t.lat], duration: 500, zoom: Math.max(map.getZoom(), 12) });
    };
    const onDrag = () => useDrishtiStore.getState().setFollowCamera(false);
    map.on("dragstart", onDrag);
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
      map.off("dragstart", onDrag);
      marker.remove();
    };
  }, [ready]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />

      {/* Crisp solid Material hover tooltip for MoRTH blackspot diamond pins */}
      {hoveredSpot && (
        <div
          className="pointer-events-none absolute z-30 w-[236px] rounded-sm border border-line bg-surface p-2.5 shadow-none"
          style={{
            left: Math.min(Math.max(12, hoveredSpot.x + 14), (containerRef.current?.clientWidth ?? 800) - 248),
            top: Math.max(12, hoveredSpot.y - 78),
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="rounded bg-blackspot-bg px-1.5 py-0.5 text-[10px] font-medium text-blackspot">
              MoRTH blackspot
            </span>
            <span className="font-mono tnum text-[11px] text-ink-2">
              {hoveredSpot.spot.fatalities} fatalities
            </span>
          </div>
          <div className="mt-1.5 text-xs font-semibold text-ink">{hoveredSpot.spot.name}</div>
          <div className="text-[11px] text-ink-2">
            {hoveredSpot.spot.nh} · {hoveredSpot.spot.state}
          </div>
          <div className="mt-1 text-[11px] leading-snug text-ink-2">{hoveredSpot.spot.note}</div>
        </div>
      )}
    </div>
  );
}
