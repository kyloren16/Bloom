export interface LatLng {
  lat: number;
  lng: number;
}

export interface Place extends LatLng {
  label: string;
  sublabel?: string;
}

export interface RoutePreset {
  id: string;
  label: string;
  shortLabel?: string;
  highway: string;
  origin: Place;
  destination: Place;
  via?: LatLng[];
}

export interface WeatherSample {
  visibility: number; // metres
  rawModelVisibilityM?: number;
  visSource?: string;
  humidity: number; // %
  precipitation: number; // mm
  temperature: number; // °C
  weatherCode: number;
  observedAt: string; // ISO
}

export interface AirSample {
  pm2_5: number; // µg/m³
  pm10: number; // µg/m³
  usAqi: number;
  airSource?: string;
  pm25Source?: string;
  rawCamsPm25?: number;
}

export type RoadSource = "osm" | "interpolated" | "inferred";

export interface RoadMeta {
  lanes: number; // lanes on the driver's carriageway
  totalLanes: number; // both directions
  width: number; // metres (carriageway)
  surface: string;
  smoothness: string;
  highwayType: string;
  name: string;
  ref: string;
  maxspeed: number; // posted km/h (OSM or class default)
  divided: boolean; // dual carriageway (oneway tag)
  osmWayId: number | null;
  source: RoadSource;
}

export interface RouteStepHint {
  startKm: number;
  endKm: number;
  name: string;
  ref: string;
  speedKmh: number;
  isMotorway: boolean;
  isToll: boolean;
}

export interface Blackspot {
  locationAccuracy?: "approximate_centroid" | "source_coordinate";
  id: string;
  name: string;
  nh: string;
  state: string;
  lat: number;
  lng: number;
  fatalities: number;
  note: string;
}

export interface BlackspotHit {
  spot: Blackspot;
  distanceKm: number;
}

export interface TollPlaza {
  id: string;
  name: string;
  highway: string;
  lat: number;
  lng: number;
}

export type Severity = "LOW" | "MODERATE" | "SEVERE" | "CRITICAL BLACKSPOT";

export interface DangerBreakdown {
  atmosphere: number; // 0..1
  geometry: number; // 0..1
  surface: number; // 0..1
  blackspot: number; // 0..1
}

export interface PhysicsResult {
  mu: number;
  postedSpeed: number;
  safeSpeed: number; // km/h
  safeHeadway: number; // metres
  stop100: number; // stopping distance at 100 km/h (m)
  dangerScore: number; // 0..100
  severity: Severity;
  breakdown: DangerBreakdown;
}

export interface Waypoint {
  index: number;
  lat: number;
  lng: number;
  distanceKm: number;
  heading: number;
  /** Current (offset = 0) live weather & air. */
  weather: WeatherSample;
  air: AirSample;
  /** 25 hourly forecast slots starting from now (index 0 = now, index 24 = +24h). */
  weatherHourly: WeatherSample[];
  airHourly: AirSample[];
  road: RoadMeta;
  blackspot: BlackspotHit | null;
  /** Base physics at offset = 0 and default hatchback vehicle class. */
  physics: PhysicsResult;
}

export type RouteProvider = "google" | "osrm";

export interface RouteResult {
  polyline: LatLng[];
  distanceKm: number;
  baselineDurationSec: number;
  provider: RouteProvider;
  stepHints: RouteStepHint[];
}

export interface RouteAnalysis extends RouteResult {
  id: number;
  originLabel: string;
  destinationLabel: string;
  cumulativeKm: number[];
  waypoints: Waypoint[];
  /** Unix timestamps (ms) for forecast offsets 0..24. */
  hourlyTimestamps: number[];
  safeDurationSec: number;
  worstIndex: number;
  meanDanger: number;
  analyzedAt: string;
}

export interface ActiveTelemetry {
  progress: number;
  distanceKm: number;
  lat: number;
  lng: number;
  heading: number;
  waypointIndex: number; // nearest waypoint
  segmentT: number;
  visibility: number;
  rawModelVisibilityM?: number;
  humidity: number;
  precipitation: number;
  temperature: number;
  pm2_5: number;
  pm10: number;
  usAqi: number;
  pm25Source?: string;
  road: RoadMeta;
  blackspot: BlackspotHit | null;
  mu: number;
  postedSpeed: number;
  safeSpeed: number;
  safeHeadway: number;
  stop100: number;
  dangerScore: number;
  severity: Severity;
  breakdown: DangerBreakdown;
  observedAt: string;
}

export type PipelineStage =
  | "idle"
  | "routing"
  | "sampling"
  | "atmosphere"
  | "road"
  | "physics"
  | "done"
  | "error";

export type ApiName = "routing" | "weather" | "air" | "osm";
export type ApiStatus = "idle" | "loading" | "ok" | "error" | "fallback";

/* -------- Multi-stage navigation & 3D driving lab types -------- */

export type AppStage = "landing" | "workspace" | "command";
export type WorkspaceTab = "map" | "cockpit" | "brief";
export type HeadlightMode = "off" | "high" | "low" | "fog";
export type VehicleClass = "hatchback" | "suv" | "two_wheeler" | "heavy_truck";
export type HazardMode = "car" | "parked_truck";

export type ReactionPhase = "idle" | "ready" | "waiting" | "brake_now" | "braking" | "result";

export interface ReactionResult {
  stoppedSafely: boolean;
  falseStart?: boolean;
  timedOut?: boolean;
  reactionMs: number;
  speedKmh: number;
  mu: number;
  availableDistM: number;
  stoppingDistM: number;
  marginM: number; // positive = spare, negative = shortfall
  impactSpeedKmh: number;
  safeSpeedKmh: number;
}

export interface ReactionTestState {
  phase: ReactionPhase;
  testSpeedKmh: number;
  cueTimestamp: number | null;
  reactionMs: number | null;
  startDistM: number;
  result: ReactionResult | null;
}

export interface LandingAnchorTelemetry {
  status: "loading" | "ok" | "partial" | "error";
  visibility: number | null;
  rawModelVisibilityM?: number | null;
  visSource?: string;
  airSource?: string;
  humidity: number | null;
  temperature: number | null;
  pm2_5: number | null;
  pm10: number | null;
  observedAt: string | null;
  errorDetail?: string;
}

export interface HourlyForecastPoint {
  offset: number; // 0..24
  timestampMs: number;
  clockLabel: string;
  shortHour: string;
  meanDanger: number;
  worstDanger: number;
  minVisibility: number;
  meanPm25: number;
  maxHumidity: number;
  safeDurationSec: number;
  bufferMin: number;
  worstSegment?: { name: string; distanceKm: number };
}

export interface DangerZone {
  rank: number;
  waypointIndex: number;
  distanceKm: number;
  lat: number;
  lng: number;
  dangerScore: number;
  severity: Severity;
  visibility: number;
  pm2_5: number;
  humidity: number;
  safeSpeed: number;
  road: RoadMeta;
  blackspot: BlackspotHit | null;
}

export interface ChecklistItem {
  id: string;
  title: string;
  recommendation: string;
  detail: string;
  level: "safe" | "warn" | "danger" | "info";
  actionLabel?: string;
  applyHeadlight?: HeadlightMode;
  applyDefogger?: boolean;
}
