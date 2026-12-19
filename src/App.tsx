import { useGSAP } from "@gsap/react";
import { APIProvider } from "@vis.gl/react-google-maps";
import gsap from "gsap";
import { Maximize2, Minimize2 } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { HeadlightMode, WorkspaceTab } from "@/types";
import { TripBriefView } from "@/components/brief/TripBriefView";
import { CommandLoadingScene } from "@/components/command/CommandLoadingScene";
import { CockpitHUD } from "@/components/hud/CockpitHUD";
import { RouteScrubber } from "@/components/hud/RouteScrubber";
import { TelemetrySidebar } from "@/components/hud/TelemetrySidebar";
import { TopBar } from "@/components/hud/TopBar";
import { ViewSwitcher } from "@/components/hud/ViewSwitcher";
import { LandingView } from "@/components/landing/LandingView";
import { LandingFogCanvas, type LandingMotionRef } from "@/components/landing/LandingFogCanvas";
import { MapCanvas } from "@/components/map/MapCanvas";
import { CockpitScene } from "@/components/three/CockpitScene";
import { GOOGLE_MAPS_API_KEY, hasGoogleKey } from "@/services/routing";
import { applySharedView, selectIsLoading, useDrishtiStore } from "@/store/useDrishtiStore";
import { parseSharedLink } from "@/utils/shareLinks";

const CommandView = lazy(() =>
  import("@/components/command/CommandView").then((m) => ({ default: m.CommandView })),
);

gsap.registerPlugin(useGSAP);

const TAB_ORDER: WorkspaceTab[] = ["map", "cockpit", "brief"];
const HEADLIGHT_ORDER: HeadlightMode[] = ["off", "low", "fog", "high"];

/** Keep the map mounted under the search scene so route tiles are ready for the reveal. */
function RouteSearchOverlay({ onFadedOut }: { onFadedOut?: () => void }) {
  const loading = useDrishtiStore(selectIsLoading);
  const [mounted, setMounted] = useState(loading);
  const overlayRef = useRef<HTMLDivElement>(null);
  const motionRef = useRef<LandingMotionRef>({ pointerX: 0, pointerY: 0, dive: 0, routeProgress: 0 });
  const onFadedOutRef = useRef(onFadedOut);
  onFadedOutRef.current = onFadedOut;

  useEffect(() => {
    const overlay = overlayRef.current;
    let raf1 = 0;
    let raf2 = 0;
    if (loading) {
      setMounted(true);
      if (overlay) {
        gsap.killTweensOf(overlay);
        gsap.set(overlay, { opacity: 1 });
      }
    } else if (overlay) {
      // Wait two frames so MapCanvas/fitBounds settles behind the opaque overlay before fading
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          gsap.to(overlay, {
            opacity: 0,
            duration: 0.65,
            ease: "power2.out",
            onComplete: () => {
              setMounted(false);
              onFadedOutRef.current?.();
            },
          });
        });
      });
    } else {
      onFadedOutRef.current?.();
    }
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      if (overlay) gsap.killTweensOf(overlay);
    };
  }, [loading]);

  if (!loading && !mounted) return null;
  return (
    <div
      ref={overlayRef}
      className={`absolute inset-0 z-20 overflow-hidden bg-canvas will-change-[opacity] ${loading ? "pointer-events-auto" : "pointer-events-none"}`}
      aria-label="Searching for a route"
    >
      <LandingFogCanvas motionRef={motionRef} searching paused={!loading} />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-canvas to-transparent" />
    </div>
  );
}

