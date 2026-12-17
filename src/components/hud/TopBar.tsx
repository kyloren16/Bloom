import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  ChevronDown,
  Eye,
  HelpCircle,
  Loader2,
  MapPin,
  Navigation,
  Route,
  Sparkles,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import type { ApiName } from "@/types";
import { PlaceInput } from "@/components/hud/PlaceInput";
import { ROUTE_PRESETS } from "@/services/geocode";
import { hasGoogleKey } from "@/services/routing";
import { selectIsLoading, useDrishtiStore } from "@/store/useDrishtiStore";
import { cn } from "@/utils/cn";

const API_LABEL: Record<ApiName, string> = {
  routing: "Routing",
  weather: "Open-Meteo weather",
  air: "CAMS air quality",
  osm: "OSM road geometry",
};

const SHORTCUTS: Array<{ keys: string; desc: string }> = [
  { keys: "Space", desc: "Play / pause drive (or brake in reflex test)" },
  { keys: "V", desc: "Cycle Map → 3D Cockpit → Trip Brief" },
  { keys: "1 / 2 / 3", desc: "Jump directly to Map, Cockpit, or Brief" },
  { keys: "W", desc: "Jump to worst danger segment" },
  { keys: "U", desc: "Toggle unsafe 100 km/h braking overlay" },
  { keys: "H", desc: "Cycle headlights (Low / Yellow Fog / High)" },
  { keys: "C", desc: "Toggle clean HUD mode in 3D Cockpit" },
  { keys: "R", desc: "Open reaction-time reflex test in 3D" },
  { keys: "F", desc: "Toggle fullscreen simulation (Esc exits)" },
  { keys: "← / →", desc: "Step route scrubber (when focused)" },
];

function healthDot(status: string) {
  switch (status) {
    case "ok":
      return "#34A853";
    case "loading":
    case "fallback":
      return "#FBBC04";
    case "error":
      return "#EA4335";
    default:
      return "#5F6368";
  }
}

