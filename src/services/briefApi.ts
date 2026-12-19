import type { ChecklistItem, DangerZone, RouteAnalysis, VehicleClass } from "@/types";
import type { DepartureAnalysis, RouteSnapshot } from "@/utils/forecastOptimizer";
import { formatHourClock } from "@/utils/forecastOptimizer";
import { VEHICLE_SPECS } from "@/utils/physics";

const API_BASE = (import.meta.env.VITE_DRISHTI_API_BASE_URL ?? "/api").replace(/\/$/, "");

export interface BedrockLanguageOption {
  code: string;
  label: string;
  nativeName: string;
}

/** Exact 11 Pan-India languages supported by backend /api/brief. */
export const BEDROCK_LANGUAGES: BedrockLanguageOption[] = [
  { code: "en", label: "English", nativeName: "English" },
  { code: "hi", label: "Hindi", nativeName: "हिन्दी" },
  { code: "bn", label: "Bengali", nativeName: "বাংলা" },
  { code: "mr", label: "Marathi", nativeName: "मराठी" },
  { code: "ta", label: "Tamil", nativeName: "தமிழ்" },
  { code: "te", label: "Telugu", nativeName: "తెలుగు" },
  { code: "kn", label: "Kannada", nativeName: "ಕನ್ನಡ" },
  { code: "gu", label: "Gujarati", nativeName: "ગુજરાતી" },
  { code: "pa", label: "Punjabi", nativeName: "ਪੰਜਾਬੀ" },
  { code: "ml", label: "Malayalam", nativeName: "മലയാളം" },
  { code: "as", label: "Assamese", nativeName: "অসমীয়া" },
];

export interface RegionalBriefResponse {
  brief: string;
  language: string;
  languageName: string;
  modelId: string | null;
  source: "bedrock" | "gemini" | "local_fallback";
  cached: boolean;
  generatedAt: string;
}

export const BRIEF_SOURCE_LABELS: Record<RegionalBriefResponse["source"], string> = {
  bedrock: "Amazon Bedrock",
  gemini: "Google Gemini",
  local_fallback: "Local summary (English)",
};

export interface BriefRequestContext {
  analysis: RouteAnalysis;
  snapshot: RouteSnapshot;
  curve: DepartureAnalysis;
  zones: DangerZone[];
  checklist: ChecklistItem[];
  vehicleClass: VehicleClass;
}

export async function fetchRegionalBrief(
  ctx: BriefRequestContext,
  language: string,
  signal?: AbortSignal,
): Promise<RegionalBriefResponse> {
  const worstWp = ctx.snapshot.waypoints[ctx.snapshot.worstIndex];
  const telemetry = {
    originLabel: ctx.analysis.originLabel,
    destinationLabel: ctx.analysis.destinationLabel,
    distanceKm: Math.round(ctx.analysis.distanceKm * 10) / 10,
    vehicleClass: VEHICLE_SPECS[ctx.vehicleClass].label,
    departureOffsetHours: ctx.snapshot.offset,
    departureClockLabel: formatHourClock(ctx.snapshot.timestampMs),
    optimalDepartureClockLabel: ctx.curve.optimal.clockLabel,
    optimalDepartureOffsetHours: ctx.curve.optimal.offset,
    minVisibilityM: Math.round(ctx.snapshot.minVisibility),
    peakPm25: Math.round(ctx.snapshot.peakPm25 * 10) / 10,
    maxHumidityPct: Math.round(ctx.snapshot.maxHumidity),
    meanDangerScore: ctx.snapshot.meanDanger,
    maxDangerScore: ctx.snapshot.worstDanger,
    recommendedSafeSpeedKmh: worstWp ? Math.floor(worstWp.physics.safeSpeed) : null,
    worstSegment: worstWp
      ? {
          distanceKm: Math.round(worstWp.waypoint.distanceKm * 10) / 10,
          road: worstWp.waypoint.road.ref || worstWp.waypoint.road.name || worstWp.waypoint.road.highwayType,
          visibilityM: Math.round(worstWp.visibility),
          pm2_5: Math.round(worstWp.pm2_5 * 10) / 10,
          humidityPct: Math.round(worstWp.humidity),
          precipitationMm: worstWp.precipitation,
          dangerScore: Math.round(worstWp.physics.dangerScore),
          safeSpeedKmh: Math.floor(worstWp.physics.safeSpeed),
          blackspot: worstWp.waypoint.blackspot
            ? {
                name: worstWp.waypoint.blackspot.spot.name,
                distanceKm: Math.round(worstWp.waypoint.blackspot.distanceKm * 10) / 10,
              }
            : null,
        }
      : null,
    topDangerZones: ctx.zones.map((z) => ({
      rank: z.rank,
      distanceKm: Math.round(z.distanceKm * 10) / 10,
      road: z.road.ref || z.road.name || z.road.highwayType,
      dangerScore: z.dangerScore,
      severity: z.severity,
      visibilityM: Math.round(z.visibility),
      pm2_5: Math.round(z.pm2_5 * 10) / 10,
      safeSpeedKmh: Math.floor(z.safeSpeed),
      blackspot: z.blackspot ? z.blackspot.spot.name : null,
    })),
    checklist: ctx.checklist.map((c) => ({
      title: c.title,
      recommendation: c.recommendation,
      level: c.level,
    })),
  };

  const res = await fetch(`${API_BASE}/brief`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ language, telemetry }),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(25_000)]) : AbortSignal.timeout(25_000),
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody?.error) detail = errBody.error;
    } catch {
      // keep HTTP status fallback
    }
    throw new Error(detail);
  }

  return res.json() as Promise<RegionalBriefResponse>;
}
