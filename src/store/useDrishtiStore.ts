import gsap from "gsap";
import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import type {
  ApiName,
  ApiStatus,
  AppStage,
  HazardMode,
  HeadlightMode,
  LandingAnchorTelemetry,
  LatLng,
  Place,
  PipelineStage,
  ReactionResult,
  ReactionTestState,
  RouteAnalysis,
  VehicleClass,
  WorkspaceTab,
} from "@/types";
import { YAMUNA_ANCHOR } from "@/services/geocode";
import { fetchLandingAnchor } from "@/services/openMeteo";
import { fetchBackendAnchor } from "@/services/backendAtmosphere";
import { effectiveVisibilityFor } from "@/utils/atmosphere";
import { runPipeline } from "@/services/pipeline";
import { buildRouteSnapshot } from "@/utils/forecastOptimizer";

export type ViewMode = WorkspaceTab;

export interface ApiHealth {
  status: ApiStatus;
  detail?: string;
}

const initialReactionState = (): ReactionTestState => ({
  phase: "idle",
  testSpeedKmh: 80,
  cueTimestamp: null,
  reactionMs: null,
  startDistM: 90,
  result: null,
});

const initialLandingAnchor = (): LandingAnchorTelemetry => ({
  status: "loading",
  visibility: null,
  humidity: null,
  temperature: null,
  pm2_5: null,
  pm10: null,
  observedAt: null,
});

interface DrishtiState {
  // Multi-stage navigation
  appStage: AppStage;
  activeTab: WorkspaceTab;

  // Landing live calibration (Yamuna Expy anchor 28.4595, 77.5020)
  landingAnchor: LandingAnchorTelemetry;

  // Route & live pipeline
  origin: Place | null;
  destination: Place | null;
  via: LatLng[] | undefined;
  analysis: RouteAnalysis | null;
  stage: PipelineStage;
  stageMessage: string;
  error: string | null;
  health: Record<ApiName, ApiHealth>;

  // Timeline & camera
  progress: number;
  playing: boolean;
  playbackKmPerSec: number;
  unsafeSim: boolean;
  followCamera: boolean;

  // 24-hour forecast optimizer
  departureHourOffset: number; // 0..24

  // Live Demo Override for daylight judging (defaults to false -> real live data)
  demoFogOverride: boolean;

  // 3D Cockpit driving lab
  headlightMode: HeadlightMode;
  vehicleClass: VehicleClass;
  hazardMode: HazardMode;
  defoggerOn: boolean;
  audioEnabled: boolean;
  voiceEnabled: boolean;
  reactionTestState: ReactionTestState;
  /** True while the simulation stage root is displayed through the Fullscreen API. */
  isFullscreen: boolean;
  /** Whether the floating HUD control capsules in the 3D cockpit view are visible. */
  cockpitHudVisible: boolean;

  // Actions
  setFullscreen: (v: boolean) => void;
  setCockpitHudVisible: (v: boolean) => void;
  toggleCockpitHud: () => void;
  setAppStage: (stage: AppStage) => void;
  setActiveTab: (tab: WorkspaceTab) => void;
  loadLandingAnchor: () => Promise<void>;

  setOrigin: (p: Place | null) => void;
  setDestination: (p: Place | null) => void;
  setRoute: (origin: Place, destination: Place, via?: LatLng[]) => void;
  swapEndpoints: () => void;
  analyze: () => Promise<void>;

  setProgress: (p: number) => void;
  setPlaying: (v: boolean) => void;
  togglePlaying: () => void;
  setPlaybackSpeed: (kmPerSec: number) => void;
  setUnsafeSim: (v: boolean) => void;
  setFollowCamera: (v: boolean) => void;
  jumpToProgress: (target: number, duration?: number) => void;
  jumpToWorst: () => void;
  previewWaypointIn3D: (waypointIndex: number) => void;
  dismissError: () => void;

  setDepartureHourOffset: (offset: number) => void;
  setDemoFogOverride: (on: boolean) => void;
  setHeadlightMode: (mode: HeadlightMode) => void;
  setVehicleClass: (vc: VehicleClass) => void;
  setHazardMode: (mode: HazardMode) => void;
  setDefoggerOn: (on: boolean) => void;
  setAudioEnabled: (on: boolean) => void;
  setVoiceEnabled: (on: boolean) => void;