export function TopBar() {
  const {
    origin,
    destination,
    setOrigin,
    setDestination,
    setRoute,
    swapEndpoints,
    analyze,
    setAppStage,
    health,
    stage,
  } = useDrishtiStore(
    useShallow((s) => ({
      origin: s.origin,
      destination: s.destination,
      setOrigin: s.setOrigin,
      setDestination: s.setDestination,
      setRoute: s.setRoute,
      swapEndpoints: s.swapEndpoints,
      analyze: s.analyze,
      setAppStage: s.setAppStage,
      health: s.health,
      stage: s.stage,
    })),
  );
  const loading = useDrishtiStore(selectIsLoading);
  const [helpOpen, setHelpOpen] = useState(false);
  const [corridorsOpen, setCorridorsOpen] = useState(false);
  const helpRef = useRef<HTMLDivElement>(null);
  const corridorsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      const target = e.target as Node;
      if (helpOpen && !helpRef.current?.contains(target)) setHelpOpen(false);
      if (corridorsOpen && !corridorsRef.current?.contains(target)) setCorridorsOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setHelpOpen(false);
        setCorridorsOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [helpOpen, corridorsOpen]);

  const activePreset = ROUTE_PRESETS.find(
    (p) => p.origin.label === origin?.label && p.destination.label === destination?.label,
  );

  const hasError = Object.values(health).some((h) => h.status === "error");
  const statusColor = loading
    ? "#FBBC04"
    : stage === "error"
      ? "#EA4335"
      : stage === "done"
        ? hasError
          ? "#FBBC04"
          : "#34A853"
        : "#5F6368";

  const statusLabel = loading
    ? "Loading…"
    : stage === "error"
      ? "Pipeline error"
      : stage === "done"
        ? hasError
          ? "Partial live data"
          : "Live telemetry"
        : "Standby";

  return (
    <header className="pointer-events-auto absolute inset-x-0 top-0 z-40 flex h-16 items-center justify-between gap-3 border-b border-line bg-surface px-4">
      {/* Brand area: Compact, elegant, Home link */}
      <div className="flex shrink-0 items-center gap-3">
        <button
          type="button"
          onClick={() => setAppStage("landing")}
          title="Return to 3D Fog Landing"
          className="group flex items-center gap-2.5 rounded-xl px-2 py-1.5 transition-colors hover:bg-surface-2"
        >
          <div className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface-2 transition-colors group-hover:border-accent">
            <Eye size={16} className="text-accent transition-opacity group-hover:opacity-0" />
            <ArrowLeft
              size={15}
              className="absolute text-accent opacity-0 transition-opacity group-hover:opacity-100"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-base font-semibold tracking-tight text-ink">Drishti</span>
            <span
              className="h-2 w-2 rounded-full transition-transform group-hover:scale-125"
              style={{ background: statusColor }}
              title={`Status: ${statusLabel}`}
            />
          </div>
        </button>
      </div>

      {/* Unified Google Maps Navigation Capsule (Clean, single container) */}
      <div className="flex min-w-0 max-w-[620px] flex-1 items-center rounded-xl border border-line bg-surface-2 p-1 shadow-sm transition-colors focus-within:border-accent/70">
        <div className="flex min-w-0 flex-1 items-center">
          <PlaceInput
            inputId="topbar-origin"
            icon={<Navigation size={13} className="text-accent" />}
            placeholder="Origin"
            value={origin}
            onSelect={setOrigin}
            borderless
            className="min-w-[120px]"
          />
        </div>

        <button
          type="button"
          onClick={swapEndpoints}
          disabled={!origin && !destination}
          title="Swap origin and destination"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-surface-3 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ArrowLeftRight size={13} />
        </button>

        <div className="flex min-w-0 flex-1 items-center">
          <PlaceInput
            inputId="topbar-destination"
            icon={<MapPin size={13} className="text-warn" />}
            placeholder="Destination"
            value={destination}
            onSelect={setDestination}
            borderless
            className="min-w-[120px]"
          />
        </div>

        <button
          type="button"
          onClick={() => void analyze()}
          disabled={loading || !origin || !destination}
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-semibold text-surface transition-all hover:bg-[#AECBFA] disabled:cursor-not-allowed disabled:bg-surface-3 disabled:text-ink-3"
        >
          {loading ? <Loader2 size={13} className="animate-spin" /> : null}
          {loading ? "Analyzing…" : "Analyze"}
        </button>
      </div>

      {/* Right Controls: Single Corridors Menu + Help */}
      <div className="flex shrink-0 items-center gap-2">
        {/* Corridors Dropdown (Replaces 4 cluttering buttons with 1 elegant selector) */}
        <div ref={corridorsRef} className="relative">
          <button
            type="button"
            onClick={() => setCorridorsOpen((o) => !o)}
            aria-expanded={corridorsOpen}
            className={cn(
              "flex h-9 items-center gap-2 rounded-xl border px-3 text-xs font-medium transition-colors",
              activePreset
                ? "border-accent/50 bg-surface-2 text-ink"
                : "border-line bg-surface-2 text-ink-2 hover:bg-surface-3 hover:text-ink",
            )}
          >
            <Sparkles size={13} className="text-accent" />
            <span className="hidden sm:inline">
              {activePreset ? activePreset.label : "Corridors"}
            </span>
            <span className="sm:hidden">Corridors</span>
            <ChevronDown size={13} className={cn("transition-transform duration-200", corridorsOpen && "rotate-180")} />
          </button>

          {corridorsOpen && (
            <div className="absolute right-0 top-[calc(100%+6px)] z-50 w-[270px] rounded-xl border border-line bg-surface p-1.5 shadow-2xl">
              <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-3">
                Quick Highway Presets
              </div>
              <div className="space-y-0.5">
                {ROUTE_PRESETS.map((p) => {
                  const isSelected = activePreset?.id === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        setRoute(p.origin, p.destination, p.via);
                        setCorridorsOpen(false);
                        void useDrishtiStore.getState().analyze();
                      }}
                      className={cn(
                        "flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors",
                        isSelected
                          ? "bg-surface-3 font-semibold text-accent"
                          : "text-ink hover:bg-surface-2",
                      )}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 truncate">
                          <Route size={12} className="shrink-0 text-ink-3" />
                          <span>{p.label}</span>
                        </div>
                        <div className="ml-4 truncate text-[10px] text-ink-3">{p.highway}</div>
                      </div>
                      {isSelected && <Check size={14} className="shrink-0 text-accent" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Help / Keyboard shortcuts popover */}
        <div ref={helpRef} className="relative">
          <button
            type="button"
            onClick={() => setHelpOpen((o) => !o)}
            aria-expanded={helpOpen}
            aria-label="Keyboard shortcuts and live API status"
            title="Shortcuts & API status"
            className={cn(
              "flex h-9 w-9 items-center justify-center rounded-xl border border-line text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink",
              helpOpen ? "bg-surface-3 text-ink" : "bg-surface-2",
            )}
          >
            <HelpCircle size={15} />
          </button>

          {helpOpen && (
            <div className="absolute right-0 top-[calc(100%+6px)] z-50 w-[350px] rounded-xl border border-line bg-surface p-4 shadow-2xl">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-3">
                Keyboard Shortcuts
              </div>
              <ul className="mt-2.5 space-y-1.5">
                {SHORTCUTS.map((sc) => (
                  <li key={sc.keys} className="flex items-center justify-between gap-3 text-xs">
                    <span className="text-ink-2">{sc.desc}</span>
                    <kbd className="shrink-0 rounded border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-ink">
                      {sc.keys}
                    </kbd>
                  </li>
                ))}
              </ul>

              <div className="mt-4 border-t border-line pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-3">
                    Live Data Pipelines
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-2">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: statusColor }} />
                    {statusLabel}
                  </span>
                </div>
                <ul className="mt-2 space-y-1.5">
                  {(Object.keys(API_LABEL) as ApiName[]).map((k) => {
                    const h = health[k];
                    return (
                      <li key={k} className="flex items-start justify-between gap-2 text-[11px]">
                        <span className="flex items-center gap-1.5 text-ink">
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ background: healthDot(h.status) }}
                          />
                          {API_LABEL[k]}
                        </span>
                        <span className="truncate text-right text-ink-3" title={h.detail}>
                          {h.detail ?? h.status}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {!hasGoogleKey && (
                  <div className="mt-2.5 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-[10px] text-ink-2">
                    Running live on OSRM router + OpenFreeMap vector tiles.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
