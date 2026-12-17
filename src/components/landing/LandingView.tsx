import gsap from "gsap";
import { ArrowLeftRight, ArrowRight, Eye, Loader2, MapPin, Navigation, RefreshCw, Route, Wind } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import type { RoutePreset } from "@/types";
import { PlaceInput } from "@/components/hud/PlaceInput";
import { LandingFogCanvas, type LandingMotionRef } from "@/components/landing/LandingFogCanvas";
import { ROUTE_PRESETS } from "@/services/geocode";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import { COLOR_MODERATE, COLOR_SAFE, COLOR_SEVERE } from "@/utils/physics";

function visColor(v: number) {
  if (v < 250) return COLOR_SEVERE;
  if (v < 1200) return COLOR_MODERATE;
  return COLOR_SAFE;
}

function pmColor(pm: number) {
  if (pm >= 250) return COLOR_SEVERE;
  if (pm >= 100) return COLOR_MODERATE;
  return COLOR_SAFE;
}

export function LandingView() {
  const {
    origin,
    destination,
    analysis,
    landingAnchor,
    setOrigin,
    setDestination,
    setRoute,
    swapEndpoints,
    analyze,
    setAppStage,
    loadLandingAnchor,
  } = useDrishtiStore(
    useShallow((s) => ({
      origin: s.origin,
      destination: s.destination,
      analysis: s.analysis,
      landingAnchor: s.landingAnchor,
      setOrigin: s.setOrigin,
      setDestination: s.setDestination,
      setRoute: s.setRoute,
      swapEndpoints: s.swapEndpoints,
      analyze: s.analyze,
      setAppStage: s.setAppStage,
      loadLandingAnchor: s.loadLandingAnchor,
    })),
  );

  const [departing, setDeparting] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const motionRef = useRef<LandingMotionRef>({
    pointerX: 0,
    pointerY: 0,
    depart: 0,
    speedMult: 1,
  });

  // Calibrate fog density & tint from live Open-Meteo telemetry on mount
  useEffect(() => {
    void loadLandingAnchor();
  }, [loadLandingAnchor]);

  // Crisp entrance animation for the command card
  useEffect(() => {
    if (!cardRef.current) return;
    gsap.fromTo(
      cardRef.current,
      { y: 18, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.65, ease: "power3.out" },
    );
  }, []);

  // GSAP Fog-Parting transition: accelerate 3D camera forward, lift/fade overlay, reveal workspace
  const launchWithTransition = (startAnalysis: boolean) => {
    if (departing) return;
    setDeparting(true);
    if (startAnalysis) {
      void analyze();
    }
    const tl = gsap.timeline({
      onComplete: () => {
        setAppStage("workspace");
      },
    });
    tl.to(motionRef.current, { speedMult: 5.5, depart: 1, duration: 0.85, ease: "power3.in" }, 0)
      .to(
        [cardRef.current, footerRef.current],
        { y: -20, opacity: 0, duration: 0.42, ease: "power2.in" },
        0,
      )
      .to(rootRef.current, { opacity: 0, duration: 0.34, ease: "power2.inOut" }, 0.52);
  };

  const handlePreset = (p: RoutePreset) => {
    if (departing) return;
    setRoute(p.origin, p.destination, p.via);
    // Brief micro-tick so inputs visibly reflect the populated corridor before parting the fog
    window.setTimeout(() => launchWithTransition(true), 60);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!origin || !destination || departing) return;
    launchWithTransition(true);
  };

  const anchorColors = [
    landingAnchor.visibility !== null ? visColor(landingAnchor.visibility) : null,
    landingAnchor.pm2_5 !== null ? pmColor(landingAnchor.pm2_5) : null,
  ];
  const tickerDot = anchorColors.includes(COLOR_SEVERE)
    ? COLOR_SEVERE
    : anchorColors.includes(COLOR_MODERATE)
      ? COLOR_MODERATE
      : anchorColors.includes(COLOR_SAFE)
        ? COLOR_SAFE
        : "#9E9E9E";

  return (
    <div
      ref={rootRef}
      onPointerMove={(e) => {
        motionRef.current.pointerX = (e.clientX / window.innerWidth) * 2 - 1;
        motionRef.current.pointerY = (e.clientY / window.innerHeight) * 2 - 1;
      }}
      className="relative h-screen w-screen overflow-hidden bg-canvas font-sans text-ink select-none"
    >
      <LandingFogCanvas anchor={landingAnchor} motionRef={motionRef} />

      {/* Top minimal utility bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex h-16 items-center justify-between px-6">
        <div className="pointer-events-auto flex items-center gap-2.5 rounded-full border border-line bg-surface px-3.5 py-1.5">
          <Eye size={15} className="text-accent" />
          <span className="text-sm font-semibold text-ink">Drishti</span>
          <span className="text-xs text-ink-2">·</span>
          <span className="text-xs text-ink-2">North India Highway Network</span>
        </div>

        {analysis && (
          <button
            type="button"
            disabled={departing}
            onClick={() => launchWithTransition(false)}
            className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface-3"
          >
            Return to active route
            <ArrowRight size={13} className="text-accent" />
          </button>
        )}
      </div>

      {/* Centered Solid Material Dark Command Card */}
      <main className="relative z-20 flex h-full w-full items-center justify-center px-4">
        <div
          ref={cardRef}
          className="w-full max-w-[680px] rounded-2xl border border-line bg-surface p-7 shadow-none"
        >
          {/* Live Corridor Ticker */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-line bg-surface-2 px-3 py-1 text-xs">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: tickerDot }} />
              <span className="font-medium text-ink">Live Yamuna Expy</span>
              <span className="text-ink-2">·</span>
              {landingAnchor.status === "loading" ? (
                <span className="inline-flex items-center gap-1.5 text-ink-2">
                  <Loader2 size={11} className="animate-spin" />
                  Calibrating Open-Meteo…
                </span>
              ) : landingAnchor.status === "error" ? (
                <span className="text-ink-2">Live anchor unreachable</span>
              ) : (
                <span className="flex flex-wrap items-center gap-2 text-ink-2">
                  <span>
                    Visibility:{" "}
                    {landingAnchor.visibility !== null ? (
                      <strong
                        className="font-mono tnum font-medium"
                        style={{ color: visColor(landingAnchor.visibility) }}
                      >
                        {landingAnchor.visibility >= 1000
                          ? `${(landingAnchor.visibility / 1000).toFixed(1)} km`
                          : `${Math.round(landingAnchor.visibility)} m`}
                      </strong>
                    ) : (
                      <span className="text-ink-2">Unavailable</span>
                    )}
                  </span>
                  <span className="text-ink-2">·</span>
                  <span>
                    PM2.5:{" "}
                    {landingAnchor.pm2_5 !== null ? (
                      <strong
                        className="font-mono tnum font-medium"
                        style={{ color: pmColor(landingAnchor.pm2_5) }}
                      >
                        {landingAnchor.pm2_5.toFixed(0)} µg/m³
                      </strong>
                    ) : (
                      <span className="text-ink-2">Unavailable</span>
                    )}
                  </span>
                </span>
              )}
            </div>

            {landingAnchor.status !== "loading" && (
              <button
                type="button"
                onClick={() => void loadLandingAnchor()}
                title="Refresh live Yamuna Expressway calibration (28.4595, 77.5020)"
                className="flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2.5 py-1 text-[11px] text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink"
              >
                <RefreshCw size={11} />
                Refresh
              </button>
            )}
          </div>

          {/* Brand header */}
          <div className="mt-5 flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-surface-2">
              <Eye size={22} className="text-accent" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold text-ink">Drishti</h1>
              <p className="mt-1 text-sm leading-relaxed text-ink-2">
                Real-time smog visibility, braking physics, and highway risk telemetry for North India.
              </p>
            </div>
          </div>

          {/* Google-style Route Search Box */}
          <form onSubmit={handleSubmit} className="mt-6 space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <PlaceInput
                inputId="landing-origin"
                icon={<Navigation size={15} />}
                placeholder="Choose starting point"
                value={origin}
                onSelect={setOrigin}
                size="md"
              />
              <button
                type="button"
                onClick={swapEndpoints}
                disabled={!origin && !destination}
                title="Swap origin and destination"
                className="flex h-11 w-11 shrink-0 items-center justify-center self-center rounded-lg border border-line bg-surface-2 text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink disabled:cursor-not-allowed disabled:text-ink-3"
              >
                <ArrowLeftRight size={15} />
              </button>
              <PlaceInput
                inputId="landing-destination"
                icon={<MapPin size={15} />}
                placeholder="Choose destination"
                value={destination}
                onSelect={setDestination}
                size="md"
              />
            </div>

            <button
              type="submit"
              disabled={!origin || !destination || departing}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-accent px-5 text-sm font-semibold text-canvas transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:bg-surface-3 disabled:text-ink-3"
            >
              {departing ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  Entering corridor…
                </>
              ) : (
                <>
                  Analyze route
                  <ArrowRight size={16} />
                </>
              )}
            </button>
          </form>

          {/* Quick Corridor Chips */}
          <div className="mt-5 border-t border-line pt-4">
            <div className="overline mb-2.5">Quick highway corridors</div>
            <div className="flex flex-wrap gap-2">
              {ROUTE_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={departing}
                  onClick={() => handlePreset(p)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface-2 px-3.5 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface-3 disabled:cursor-not-allowed disabled:text-ink-3"
                >
                  <Route size={12} className="text-accent" />
                  <span>{p.shortLabel ?? p.label}</span>
                  {!p.shortLabel && <span className="text-ink-2">({p.highway})</span>}
                </button>
              ))}
            </div>
          </div>

          {/* Grounded live source note */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-2">
            <span className="inline-flex items-center gap-1.5">
              <Wind size={12} />
              Live Open-Meteo Weather &amp; CAMS Air Quality · OpenStreetMap · MoRTH blackspots
            </span>
            <span className="font-mono tnum">28.4595°N, 77.5020°E</span>
          </div>
        </div>
      </main>

      {/* Subtle bottom cue */}
      <div
        ref={footerRef}
        className="pointer-events-none absolute inset-x-0 bottom-5 z-20 flex justify-center px-4"
      >
        <div className="rounded-full border border-line bg-surface px-3.5 py-1 text-xs text-ink-2">
          Move your cursor to part the smog — headlights cut through where you point
        </div>
      </div>
    </div>
  );
}
