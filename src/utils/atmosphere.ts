/**
 * Physically-grounded extinction model for North Indian winter smog + radiation fog.
 *
 *  - Total extinction is pinned to the *live* Meteorological Optical Range (Open-Meteo visibility):
 *        β_total = ln(1/ε) / MOR,  ε = 0.02 (WMO Koschmieder contrast threshold)
 *  - The aerosol share is derived from live PM2.5 mass concentration with hygroscopic growth:
 *        β_aerosol = MEE · C_PM2.5 · f(RH),   f(RH) = (1 − a_w)^(−γ)
 *    (MEE ≈ 4.5 m²/g accumulation-mode aerosol; γ ≈ 0.45 κ-Köhler-style growth, Delhi winter)
 *  - The remainder is attributed to droplet fog, which forms a ground-hugging layer with an
 *    e-folding height that shrinks as the fog thickens.
 *  - Aerosol extinction is wavelength dependent (blue extinguished more than red → brown haze);
 *    droplets are near-neutral. Scattering albedo drops with aerosol share (black-carbon absorption)
 *    and the Henyey–Greenstein asymmetry is taken from Mie theory for each species.
 */

export const KOSCHMIEDER_K = 3.912; // ln(1 / 0.02)
export const MEE_PM25_M2_PER_UG = 4.5e-3; // 4.5 m²/g
export const HYGRO_GAMMA = 0.45;

export type RGB = [number, number, number];

export interface AtmosphereInput {
  visibilityM: number; // live MOR (Open-Meteo hourly visibility)
  pm2_5: number; // µg/m³ (live CAMS)
  humidityPct: number; // live relative humidity
  temperatureC?: number;
}

export interface AtmosphereModel {
  morM: number;
  betaTotal: number; // 1/m (photopic)
  hygroscopicGrowth: number;
  betaAerosol: number; // 1/m
  betaDroplet: number; // 1/m
  smogFraction: number; // 0..1 share of extinction from aerosol
  betaSmogRGB: RGB; // per-channel aerosol extinction, 1/m
  betaFogRGB: RGB; // per-channel droplet extinction at ground level, 1/m
  fogHeightM: number; // e-folding height of the ground fog layer
  smogHeightM: number; // boundary-layer haze height
  phaseG: number; // Henyey–Greenstein asymmetry
  scatteringAlbedo: number; // ω₀
  patchiness: number; // 0..1 spatial density noise amplitude
  hazeTint: RGB; // relative tint of diffuse haze (linear)
}

const SMOG_RGB: RGB = [1.0, 0.9, 0.76];
const FOG_RGB: RGB = [0.97, 0.99, 1.02];
export const SMOG_TINT: RGB = [1.0, 0.86, 0.68];
export const FOG_TINT: RGB = [0.92, 0.95, 1.0];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mixRGB = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

export function modelAtmosphere(inp: AtmosphereInput): AtmosphereModel {
  const mor = clamp(inp.visibilityM, 20, 30_000);
  const betaTotal = KOSCHMIEDER_K / mor;

  const aw = clamp(inp.humidityPct / 100, 0, 0.97);
  const growth = clamp(Math.pow(1 - aw, -HYGRO_GAMMA), 1, 4.5);
  const betaPm = MEE_PM25_M2_PER_UG * Math.max(0, inp.pm2_5) * growth;
  const betaAerosol = Math.min(betaTotal * 0.92, betaPm);
  const betaDroplet = betaTotal - betaAerosol;
  const smogFraction = betaAerosol / betaTotal;

  const betaSmogRGB: RGB = SMOG_RGB.map((w) => betaAerosol * w) as RGB;
  const betaFogRGB: RGB = FOG_RGB.map((w) => betaDroplet * w) as RGB;

  // Radiation fog: the thicker the fog, the more it hugs the ground; thin mist spreads higher.
  const fogHeightM = lerp(9, 40, clamp((mor - 80) / 1500, 0, 1));
  const smogHeightM = 420;

  const phaseG = lerp(0.62, 0.55, smogFraction);
  const scatteringAlbedo = lerp(0.97, 0.68, smogFraction);
  const patchiness = lerp(0.4, 0.1, smogFraction) * clamp(1 - mor / 2500, 0.15, 1);
  const hazeTint = mixRGB(FOG_TINT, SMOG_TINT, smogFraction);

  return {
    morM: mor,
    betaTotal,
    hygroscopicGrowth: growth,
    betaAerosol,
    betaDroplet,
    smogFraction,
    betaSmogRGB,
    betaFogRGB,
    fogHeightM,
    smogHeightM,
    phaseG,
    scatteringAlbedo,
    patchiness,
    hazeTint,
  };
}

/** Compact single-line description for HUD readouts. */
export function describeAtmosphere(m: AtmosphereModel): string {
  const pct = Math.round(m.smogFraction * 100);
  return `β ${m.betaTotal.toFixed(4)} m⁻¹ · aerosol ${pct}% · ω₀ ${m.scatteringAlbedo.toFixed(2)} · g ${m.phaseG.toFixed(2)} · layer ${m.fogHeightM.toFixed(0)} m`;
}
