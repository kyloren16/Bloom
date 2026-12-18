import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Crosshair,
  Database,
  Eye,
  Gauge,
  Layers,
  MapPin,
  RefreshCw,
  ShieldAlert,
  Wind,
  X,
} from "lucide-react";
import { LngLatBounds, Map as MapLibreMap, type ExpressionSpecification, type GeoJSONSource } from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BloomLogo } from "@/components/hud/BloomLogo";
import { ensureMapLibreWorker } from "@/components/map/maplibreWorker";
import { NIGHT_VECTOR_STYLE } from "@/components/map/mapStyle";
import {
  buildBaseNhGeoJson,
  corridorToRoadMeta,
  type NhFeatureCollection,
  type NhSegmentProperties,
} from "@/data/national_highways";
import {
  fetchNhCommandGrid,
  fetchNhPointDetails,
  type NhCommandAlert,
  type NhHydratedCommandData,
  type NhPointDetails,
} from "@/services/commandApi";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import { cn } from "@/utils/cn";
import { computePhysics, severityFor } from "@/utils/physics";

function formatVisibility(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

type CommandMetricMode = "visibility" | "pm25" | "danger";

interface InspectedPoint {
  lat: number;
  lng: number;
  segment: NhSegmentProperties;
  details: NhPointDetails | null;
  loadingDetails: boolean;
}

const INDIA_BOUNDS = new LngLatBounds([68.1, 7.6], [95.2, 35.4]);

function lineColorExpression(mode: CommandMetricMode): ExpressionSpecification {
  const field = { visibility: "visibilityM", pm25: "pm2_5", danger: "dangerScore" }[mode];
  return ["case", ["has", field], telemetryColorExpression(mode), "#777780"];
}

function telemetryColorExpression(mode: CommandMetricMode): ExpressionSpecification {
  if (mode === "visibility") {
    return [
      "step",
      ["get", "visibilityM"],
      "#991B1B", // < 150 m Critical
      150,
      "#EF4444", // 150–400 m Severe
      400,
      "#F59E0B", // 400–1000 m Moderate
      1000,
      "#10B981", // >= 1000 m Safe
    ];
  }
  if (mode === "pm25") {
    return [
      "step",
      ["get", "pm2_5"],
      "#10B981", // <= 60 Safe
      60,
      "#F59E0B", // 60–150 Moderate
      150,
      "#EF4444", // 150–250 Severe
      250,
      "#991B1B", // >= 250 Critical
    ];
  }
  return [
    "step",
    ["get", "dangerScore"],
    "#10B981", // < 25 Safe
    25,
    "#F59E0B", // 25–50 Moderate
    50,
    "#EF4444", // 50–75 Severe
    75,
    "#991B1B", // >= 75 Critical
  ];
}

function severityBadge(score: number): { label: string; color: string; bg: string } {
  if (score >= 75) return { label: "CRITICAL", color: "#FCA5A5", bg: "rgba(153, 27, 27, 0.35)" };
  if (score >= 50) return { label: "SEVERE", color: "#EF4444", bg: "rgba(239, 68, 68, 0.16)" };
  if (score >= 25) return { label: "MODERATE", color: "#F59E0B", bg: "rgba(245, 158, 11, 0.16)" };
  return { label: "SAFE", color: "#10B981", bg: "rgba(16, 185, 129, 0.16)" };
}

function formatSyncTime(iso: string | undefined): string {
  if (!iso) return "--:--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--";
  const date = d.toDateString() === new Date().toDateString() ? {} : { month: "short", day: "numeric" } as const;
  return d.toLocaleString([], { ...date, hour: "2-digit", minute: "2-digit" });
}

/**
 * All-India NHAI National Highway Command Dashboard (#command).
 * Styled cleanly in the enscribe.dev dark monochrome aesthetic (#0C0C0D / #131315 / #242428).
 */
export function CommandView() {
  const setAppStage = useDrishtiStore((s) => s.setAppStage);
  const setCommandDashboardReady = useDrishtiStore((s) => s.setCommandDashboardReady);
  const inspectCommandSegmentInCockpit = useDrishtiStore((s) => s.inspectCommandSegmentInCockpit);

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const dataRef = useRef<NhFeatureCollection>(buildBaseNhGeoJson());
  const pointAbortRef = useRef<AbortController | null>(null);

  const [metricMode, setMetricMode] = useState<CommandMetricMode>("danger");
  const [mapReady, setMapReady] = useState(false);
  const [gridData, setGridData] = useState<NhHydratedCommandData | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [inspected, setInspected] = useState<InspectedPoint | null>(null);

  const loadGrid = useCallback(async (signal?: AbortSignal) => {
    setRefreshing(true);
    try {
      const hydrated = await fetchNhCommandGrid(signal);
      if (signal?.aborted) return;
      dataRef.current = hydrated.geojson;
      setGridData(hydrated);
      if (hydrated.pipeline.cacheBackend === "unavailable") {
        pointAbortRef.current?.abort();
        setInspected(null);
      }
      const map = mapRef.current;
      const src = map?.getSource("command-nh") as GeoJSONSource | undefined;
      src?.setData(hydrated.geojson);
    } finally {
      if (!signal?.aborted) setRefreshing(false);
    }
  }, []);

  // Load All-India NH telemetry grid immediately in background alongside the 3D intro
  useEffect(() => {
    const ctrl = new AbortController();
    void loadGrid(ctrl.signal);
    return () => ctrl.abort();
  }, [loadGrid]);

  // Keep MapLibre NH GeoJSON source hydrated as soon as BOTH map load and grid data complete
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !gridData) return;
    const src = map.getSource("command-nh") as GeoJSONSource | undefined;
    src?.setData(gridData.geojson);
  }, [mapReady, gridData]);

  // Signal loader ready once MapLibre canvas + initial grid telemetry have both resolved
  useEffect(() => {
    if (mapReady && gridData) {
      setCommandDashboardReady(true);
    }
  }, [mapReady, gridData, setCommandDashboardReady]);

  const inspectPoint = useCallback((lat: number, lng: number, seg: NhSegmentProperties) => {
    pointAbortRef.current?.abort();
    const ctrl = new AbortController();
    pointAbortRef.current = ctrl;

    setInspected({
      lat,
      lng,
      segment: seg,
      details: null,
      loadingDetails: true,
    });

    const map = mapRef.current;
    const ptSrc = map?.getSource("command-selected-pt") as GeoJSONSource | undefined;
    ptSrc?.setData({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [lng, lat] },
        },
      ],
    });

    void fetchNhPointDetails(lat, lng, seg.nh, seg, ctrl.signal)
      .then((details) => {
        if (!ctrl.signal.aborted) {
          setInspected((prev) =>
            prev && Math.abs(prev.lat - lat) < 1e-4 && Math.abs(prev.lng - lng) < 1e-4
              ? { ...prev, details, loadingDetails: false }
              : prev,
          );
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) {
          setInspected((prev) => (prev ? { ...prev, loadingDetails: false } : prev));
        }
      });
  }, []);

  // Initialize MapLibre dark All-India canvas
  useEffect(() => {
    if (!mapContainerRef.current) return;
    ensureMapLibreWorker();

    const map = new MapLibreMap({
      container: mapContainerRef.current,
      style: NIGHT_VECTOR_STYLE,
      center: [79.0, 22.4],
      zoom: 4.35,
      minZoom: 3.6,
      maxZoom: 15,
      attributionControl: { compact: true },
    });
    mapRef.current = map;

    map.on("load", () => {
      map.fitBounds(INDIA_BOUNDS, { padding: { top: 44, bottom: 56, left: 48, right: 48 }, duration: 0 });

      map.addSource("command-nh", {
        type: "geojson",
        data: dataRef.current,
      });

      map.addLayer({
        id: "command-nh-casing",
        type: "line",
        source: "command-nh",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#08080A",
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 4.5, 9, 8.5],
          "line-opacity": 0.9,
        },
      });

      map.addLayer({
        id: "command-nh-glow",
        type: "line",
        source: "command-nh",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": lineColorExpression("danger"),
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 6.5, 9, 13],
          "line-opacity": 0.16,
          "line-blur": 4,
        },
      });

      map.addLayer({
        id: "command-nh-lines",
        type: "line",
        source: "command-nh",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": lineColorExpression("danger"),
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 2.4, 9, 4.4],
          "line-opacity": 0.95,
        },
      });

      map.addLayer({
        id: "command-nh-labels",
        type: "symbol",
        source: "command-nh",
        minzoom: 5.2,
        layout: {
          "symbol-placement": "line",
          "symbol-spacing": 320,
          "text-field": ["get", "nh"],
          "text-font": ["Noto Sans Bold"],
          "text-size": 10,
        },
        paint: {
          "text-color": "#EDEDED",
          "text-halo-color": "#0C0C0D",
          "text-halo-width": 2,
        },
      });

      map.addSource("command-selected-pt", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addLayer({
        id: "command-selected-ring",
        type: "circle",
        source: "command-selected-pt",
        paint: {
          "circle-radius": 9,
          "circle-color": "rgba(237, 237, 237, 0.12)",
          "circle-stroke-width": 2,
          "circle-stroke-color": "#EDEDED",
        },
      });

      map.on("mouseenter", "command-nh-lines", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "command-nh-lines", () => {
        map.getCanvas().style.cursor = "";
      });

      map.on("click", (e) => {
        const bbox: [[number, number], [number, number]] = [
          [e.point.x - 14, e.point.y - 14],
          [e.point.x + 14, e.point.y + 14],
        ];
        const hits = map.queryRenderedFeatures(bbox, { layers: ["command-nh-lines"] });
        if (hits.length > 0) {
          const props = hits[0].properties as unknown as NhSegmentProperties;
          if (!Number.isFinite(props.visibilityM)) return;
          inspectPoint(e.lngLat.lat, e.lngLat.lng, {
            ...props,
            divided: Boolean(props.divided),
          });
        }
      });

      setMapReady(true);
    });

    return () => {
      pointAbortRef.current?.abort();
      map.remove();
      mapRef.current = null;
    };
  }, [inspectPoint]);

  // GPU expression switch whenever metricMode changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const expr = lineColorExpression(metricMode);
    if (map.getLayer("command-nh-lines")) map.setPaintProperty("command-nh-lines", "line-color", expr);
    if (map.getLayer("command-nh-glow")) map.setPaintProperty("command-nh-glow", "line-color", expr);
  }, [metricMode, mapReady]);

  const handleAlertClick = (alert: NhCommandAlert) => {
    const matchingFeature = dataRef.current.features.find(
      (f) => f.properties.h3Res4 === alert.h3Res4 || (f.properties.nh === alert.nh && Math.hypot(f.properties.midLat - alert.lat, f.properties.midLng - alert.lng) < 0.8),
    );
    const segProps: NhSegmentProperties = matchingFeature
      ? matchingFeature.properties
      : {
          id: alert.id,
          nh: alert.nh,
          name: alert.name,
          lanes: 2,
          totalLanes: 4,
          width: 7.5,
          divided: true,
          maxspeed: 90,
          surface: "asphalt",
          smoothness: "good",
          midLat: alert.lat,
          midLng: alert.lng,
          h3Res4: alert.h3Res4,
          visibilityM: alert.visibilityM,
          pm2_5: alert.pm2_5,
          pm10: Math.round(alert.pm2_5 * 1.4),
          humidity: 84,
          temperature: 16,
          precipitation: 0,
          dangerScore: alert.dangerScore,
          safeSpeedKmh: alert.safeSpeedKmh,
          mu: alert.visibilityM < 1000 ? 0.45 : 0.7,
          airSource: "alert_feed",
        };

    mapRef.current?.flyTo({ center: [alert.lng, alert.lat], zoom: 7.4, duration: 850 });
    inspectPoint(alert.lat, alert.lng, segProps);
  };

  const legendItems = useMemo(() => {
    if (metricMode === "visibility") {
      return [
        { color: "#10B981", label: "≥ 1.0 km Clear" },
        { color: "#F59E0B", label: "400–1k m Haze" },
        { color: "#EF4444", label: "150–400 m Dense" },
        { color: "#991B1B", label: "< 150 m Critical" },
      ];
    }
    if (metricMode === "pm25") {
      return [
        { color: "#10B981", label: "≤ 60 µg/m³" },
        { color: "#F59E0B", label: "60–150 Moderate" },
        { color: "#EF4444", label: "150–250 Severe" },
        { color: "#991B1B", label: "> 250 Hazardous" },
      ];
    }
    return [
      { color: "#10B981", label: "< 25 Safe" },
      { color: "#F59E0B", label: "25–50 Moderate" },
      { color: "#EF4444", label: "50–75 Severe" },
      { color: "#991B1B", label: "≥ 75 Critical" },
    ];
  }, [metricMode]);

  // Derived Drawer Telemetry (merges instant Stage 1 properties + hydrated Stage 2 backend details)
  const drawerStats = useMemo(() => {
    if (!inspected) return null;
    const s = inspected.segment;
    const d = inspected.details;
    const road = d?.road ?? corridorToRoadMeta(s);
    const bsHit = d?.nearestBlackspot
      ? {
          spot: {
            id: d.nearestBlackspot.id,
            name: d.nearestBlackspot.name,
            nh: d.nearestBlackspot.nh,
            state: d.nearestBlackspot.state,
            lat: d.nearestBlackspot.lat,
            lng: d.nearestBlackspot.lng,
            fatalities: d.nearestBlackspot.fatalities,
            note: d.nearestBlackspot.note,
          },
          distanceKm: d.nearestBlackspot.distanceKm,
        }
      : null;

    const computed = computePhysics(
      road,
      {
        visibility: s.visibilityM,
        humidity: s.humidity,
        precipitation: s.precipitation,
        temperature: s.temperature,
        weatherCode: 0,
        observedAt: new Date().toISOString(),
      },
      { pm2_5: s.pm2_5, pm10: s.pm10, usAqi: Math.round(s.pm2_5 * 2) },
      bsHit,
      "hatchback",
    );

    const score = Math.round(computed.dangerScore);
    return {
      road,
      safeSpeed: Math.floor(computed.safeSpeed),
      score,
      severity: severityFor(score, bsHit),
      badge: severityBadge(score),
      stop100: Math.round(computed.stop100),
      mu: computed.mu,
      blackspot: d?.nearestBlackspot ?? null,
    };
  }, [inspected]);

  const pipeline = gridData?.pipeline;
  const alerts = gridData?.alerts ?? [];

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#0C0C0D] font-sans text-[#EDEDED] select-none">
      {/* Top Header Bar */}
      <header className="z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#242428] bg-[#0C0C0D]/95 px-4">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => setAppStage("landing")}
            title="Return to Landing"
            className="group flex items-center gap-2 rounded-sm px-2 py-1 transition-colors hover:bg-[#131315]"
          >
            <div className="relative flex h-11 w-11 items-center justify-center rounded-sm border border-[#242428] bg-[#131315] group-hover:border-[#3E3E46]">
              <BloomLogo className="h-11 w-11 text-[#EDEDED] transition-opacity group-hover:opacity-0" />
              <ArrowLeft size={14} className="absolute text-[#EDEDED] opacity-0 transition-opacity group-hover:opacity-100" />
            </div>
            <span className="text-sm font-semibold tracking-tight text-[#EDEDED]">Bloom</span>
          </button>

          <div className="h-4 w-px bg-[#242428]" />

          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-medium text-[#EDEDED]">
              NHAI National Highway Command
            </span>
            <span className="hidden rounded-sm border border-[#242428] bg-[#131315] px-2 py-0.5 font-mono text-[10px] text-[#8B8B93] sm:inline-block">
              H3 RES-4 · {pipeline?.cellCount ?? "--"} CELLS
            </span>
          </div>
        </div>

        {/* Center Metric Mode Toggle */}
        <div
          role="tablist"
          aria-label="NHAI Telemetry Layer"
          className="hidden items-center rounded-sm border border-[#242428] bg-[#131315] p-0.5 md:flex"
        >
          {(
            [
              { id: "visibility", label: "Visibility" },
              { id: "pm25", label: "PM2.5 Smog" },
              { id: "danger", label: "Danger Score" },
            ] as const
          ).map((tab) => {
            const active = metricMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMetricMode(tab.id)}
                className={cn(
                  "rounded-[2px] px-3 py-1 text-xs font-medium transition-colors",
                  active
                    ? "bg-[#EDEDED] text-[#0C0C0D]"
                    : "text-[#8B8B93] hover:text-[#EDEDED]",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setAppStage("workspace")}
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-sm border border-[#242428] bg-[#131315] px-3 text-xs font-medium text-[#EDEDED] transition-colors hover:border-[#3E3E46] hover:bg-[#1B1B1F]"
        >
          <span>Route Analyzer</span>
          <ArrowRight size={13} aria-hidden="true" />
        </button>
      </header>

      {/* Main Map Area + Click-to-Inspect Right Drawer */}
      <div className="relative flex-1 overflow-hidden">
        <div ref={mapContainerRef} className="h-full w-full" />

        {/* Mobile / Compact Metric Toggle */}
        <div className="absolute left-4 top-3 z-20 flex items-center rounded-sm border border-[#242428] bg-[#131315]/95 p-0.5 md:hidden">
          {(["visibility", "pm25", "danger"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMetricMode(m)}
              className={cn(
                "px-2.5 py-1 text-[11px] font-medium",
                metricMode === m ? "bg-[#EDEDED] text-[#0C0C0D]" : "text-[#8B8B93]",
              )}
            >
              {m === "visibility" ? "Vis" : m === "pm25" ? "PM2.5" : "Danger"}
            </button>
          ))}
        </div>

        {/* Bottom-left Legend & Fit All-India Chip */}
        <div className="pointer-events-auto absolute bottom-4 left-4 z-20 flex flex-wrap items-center gap-3 rounded-sm border border-[#242428] bg-[#131315]/95 px-3 py-2 text-[11px]">
          <button
            type="button"
            onClick={() =>
              mapRef.current?.fitBounds(INDIA_BOUNDS, {
                padding: { top: 44, bottom: 56, left: 48, right: 48 },
                duration: 600,
              })
            }
            className="flex items-center gap-1.5 border-r border-[#242428] pr-3 font-mono text-[10px] text-[#8B8B93] transition-colors hover:text-[#EDEDED]"
          >
            <Crosshair size={11} />
            INDIA VIEW
          </button>
          <div className="flex flex-wrap items-center gap-3">
            {legendItems.map((it) => (
              <span key={it.label} className="flex items-center gap-1.5 text-[#EDEDED]">
                <span className="h-2 w-2 rounded-full" style={{ background: it.color }} />
                <span className="font-mono text-[10px] text-[#8B8B93]">{it.label}</span>
              </span>
            ))}
          </div>
        </div>

        {/* Helper hint when no corridor segment selected yet */}
        {pipeline?.cacheBackend === "unavailable" && (
          <div role="status" className="absolute right-4 top-14 z-20 max-w-[240px] rounded-sm border border-[#242428] bg-[#131315] px-3 py-2 text-xs text-[#EDEDED] sm:top-4">
            Live telemetry unavailable. The highway network is shown in gray.
          </div>
        )}
        {!inspected && pipeline?.cacheBackend !== "unavailable" && (
          <div className="pointer-events-none absolute right-4 top-4 z-20 hidden max-w-[270px] rounded-sm border border-[#242428] bg-[#131315]/95 px-3.5 py-2.5 sm:block">
            <div className="flex items-center gap-2 text-xs font-medium text-[#EDEDED]">
              <MapPin size={13} className="text-[#8B8B93]" />
              Click any National Highway
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-[#8B8B93]">
              Inspect live H3 Res-4 visibility, PM2.5 density, OSM geometry &amp; MoRTH blackspots, or launch directly in the 3D Cockpit.
            </p>
          </div>
        )}

        {/* Two-Stage Click-to-Inspect Right Drawer */}
        {inspected && drawerStats && (
          <aside
            aria-label="Highway segment inspection"
            className="hud-scroll absolute bottom-4 right-4 top-4 z-30 flex w-[340px] max-w-[calc(100vw-2rem)] flex-col overflow-y-auto rounded-sm border border-[#242428] bg-[#131315]/98"
          >
            {/* Drawer Header */}
            <div className="flex items-start justify-between gap-3 border-b border-[#242428] p-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-[#EDEDED]">
                    {inspected.segment.nh}
                  </span>
                  <span
                    className="rounded-sm px-1.5 py-0.5 font-mono text-[10px] font-medium"
                    style={{ color: drawerStats.badge.color, background: drawerStats.badge.bg }}
                  >
                    {drawerStats.score}/100 · {drawerStats.badge.label}
                  </span>
                </div>
                <p className="mt-1 truncate text-xs text-[#8B8B93]">{inspected.segment.name}</p>
                <p className="mt-1 font-mono text-[10px] text-[#6F6F78]">
                  {inspected.lat.toFixed(4)}°N, {inspected.lng.toFixed(4)}°E · {inspected.segment.h3Res4}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspected(null)}
                aria-label="Close inspection drawer"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-[#242428] text-[#8B8B93] transition-colors hover:bg-[#1E1E22] hover:text-[#EDEDED]"
              >
                <X size={14} />
              </button>
            </div>

            {/* Stage 1 Immediate Metrics */}
            <div className="grid grid-cols-2 gap-px border-b border-[#242428] bg-[#242428]">
              <div className="bg-[#131315] p-3.5">
                <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-[#8B8B93]">
                  <Eye size={11} />
                  Visibility
                </div>
                <div className="mt-1 font-mono text-lg font-semibold text-[#EDEDED]">
                  {formatVisibility(inspected.segment.visibilityM)}
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-[#6F6F78]">
                  RH {inspected.segment.humidity}% · {inspected.segment.temperature}°C
                </div>
              </div>

              <div className="bg-[#131315] p-3.5">
                <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-[#8B8B93]">
                  <Wind size={11} />
                  PM2.5 Smog
                </div>
                <div className="mt-1 font-mono text-lg font-semibold text-[#EDEDED]">
                  {inspected.segment.pm2_5} <span className="text-xs font-normal text-[#8B8B93]">µg/m³</span>
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-[#6F6F78]">
                  PM10 {inspected.segment.pm10} µg/m³
                </div>
              </div>

              <div className="bg-[#131315] p-3.5">
                <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-[#8B8B93]">
                  <Gauge size={11} />
                  Estimated Speed Ceiling
                </div>
                <div className="mt-1 font-mono text-lg font-semibold text-[#EDEDED]">
                  {drawerStats.safeSpeed} <span className="text-xs font-normal text-[#8B8B93]">km/h</span>
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-[#6F6F78]">
                  Posted {drawerStats.road.maxspeed} km/h
                </div>
              </div>

              <div className="bg-[#131315] p-3.5">
                <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-[#8B8B93]">
                  <Activity size={11} />
                  Braking (100)
                </div>
                <div className="mt-1 font-mono text-lg font-semibold text-[#EDEDED]">
                  {drawerStats.stop100} <span className="text-xs font-normal text-[#8B8B93]">m</span>
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-[#6F6F78]">
                  μ = {drawerStats.mu.toFixed(2)}
                </div>
              </div>
            </div>

            {/* Stage 2 Live Backend Hydration: OSM + Ground Sensors + MoRTH Blackspot */}
            <div className="flex-1 space-y-3 p-4">
              <div className="rounded-sm border border-[#242428] bg-[#0C0C0D] p-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#8B8B93]">
                    <Layers size={11} />
                    120m OSM Carriageway
                  </span>
                  {inspected.loadingDetails && (
                    <span className="font-mono text-[10px] text-[#6F6F78]">Hydrating…</span>
                  )}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-y-1.5 font-mono text-xs">
                  <span className="text-[#8B8B93]">Lanes</span>
                  <span className="text-right text-[#EDEDED]">
                    {drawerStats.road.totalLanes} ({drawerStats.road.divided ? "Divided" : "Undivided"})
                  </span>
                  <span className="text-[#8B8B93]">Surface</span>
                  <span className="text-right text-[#EDEDED]">{drawerStats.road.surface}</span>
                  <span className="text-[#8B8B93]">Source</span>
                  <span className="text-right text-[#8B8B93]">{drawerStats.road.source}</span>
                </div>
              </div>

              <div className="rounded-sm border border-[#242428] bg-[#0C0C0D] p-3">
                <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#8B8B93]">
                  <Database size={11} />
                  Ground Telemetry Fusion
                </div>
                {inspected.loadingDetails ? (
                  <div className="mt-2 space-y-1.5">
                    <div className="h-3 w-3/4 animate-pulse rounded bg-[#1E1E22]" />
                    <div className="h-3 w-1/2 animate-pulse rounded bg-[#1E1E22]" />
                  </div>
                ) : (
                  <div className="mt-2 space-y-1 font-mono text-[11px]">
                    <div className="flex justify-between gap-2">
                      <span className="text-[#8B8B93]">CPCB Sensor</span>
                      <span className="truncate text-[#EDEDED]">
                        {inspected.details?.nearestStation
                          ? `${inspected.details.nearestStation.name} (${inspected.details.nearestStation.distanceKm.toFixed(1)} km)`
                          : "Model calibrated"}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#8B8B93]">METAR Airport</span>
                      <span className="text-[#EDEDED]">
                        {inspected.details?.nearestMetar
                          ? `${inspected.details.nearestMetar.id} (${inspected.details.nearestMetar.distanceKm.toFixed(0)} km)`
                          : "CAMS Aerosol"}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-sm border border-[#242428] bg-[#0C0C0D] p-3">
                <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#8B8B93]">
                  <ShieldAlert size={11} />
                  Nearest MoRTH Blackspot
                </div>
                {inspected.loadingDetails ? (
                  <div className="mt-2 h-3 w-2/3 animate-pulse rounded bg-[#1E1E22]" />
                ) : drawerStats.blackspot ? (
                  <div className="mt-2">
                    <div className="flex items-center justify-between text-xs font-medium text-[#EDEDED]">
                      <span className="truncate">{drawerStats.blackspot.name}</span>
                      <span className="ml-2 shrink-0 font-mono text-[11px] text-[#EF4444]">
                        {drawerStats.blackspot.distanceKm.toFixed(1)} km
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#8B8B93]">
                      {drawerStats.blackspot.fatalities} historical fatalities · {drawerStats.blackspot.note}
                    </p>
                  </div>
                ) : (
                  <p className="mt-1.5 text-[11px] text-[#8B8B93]">No MoRTH blackspot within 35 km.</p>
                )}
              </div>
            </div>

            {/* 1-Click 3D Cockpit Handoff */}
            <div className="border-t border-[#242428] p-4">
              <button
                type="button"
                onClick={() =>
                  inspectCommandSegmentInCockpit({
                    lat: inspected.lat,
                    lng: inspected.lng,
                    nh: inspected.segment.nh,
                    name: inspected.segment.name,
                    visibilityM: inspected.segment.visibilityM,
                    pm2_5: inspected.segment.pm2_5,
                    pm10: inspected.segment.pm10,
                    humidity: inspected.segment.humidity,
                    temperature: inspected.segment.temperature,
                    precipitation: inspected.segment.precipitation,
                    road: drawerStats.road,
                    nearestBlackspot: drawerStats.blackspot,
                  })
                }
                className="flex w-full items-center justify-center gap-2 rounded-sm bg-[#EDEDED] px-4 py-2.5 text-xs font-semibold text-[#0C0C0D] transition-colors hover:bg-white"
              >
                <span>Inspect in 3D Cockpit</span>
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
          </aside>
        )}
      </div>

      {/* Compact Bottom Authority Strip */}
      <footer className="z-20 flex h-11 shrink-0 items-center justify-between gap-4 border-t border-[#242428] bg-[#131315] px-4 text-xs">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#8B8B93]">
            <AlertTriangle size={12} className="text-[#F59E0B]" />
            High-Danger NH Alerts
          </span>
          <div className="hud-scroll flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-1">
            {alerts.length === 0 ? (
              <span className="font-mono text-[11px] text-[#6F6F78]">
                {pipeline?.coverage === "imported" ? "Monitoring imported NH geometry…" : "Monitoring sample NH corridors…"}
              </span>
            ) : (
              alerts.map((a) => {
                const isSevere = a.dangerScore >= 50 || a.visibilityM < 400;
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => handleAlertClick(a)}
                    className="flex shrink-0 items-center gap-1.5 rounded-sm border border-[#242428] bg-[#0C0C0D] px-2 py-0.5 font-mono text-[10px] text-[#EDEDED] transition-colors hover:border-[#3E3E46] hover:bg-[#1A1A1E]"
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ background: isSevere ? "#EF4444" : "#F59E0B" }}
                    />
                    <span className="font-semibold">{a.nh}</span>
                    <span className="text-[#8B8B93]">{formatVisibility(a.visibilityM)}</span>
                    <span className="text-[#6F6F78]">· {a.pm2_5} PM2.5</span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Live AWS / Telemetry Pipeline Status Pills */}
        <div className="hidden shrink-0 items-center gap-2 font-mono text-[10px] lg:flex">
          <span className="rounded-sm border border-[#242428] bg-[#0C0C0D] px-2 py-0.5 text-[#8B8B93]">
            {pipeline?.coverage === "imported" ? "Imported NH network" : "Sample corridors"}
          </span>
          <span className="flex items-center gap-1.5 rounded-sm border border-[#242428] bg-[#0C0C0D] px-2 py-0.5 text-[#8B8B93]">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ background: pipeline?.cacheBackend === "valkey" ? "#10B981" : "#F59E0B" }}
            />
            Valkey H3 Cache: <span className="text-[#EDEDED]">{pipeline?.cacheBackend ?? "syncing"}</span>
          </span>
          <span className="flex items-center gap-1.5 rounded-sm border border-[#242428] bg-[#0C0C0D] px-2 py-0.5 text-[#8B8B93]">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ background: pipeline?.openSearchStatus === "ok" ? "#10B981" : "#8B8B93" }}
            />
            OpenSearch Blackspots
          </span>
          <span className="rounded-sm border border-[#242428] bg-[#0C0C0D] px-2 py-0.5 text-[#8B8B93]">
            {pipeline?.stale ? "Older grid · " : "Updated "}{formatSyncTime(pipeline?.syncedAt)}
          </span>
          <button
            type="button"
            onClick={() => void loadGrid()}
            disabled={refreshing}
            title="Refresh live NH grid"
            className="flex h-6 w-6 items-center justify-center rounded-sm border border-[#242428] bg-[#0C0C0D] text-[#8B8B93] transition-colors hover:text-[#EDEDED] disabled:opacity-50"
          >
            <RefreshCw size={11} className={refreshing ? "animate-spin" : ""} />
          </button>
        </div>
      </footer>
    </div>
  );
}