  // Reaction-time mini-sim
  openReactionTest: (speedKmh?: number) => void;
  setReactionSpeed: (speedKmh: number) => void;
  setReactionPhase: (patch: Partial<ReactionTestState>) => void;
  finishReactionTest: (result: ReactionResult) => void;
  closeReactionTest: () => void;
}

let abortController: AbortController | null = null;
let anchorAbort: AbortController | null = null;
let jumpTween: gsap.core.Tween | null = null;

const idleHealth = (): Record<ApiName, ApiHealth> => ({
  routing: { status: "idle" },
  weather: { status: "idle" },
  air: { status: "idle" },
  osm: { status: "idle" },
});

export const useDrishtiStore = create<DrishtiState>()(
  subscribeWithSelector((set, get) => ({
    appStage: "landing",
    activeTab: "map",
    landingAnchor: initialLandingAnchor(),

    origin: null,
    destination: null,
    via: undefined,
    analysis: null,
    stage: "idle",
    stageMessage: "Awaiting route",
    error: null,
    health: idleHealth(),

    progress: 0,
    playing: false,
    playbackKmPerSec: 1.6,
    unsafeSim: false,
    followCamera: true,

    departureHourOffset: 0,
    demoFogOverride: false,

    headlightMode: "low",
    vehicleClass: "hatchback",
    hazardMode: "car",
    defoggerOn: false,
    audioEnabled: false,
    voiceEnabled: false,
    reactionTestState: initialReactionState(),
    isFullscreen: false,
    cockpitHudVisible: true,
    setFullscreen: (isFullscreen) => set({ isFullscreen }),
    setCockpitHudVisible: (cockpitHudVisible) => set({ cockpitHudVisible }),
    toggleCockpitHud: () => set((s) => ({ cockpitHudVisible: !s.cockpitHudVisible })),

    setAppStage: (appStage) => {
      if (appStage === "landing") {
        set({ appStage, playing: false, reactionTestState: initialReactionState() });
      } else {
        set({ appStage });
      }
    },

    setActiveTab: (activeTab) => {
      const patch: Partial<DrishtiState> = { activeTab };
      if (activeTab !== "cockpit" && get().reactionTestState.phase !== "idle") {
        patch.reactionTestState = initialReactionState();
      }
      set(patch);
    },

    loadLandingAnchor: async () => {
      anchorAbort?.abort();
      const ctrl = new AbortController();
      anchorAbort = ctrl;
      set({ landingAnchor: initialLandingAnchor() });
      try {
        const res = await fetchBackendAnchor(ctrl.signal).catch((error) => {
          if (ctrl.signal.aborted) throw error;
          return fetchLandingAnchor(YAMUNA_ANCHOR, ctrl.signal).then((direct) => direct.visibility != null && direct.pm2_5 != null
            ? { ...direct, rawModelVisibilityM: direct.visibility, visibility: effectiveVisibilityFor(direct.visibility, direct.pm2_5, direct.pm10 ?? 0, direct.humidity ?? 65), visSource: "cams_visual_estimate" }
            : direct);
        });
        if (!ctrl.signal.aborted) set({ landingAnchor: res });
      } catch (e) {
        if (ctrl.signal.aborted) return;
        set({
          landingAnchor: {
            status: "error",
            visibility: null,
            humidity: null,
            temperature: null,
            pm2_5: null,
            pm10: null,
            observedAt: null,
            errorDetail: e instanceof Error ? e.message : "Live feed unavailable",
          },
        });
      }
    },

    setOrigin: (origin) => set({ origin, via: undefined }),
    setDestination: (destination) => set({ destination, via: undefined }),
    setRoute: (origin, destination, via) => set({ origin, destination, via }),
    swapEndpoints: () => {
      const { origin, destination } = get();
      if (!origin && !destination) return;
      set({ origin: destination, destination: origin, via: undefined });
    },

    analyze: async () => {
      const { origin, destination, via } = get();
      if (!origin || !destination) {
        set({ error: "Select both an origin and a destination." });
        return;
      }
      abortController?.abort();
      jumpTween?.kill();
      const controller = new AbortController();
      abortController = controller;
      set({
        stage: "routing",
        stageMessage: "Initializing live pipeline",
        error: null,
        playing: false,
        departureHourOffset: 0,
    demoFogOverride: false,
        reactionTestState: initialReactionState(),
        health: idleHealth(),
      });
      try {
        const analysis = await runPipeline(
          origin,
          destination,
          via,
          {
            stage: (stage, message) => {
              if (!controller.signal.aborted) set({ stage, stageMessage: message });
            },
            health: (api, status, detail) => {
              if (controller.signal.aborted) return;
              set((s) => ({ health: { ...s.health, [api]: { status, detail } } }));
            },
          },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        set({ analysis, stage: "done", progress: 0, playing: false, unsafeSim: false, departureHourOffset: 0 });
      } catch (e) {
        if (controller.signal.aborted) return;
        const message = e instanceof Error ? e.message : String(e);
        set({ stage: "error", error: message, stageMessage: "Pipeline failed" });
      }
    },

    setProgress: (p) => set({ progress: Math.min(1, Math.max(0, p)) }),
    setPlaying: (playing) => {
      if (playing) jumpTween?.kill();
      set({ playing });
    },
    togglePlaying: () => {
      const s = get();
      if (!s.analysis) return;
      jumpTween?.kill();
      set({ playing: !s.playing, progress: !s.playing && s.progress >= 0.999 ? 0 : s.progress });
    },
    setPlaybackSpeed: (playbackKmPerSec) => set({ playbackKmPerSec }),
    setUnsafeSim: (unsafeSim) => set({ unsafeSim }),
    setFollowCamera: (followCamera) => set({ followCamera }),

    jumpToProgress: (target, duration = 1.1) => {
      const clamped = Math.min(1, Math.max(0, target));
      jumpTween?.kill();
      set({ playing: false });
      const proxy = { p: get().progress };
      jumpTween = gsap.to(proxy, {
        p: clamped,
        duration,
        ease: "power3.inOut",
        onUpdate: () => set({ progress: proxy.p }),
      });
    },

    /** GSAP-tweened scrub to the highest-danger waypoint for the active departure hour & vehicle class. */
    jumpToWorst: () => {
      const { analysis, departureHourOffset, vehicleClass, jumpToProgress } = get();
      if (!analysis) return;
      const snap = buildRouteSnapshot(analysis, departureHourOffset, vehicleClass);
      const worstWp = analysis.waypoints[snap.worstIndex];
      const target = worstWp.distanceKm / Math.max(0.01, analysis.distanceKm);
      jumpToProgress(target, 1.2);
    },

    previewWaypointIn3D: (waypointIndex) => {
      const { analysis, jumpToProgress } = get();
      if (!analysis) return;
      const wp = analysis.waypoints[waypointIndex];
      if (!wp) return;
      set({ activeTab: "cockpit", playing: false });
      jumpToProgress(wp.distanceKm / Math.max(0.01, analysis.distanceKm), 0.9);
    },

    dismissError: () => set({ error: null, stage: get().analysis ? "done" : "idle" }),

    setDepartureHourOffset: (offset) => {
      const analysis = get().analysis;
      const max = analysis ? Math.max(0, analysis.hourlyTimestamps.length - 1) : 24;
      set({ departureHourOffset: Math.min(max, Math.max(0, Math.round(offset))) });
    },
    setDemoFogOverride: (demoFogOverride) => set({ demoFogOverride }),
    setHeadlightMode: (headlightMode) => set({ headlightMode }),
    setVehicleClass: (vehicleClass) => set({ vehicleClass }),
    setHazardMode: (hazardMode) => set({ hazardMode }),
    setDefoggerOn: (defoggerOn) => set({ defoggerOn }),
    setAudioEnabled: (audioEnabled) => set({ audioEnabled }),
    setVoiceEnabled: (voiceEnabled) => set({ voiceEnabled }),

    openReactionTest: (speedKmh) =>
      set((s) => ({
        playing: false,
        unsafeSim: false,
        reactionTestState: {
          ...initialReactionState(),
          phase: "ready",
          testSpeedKmh: speedKmh ?? s.reactionTestState.testSpeedKmh,
        },
      })),
    setReactionSpeed: (testSpeedKmh) =>
      set((s) => ({ reactionTestState: { ...s.reactionTestState, testSpeedKmh } })),
    setReactionPhase: (patch) =>
      set((s) => ({ reactionTestState: { ...s.reactionTestState, ...patch } })),
    finishReactionTest: (result) =>
      set((s) => ({
        reactionTestState: {
          ...s.reactionTestState,
          phase: "result",
          reactionMs: result.reactionMs,
          result,
        },
      })),
    closeReactionTest: () => set({ reactionTestState: initialReactionState() }),
  })),
);

export const selectAnalysis = (s: DrishtiState) => s.analysis;
export const selectIsLoading = (s: DrishtiState) =>
  s.stage !== "idle" && s.stage !== "done" && s.stage !== "error";