/** 3-Tab stage: 2D Route Map ⇄ 3D Cockpit Sim ⇄ Trip Brief with smooth GSAP crossfade transitions. */
function ViewStage() {
  const activeTab = useDrishtiStore((s) => s.activeTab);
  const hasAnalysis = useDrishtiStore((s) => s.analysis !== null);
  const loading = useDrishtiStore(selectIsLoading);
  const [cockpitReady, setCockpitReady] = useState(false);
  const mapRef = useRef<HTMLDivElement>(null);
  const cockpitRef = useRef<HTMLDivElement>(null);
  const briefRef = useRef<HTMLDivElement>(null);
  const first = useRef(true);

  useEffect(() => {
    if (activeTab === "cockpit") {
      setCockpitReady(true);
    }
  }, [activeTab]);

  const scheduleCockpitWarmup = () => {
    if (cockpitReady || !useDrishtiStore.getState().analysis) return;
    window.setTimeout(() => setCockpitReady(true), 120);
  };

  useEffect(() => {
    if (hasAnalysis && !loading && !cockpitReady) {
      const id = window.setTimeout(() => setCockpitReady(true), 900);
      return () => window.clearTimeout(id);
    }
  }, [hasAnalysis, loading, cockpitReady]);

  useGSAP(
    () => {
      const panels: Record<WorkspaceTab, HTMLDivElement | null> = {
        map: mapRef.current,
        cockpit: cockpitRef.current,
        brief: briefRef.current,
      };
      if (first.current) {
        first.current = false;
        TAB_ORDER.forEach((tab) => {
          const el = panels[tab];
          if (!el) return;
          const on = tab === activeTab;
          gsap.set(el, {
            opacity: on ? 1 : 0,
            scale: on ? 1 : 0.99,
            pointerEvents: on ? "auto" : "none",
            visibility: on ? "visible" : "hidden",
          });
        });
        return;
      }
      TAB_ORDER.forEach((tab) => {
        const el = panels[tab];
        if (!el) return;
        gsap.killTweensOf(el);
        if (tab === activeTab) {
          gsap.set(el, { visibility: "visible", pointerEvents: "auto", zIndex: 2 });
          gsap.fromTo(el, { opacity: 0, scale: 0.985 }, { opacity: 1, scale: 1, duration: 0.36, ease: "power2.out" });
        } else {
          gsap.set(el, { pointerEvents: "none", zIndex: 1 });
          gsap.to(el, {
            opacity: 0,
            duration: 0.24,
            ease: "power2.in",
            onComplete: () => {
              if (useDrishtiStore.getState().activeTab !== tab) gsap.set(el, { visibility: "hidden" });
            },
          });
        }
      });
    },
    { dependencies: [activeTab] },
  );

  return (
    <>
      <div ref={mapRef} className="absolute inset-x-0 top-0 bottom-[78px] will-change-[opacity,transform] sm:bottom-[100px]">
        <MapCanvas />
        <RouteSearchOverlay onFadedOut={scheduleCockpitWarmup} />
      </div>
      <div ref={cockpitRef} className="absolute inset-x-0 top-0 bottom-[78px] will-change-[opacity,transform] sm:bottom-[100px]">
        {(cockpitReady || activeTab === "cockpit") && <CockpitScene active={activeTab === "cockpit"} />}
      </div>
      <div ref={briefRef} className="absolute inset-x-0 top-0 bottom-[78px] will-change-[opacity,transform] sm:bottom-[100px]">
        <TripBriefView />
      </div>
    </>
  );
}

/**
 * The simulation stage root: canvases + floating controls + scrubber. Entering the Fullscreen API on
 * this element yields a clean immersive 3D view (top bar & sidebar stay outside), Esc or the button exits.
 */
function StageRoot() {
  const rootRef = useRef<HTMLDivElement>(null);
  const isFullscreen = useDrishtiStore((s) => s.isFullscreen);
  const setFullscreen = useDrishtiStore((s) => s.setFullscreen);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
    };
  }, [setFullscreen]);

  const toggle = async () => {
    const el = rootRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await el.requestFullscreen();
    } catch {
      /* fullscreen unavailable (iframe without allowfullscreen) — ignore */
    }
  };

  return (
    <div
      ref={rootRef}
      data-stage-root
      className="absolute inset-x-0 top-[106px] bottom-2 z-10 overflow-hidden bg-canvas lg:left-[412px] lg:top-[64px] lg:bottom-4"
    >
      <div className="pointer-events-none absolute inset-x-0 top-3 z-30 flex justify-start pl-2 pr-12 sm:top-4 sm:justify-center sm:px-0">
        <ViewSwitcher />
      </div>
      <button
        type="button"
        onClick={() => void toggle()}
        title={isFullscreen ? "Exit fullscreen (Esc / F)" : "Fullscreen simulation (F)"}
        aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
        className="absolute right-2 top-3 z-30 flex h-8 w-8 items-center justify-center rounded-sm border border-line-strong bg-surface/95 text-ink-2 shadow-none transition-colors hover:border-accent hover:bg-surface-3 hover:text-ink sm:right-4 sm:top-4 sm:h-9 sm:w-9"
      >
        {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
      </button>

      <ViewStage />
      <CockpitHUD />
      <div data-workspace-scrubber className="absolute inset-x-2 bottom-0 z-30 h-[70px] sm:inset-x-4 sm:h-[84px]">
        <RouteScrubber docked />
      </div>
    </div>
  );
}

