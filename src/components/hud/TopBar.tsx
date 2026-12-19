import {
  Activity,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  ChevronDown,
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
import { BloomLogo } from "@/components/hud/BloomLogo";
import { PlaceInput } from "@/components/hud/PlaceInput";
import { ShareLinkButton } from "@/components/hud/ShareLinkButton";
import { ROUTE_PRESETS } from "@/services/geocode";
import { hasGoogleKey } from "@/services/routing";
import { readSharedView, selectIsLoading, useDrishtiStore } from "@/store/useDrishtiStore";
import { cn } from "@/utils/cn";
import { makeShareUrl } from "@/utils/shareLinks";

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
  { keys: "H", desc: "Cycle headlights (Off / Low / Yellow Fog / High)" },
  { keys: "C", desc: "Toggle clean HUD mode in 3D Cockpit" },
  { keys: "R", desc: "Open reaction-time reflex test in 3D" },
  { keys: "F", desc: "Toggle fullscreen simulation (Esc exits)" },
  { keys: "← / →", desc: "Step route scrubber (when focused)" },
];

function healthDot(status: string) {
  switch (status) {
    case "ok":
      return "#B4B4B4";
    case "loading":
    case "fallback":
      return "#9E9E9E";
    case "error":
      return "#EEEEEE";
    default:
      return "#6E6E6E";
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
    enterCommand,
    health,
    stage,
    mobileSidebarOpen,
    toggleMobileSidebar,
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
      enterCommand: s.enterCommand,
      health: s.health,
      stage: s.stage,
      mobileSidebarOpen: s.mobileSidebarOpen,
      toggleMobileSidebar: s.toggleMobileSidebar,
    })),
  );
  const loading = useDrishtiStore(selectIsLoading);
  const shareable = useDrishtiStore((s) => Boolean(s.analyzedRoute || s.commandCockpitPoint));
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
    ? "#E6A259"
    : stage === "error"
      ? "#E5484D"
      : stage === "done"
        ? hasError
          ? "#E6A259"
          : "#34A853"
        : "#7D7362";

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
    <header className="pointer-events-auto absolute inset-x-0 top-0 z-40 flex flex-col gap-1.5 border-b border-line bg-surface px-2.5 py-2 lg:h-16 lg:flex-row lg:items-center lg:justify-between lg:gap-3 lg:px-4 lg:py-0">
      {/* Row 1 on mobile / Left+Right on desktop */}
      <div className="flex w-full items-center justify-between gap-2 lg:contents">
        {/* Brand area: Compact, elegant, Home link */}
        <div className="flex shrink-0 items-center gap-2 lg:order-1 lg:gap-3">
          <button
            type="button"
            onClick={() => setAppStage("landing")}
            title="Return to landing"
            className="group flex items-center gap-2 rounded-md px-1.5 py-1 transition-colors hover:bg-surface-2 lg:gap-2.5 lg:px-2 lg:py-1.5"
          >
            <div className="relative flex h-8 w-8 items-center justify-center rounded-sm border border-line bg-surface-2 transition-colors group-hover:border-accent lg:h-11 lg:w-11">
              <BloomLogo className="h-8 w-8 text-accent transition-opacity group-hover:opacity-0 lg:h-11 lg:w-11" />
              <ArrowLeft
                size={15}
                className="absolute text-accent opacity-0 transition-opacity group-hover:opacity-100"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="brand-title text-sm font-semibold text-ink lg:text-base">Bloom</span>
            </div>
          </button>
        </div>

        {/* Right Controls: Telemetry drawer (mobile) + NHAI Command + Corridors Menu + Help */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 lg:order-3">
          {shareable && !loading && (
            <ShareLinkButton
              label="Copy route or cockpit link"
              className="grid h-8 w-8 place-items-center rounded-sm border border-line bg-surface-2 text-ink-2 hover:bg-surface-3 hover:text-ink lg:h-9"
              getUrl={() => {
                const { analyzedRoute, commandCockpitPoint } = useDrishtiStore.getState();
                const view = readSharedView();
                if (commandCockpitPoint) return makeShareUrl(window.location.href, { kind: "command", point: commandCockpitPoint, cockpit: { ...view, tab: "cockpit" } });
                return analyzedRoute ? makeShareUrl(window.location.href, { kind: "route", route: analyzedRoute, view }) : window.location.href;
              }}
            />
          )}
          <button
            type="button"
            onClick={toggleMobileSidebar}
            aria-expanded={mobileSidebarOpen}
            title="Toggle telemetry panel"
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-sm border px-2.5 text-xs font-medium transition-colors lg:hidden",
              mobileSidebarOpen
                ? "border-accent bg-surface-3 text-ink"
                : "border-line bg-surface-2 text-ink-2 hover:bg-surface-3 hover:text-ink",
            )}
          >
            <Activity size={13} className="text-accent" />
            <span className="hidden sm:inline">Telemetry</span>
          </button>

          <button
            type="button"
            onClick={() => enterCommand()}
            title="Jump to All-India NHAI Highway Dashboard"
            className="flex h-8 items-center gap-1 rounded-sm border border-line bg-surface-2 px-2 text-[11px] font-medium text-ink-2 transition-colors hover:border-line-strong hover:bg-surface-3 hover:text-ink sm:px-3 sm:text-xs lg:h-9 lg:gap-1.5"
          >
            <span className="hidden sm:inline">NHAI Dashboard</span>
            <span className="sm:hidden">Dashboard</span>
            <ArrowUpRight size={13} aria-hidden="true" />
          </button>

          {/* Corridors Dropdown */}
          <div ref={corridorsRef} className="relative">
            <button
              type="button"
              onClick={() => setCorridorsOpen((o) => !o)}
              aria-expanded={corridorsOpen}
              className={cn(
                "flex h-8 items-center gap-1.5 rounded-md border px-2 text-[11px] font-medium transition-colors sm:gap-2 sm:px-3 sm:text-xs lg:h-9",
                activePreset
                  ? "border-line-strong bg-surface-2 text-ink"
                  : "border-line bg-surface-2 text-ink-2 hover:bg-surface-3 hover:text-ink",
              )}
            >
              <Sparkles size={13} className="text-accent" />
              <span className="hidden sm:inline">
                {activePreset ? activePreset.label : "Corridors"}
              </span>
              <span className="sm:hidden">Routes</span>
              <ChevronDown size={13} className={cn("transition-transform duration-200", corridorsOpen && "rotate-180")} />
            </button>

            {corridorsOpen && (
              <div className="absolute right-0 top-[calc(100%+6px)] z-50 w-[260px] max-w-[calc(100vw-1rem)] rounded-md border border-line bg-surface p-1.5 shadow-none sm:w-[270px]">
                <div className="overline px-2.5 py-1.5">
                  Quick highway presets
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
                          "flex w-full items-center justify-between rounded-sm px-2.5 py-2 text-left text-xs transition-colors",
                          isSelected
                            ? "bg-surface-3 font-semibold text-accent"
                            : "text-ink hover:bg-surface-2",
                        )}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 truncate">
                            <Route size={12} className="shrink-0 text-ink-2" />
                            <span>{p.label}</span>
                          </div>
                          <div className="ml-4 truncate text-[10px] text-ink-2">{p.highway}</div>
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
                "flex h-8 w-8 items-center justify-center rounded-md border border-line text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink lg:h-9 lg:w-9",
                helpOpen ? "bg-surface-3 text-ink" : "bg-surface-2",
              )}
            >
              <HelpCircle size={15} />
            </button>

            {helpOpen && (
              <div className="absolute right-0 top-[calc(100%+6px)] z-50 w-[min(350px,calc(100vw-1rem))] rounded-md border border-line bg-surface p-4 shadow-none">
              <div className="overline">
                Keyboard shortcuts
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
                  <span className="overline">
                    Live data pipelines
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
                        <span className="truncate text-right text-ink-2" title={h.detail}>
                          {h.detail ?? h.status}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {!hasGoogleKey && (
                  <div className="mt-2.5 rounded-sm border border-line bg-surface-2 px-2.5 py-1.5 text-[10px] text-ink-2">
                    Running live on OSRM router + OpenFreeMap vector tiles.
                  </div>
                )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Unified CAD Navigation Capsule (Row 2 on mobile, centered on lg+) */}
      <div className="cad-grid-bg flex w-full min-w-0 items-center rounded-sm border border-line-strong bg-surface-2 p-1 shadow-none transition-colors focus-within:border-accent lg:order-2 lg:max-w-[620px] lg:flex-1">
        <div className="flex min-w-0 flex-1 items-center">
          <PlaceInput
            inputId="topbar-origin"
            icon={<Navigation size={13} className="text-accent" />}
            placeholder="Origin"
            value={origin}
            onSelect={setOrigin}
            borderless
            className="min-w-0"
          />
        </div>

        <button
          type="button"
          onClick={swapEndpoints}
          disabled={!origin && !destination}
          title="Swap origin and destination"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ArrowLeftRight size={13} />
        </button>

        <div className="flex min-w-0 flex-1 items-center">
          <PlaceInput
            inputId="topbar-destination"
            icon={<MapPin size={13} className="text-ink-2" />}
            placeholder="Destination"
            value={destination}
            onSelect={setDestination}
            borderless
            className="min-w-0"
          />
        </div>

        <button
          type="button"
          onClick={() => void analyze()}
          disabled={loading || !origin || !destination}
          className="cad-hatch flex h-8 shrink-0 items-center gap-1.5 rounded-sm border border-[#9E8F76] bg-[#191612] px-2.5 text-xs font-semibold text-ink transition-all hover:border-accent hover:bg-surface-3 disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-3 disabled:text-ink-3 sm:px-3.5"
        >
          {loading ? <Loader2 size={13} className="animate-spin" /> : null}
          {loading ? "Analyzing…" : "Analyze"}
        </button>
      </div>
    </header>
  );
}
