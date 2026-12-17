import {
  ArrowLeft,
  ArrowLeftRight,
  Eye,
  HelpCircle,
  Loader2,
  MapPin,
  Navigation,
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
  const helpRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!helpOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (!helpRef.current?.contains(e.target as Node)) setHelpOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setHelpOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [helpOpen]);

  const activePreset = ROUTE_PRESETS.find(
    (p) => p.origin.label === origin?.label && p.destination.label === destination?.label,
  );

  const hasError = Object.values(health).some((h) => h.status === "error");
  const status = loading
    ? { color: "#FBBC04", label: "Loading…" }
    : stage === "error"
      ? { color: "#EA4335", label: "Pipeline error" }
      : stage === "done"
        ? hasError
          ? { color: "#FBBC04", label: "Partial data" }
          : { color: "#34A853", label: "Live data" }
        : { color: "#5F6368", label: "Standby" };

  return (
    <header className="pointer-events-auto absolute inset-x-0 top-0 z-40 flex h-16 items-center gap-3 border-b border-line bg-surface px-4">
      {/* Brand + subtle ← Home return button */}
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => setAppStage("landing")}
          title="Return to landing view"
          className="group flex items-center gap-2 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-surface-3"
        >
          <div className="relative flex h-8 w-8 items-center justify-center rounded-full border border-line bg-surface-2">
            <Eye size={16} className="text-accent transition-opacity group-hover:opacity-0" />
            <ArrowLeft
              size={15}
              className="absolute text-accent opacity-0 transition-opacity group-hover:opacity-100"
            />
          </div>
          <div className="leading-none">
            <span className="block text-base font-semibold text-ink">Drishti</span>
            <span className="mt-0.5 hidden text-[10px] text-ink-3 group-hover:text-accent sm:block">
              ← Home
            </span>
          </div>
        </button>

        <span
          className="hidden items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs text-ink-2 2xl:inline-flex"
          title="Open the ? menu for full live API pipeline status"
        >
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: status.color }} />
          {status.label}
        </span>
      </div>

      {/* Route search inputs (always synced when preset chips are clicked) */}
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <PlaceInput
          inputId="topbar-origin"
          icon={<Navigation size={14} />}
          placeholder="Origin"
          value={origin}
          onSelect={setOrigin}
          className="min-w-[160px] xl:min-w-[190px]"
        />
        <button
          type="button"
          onClick={swapEndpoints}
          disabled={!origin && !destination}
          title="Swap origin and destination"
          className="flex h-10 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-2 text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink disabled:cursor-not-allowed disabled:text-ink-3"
        >
          <ArrowLeftRight size={14} />
        </button>
        <PlaceInput
          inputId="topbar-destination"
          icon={<MapPin size={14} />}
          placeholder="Destination"
          value={destination}
          onSelect={setDestination}
          className="min-w-[160px] xl:min-w-[190px]"
        />
        <button
          type="button"
          onClick={() => void analyze()}
          disabled={loading || !origin || !destination}
          className="flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-sm font-semibold text-surface transition-colors hover:bg-[#AECBFA] disabled:cursor-not-allowed disabled:bg-surface-3 disabled:text-ink-3"
        >
          {loading && <Loader2 size={14} className="animate-spin" />}
          {loading ? "Loading…" : "Analyze"}
        </button>
      </div>

      {/* Single-row preset corridor chips */}
      <div className="hidden shrink-0 items-center gap-1.5 min-[1180px]:flex">
        {ROUTE_PRESETS.map((p, idx) => (
          <button
            key={p.id}
            type="button"
            title={`${p.label} (${p.highway})`}
            disabled={loading}
            onClick={() => {
              setRoute(p.origin, p.destination, p.via);
              void useDrishtiStore.getState().analyze();
            }}
            className={cn(
              "whitespace-nowrap rounded-full border px-2.5 py-1.5 text-xs transition-colors disabled:cursor-not-allowed disabled:text-ink-3",
              idx === 3 && "hidden min-[1340px]:inline-flex",
              activePreset?.id === p.id
                ? "border-accent/60 bg-surface-3 text-ink"
                : "border-line bg-surface-2 text-ink-2 hover:bg-surface-3 hover:text-ink",
            )}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Help / Keyboard shortcuts & Live API Health popover */}
      <div ref={helpRef} className="relative shrink-0">
        <button
          type="button"
          onClick={() => setHelpOpen((o) => !o)}
          aria-expanded={helpOpen}
          aria-label="Keyboard shortcuts and live API status"
          title="Keyboard shortcuts & API status"
          className={cn(
            "flex h-9 w-9 items-center justify-center rounded-full border border-line text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink",
            helpOpen ? "bg-surface-3 text-ink" : "bg-surface-2",
          )}
        >
          <HelpCircle size={16} />
        </button>

        {helpOpen && (
          <div className="absolute right-0 top-[calc(100%+8px)] z-50 w-[368px] rounded-xl border border-line bg-surface p-4 shadow-2xl">
            <div className="overline">Keyboard shortcuts</div>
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
                <span className="overline">Live data pipelines</span>
                <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-2">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: status.color }} />
                  {status.label}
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
                <div className="mt-2 rounded-md border border-line bg-surface-2 px-2.5 py-1.5 text-[10px] text-ink-2">
                  No Google Maps key set — running live on OSRM + OpenFreeMap vector tiles.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
