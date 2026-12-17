import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { sceneState } from "@/components/three/sceneState";
import { lightState } from "@/components/three/volumetrics/lightingState";

interface SpotPreset {
  color: [number, number, number];
  intensity: number;
  aimDeg: number;
  innerDeg: number;
  outerDeg: number;
  cutoffDeg: number;
  radius: number;
  spotIntensity: number;
  spotAngle: number;
  spotDistance: number;
}

/**
 * Headlamp photometry per mode. Intensities are approximate luminous intensities (cd) of the
 * beam core; low beams and fog lamps carry a horizontal cut-line so nothing is thrown above the
 * horizon — which is precisely why they backscatter far less fog into the driver's eyes.
 */
const PRESETS: Record<"high" | "low" | "fog", SpotPreset> = {
  high: {
    color: [0.86, 0.92, 1.0],
    intensity: 68000,
    aimDeg: 1.2,
    innerDeg: 10,
    outerDeg: 17,
    cutoffDeg: 90,
    radius: 4.6,
    spotIntensity: 210,
    spotAngle: 0.5,
    spotDistance: 140,
  },
  low: {
    color: [1.0, 0.94, 0.84],
    intensity: 7600,
    aimDeg: -3.6,
    innerDeg: 16,
    outerDeg: 34,
    cutoffDeg: 0.6,
    radius: 4.6,
    spotIntensity: 135,
    spotAngle: 0.52,
    spotDistance: 105,
  },
  fog: {
    color: [1.0, 0.72, 0.3],
    intensity: 3600,
    aimDeg: -7.5,
    innerDeg: 34,
    outerDeg: 58,
    cutoffDeg: 1.2,
    radius: 4.6,
    spotIntensity: 165,
    spotAngle: 0.82,
    spotDistance: 82,
  },
};

const DEG = Math.PI / 180;

/**
 * 3-Way Headlight rig. A real SpotLight lights the standard materials; the *same* photometry is
 * registered as the volumetric spot so the fog veil is produced by genuine single scattering
 * (high beam → long lit path at eye level → strong backscatter; low/fog → cut-line → minimal veil).
 */
export function HeadlightRig() {
  const { camera } = useThree();
  const spotRef = useRef<THREE.SpotLight>(null);
  const colorTmp = useMemo(() => new THREE.Color(), []);
  const smooth = useRef({ aim: -3.4, inner: 26, outer: 42, cutoff: 0.8, intensity: 12000, y: 0.66, r: 1, g: 0.94, b: 0.84 });

  useEffect(() => {
    sceneState.beam = 1.15;
  }, []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    const k = 1 - Math.exp(-dt * 7);
    const mode = sceneState.headlightMode;
    const p = PRESETS[mode];
    const baseY = mode === "fog" ? 0.38 : sceneState.headlightY;
    const s = smooth.current;
    s.aim += (p.aimDeg - s.aim) * k;
    s.inner += (p.innerDeg - s.inner) * k;
    s.outer += (p.outerDeg - s.outer) * k;
    s.cutoff += (p.cutoffDeg - s.cutoff) * k;
    s.intensity += (p.intensity - s.intensity) * k;
    s.y += (baseY - s.y) * k;
    s.r += (p.color[0] - s.r) * k;
    s.g += (p.color[1] - s.g) * k;
    s.b += (p.color[2] - s.b) * k;

    const camPos = camera.position;
    const x = 0;
    const y = camPos.y - sceneState.eyeHeight + s.y;
    const z = camPos.z - 0.6;
    const aim = s.aim * DEG;
    const dx = 0;
    const dy = Math.sin(aim);
    const dz = -Math.cos(aim);

    if (spotRef.current) {
      colorTmp.setRGB(s.r, s.g, s.b);
      spotRef.current.color.lerp(colorTmp, k);
      spotRef.current.position.set(x, y + 0.1, z + 0.9);
      spotRef.current.angle = p.spotAngle;
      spotRef.current.intensity = p.spotIntensity;
      spotRef.current.distance = p.spotDistance;
      spotRef.current.target.position.set(x + dx * 60, y + dy * 60, z + 0.9 + dz * 60);
      spotRef.current.target.updateMatrixWorld();
    }

    const sp = lightState.spot;
    sp.x = x;
    sp.y = y;
    sp.z = z;
    sp.dx = dx;
    sp.dy = dy;
    sp.dz = dz;
    sp.cosInner = Math.cos(s.inner * DEG);
    sp.cosOuter = Math.cos(s.outer * DEG);
    sp.cutoff = s.cutoff * DEG;
    sp.radius = p.radius;
    sp.r = s.r;
    sp.g = s.g;
    sp.b = s.b;
    sp.intensity = s.intensity * daylightLampFactor();
  });

  return (
    <spotLight
      ref={spotRef}
      position={[0, 0.8, 0.3]}
      angle={0.52}
      penumbra={0.7}
      intensity={135}
      distance={105}
      decay={1.55}
      color="#fff1d2"
    />
  );
}


/** Headlamp in-scatter is still physically present by day but visually irrelevant next to sunlight. */
function daylightLampFactor() {
  const maxAmb = Math.max(lightState.c.ambient.x, lightState.c.ambient.y, lightState.c.ambient.z);
  const sun = Math.max(lightState.c.sunCol.x, lightState.c.sunCol.y, lightState.c.sunCol.z);
  const daylight = maxAmb + sun * 0.5;
  return 1 / (1 + daylight * 1.5);
}
