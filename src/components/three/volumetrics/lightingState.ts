import * as THREE from "three";
import type { AtmosphereModel, RGB } from "@/utils/atmosphere";
import type { SunState } from "@/utils/solar";

/** Maximum point lights evaluated by the volumetric pass (nearest street lamps + vehicle lamps). */
export const MAX_POINT_LIGHTS = 12;

/**
 * Scene-level lighting configuration.
 * `skyglowFloor` models urban light pollution (Delhi NCR is Bortle 8–9): at night the smog itself glows
 * faintly from city light, so dense fog reads as a luminous haze rather than a black void.
 */
export const lightingConfig = {
  skyglowFloor: 0,
};
/** Scales luminaire candela into the road shader's radiance units (calibrated against the night sky palette). */
export const LAMP_ROAD_GAIN = 0.006;
const MAX_STEPS = 24;

type V3 = THREE.Vector3;

interface LightingTargets {
  betaSmog: V3;
  betaFog: V3;
  fogHeight: number;
  g: number;
  albedo: number;
  patchiness: number;
  ambient: V3;
  sunDir: V3;
  sunCol: V3; // rgb × intensity
  zenith: V3;
  horizon: V3;
  ground: V3;
  hemiSky: V3;
  hemiGround: V3;
  hemiI: number;
  lampOn: number;
  stars: number;
  sunDisc: number;
}

export interface PointLightEntry {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  intensity: number;
  radius: number;
}

export interface SpotLightEntry {
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  cosInner: number;
  cosOuter: number;
  cutoff: number; // elevation (rad) above which the beam is cut off (low-beam cut-line); > π/2 → none
  radius: number;
  r: number;
  g: number;
  b: number;
  intensity: number;
}

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const horizonTint = new THREE.Vector3();
const rgb = (c: RGB, k = 1) => v3(c[0] * k, c[1] * k, c[2] * k);

const makeTargets = (): LightingTargets => ({
  betaSmog: v3(0.001, 0.0009, 0.00076),
  betaFog: v3(0.001, 0.001, 0.001),
  fogHeight: 20,
  g: 0.6,
  albedo: 0.9,
  patchiness: 0.2,
  ambient: v3(0.2, 0.2, 0.2),
  sunDir: v3(0, 1, 0),
  sunCol: v3(0, 0, 0),
  zenith: v3(0.03, 0.04, 0.08),
  horizon: v3(0.1, 0.1, 0.1),
  ground: v3(0.01, 0.01, 0.01),
  hemiSky: v3(0.3, 0.3, 0.4),
  hemiGround: v3(0.1, 0.1, 0.1),
  hemiI: 0.2,
  lampOn: 1,
  stars: 0,
  sunDisc: 0,
});

/**
 * Mutable lighting state shared by the Three.js scene and the volumetric pass.
 * `t` holds targets computed from live data; `c` is the smoothed per-frame copy.
 */
export const lightState = {
  t: makeTargets(),
  c: makeTargets(),
  timeMs: Date.now(),
  elevationDeg: 0,
  phase: "night" as SunState["phase"],
  lampColor: rgb([1.0, 0.68, 0.32]), // high-pressure sodium vapour (≈2000 K)
  lampIntensity: 2200, // cd (downward luminaire)
  pointLights: Array.from({ length: MAX_POINT_LIGHTS }, (): PointLightEntry => ({
    x: 0,
    y: 0,
    z: 0,
    r: 1,
    g: 1,
    b: 1,
    intensity: 0,
    radius: 0.5,
  })),
  pointCount: 0,
  spot: {
    x: 0,
    y: 0.7,
    z: -0.5,
    dx: 0,
    dy: 0,
    dz: -1,
    cosInner: 0.9,
    cosOuter: 0.8,
    cutoff: 1.6,
    radius: 1,
    r: 1,
    g: 0.94,
    b: 0.84,
    intensity: 0,
  } as SpotLightEntry,
};

