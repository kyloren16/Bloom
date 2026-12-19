import gsap from "gsap";
import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import type {
  ApiName,
  ApiStatus,
  AppStage,
  Blackspot,
  HazardMode,
  HeadlightMode,
  LandingAnchorTelemetry,
  LatLng,
  Place,
  PipelineStage,
  ReactionResult,
  ReactionTestState,
  RoadMeta,
  RouteAnalysis,
  VehicleClass,
  WorkspaceTab,
} from "@/types";
import { YAMUNA_ANCHOR } from "@/services/geocode";
import { fetchLandingAnchor } from "@/services/openMeteo";
import { fetchBackendAnchor } from "@/services/backendAtmosphere";
import { effectiveVisibilityFor } from "@/utils/atmosphere";
import { computePhysics } from "@/utils/physics";
import { runPipeline } from "@/services/pipeline";
import { buildRouteSnapshot } from "@/utils/forecastOptimizer";
import { isSharedCommandHash, type SharedHighway, type SharedRoute, type SharedView } from "@/utils/shareLinks";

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

export interface CommandCockpitInput {
  segmentId?: string;
  lat: number;
  lng: number;
  nh: string;
  name: string;
  visibilityM: number;
  pm2_5: number;
  pm10: number;
  humidity: number;
  temperature: number;
  precipitation: number;
  road: RoadMeta;
  nearestBlackspot: (Blackspot & { distanceKm: number }) | null;
}

function initialStageFromHash(): AppStage {
  if (typeof window !== "undefined" && isSharedCommandHash(window.location.hash)) {
    return "command";
  }
  return "landing";
}

function syncCommandHash(stage: AppStage) {
  if (typeof window === "undefined") return;
  const isCommandHash = isSharedCommandHash(window.location.hash);
  if (stage === "command" && !isCommandHash) {
    window.history.pushState(null, "", "#command");
  } else if (stage !== "command" && (isCommandHash || window.location.hash.startsWith("#route?"))) {
    window.history.pushState(null, "", window.location.pathname + window.location.search);
  }
}

interface DrishtiState {
  // Multi-stage navigation
  appStage: AppStage;
  activeTab: WorkspaceTab;
  commandOverlayActive: boolean;
  commandDashboardReady: boolean;

  // Landing live calibration (Yamuna Expy anchor 28.4595, 77.5020)
  landingAnchor: LandingAnchorTelemetry;

  // Route & live pipeline
  origin: Place | null;
  destination: Place | null;
  via: LatLng[] | undefined;
  analysis: RouteAnalysis | null;
  analyzedRoute: SharedRoute | null;
  commandCockpitPoint: SharedHighway | null;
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
  /** Mobile (< lg) telemetry drawer visibility. */
  mobileSidebarOpen: boolean;

  // Actions
  setFullscreen: (v: boolean) => void;
  setCockpitHudVisible: (v: boolean) => void;
  toggleCockpitHud: () => void;
  setMobileSidebarOpen: (v: boolean) => void;
  toggleMobileSidebar: () => void;
  setAppStage: (stage: AppStage, options?: { syncHash?: boolean }) => void;
  enterCommand: (options?: { syncHash?: boolean }) => void;
  setCommandOverlayActive: (active: boolean) => void;
  setCommandDashboardReady: (ready: boolean) => void;
  inspectCommandSegmentInCockpit: (input: CommandCockpitInput) => void;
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
    appStage: initialStageFromHash(),
    activeTab: "map",
    commandOverlayActive: initialStageFromHash() === "command",
    commandDashboardReady: false,
    landingAnchor: initialLandingAnchor(),

    origin: null,
    destination: null,
    via: undefined,
    analysis: null,
    analyzedRoute: null,
    commandCockpitPoint: null,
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
    mobileSidebarOpen: false,
    setFullscreen: (isFullscreen) => set({ isFullscreen }),
    setCockpitHudVisible: (cockpitHudVisible) => set({ cockpitHudVisible }),
    toggleCockpitHud: () => set((s) => ({ cockpitHudVisible: !s.cockpitHudVisible })),
    setMobileSidebarOpen: (mobileSidebarOpen) => set({ mobileSidebarOpen }),
    toggleMobileSidebar: () => set((s) => ({ mobileSidebarOpen: !s.mobileSidebarOpen })),

    setAppStage: (appStage, options) => {
      if (options?.syncHash !== false) syncCommandHash(appStage);
      if (appStage === "landing") {
        set({ appStage, playing: false, commandOverlayActive: false, reactionTestState: initialReactionState() });
      } else {
        set({ appStage, ...(appStage !== "command" ? { commandOverlayActive: false } : {}) });
      }
    },

    enterCommand: (options) => {
      if (options?.syncHash !== false) syncCommandHash("command");
      set({
        appStage: "command",
        playing: false,
        commandOverlayActive: true,
        commandDashboardReady: false,
        reactionTestState: initialReactionState(),
      });
    },

    setCommandOverlayActive: (commandOverlayActive) => set({ commandOverlayActive }),
    setCommandDashboardReady: (commandDashboardReady) => set({ commandDashboardReady }),

