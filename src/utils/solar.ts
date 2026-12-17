import type { LatLng } from "@/types";

export type DayPhase = "night" | "astronomical" | "nautical" | "civil" | "day";

export interface SunState {
  elevationDeg: number;
  azimuthDeg: number; // clockwise from true north
  /** Unit vector in scene space for a vehicle heading `headingDeg` (x right, y up, −z forward). */
  dir: [number, number, number];
  phase: DayPhase;
  isDaylight: boolean;
  streetlightsOn: boolean;
  /** 0 at night → 1 in full daylight (smooth, civil-twilight aware). */
  daylight: number;
}

const DEG = Math.PI / 180;
const norm360 = (d: number) => ((d % 360) + 360) % 360;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Julian day from a Unix timestamp (ms). */
export function julianDay(ms: number): number {
  return ms / 86_400_000 + 2_440_587.5;
}

/**
 * Solar position (NOAA low-precision algorithm, ≈0.01° accuracy) for a UTC timestamp and a
 * geographic position. The scene vector is expressed relative to the vehicle heading.
 */
export function sunPosition(timeMs: number, here: LatLng, headingDeg = 0): SunState {
  const n = julianDay(timeMs) - 2_451_545.0;
  const L = norm360(280.46 + 0.9856474 * n);
  const g = norm360(357.528 + 0.9856003 * n) * DEG;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const eps = (23.439 - 0.0000004 * n) * DEG;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const gmst = norm360(280.46061837 + 360.98564736629 * n);
  let ha = gmst + here.lng - ra / DEG;
  ha = ((ha + 540) % 360) - 180;
  const haR = ha * DEG;
  const phi = here.lat * DEG;
  const sinEl = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(haR);
  const elevationDeg = Math.asin(clamp(sinEl, -1, 1)) / DEG;
  const azimuthDeg = norm360(
    Math.atan2(Math.sin(haR), Math.cos(haR) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)) / DEG + 180,
  );
  const rel = (azimuthDeg - headingDeg) * DEG;
  const el = elevationDeg * DEG;
  const dir: [number, number, number] = [Math.cos(el) * Math.sin(rel), Math.sin(el), -Math.cos(el) * Math.cos(rel)];

  const phase: DayPhase =
    elevationDeg > 0
      ? "day"
      : elevationDeg > -6
        ? "civil"
        : elevationDeg > -12
          ? "nautical"
          : elevationDeg > -18
            ? "astronomical"
            : "night";

  return {
    elevationDeg,
    azimuthDeg,
    dir,
    phase,
    isDaylight: elevationDeg > 0,
    streetlightsOn: elevationDeg < 2,
    daylight: smoothstep(-6, 10, elevationDeg),
  };
}

export const PHASE_LABEL: Record<DayPhase, string> = {
  night: "Night",
  astronomical: "Astronomical twilight",
  nautical: "Nautical twilight",
  civil: "Civil twilight",
  day: "Daylight",
};

/** Indian Standard Time clock label for a UTC timestamp. */
export function formatIST(ms: number, withSeconds = false): string {
  return new Date(ms).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    ...(withSeconds ? { second: "2-digit" } : {}),
    hour12: true,
  });
}
