import gsap from "gsap";
import { ArrowDown, ArrowRight, ArrowUpRight, Eye, Loader2, MapPin, Navigation, Route } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import type { HeadlightMode, RoutePreset } from "@/types";
import { PlaceInput } from "@/components/hud/PlaceInput";
import { LandingEditorial } from "@/components/landing/LandingEditorial";
import { LandingFogCanvas, type LandingMotionRef } from "@/components/landing/LandingFogCanvas";
import { ROUTE_PRESETS } from "@/services/geocode";
import { useDrishtiStore } from "@/store/useDrishtiStore";

export function LandingView() {
  const {
    origin,
    destination,
    analysis,
    landingAnchor,
    setOrigin,
    setDestination,
    setRoute,
    analyze,
    setAppStage,
    setActiveTab,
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
      analyze: s.analyze,
      setAppStage: s.setAppStage,
      setActiveTab: s.setActiveTab,
      loadLandingAnchor: s.loadLandingAnchor,
    })),
  );

  const [departing, setDeparting] = useState(false);
  const [activeStage, setActiveStage] = useState<0 | 1 | 2>(0);
  const [fogHeadlight, setFogHeadlight] = useState<Exclude<HeadlightMode, "off">>("low");
  const rootRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const section1Ref = useRef<HTMLElement>(null);
  const section1CardsRef = useRef<HTMLDivElement>(null);
  const section2Ref = useRef<HTMLElement>(null);
  const badgeRef = useRef<HTMLDivElement>(null);
  const headlineRef = useRef<HTMLHeadingElement>(null);
  const subtitleRef = useRef<HTMLParagraphElement>(null);
  const commandRef = useRef<HTMLFormElement>(null);
  const presetsRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);
  const presetTimerRef = useRef<number | null>(null);
  const motionRef = useRef<LandingMotionRef>({
    pointerX: 0,
    pointerY: 0,
    dive: 0,
    routeProgress: 0,
    scrollProgress: 0,
    fogHeadlightMode: "low",
  });

  useEffect(() => {
    void loadLandingAnchor();
  }, [loadLandingAnchor]);

  useEffect(() => {
    motionRef.current.fogHeadlightMode = fogHeadlight;
  }, [fogHeadlight]);

  useEffect(() => () => {
    timelineRef.current?.kill();
    if (presetTimerRef.current !== null) window.clearTimeout(presetTimerRef.current);
  }, []);

  const handleScroll = () => {
    const el = rootRef.current;
    if (!el) return;
    const vh = Math.max(1, window.innerHeight);
    const headlineBottom = headlineRef.current?.getBoundingClientRect().bottom ?? vh * 0.5;
    const cards1Rect = section1CardsRef.current?.getBoundingClientRect();

    let sp = 0;
    if (headlineBottom > 64) {
      // Hero still visible: keep sp inside [0, 0.52] so city fades out before the car enters
      const heroLeave = Math.min(1, Math.max(0, el.scrollTop / (vh * 0.55)));
      sp = heroLeave * 0.52;
    } else if (!cards1Rect || cards1Rect.bottom > vh * 0.06) {
      // Stopping-Distance Physics cards are on screen (or approaching): show ONLY the big 3D car (sp -> 1.0)
      const sec1Top = section1Ref.current?.getBoundingClientRect().top ?? 0;
      const enterT = Math.min(1, Math.max(0, (vh * 0.65 - sec1Top) / (vh * 0.55)));
      sp = 0.55 + enterT * 0.45;
    } else {
      // User has scrolled past the Stopping-Distance Physics cards: minimize car & reveal 3D fog (1.0 -> 2.0)
      const pastPx = vh * 0.06 - cards1Rect.bottom;
      const fogT = Math.min(1.05, Math.max(0, pastPx / (vh * 0.48)));
      sp = 1.0 + fogT;
    }

    motionRef.current.scrollProgress = sp;
    const nextStage: 0 | 1 | 2 = sp < 0.58 ? 0 : sp < 1.32 ? 1 : 2;
    setActiveStage((prev) => (prev === nextStage ? prev : nextStage));
  };

  const launchWithTransition = (startAnalysis: boolean) => {
    if (departing) return;
    setDeparting(true);
    setActiveTab("map");
    if (startAnalysis) void analyze();

    const exitNodes = [badgeRef.current, headlineRef.current, subtitleRef.current, commandRef.current, presetsRef.current].filter(Boolean);
    timelineRef.current = gsap.timeline({ defaults: { ease: "power3.inOut" } })
      .to(exitNodes, { y: -24, opacity: 0, duration: 0.35, stagger: 0.035 }, 0)
      .to(motionRef.current, { routeProgress: 1.2, dive: 1, duration: 0.7 }, 0.15)
      .call(() => setAppStage("workspace"), [], 0.65)
      .to(rootRef.current, { opacity: 0, duration: 0.45 }, 0.65);
  };

  const handlePreset = (preset: RoutePreset) => {
    if (departing) return;
    setRoute(preset.origin, preset.destination, preset.via);
    // Let PlaceInput show the selected cities before the hero exits.
    presetTimerRef.current = window.setTimeout(() => launchWithTransition(true), 60);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!origin || !destination || departing) return;
    launchWithTransition(true);
  };

  const scrollToSection = (target: HTMLElement | null) => {
    if (!rootRef.current || !target) return;
    rootRef.current.scrollTo({ top: target.offsetTop, behavior: "smooth" });
  };

  const live = landingAnchor.status === "ok" || landingAnchor.status === "partial";
  const visibility = landingAnchor.visibility === null
    ? null
    : landingAnchor.visibility >= 1000
      ? `${(landingAnchor.visibility / 1000).toFixed(1)} km`
      : `${Math.round(landingAnchor.visibility)} m`;

  return (
    <div
      ref={rootRef}
      onScroll={handleScroll}
      onPointerMove={(event) => {
        motionRef.current.pointerX = (event.clientX / window.innerWidth) * 2 - 1;
        motionRef.current.pointerY = (event.clientY / window.innerHeight) * 2 - 1;
      }}
      className="architectural-grid hud-scroll relative h-screen w-screen overflow-y-auto overflow-x-hidden bg-canvas font-sans text-ink select-none"
    >
      {/* Sticky full-viewport 3D stage (City -> Blueprint Car -> Minimized Car + Fog Flow) */}
      <div className="sticky top-0 z-0 h-screen w-full">
        <LandingFogCanvas motionRef={motionRef} showOrbitControls={activeStage >= 1} />
      </div>

      {/* Fixed Top Bar */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-30 h-16 border-b border-[#1E1E22] bg-[#0C0C0D]">
        <div className="mx-auto flex h-full w-full max-w-[1180px] items-center justify-between px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Eye size={22} strokeWidth={1.5} className="shrink-0 text-ink" aria-hidden="true" />
            <span className="brand-title shrink-0 text-lg font-medium text-ink">Drishti</span>
            <div className="ml-2 flex min-w-0 items-center gap-2 rounded-sm border border-line bg-surface-2 px-2.5 py-1 text-[11px] text-ink-2">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: live ? "#34A853" : "#5E5E66" }} />
              <span className="whitespace-nowrap">{live ? "Live telemetry" : landingAnchor.status === "loading" ? "Connecting telemetry" : "Telemetry unavailable"}</span>
              {live && visibility && landingAnchor.pm2_5 !== null && (
                <span className="hidden whitespace-nowrap border-l border-line pl-2 font-mono tnum text-ink lg:inline">
                  {visibility} vis · {landingAnchor.pm2_5.toFixed(0)} PM2.5
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={departing}
            onClick={() => launchWithTransition(false)}
            className="pointer-events-auto flex h-9 shrink-0 items-center gap-2 rounded-sm border border-[#2A2A2E] bg-surface px-3 text-xs font-medium text-ink transition-colors hover:bg-surface-3 disabled:cursor-not-allowed disabled:opacity-50"
            title={analysis ? "Open active route map" : "Open route map"}
          >
            Open map <ArrowUpRight size={14} aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Scroll Content overlaid cleanly over the sticky 3D stage */}
      <div className="pointer-events-none relative z-20 -mt-[100vh]">
        {/* Section 0: 100vh Hero (unchanged layout; Analyze route jumps straight to map) */}
        <main
          ref={heroRef}
          className="pointer-events-none relative flex h-screen items-end px-6 pb-8 pt-24 sm:px-8 md:pb-[7vh]"
        >
          <div className="mx-auto w-full max-w-[1180px]">
            <div
              ref={badgeRef}
              className="mb-6 inline-flex max-w-full items-center gap-2 rounded-sm border border-[#463018] bg-[#21180F] px-3 py-1.5 font-mono tnum text-[11px] font-medium uppercase tracking-[0.08em] text-[#E6A259]"
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#E6A259]" />
              <span>Real-time highway telemetry · live from North India</span>
            </div>

            <h1
              ref={headlineRef}
              className="font-display max-w-[850px] text-[clamp(3.5rem,6.7vw,7rem)] leading-[1.02] tracking-[-0.035em] text-[#F2F2F2]"
            >
              <span className="block">Leave no route</span>{" "}
              <span className="block">to chance.</span>
            </h1>
            <p ref={subtitleRef} className="mt-5 max-w-[710px] text-base leading-relaxed text-[#A8A8B0] md:text-lg">
              Drishti is an autonomous visibility &amp; collision-risk engine: it maps your entire highway route,
              evaluates ground-level smog &amp; hazard parameters, and drafts the safest path forward.
            </p>

            <form
              ref={commandRef}
              onSubmit={handleSubmit}
              className="pointer-events-auto mt-8 grid grid-cols-1 items-end gap-2 rounded-md border border-line bg-surface p-2.5 md:grid-cols-[minmax(0,1fr)_32px_minmax(0,1fr)_auto]"
            >
              <div className="min-w-0">
                <label htmlFor="landing-origin" className="mb-1.5 block px-1 text-[11px] text-ink-2">Origin / Source</label>
                <PlaceInput
                  inputId="landing-origin"
                  icon={<Navigation size={15} />}
                  placeholder="New Delhi"
                  value={origin}
                  onSelect={setOrigin}
                  size="md"
                  className="!min-w-0"
                />
              </div>
              <ArrowRight size={20} className="mx-auto mb-3 hidden text-ink-2 md:block" aria-hidden="true" />
              <div className="min-w-0">
                <label htmlFor="landing-destination" className="mb-1.5 block px-1 text-[11px] text-ink-2">Destination</label>
                <PlaceInput
                  inputId="landing-destination"
                  icon={<MapPin size={15} />}
                  placeholder="Agra or Amritsar"
                  value={destination}
                  onSelect={setDestination}
                  size="md"
                  className="!min-w-0"
                />
              </div>
              <button
                type="submit"
                disabled={!origin || !destination || departing}
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-sm bg-accent px-6 text-sm font-medium whitespace-nowrap text-canvas transition-colors hover:bg-accent-hover disabled:cursor-not-allowed md:mb-0"
              >
                {departing ? <Loader2 size={16} className="animate-spin" /> : null}
                {departing ? "Analyzing route" : "Analyze route"}
                {!departing && <ArrowUpRight size={17} aria-hidden="true" />}
              </button>
            </form>

            <div ref={presetsRef} className="pointer-events-auto mt-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-1 font-mono text-[10px] text-ink-2">Quick corridors</span>
                {ROUTE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={departing}
                    onClick={() => handlePreset(preset)}
                    className="inline-flex items-center gap-1.5 rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[11px] text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Route size={11} aria-hidden="true" />
                    {preset.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => scrollToSection(section1Ref.current)}
                className="inline-flex items-center gap-1.5 rounded-sm border border-line bg-surface px-2.5 py-1.5 font-mono text-[10px] text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink"
              >
                <span>Physics &amp; engine breakdown</span>
                <ArrowDown size={11} />
              </button>
            </div>
          </div>
        </main>

        {/* Below-the-fold sections: Car Stopping Physics + Atmospheric Fog & Headlights */}
        <LandingEditorial
          section1Ref={section1Ref}
          section1CardsRef={section1CardsRef}
          section2Ref={section2Ref}
          activeStage={activeStage}
          headlightMode={fogHeadlight}
          onSelectHeadlight={setFogHeadlight}
          onScrollTop={() => rootRef.current?.scrollTo({ top: 0, behavior: "smooth" })}
        />
      </div>
    </div>
  );
}