    inspectCommandSegmentInCockpit: (input) => {
      abortController?.abort();
      syncCommandHash("workspace");
      const now = Date.now();
      const hourlyTimestamps = Array.from({ length: 25 }, (_, h) => now + h * 3600_000);
      const baseWeather = {
        visibility: Math.max(40, input.visibilityM),
        rawModelVisibilityM: Math.max(40, input.visibilityM),
        humidity: input.humidity,
        precipitation: input.precipitation,
        temperature: input.temperature,
        weatherCode: input.visibilityM < 500 ? 45 : 0,
        observedAt: new Date(now).toISOString(),
      };
      const baseAir = {
        pm2_5: input.pm2_5,
        pm10: input.pm10,
        usAqi: Math.min(500, Math.round(input.pm2_5 * 2.1)),
      };
      const bsHit = input.nearestBlackspot
        ? {
            spot: {
              id: input.nearestBlackspot.id,
              name: input.nearestBlackspot.name,
              nh: input.nearestBlackspot.nh,
              state: input.nearestBlackspot.state,
              lat: input.nearestBlackspot.lat,
              lng: input.nearestBlackspot.lng,
              fatalities: input.nearestBlackspot.fatalities,
              note: input.nearestBlackspot.note,
            },
            distanceKm: input.nearestBlackspot.distanceKm,
          }
        : null;
      const physics = computePhysics(input.road, baseWeather, baseAir, bsHit, get().vehicleClass);

      const coords: LatLng[] = [
        { lat: input.lat - 0.032, lng: input.lng - 0.014 },
        { lat: input.lat - 0.016, lng: input.lng - 0.007 },
        { lat: input.lat, lng: input.lng },
        { lat: input.lat + 0.016, lng: input.lng + 0.007 },
        { lat: input.lat + 0.032, lng: input.lng + 0.014 },
      ];
      const stepKm = 2.0;
      const distanceKm = (coords.length - 1) * stepKm;
      const cumulativeKm = coords.map((_, i) => i * stepKm);

      const waypoints = coords.map((c, index) => ({
        index,
        lat: c.lat,
        lng: c.lng,
        distanceKm: index * stepKm,
        heading: 22,
        weather: baseWeather,
        air: baseAir,
        weatherHourly: hourlyTimestamps.map((ts) => ({
          ...baseWeather,
          observedAt: new Date(ts).toISOString(),
        })),
        airHourly: hourlyTimestamps.map(() => ({ ...baseAir })),
        road: input.road,
        blackspot: bsHit,
        physics,
      }));

      const originPlace: Place = {
        lat: coords[0].lat,
        lng: coords[0].lng,
        label: `${input.nh} (${input.lat.toFixed(2)}°N, ${input.lng.toFixed(2)}°E)`,
        sublabel: input.name,
      };
      const destPlace: Place = {
        lat: coords[coords.length - 1].lat,
        lng: coords[coords.length - 1].lng,
        label: `${input.nh} Sector Check`,
        sublabel: "NHAI Dashboard Inspection",
      };

      const analysis: RouteAnalysis = {
        id: Date.now(),
        originLabel: originPlace.label,
        destinationLabel: destPlace.label,
        polyline: coords,
        distanceKm,
        baselineDurationSec: Math.round((distanceKm / Math.max(30, input.road.maxspeed)) * 3600),
        provider: "osrm",
        stepHints: [
          {
            startKm: 0,
            endKm: distanceKm,
            name: input.name,
            ref: input.nh,
            speedKmh: input.road.maxspeed,
            isMotorway: input.road.highwayType === "motorway",
            isToll: false,
          },
        ],
        cumulativeKm,
        waypoints,
        hourlyTimestamps,
        safeDurationSec: Math.round((distanceKm / Math.max(15, physics.safeSpeed)) * 3600),
        worstIndex: 2,
        meanDanger: Math.round(physics.dangerScore),
        analyzedAt: new Date(now).toISOString(),
      };

      set({
        origin: originPlace,
        destination: destPlace,
        via: undefined,
        analysis,
        analyzedRoute: null,
        commandCockpitPoint: input.segmentId ? { segmentId: input.segmentId, lat: input.lat, lng: input.lng } : null,
        stage: "done",
        stageMessage: `Inspecting ${input.nh}`,
        error: null,
        progress: 0.5,
        playing: false,
        unsafeSim: false,
        departureHourOffset: 0,
        demoFogOverride: false,
        activeTab: "cockpit",
        appStage: "workspace",
        commandOverlayActive: false,
        reactionTestState: initialReactionState(),
        health: {
          routing: { status: "ok", detail: "NHAI Dashboard segment" },
          weather: { status: "ok", detail: "NHAI telemetry grid" },
          air: { status: "ok", detail: "PM2.5 corridor fusion" },
          osm: { status: input.road.source === "osm" ? "ok" : "fallback", detail: `${input.road.lanes * 2} lanes · ${input.road.surface}` },
        },
      });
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
        set({ analysis, analyzedRoute: { origin, destination, via }, commandCockpitPoint: null, stage: "done", progress: 0, playing: false, unsafeSim: false, departureHourOffset: 0 });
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
      set({ activeTab: "cockpit", playing: false, mobileSidebarOpen: false });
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

export function readSharedView(): SharedView {
  const { activeTab, departureHourOffset, progress, vehicleClass, headlightMode, hazardMode, defoggerOn, demoFogOverride } = useDrishtiStore.getState();
  return { tab: activeTab, hour: departureHourOffset, progress, vehicleClass, headlightMode, hazardMode, defoggerOn, demoFogOverride };
}

export function applySharedView(view: SharedView) {
  const store = useDrishtiStore.getState();
  store.setDepartureHourOffset(view.hour);
  store.setActiveTab(view.tab);
  useDrishtiStore.setState({
    progress: view.progress,
    vehicleClass: view.vehicleClass,
    headlightMode: view.headlightMode,
    hazardMode: view.hazardMode,
    defoggerOn: view.defoggerOn,
    demoFogOverride: view.demoFogOverride,
  });
}