/** Clear dynamic lights; called once per frame before scene components register theirs. */
export function resetLights() {
  lightState.pointCount = 0;
  lightState.spot.intensity = 0;
}

export function addPointLight(
  x: number,
  y: number,
  z: number,
  r: number,
  g: number,
  b: number,
  intensity: number,
  radius = 0.4,
) {
  const i = lightState.pointCount;
  if (i >= MAX_POINT_LIGHTS || intensity <= 0) return;
  const e = lightState.pointLights[i];
  e.x = x;
  e.y = y;
  e.z = z;
  e.r = r;
  e.g = g;
  e.b = b;
  e.intensity = intensity;
  e.radius = radius;
  lightState.pointCount = i + 1;
}

interface SkyKey {
  e: number;
  zenith: RGB;
  horizon: RGB;
  ground: RGB;
  hemiSky: RGB;
  hemiGround: RGB;
  hemiI: number;
  sunCol: RGB;
  sunI: number;
  ambient: number;
  stars: number;
}

/** Sky palette keyed by solar elevation (deg). Linear-light values. */
const SKY_KEYS: SkyKey[] = [
  {
    e: -18,
    zenith: [0.004, 0.006, 0.012],
    horizon: [0.012, 0.016, 0.026],
    ground: [0.004, 0.004, 0.005],
    hemiSky: [0.06, 0.08, 0.14],
    hemiGround: [0.02, 0.02, 0.02],
    hemiI: 0.12,
    sunCol: [1, 0.9, 0.8],
    sunI: 0,
    ambient: 0.018,
    stars: 1,
  },
  {
    e: -10,
    zenith: [0.008, 0.012, 0.028],
    horizon: [0.03, 0.035, 0.06],
    ground: [0.006, 0.006, 0.007],
    hemiSky: [0.1, 0.13, 0.24],
    hemiGround: [0.03, 0.03, 0.03],
    hemiI: 0.15,
    sunCol: [1, 0.7, 0.5],
    sunI: 0,
    ambient: 0.025,
    stars: 0.8,
  },
  {
    e: -5,
    zenith: [0.03, 0.045, 0.1],
    horizon: [0.22, 0.14, 0.12],
    ground: [0.012, 0.012, 0.014],
    hemiSky: [0.14, 0.18, 0.32],
    hemiGround: [0.05, 0.04, 0.04],
    hemiI: 0.22,
    sunCol: [1, 0.5, 0.25],
    sunI: 0,
    ambient: 0.07,
    stars: 0.25,
  },
  {
    e: -1,
    zenith: [0.1, 0.16, 0.32],
    horizon: [0.75, 0.42, 0.24],
    ground: [0.03, 0.025, 0.02],
    hemiSky: [0.35, 0.35, 0.5],
    hemiGround: [0.12, 0.08, 0.06],
    hemiI: 0.4,
    sunCol: [1, 0.45, 0.2],
    sunI: 0.5,
    ambient: 0.22,
    stars: 0,
  },
  {
    e: 3,
    zenith: [0.2, 0.32, 0.58],
    horizon: [0.95, 0.62, 0.38],
    ground: [0.06, 0.05, 0.04],
    hemiSky: [0.6, 0.6, 0.72],
    hemiGround: [0.2, 0.15, 0.1],
    hemiI: 0.65,
    sunCol: [1, 0.62, 0.32],
    sunI: 1.8,
    ambient: 0.5,
    stars: 0,
  },
  {
    e: 12,
    zenith: [0.26, 0.4, 0.68],
    horizon: [0.85, 0.8, 0.74],
    ground: [0.08, 0.075, 0.07],
    hemiSky: [0.7, 0.75, 0.9],
    hemiGround: [0.25, 0.22, 0.18],
    hemiI: 0.9,
    sunCol: [1, 0.9, 0.75],
    sunI: 3.0,
    ambient: 0.75,
    stars: 0,
  },
  {
    e: 40,
    zenith: [0.28, 0.44, 0.74],
    horizon: [0.74, 0.79, 0.86],
    ground: [0.09, 0.09, 0.085],
    hemiSky: [0.75, 0.82, 0.95],
    hemiGround: [0.28, 0.26, 0.22],
    hemiI: 1.0,
    sunCol: [1, 0.97, 0.92],
    sunI: 3.4,
    ambient: 0.9,
    stars: 0,
  },
  {
    e: 90,
    zenith: [0.28, 0.44, 0.74],
    horizon: [0.74, 0.79, 0.86],
    ground: [0.09, 0.09, 0.085],
    hemiSky: [0.75, 0.82, 0.95],
    hemiGround: [0.28, 0.26, 0.22],
    hemiI: 1.0,
    sunCol: [1, 0.97, 0.92],
    sunI: 3.4,
    ambient: 0.9,
    stars: 0,
  },
];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mixRGB = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

