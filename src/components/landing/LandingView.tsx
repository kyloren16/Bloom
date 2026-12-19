import gsap from "gsap";
import { ArrowDown, ArrowUpRight, ChevronsRight, Loader2, MapPin, Navigation, Route } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import type { HeadlightMode, RoutePreset, VehicleClass } from "@/types";
import { BloomLogo } from "@/components/hud/BloomLogo";
import { PlaceInput } from "@/components/hud/PlaceInput";
import { LandingEditorial } from "@/components/landing/LandingEditorial";
import { LandingFogCanvas, type LandingMotionRef, type LandingStage } from "@/components/landing/LandingFogCanvas";
import { ROUTE_PRESETS } from "@/services/geocode";
import { useDrishtiStore } from "@/store/useDrishtiStore";

export function LandingView() {
  const {
    appStage,
    origin,
    destination,
    analysis,
    setOrigin,
    setDestination,
    setRoute,
    analyze,
    setAppStage,
    enterCommand,
    setActiveTab,
    loadLandingAnchor,
  } = useDrishtiStore(
    useShallow((s) => ({
      appStage: s.appStage,
      origin: s.origin,
      destination: s.destination,
      analysis: s.analysis,
      setOrigin: s.setOrigin,
      setDestination: s.setDestination,
      setRoute: s.setRoute,
      analyze: s.analyze,
      setAppStage: s.setAppStage,
      enterCommand: s.enterCommand,
      setActiveTab: s.setActiveTab,
      loadLandingAnchor: s.loadLandingAnchor,
    })),
  );

  const [departing, setDeparting] = useState(false);
  const [activeStage, setActiveStage] = useState<LandingStage>(0);
  const [vehicleClass, setVehicleClass] = useState<VehicleClass>("hatchback");
  const [fogHeadlight, setFogHeadlight] = useState<Exclude<HeadlightMode, "off">>("low");
  const rootRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const section1Ref = useRef<HTMLElement>(null);
  const section1CardsRef = useRef<HTMLDivElement>(null);
  const section2Ref = useRef<HTMLElement>(null);
  const badgeRef = useRef<HTMLDivElement>(null);
  const headlineRef = useRef<HTMLDivElement>(null);
  const heroContentRef = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    let frame = 0;
    let height = 1;
    let headlineBottom = 0;
    let sectionTop = 0;
    let cardsTop = Infinity;
    let cardsBottom = Infinity;
    const clampUnit = (value: number) => Math.min(1, Math.max(0, value));

    const update = () => {
      frame = 0;
      const scrollTop = el.scrollTop;
      let progress: number;
      if (headlineBottom - scrollTop > 64) {
        progress = clampUnit(scrollTop / (height * 0.55)) * 0.52;
      } else if (cardsBottom - scrollTop > height * 0.45) {
        progress = 0.55 + clampUnit((height * 0.65 - sectionTop + scrollTop) / (height * 0.55)) * 0.45;
      } else {
        const pastCards = height * 0.45 - cardsBottom + scrollTop;
        progress = 1 + Math.min(1.05, pastCards / (height * 0.42));
      }
      motionRef.current.blueprintRoom = clampUnit((cardsTop - scrollTop) / height);
      motionRef.current.scrollProgress = progress;
      motionRef.current.wake?.();
    };

    const scheduleUpdate = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    const measure = () => {
      height = Math.max(1, el.clientHeight);
      const origin = el.getBoundingClientRect().top - el.scrollTop;
      headlineBottom = (headlineRef.current?.getBoundingClientRect().bottom ?? height * 0.5) - origin;
      sectionTop = (section1Ref.current?.getBoundingClientRect().top ?? 0) - origin;
      cardsTop = (section1CardsRef.current?.firstElementChild?.getBoundingClientRect().top ?? Infinity) - origin;
      cardsBottom = (section1CardsRef.current?.getBoundingClientRect().bottom ?? Infinity) - origin;
      scheduleUpdate();
    };

    const observer = new ResizeObserver(measure);
    for (const node of [el, heroRef.current, heroContentRef.current, headlineRef.current, section1Ref.current, section1CardsRef.current]) {
      if (node) observer.observe(node);
    }
    el.addEventListener("scroll", scheduleUpdate, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", scheduleUpdate);
      window.cancelAnimationFrame(frame);
    };
  }, []);

  const selectVehicle = (vehicle: VehicleClass) => {
    setVehicleClass(vehicle);
    const root = rootRef.current;
    const panel = section1CardsRef.current?.firstElementChild;
    if (!root || !panel) return;
    // Reveal the blueprint if the user has scrolled the panel over the model.
    const clearance = panel.getBoundingClientRect().top - root.getBoundingClientRect().top;
    const target = root.clientHeight * .42;
    if (clearance < target - 2) {
      root.scrollBy({
        top: clearance - target,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      });
    }
    motionRef.current.wake?.();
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

  return (
    <div
      ref={rootRef}
      onPointerMove={(event) => {
        motionRef.current.pointerX = (event.clientX / window.innerWidth) * 2 - 1;
        motionRef.current.pointerY = (event.clientY / window.innerHeight) * 2 - 1;
      }}
      className="architectural-grid hud-scroll relative h-screen w-screen overflow-y-auto overflow-x-hidden bg-canvas font-sans text-ink select-none"
    >
      {/* Sticky full-viewport 3D stage (City -> Blueprint Car -> Minimized Car + Fog Flow) */}
      <div className="sticky top-0 z-0 h-screen w-full">
        <LandingFogCanvas
          vehicleClass={vehicleClass}
          motionRef={motionRef}
          showOrbitControls={activeStage >= 1}
          paused={appStage !== "landing"}
          onStageChange={setActiveStage}
        />
      </div>

      {/* Fixed Top Bar */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-30 h-14 border-b border-[#2A2620] bg-[#0D0C0B]/95 sm:h-16">
        <div className="mx-auto flex h-full w-full max-w-[1180px] items-center justify-between gap-2 px-4 sm:px-8">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <BloomLogo className="h-9 w-9 shrink-0 drop-shadow-[0_0_12px_rgba(247,213,139,0.45)] sm:h-11 sm:w-11" />
            <span className="brand-title shrink-0 text-lg font-semibold tracking-tight text-[#F3EDE0] sm:text-xl">Bloom</span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5">
            <button
              type="button"
              disabled={departing}
              onClick={() => enterCommand()}
              className="pointer-events-auto flex h-8 shrink-0 items-center gap-1 rounded-sm border border-[#2E2E32] bg-[#141416] px-2.5 py-1 text-[11px] font-medium text-[#EDEDED] transition-colors hover:bg-[#1E1E22] disabled:cursor-not-allowed disabled:opacity-50 sm:h-9 sm:gap-1.5 sm:px-3.5 sm:py-1.5 sm:text-xs"
              title="Open All-India NHAI Highway Dashboard"
            >
              <span className="hidden sm:inline">NHAI Dashboard</span>
              <span className="sm:hidden">Dashboard</span>
              <ArrowUpRight size={13} aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={departing}
              onClick={() => launchWithTransition(false)}
              className="pointer-events-auto flex h-8 shrink-0 items-center gap-1.5 rounded-sm border border-[#5D5344] bg-[#141210] px-2.5 text-[11px] font-medium text-[#F3EDE0] transition-colors hover:border-[#9E8F76] hover:bg-[#1F1C18] disabled:cursor-not-allowed disabled:opacity-50 sm:h-9 sm:gap-2 sm:px-3.5 sm:text-xs"
              title={analysis ? "Open active route map" : "Open route map"}
            >
              <span className="hidden sm:inline">Open map</span>
              <span className="sm:hidden">Map</span>
              <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Scroll Content overlaid cleanly over the sticky 3D stage */}
      <div className="pointer-events-none relative z-20 -mt-[100vh]">
        {/* Section 0: 100vh Hero (unchanged layout; Analyze route jumps straight to map) */}
        <main
          ref={heroRef}
          className="pointer-events-none relative flex min-h-screen items-end px-4 pb-6 pt-20 sm:px-8 sm:pb-8 sm:pt-24 md:pb-[7vh]"
        >
          <div ref={heroContentRef} className="mx-auto w-full max-w-[1180px]">
            <div ref={headlineRef} className="flex items-center gap-3 sm:gap-6">
              <BloomLogo className="h-12 w-12 shrink-0 text-[#E8DEC8] drop-shadow-[0_0_20px_rgba(247,213,139,0.28)] sm:h-24 sm:w-24" />
              <h1 className="font-display max-w-[850px] text-[clamp(2.25rem,8.5vw,7rem)] leading-[1.02] tracking-[-0.035em] text-[#F4EFE4]">
                <span className="block">Leave no route</span>{" "}
                <span className="block">to chance.</span>
              </h1>
            </div>
            <p ref={subtitleRef} className="mt-3 max-w-[710px] text-sm leading-relaxed text-[#C2B9A8] sm:mt-5 sm:text-base md:text-lg">
              Bloom is an autonomous visibility &amp; collision-risk engine: it maps your entire highway route,
              evaluates ground-level smog &amp; hazard parameters, and drafts the safest path forward.
            </p>

            <form
              ref={commandRef}
              onSubmit={handleSubmit}
              className="pointer-events-auto relative mt-5 grid grid-cols-1 items-end gap-2 rounded-sm border border-[#453E33] bg-[#0F0E0C]/92 p-2.5 sm:mt-8 sm:gap-2.5 sm:p-3 md:grid-cols-[minmax(0,1fr)_36px_minmax(0,1fr)_auto]"
            >
              {/* CAD Corner Brackets */}
              <span className="pointer-events-none absolute -left-px -top-px h-2.5 w-2.5 border-l-2 border-t-2 border-[#B9AA8B]" />
              <span className="pointer-events-none absolute -right-px -top-px h-2.5 w-2.5 border-r-2 border-t-2 border-[#B9AA8B]" />
              <span className="pointer-events-none absolute -bottom-px -left-px h-2.5 w-2.5 border-b-2 border-l-2 border-[#B9AA8B]" />
              <span className="pointer-events-none absolute -bottom-px -right-px h-2.5 w-2.5 border-b-2 border-r-2 border-[#B9AA8B]" />

              <div className="min-w-0">
                <label htmlFor="landing-origin" className="mb-1.5 block px-1 font-mono text-[10px] text-[#9E9380]">Origin / Source</label>
                <PlaceInput
                  inputId="landing-origin"
                  icon={<Navigation size={15} className="text-[#B9AA8B]" />}
                  placeholder=""
                  value={origin}
                  onSelect={setOrigin}
                  size="md"
                  blueprint
                  className="!min-w-0"
                />
              </div>
              <ChevronsRight size={20} className="mx-auto mb-3 hidden text-[#9E9380] md:block" aria-hidden="true" />
              <div className="min-w-0">
                <label htmlFor="landing-destination" className="mb-1.5 block px-1 font-mono text-[10px] text-[#9E9380]">Destination</label>
                <PlaceInput
                  inputId="landing-destination"
                  icon={<MapPin size={15} className="text-[#B9AA8B]" />}
                  placeholder=""
                  value={destination}
                  onSelect={setDestination}
                  size="md"
                  blueprint
                  className="!min-w-0"
                />
              </div>
              <button
                type="submit"
                disabled={!origin || !destination || departing}
                style={{
                  backgroundImage:
                    "repeating-linear-gradient(-45deg, rgba(232,222,200,0.06) 0, rgba(232,222,200,0.06) 1px, transparent 1px, transparent 6px)",
                }}
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-sm border border-[#9E8F76] bg-[#191612] px-6 text-sm font-medium whitespace-nowrap text-[#F4EFE4] transition-colors hover:border-[#E8DEC8] hover:bg-[#24201A] disabled:cursor-not-allowed disabled:opacity-50 md:mb-0"
              >
                {departing ? <Loader2 size={16} className="animate-spin" /> : null}
                {departing ? "Analyzing route" : "Analyze route"}
                {!departing && <ArrowUpRight size={17} aria-hidden="true" />}
              </button>
            </form>

            <div ref={presetsRef} className="pointer-events-auto mt-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-1 font-mono text-[10px] text-[#9E9380]">Quick corridors</span>
                {ROUTE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={departing}
                    onClick={() => handlePreset(preset)}
                    className="inline-flex items-center gap-1.5 rounded-sm border border-[#3E382E] bg-[#11100E]/90 px-2.5 py-1.5 text-[11px] text-[#CFC6B4] transition-colors hover:border-[#786D5A] hover:bg-[#1C1A16] hover:text-[#F4EFE4] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Route size={11} aria-hidden="true" />
                    {preset.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => scrollToSection(section1Ref.current)}
                className="inline-flex items-center gap-1.5 rounded-sm border border-[#3E382E] bg-[#11100E]/90 px-2.5 py-1.5 font-mono text-[10px] text-[#CFC6B4] transition-colors hover:border-[#786D5A] hover:bg-[#1C1A16] hover:text-[#F4EFE4]"
              >
                <span>Physics &amp; engine breakdown</span>
                <ArrowDown size={11} />
              </button>
            </div>
          </div>
        </main>

        {/* Below-the-fold sections: Car Stopping Physics + Atmospheric Fog & Headlights */}
        <LandingEditorial
          vehicleClass={vehicleClass}
          onSelectVehicle={selectVehicle}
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
