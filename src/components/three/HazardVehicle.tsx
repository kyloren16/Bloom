import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { addPointLight, lightState } from "@/components/three/volumetrics/lightingState";
import { activeLeadDistance, sceneState } from "@/components/three/sceneState";
import { clamp } from "@/utils/geo";

/** Weathered red/white retro-reflective chevron tape for the unlit parked truck. */
function makeReflectorTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 32;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#4d4c49";
  ctx.fillRect(0, 0, 256, 32);
  for (let x = -32; x < 288; x += 28) {
    ctx.fillStyle = Math.floor((x + 32) / 28) % 2 === 0 ? "#c83c34" : "#b8b4aa";
    ctx.beginPath();
    ctx.moveTo(x, 32);
    ctx.lineTo(x + 14, 0);
    ctx.lineTo(x + 28, 0);
    ctx.lineTo(x + 14, 32);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = "rgba(18,16,14,0.42)";
  ctx.fillRect(62, 0, 26, 32);
  ctx.fillRect(184, 0, 34, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Dual-mode North India highway hazard vehicle:
 *  - `car`: Standard car with LED tail lamps, high-mount brake light (emergency flare) and pulsing hazards.
 *    Tail lamps are registered as real point lights → red halos and wet-road reflections are scattered light.
 *  - `parked_truck`: Unlit parked truck straddling the left lane — dark silhouette, only a faint chevron strip.
 */
export function HazardVehicle() {
  const carGroup = useRef<THREE.Group>(null);
  const truckGroup = useRef<THREE.Group>(null);

  const tailMat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.14, 0.2), toneMapped: false }), []);
  const brakeMat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 0.12, 0.16), toneMapped: false }), []);
  const blinkMat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(5.5, 2.8, 0.35), toneMapped: false }), []);
  const plateMat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 1.3, 1.1), toneMapped: false }), []);
  const bodyMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#1b1f26", metalness: 0.65, roughness: 0.35 }), []);
  const glassMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#080a0e", metalness: 0.9, roughness: 0.12 }), []);
  const tyreMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#0b0c0f", roughness: 0.95 }), []);
  const tailLightRef = useRef<THREE.PointLight>(null);

  const reflectorTex = useMemo(() => makeReflectorTexture(), []);
  const truckCargoMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#191817", roughness: 0.92, metalness: 0.1 }), []);
  const truckTarpMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#1e2124", roughness: 0.96, metalness: 0.04 }), []);
  const truckFrameMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#111214", roughness: 0.85, metalness: 0.35 }), []);
  const stripMat = useMemo(
    () => new THREE.MeshBasicMaterial({ map: reflectorTex, color: new THREE.Color(0.35, 0.25, 0.22) }),
    [reflectorTex],
  );
  const sideReflMat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(0.45, 0.12, 0.1) }), []);

  useEffect(
    () => () => {
      tailMat.dispose();
      brakeMat.dispose();
      blinkMat.dispose();
      plateMat.dispose();
      bodyMat.dispose();
      glassMat.dispose();
      tyreMat.dispose();
      reflectorTex.dispose();
      truckCargoMat.dispose();
      truckTarpMat.dispose();
      truckFrameMat.dispose();
      stripMat.dispose();
      sideReflMat.dispose();
    },
    [
      tailMat,
      brakeMat,
      blinkMat,
      plateMat,
      bodyMat,
      glassMat,
      tyreMat,
      reflectorTex,
      truckCargoMat,
      truckTarpMat,
      truckFrameMat,
      stripMat,
      sideReflMat,
    ],
  );

  useFrame((state) => {
    const isTruck = sceneState.hazardMode === "parked_truck";
    const dist = activeLeadDistance();
    const t = state.clock.elapsedTime;
    const hardBrake = sceneState.reaction.hardBrakeFlash;
    const dayFactor = 1 / (1 + Math.max(lightAmbient(), lightSun() * 0.5) * 1.5);

    if (carGroup.current) {
      carGroup.current.visible = !isTruck;
      if (!isTruck) {
        carGroup.current.position.z = -dist;
        carGroup.current.position.x = sceneState.reaction.active ? 0 : Math.sin(t * 0.6) * 0.12;
        if (hardBrake) {
          tailMat.color.setRGB(11.5, 0.16, 0.18);
          brakeMat.color.setRGB(12.5, 0.18, 0.18);
          if (tailLightRef.current) tailLightRef.current.intensity = 24;
        } else {
          tailMat.color.setRGB(5.0, 0.14, 0.2);
          brakeMat.color.setRGB(4.2, 0.12, 0.16);
          if (tailLightRef.current) tailLightRef.current.intensity = 8;
        }
        const on = Math.sin(t * Math.PI * 2 * (hardBrake ? 3.2 : 1.3)) > 0;
        blinkMat.color.setRGB(on ? 5.8 : 0.25, on ? 3.0 : 0.12, on ? 0.35 : 0.02);

        // Register tail lamps (brake = 220 cd, tail = 45 cd) + hazard blinkers for the volumetric pass
        const gx = carGroup.current.position.x;
        const gz = -dist + 2.25;
        const tailI = (hardBrake ? 220 : 45) * dayFactor;
        addPointLight(gx - 0.6, 0.9, gz, 1.0, 0.08, 0.1, tailI, 0.35);
        addPointLight(gx + 0.6, 0.9, gz, 1.0, 0.08, 0.1, tailI, 0.35);
        if (on) {
          const hzI = 90 * dayFactor;
          addPointLight(gx - 0.86, 0.9, gz, 1.0, 0.55, 0.08, hzI, 0.3);
          addPointLight(gx + 0.86, 0.9, gz, 1.0, 0.55, 0.08, hzI, 0.3);
        }
      }
    }

    if (truckGroup.current) {
      truckGroup.current.visible = isTruck;
      if (isTruck) {
        truckGroup.current.position.z = -dist;
        truckGroup.current.position.x = sceneState.reaction.active ? -0.18 : -0.34;
        const modeReach =
          sceneState.headlightMode === "off"
            ? 6
            : sceneState.headlightMode === "fog"
              ? 42
              : sceneState.headlightMode === "low"
                ? 34
                : 28;
        const baseGlow = clamp(Math.exp(-Math.max(0, dist - 8) / modeReach), 0.06, 1.0);
        const returnGlow = sceneState.headlightMode === "off" ? baseGlow * 0.25 : baseGlow;
        const glint = hardBrake ? clamp(returnGlow * 1.65 + 0.25, 0.35, 1.6) : returnGlow * 0.95;
        stripMat.color.setRGB(0.2 + glint * 1.15, 0.18 + glint * 0.85, 0.16 + glint * 0.62);
        sideReflMat.color.setRGB(0.18 + glint * 1.2, 0.05 + glint * 0.16, 0.04 + glint * 0.12);
      }
    }
  });

  return (
    <group>
      <group ref={carGroup} position={[0, 0, -60]}>
        <mesh position={[0, 0.78, 0]} material={bodyMat}>
          <boxGeometry args={[1.85, 0.62, 4.4]} />
        </mesh>
        <mesh position={[0, 1.33, 0.2]} material={bodyMat}>
          <boxGeometry args={[1.68, 0.52, 2.3]} />
        </mesh>
        <mesh position={[0, 1.33, 1.36]} material={glassMat}>
          <planeGeometry args={[1.5, 0.42]} />
        </mesh>
        <mesh position={[0, 0.5, 2.22]} material={bodyMat}>
          <boxGeometry args={[1.9, 0.3, 0.1]} />
        </mesh>
        {(
          [
            [-0.86, 1.4],
            [0.86, 1.4],
            [-0.86, -1.4],
            [0.86, -1.4],
          ] as Array<[number, number]>
        ).map(([x, z], i) => (
          <mesh key={i} position={[x, 0.34, z]} rotation={[0, 0, Math.PI / 2]} material={tyreMat}>
            <cylinderGeometry args={[0.34, 0.34, 0.24, 14]} />
          </mesh>
        ))}
        {[-0.6, 0.6].map((x) => (
          <mesh key={`tail-${x}`} position={[x, 0.9, 2.21]} material={tailMat}>
            <boxGeometry args={[0.46, 0.15, 0.06]} />
          </mesh>
        ))}
        <mesh position={[0, 1.6, 1.37]} material={brakeMat}>
          <boxGeometry args={[0.56, 0.055, 0.04]} />
        </mesh>
        {[-0.86, 0.86].map((x) => (
          <mesh key={`blink-${x}`} position={[x, 0.9, 2.21]} material={blinkMat}>
            <boxGeometry args={[0.16, 0.15, 0.06]} />
          </mesh>
        ))}
        <mesh position={[0, 0.62, 2.23]} material={plateMat}>
          <boxGeometry args={[0.5, 0.11, 0.02]} />
        </mesh>
        <pointLight ref={tailLightRef} position={[0, 0.8, 2.8]} color="#ff2030" intensity={8} distance={10} decay={2} />
      </group>

      <group ref={truckGroup} position={[-0.34, 0, -60]} visible={false}>
        <mesh position={[0, 2.05, -0.4]} material={truckCargoMat}>
          <boxGeometry args={[2.46, 2.15, 6.8]} />
        </mesh>
        <mesh position={[0, 3.24, -0.4]} material={truckTarpMat}>
          <boxGeometry args={[2.42, 0.42, 6.65]} />
        </mesh>
        {[-0.82, 0, 0.82].map((x) => (
          <mesh key={`rib-${x}`} position={[x, 2.02, 3.02]} material={truckFrameMat}>
            <boxGeometry args={[0.09, 2.1, 0.06]} />
          </mesh>
        ))}
        <mesh position={[0, 0.92, -0.2]} material={truckFrameMat}>
          <boxGeometry args={[2.36, 0.24, 6.9]} />
        </mesh>
        <mesh position={[0, 0.58, 3.04]} material={truckFrameMat}>
          <boxGeometry args={[2.22, 0.14, 0.1]} />
        </mesh>
        {[-0.88, 0.88].map((x) => (
          <mesh key={`flap-${x}`} position={[x, 0.44, 2.9]} material={tyreMat}>
            <boxGeometry args={[0.52, 0.54, 0.04]} />
          </mesh>
        ))}
        {(
          [
            [-1.02, 1.9],
            [-0.72, 1.9],
            [0.72, 1.9],
            [1.02, 1.9],
            [-1.02, 0.7],
            [1.02, 0.7],
            [-1.04, -2.5],
            [1.04, -2.5],
          ] as Array<[number, number]>
        ).map(([x, z], i) => (
          <mesh key={`tw-${i}`} position={[x, 0.5, z]} rotation={[0, 0, Math.PI / 2]} material={tyreMat}>
            <cylinderGeometry args={[0.5, 0.5, 0.28, 14]} />
          </mesh>
        ))}
        <mesh position={[0, 0.59, 3.1]} material={stripMat}>
          <planeGeometry args={[2.14, 0.1]} />
        </mesh>
        {[-1.1, 1.1].map((x) => (
          <mesh key={`sr-${x}`} position={[x, 1.12, 3.03]} material={sideReflMat}>
            <planeGeometry args={[0.16, 0.08]} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function lightAmbient() {
  return Math.max(lightState.c.ambient.x, lightState.c.ambient.y, lightState.c.ambient.z);
}
function lightSun() {
  return Math.max(lightState.c.sunCol.x, lightState.c.sunCol.y, lightState.c.sunCol.z);
}