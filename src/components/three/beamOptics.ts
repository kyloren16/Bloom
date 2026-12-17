import type { HeadlightMode } from "@/types";

interface BeamProfile {
  color: readonly [number, number, number];
  pitch: number;
  inner: number;
  outer: number;
  cutoff: number;
  range: number;
  candela: number;
  power: number;
}

// One aiming profile for the actual lamp, road lighting, airborne dust and volumetric cone.
export const BEAM_OPTICS = {
  off: { color: [0.22, 0.24, 0.28], pitch: -3.6, inner: 16, outer: 34, cutoff: 0.6, range: 1, candela: 0, power: 0 },
  high: { color: [0.86, 0.92, 1], pitch: 1.2, inner: 10, outer: 17, cutoff: 90, range: 140, candela: 68000, power: 210 },
  low: { color: [1, 0.94, 0.84], pitch: -3.6, inner: 16, outer: 34, cutoff: 0.6, range: 105, candela: 7600, power: 135 },
  fog: { color: [1, 0.72, 0.3], pitch: -7.5, inner: 34, outer: 58, cutoff: 1.2, range: 82, candela: 7400, power: 195 },
} as const satisfies Record<HeadlightMode, BeamProfile>;