function palette(e: number) {
  const clamped = Math.min(90, Math.max(-18, e));
  let k0 = SKY_KEYS[0];
  let k1 = SKY_KEYS[SKY_KEYS.length - 1];
  for (let i = 0; i < SKY_KEYS.length - 1; i++) {
    if (clamped >= SKY_KEYS[i].e && clamped <= SKY_KEYS[i + 1].e) {
      k0 = SKY_KEYS[i];
      k1 = SKY_KEYS[i + 1];
      break;
    }
  }
  const t = k1.e === k0.e ? 0 : (clamped - k0.e) / (k1.e - k0.e);
  return {
    zenith: mixRGB(k0.zenith, k1.zenith, t),
    horizon: mixRGB(k0.horizon, k1.horizon, t),
    ground: mixRGB(k0.ground, k1.ground, t),
    hemiSky: mixRGB(k0.hemiSky, k1.hemiSky, t),
    hemiGround: mixRGB(k0.hemiGround, k1.hemiGround, t),
    hemiI: lerp(k0.hemiI, k1.hemiI, t),
    sunCol: mixRGB(k0.sunCol, k1.sunCol, t),
    sunI: lerp(k0.sunI, k1.sunI, t),
    ambient: lerp(k0.ambient, k1.ambient, t),
    stars: lerp(k0.stars, k1.stars, t),
  };
}

/**
 * Translate the live atmosphere model + solar state into lighting targets for the scene.
 * Heavy aerosol layers dim the sky light reaching the road (absorption through the boundary layer)
 * and diffuse direct sunlight — the gloomy, shadowless look of a severe smog day.
 */