/** Global workspace keyboard shortcuts (documented inside the TopBar `?` popover). */
function useKeyboardShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useDrishtiStore.getState();
      if (s.appStage !== "workspace") return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.code === "Space") {
        if (s.reactionTestState.phase !== "idle") return;
        e.preventDefault();
        s.togglePlaying();
      } else if (e.key === "v" || e.key === "V") {
        s.setActiveTab(TAB_ORDER[(TAB_ORDER.indexOf(s.activeTab) + 1) % TAB_ORDER.length]);
      } else if (e.key === "1") s.setActiveTab("map");
      else if (e.key === "2") s.setActiveTab("cockpit");
      else if (e.key === "3") s.setActiveTab("brief");
      else if (e.key === "w" || e.key === "W") s.jumpToWorst();
      else if (e.key === "h" || e.key === "H") {
        s.setHeadlightMode(HEADLIGHT_ORDER[(HEADLIGHT_ORDER.indexOf(s.headlightMode) + 1) % HEADLIGHT_ORDER.length]);
      } else if (e.key === "r" || e.key === "R") {
        if (!s.analysis) return;
        s.setActiveTab("cockpit");
        s.openReactionTest();
      } else if (e.key === "c" || e.key === "C") {
        s.toggleCockpitHud();
      } else if (e.key === "f" || e.key === "F") {
        const el = document.querySelector<HTMLElement>("[data-stage-root]");
        if (!el) return;
        if (document.fullscreenElement) void document.exitFullscreen();
        else void el.requestFullscreen().catch(() => undefined);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

function WorkspaceShell() {
  const wrapRef = useRef<HTMLDivElement>(null);
  useKeyboardShortcuts();
  useEffect(() => {
    if (!wrapRef.current) return;
    const shell = wrapRef.current;
    const sidebar = shell.querySelector("[data-workspace-sidebar]");
    const scrubber = shell.querySelector("[data-workspace-scrubber]");
    const isDesktop = window.matchMedia("(min-width: 1024px)").matches;
    const entrance = gsap.timeline({ defaults: { ease: "power3.out" } });
    entrance.fromTo(shell, { opacity: 0 }, { opacity: 1, duration: 0.45 }, 0);
    if (sidebar && isDesktop) {
      entrance.fromTo(
        sidebar,
        { x: -24, opacity: 0 },
        { x: 0, opacity: 1, duration: 0.45, clearProps: "transform" },
        0,
      );
    }
    if (scrubber) {
      entrance.fromTo(
        scrubber,
        { y: 20, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.45, clearProps: "transform" },
        0,
      );
    }
    return () => { entrance.kill(); };
  }, []);
  return (
    <div ref={wrapRef} className="architectural-grid absolute inset-0 h-screen w-screen overflow-hidden bg-canvas font-sans text-ink select-none">
      <StageRoot />
      <TopBar />
      <TelemetrySidebar />
    </div>
  );
}

function StageRouter() {
  const appStage = useDrishtiStore((s) => s.appStage);
  const commandOverlayActive = useDrishtiStore((s) => s.commandOverlayActive);
  const commandDashboardReady = useDrishtiStore((s) => s.commandDashboardReady);
  const setCommandOverlayActive = useDrishtiStore((s) => s.setCommandOverlayActive);
  const [holdLanding, setHoldLanding] = useState(appStage === "landing");
  const [commandHash, setCommandHash] = useState("");
  const handledHash = useRef<string | null>(null);

  useEffect(() => {
    const onNav = () => {
      const s = useDrishtiStore.getState();
      const hash = window.location.hash;
      if (handledHash.current === hash) return;
      handledHash.current = hash;
      const link = parseSharedLink(hash);
      setCommandHash(link?.kind === "command" ? hash : "");
      if (link?.kind === "command") {
        if (s.appStage !== "command") s.enterCommand({ syncHash: false });
      } else if (link?.kind === "route") {
        s.setRoute(link.route.origin, link.route.destination, link.route.via);
        s.setActiveTab("map");
        s.setAppStage("workspace", { syncHash: false });
        void s.analyze().then(() => {
          const current = useDrishtiStore.getState();
          if (window.location.hash === hash && current.appStage === "workspace" && current.stage === "done" && current.analyzedRoute?.origin === link.route.origin) {
            applySharedView(link.view);
          }
        });
      } else if (s.appStage === "command") {
        s.setAppStage(s.analysis ? "workspace" : "landing", { syncHash: false });
      }
    };
    onNav();
    window.addEventListener("hashchange", onNav);
    window.addEventListener("popstate", onNav);
    return () => {
      window.removeEventListener("hashchange", onNav);
      window.removeEventListener("popstate", onNav);
    };
  }, []);

  useEffect(() => {
    // In-app stage changes use pushState, which does not fire hashchange.
    if (handledHash.current !== window.location.hash) handledHash.current = null;
  }, [appStage]);

  useEffect(() => {
    if (appStage === "landing") {
      setHoldLanding(true);
      return;
    }
    if (!holdLanding) return;
    const timeout = window.setTimeout(() => setHoldLanding(false), 470);
    return () => window.clearTimeout(timeout);
  }, [appStage, holdLanding]);

  return (
    <div className="relative h-screen w-screen overflow-hidden">
      {appStage === "workspace" && <WorkspaceShell />}
      {appStage === "command" && (
        <Suspense fallback={<div className="h-screen w-screen bg-[#0C0C0D]" />}>
          <CommandView sharedHash={window.location.hash === commandHash ? commandHash : ""} />
        </Suspense>
      )}
      {(appStage === "landing" || holdLanding) && <LandingView />}
      {commandOverlayActive && (
        <CommandLoadingScene
          dashboardReady={commandDashboardReady}
          onFinish={() => setCommandOverlayActive(false)}
        />
      )}
    </div>
  );
}

export default function App() {
  if (hasGoogleKey) {
    return (
      <APIProvider apiKey={GOOGLE_MAPS_API_KEY} libraries={["places", "marker", "maps"]} version="weekly">
        <StageRouter />
      </APIProvider>
    );
  }
  return <StageRouter />;
}