export function setAtmosphereTarget(model: AtmosphereModel, sun: SunState, haze?: THREE.Color) {
  const p = palette(sun.elevationDeg);
  const T = lightState.t;

  T.betaSmog.set(model.betaSmogRGB[0], model.betaSmogRGB[1], model.betaSmogRGB[2]);
  T.betaFog.set(model.betaFogRGB[0], model.betaFogRGB[1], model.betaFogRGB[2]);
  T.fogHeight = model.fogHeightM;
  T.g = model.phaseG;
  T.albedo = model.scatteringAlbedo;
  T.patchiness = model.patchiness;

  // Dense winter fog + aerosol layer attenuates sky & sun overhead (overcast gloomy midday in 60 m fog)
  const fogDim = Math.min(1, Math.max(0.28, model.morM / 280));
  const skyThroughSmog = Math.max(0.22, Math.exp(-model.betaAerosol * 350) * fogDim);
  const ambientScale = p.ambient * skyThroughSmog;
  const glow = Math.max(0, lightingConfig.skyglowFloor);
  T.ambient.set(
    Math.max(model.hazeTint[0] * ambientScale, model.hazeTint[0] * glow),
    Math.max(model.hazeTint[1] * ambientScale, model.hazeTint[1] * glow),
    Math.max(model.hazeTint[2] * ambientScale, model.hazeTint[2] * glow),
  );

  // Direct sun diffused by the aerosol + dense fog layer along its slant path
  const sinEl = Math.max(0.08, Math.sin(Math.max(0.1, sun.elevationDeg) * (Math.PI / 180)));
  const sunThroughSmog =
    sun.elevationDeg > 0 ? Math.max(0.05, Math.exp(-model.betaAerosol * model.smogHeightM / sinEl) * fogDim) : 1;
  const sunI = p.sunI * sunThroughSmog;
  T.sunCol.set(p.sunCol[0] * sunI, p.sunCol[1] * sunI, p.sunCol[2] * sunI);
  T.sunDir.set(sun.dir[0], sun.dir[1], sun.dir[2]).normalize();

  T.zenith.set(p.zenith[0], p.zenith[1], p.zenith[2]);
  T.horizon.set(p.horizon[0], p.horizon[1], p.horizon[2]);
  if (haze) {
    const weight = 1 - Math.exp(-model.betaTotal * 250);
    const skyLight = 0.09 + sun.daylight * 1.35 * Math.max(0.38, fogDim);
    T.horizon.lerp(horizonTint.set(haze.r, haze.g, haze.b).multiplyScalar(skyLight), weight);
    T.zenith.lerp(horizonTint, weight * 0.35);
  }
  T.ground.set(p.ground[0], p.ground[1], p.ground[2]);
  T.hemiSky.set(p.hemiSky[0] * skyThroughSmog, p.hemiSky[1] * skyThroughSmog, p.hemiSky[2] * skyThroughSmog);
  T.hemiGround.set(p.hemiGround[0], p.hemiGround[1], p.hemiGround[2]);
  T.hemiI = p.hemiI * Math.max(0.35, fogDim);
  T.lampOn = sun.streetlightsOn || model.morM < 180 ? 1 : 0;
  T.stars = p.stars;
  T.sunDisc = sun.elevationDeg > -1 ? 1 : 0;

  lightState.timeMs = Date.now();
  lightState.elevationDeg = sun.elevationDeg;
  lightState.phase = sun.phase;
}

/** Override the timestamp used for the HUD (called by scene drivers when simulating forecast hours). */
export function setLightingTime(ms: number) {
  lightState.timeMs = ms;
}

function tickV(cur: V3, tgt: V3, k: number) {
  cur.lerp(tgt, k);
}

/** Per-frame smoothing of all lighting quantities toward live targets. */
export function tickLighting(dt: number) {
  const k = 1 - Math.exp(-dt * 3.2);
  const c = lightState.c;
  const t = lightState.t;
  tickV(c.betaSmog, t.betaSmog, k);
  tickV(c.betaFog, t.betaFog, k);
  c.fogHeight = lerp(c.fogHeight, t.fogHeight, k);
  c.g = lerp(c.g, t.g, k);
  c.albedo = lerp(c.albedo, t.albedo, k);
  c.patchiness = lerp(c.patchiness, t.patchiness, k);
  tickV(c.ambient, t.ambient, k);
  tickV(c.sunDir, t.sunDir, k);
  c.sunDir.normalize();
  tickV(c.sunCol, t.sunCol, k);
  tickV(c.zenith, t.zenith, k);
  tickV(c.horizon, t.horizon, k);
  tickV(c.ground, t.ground, k);
  tickV(c.hemiSky, t.hemiSky, k);
  tickV(c.hemiGround, t.hemiGround, k);
  c.hemiI = lerp(c.hemiI, t.hemiI, k);
  c.lampOn = lerp(c.lampOn, t.lampOn, k);
  c.stars = lerp(c.stars, t.stars, k);
  c.sunDisc = lerp(c.sunDisc, t.sunDisc, k);
  if (c.lampOn < 0.002) c.lampOn = 0;
}

export { MAX_STEPS };
