import { Bloom, EffectComposer, ToneMapping } from "@react-three/postprocessing";
import { createRoot, extend, useFrame, useThree } from "@react-three/fiber";
import { BloomEffect, ToneMappingMode } from "postprocessing";
import * as THREE from "three";
import { useEffect, useMemo, useRef } from "react";
import { ARBrakingOverlay, projectLabels } from "@/components/three/ARBrakingOverlay";
import { EnvWorld } from "@/components/three/EnvWorld";
import { AtmosphereRig } from "@/components/three/volumetrics/AtmosphereRig";
import { HeadlightRig } from "@/components/three/HeadlightRig";
import { ParticulatePass, SmogParticulates } from "@/components/three/SmogParticulates";
import { activeSpeedKmh, sceneState } from "./renderState";
import { SmogVolumeEffect } from "@/components/three/volumetrics/SmogVolumeEffect";
import { lightState } from "./volumetrics/lightingState";
import type { CockpitInput } from "./cockpitFrames";

function CameraDriver() {
  useFrame((state, delta) => {
    const { camera } = state;
    const dt = Math.min(delta, 0.1);
    const speed = activeSpeedKmh();
    sceneState.scroll += (speed / 3.6) * dt;

    const t = state.clock.elapsedTime;
    const colShake = sceneState.collision && !sceneState.reaction.active ? 0.045 : 0;
    const impactShake = sceneState.reaction.impactShake * 0.18;
    const shake = colShake + impactShake;
    const speedBob = speed / 100;
    const eyeY = sceneState.eyeHeight;

    camera.position.x = Math.sin(t * 0.9) * 0.012 + (Math.random() - 0.5) * shake;
    camera.position.y =
      eyeY - sceneState.reaction.noseDive * 1.4 + Math.sin(t * 2.1) * 0.006 * (0.4 + speedBob) + (Math.random() - 0.5) * shake;
    const lookY = eyeY > 2.0 ? 0.72 : eyeY > 1.45 ? 0.88 : 0.95;
    camera.lookAt(0, lookY - sceneState.reaction.noseDive * 18, -42);
    camera.rotation.z = (Math.random() - 0.5) * shake * 0.4;
  });
  return null;
}

/** Vehicle-class foreground silhouettes (unlit, immune to fog so the cabin reads crisply). */
function VehicleForeground({ vc }: { vc: typeof sceneState.vehicleClass }) {
  const groupRef = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!groupRef.current) return;
    groupRef.current.position.y = sceneState.eyeHeight - sceneState.reaction.noseDive * 1.2;
  });
  const dark = "#0b0d10";
  return (
    <group ref={groupRef} position={[0, 1.18, 0.2]}>
      {vc === "hatchback" && (
        <>
          <mesh position={[0, -0.58, -1.25]} rotation={[-0.07, 0, 0]}>
            <boxGeometry args={[4.4, 0.06, 1.2]} />
            <meshBasicMaterial color={dark} />
          </mesh>
          <mesh position={[0, -0.36, -0.56]} rotation={[0.12, 0, 0]}>
            <boxGeometry args={[4.8, 0.08, 0.46]} />
            <meshBasicMaterial color="#08090b" />
          </mesh>
        </>
      )}
      {vc === "suv" && (
        <>
          <mesh position={[0, -0.46, -1.38]} rotation={[-0.02, 0, 0]}>
            <boxGeometry args={[4.6, 0.08, 1.38]} />
            <meshBasicMaterial color="#0d1014" />
          </mesh>
          {[-0.68, 0.68].map((x) => (
            <mesh key={x} position={[x, -0.41, -1.35]} rotation={[-0.02, 0, 0]}>
              <boxGeometry args={[0.16, 0.03, 1.25]} />
              <meshBasicMaterial color="#14171c" />
            </mesh>
          ))}
          <mesh position={[0, -0.32, -0.54]} rotation={[0.1, 0, 0]}>
            <boxGeometry args={[5.0, 0.1, 0.46]} />
            <meshBasicMaterial color="#08090b" />
          </mesh>
        </>
      )}
      {vc === "two_wheeler" && (
        <>
          <mesh position={[0, -0.34, -0.68]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.018, 0.018, 0.92, 10]} />
            <meshBasicMaterial color="#111317" />
          </mesh>
          {[-0.44, 0.44].map((x) => (
            <mesh key={`grip-${x}`} position={[x, -0.34, -0.66]} rotation={[0, x > 0 ? -0.18 : 0.18, Math.PI / 2]}>
              <cylinderGeometry args={[0.028, 0.028, 0.24, 10]} />
              <meshBasicMaterial color="#08090b" />
            </mesh>
          ))}
          {[-0.36, 0.36].map((x) => (
            <mesh key={`lev-${x}`} position={[x, -0.34, -0.73]} rotation={[0, x > 0 ? -0.22 : 0.22, Math.PI / 2]}>
              <cylinderGeometry args={[0.008, 0.008, 0.18, 8]} />
              <meshBasicMaterial color="#3c4043" />
            </mesh>
          ))}
          <mesh position={[0, -0.31, -0.76]} rotation={[-0.4, 0, 0]}>
            <boxGeometry args={[0.22, 0.1, 0.06]} />
            <meshBasicMaterial color="#14161a" />
          </mesh>
          {[-0.34, 0.34].map((x) => (
            <group key={`mir-${x}`}>
              <mesh position={[x * 1.15, -0.23, -0.68]} rotation={[0, 0, x > 0 ? -0.45 : 0.45]}>
                <cylinderGeometry args={[0.007, 0.007, 0.22, 8]} />
                <meshBasicMaterial color="#181b20" />
              </mesh>
              <mesh position={[x * 1.48, -0.14, -0.68]}>
                <boxGeometry args={[0.14, 0.075, 0.025]} />
                <meshBasicMaterial color="#0c0e11" />
              </mesh>
            </group>
          ))}
          <mesh position={[0, -0.24, -0.84]} rotation={[-0.52, 0, 0]}>
            <planeGeometry args={[0.38, 0.14]} />
            <meshBasicMaterial color="#17191c" transparent opacity={0.48} />
          </mesh>
        </>
      )}
      {vc === "heavy_truck" && (
        <>
          <mesh position={[0, -0.36, -0.58]} rotation={[0.04, 0, 0]}>
            <boxGeometry args={[5.4, 0.18, 0.54]} />
            <meshBasicMaterial color="#08090b" />
          </mesh>
          <mesh position={[0, -0.26, -0.66]}>
            <boxGeometry args={[5.2, 0.03, 0.12]} />
            <meshBasicMaterial color="#171a1f" />
          </mesh>
          <mesh position={[0, 0.42, -0.64]}>
            <boxGeometry args={[5.0, 0.11, 0.16]} />
            <meshBasicMaterial color="#090a0d" />
          </mesh>
          {[-0.92, 0.92].map((x) => (
            <mesh key={`ap-${x}`} position={[x, 0.02, -0.68]}>
              <boxGeometry args={[0.075, 0.96, 0.08]} />
              <meshBasicMaterial color="#0a0c0f" />
            </mesh>
          ))}
        </>
      )}
    </group>
  );
}

/** Wires the custom volumetric effect into the composer and feeds it the road scroll. */
function Volumetrics() {
  const camera = useThree((s) => s.camera);
  const effect = useMemo(() => new SmogVolumeEffect(camera, { steps: 16, maxDist: 520, optics: sceneState }), [camera]);
  useEffect(() => () => effect.dispose(), [effect]);
  useFrame(() => {
    effect.scroll = sceneState.scroll;
  });
  return <primitive object={effect} dispose={null} />;
}


function CockpitBloom() {
  const bloom = useRef<BloomEffect>(null);
  useFrame(({ size }) => {
    // At 200 × 112 the last two blur levels would both be effectively one pixel.
    const pass = bloom.current?.mipmapBlurPass;
    const levels = size.width <= 200 ? 6 : 8;
    if (pass && pass.levels !== levels) pass.levels = levels;
  });
  return <Bloom ref={bloom} luminanceThreshold={1.05} luminanceSmoothing={0.3} intensity={0.9} mipmapBlur radius={0.7} />;
}

function World({ vehicle, ready }: { vehicle: typeof sceneState.vehicleClass; ready: () => void }) {
  const particles = useMemo(() => new ParticulatePass(), []);
  useEffect(ready, [ready]);
  return (
    <>
      <AtmosphereRig />
      <CameraDriver />
      <ambientLight intensity={0.02} />
      <HeadlightRig />
      <SmogParticulates pass={particles} />
      <EnvWorld />
      <ARBrakingOverlay />
      <VehicleForeground vc={vehicle} />
      <EffectComposer multisampling={0}>
        <Volumetrics />
        <primitive object={particles} dispose={null} />
        <CockpitBloom />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>
    </>
  );
}

// Use one renderer for both the map thumbnail and the full cockpit.
export async function createCockpit(canvas: HTMLCanvasElement | OffscreenCanvas, initial: CockpitInput) {
  extend({
    AmbientLight: THREE.AmbientLight, DirectionalLight: THREE.DirectionalLight,
    HemisphereLight: THREE.HemisphereLight, SpotLight: THREE.SpotLight,
    Mesh: THREE.Mesh, Group: THREE.Group, MeshBasicMaterial: THREE.MeshBasicMaterial,
    PlaneGeometry: THREE.PlaneGeometry, SphereGeometry: THREE.SphereGeometry,
    BoxGeometry: THREE.BoxGeometry, CylinderGeometry: THREE.CylinderGeometry,
  });
  const root = createRoot(canvas);
  await root.configure({
    frameloop: "never",
    size: { width: initial.width, height: initial.height, top: 0, left: 0 },
    dpr: initial.dpr,
    gl: { antialias: false, powerPreference: "high-performance", stencil: false },
    camera: { fov: 58, near: 0.1, far: 2600, position: [0, 1.18, 0.2] },
  });
  let vehicle = initial.scene.vehicleClass;
  let store!: ReturnType<typeof root.render>;
  function mount() {
    return new Promise<void>((resolve) => {
      store = root.render(<World vehicle={vehicle} ready={resolve} />);
    });
  }
  await mount();
  let previous = 0;
  let time = 0;
  return {
    async draw(input: CockpitInput) {
      const { width, height, dpr, scene, lighting, preview } = input;
      if (scene !== sceneState) {
        const { beamColor, fogColor, scroll: _scroll, ...values } = scene;
        Object.assign(sceneState, values);
        sceneState.beamColor.copy(beamColor);
        sceneState.fogColor.copy(fogColor);
        Object.assign(lightState.t, lighting);
        lightState.elevationDeg = input.elevation;
        lightState.phase = input.phase;
      }
      if (vehicle !== scene.vehicleClass) {
        vehicle = scene.vehicleClass;
        await mount();
      }
      const state = store.getState();
      if (state.viewport.dpr !== dpr) state.setDpr(dpr);
      if (state.size.width !== width || state.size.height !== height) state.setSize(width, height);
      const dt = previous ? Math.min(0.1, (input.now - previous) / 1000) : 1 / 60;
      previous = input.now;
      time += dt;
      state.advance(time, false);
      return preview ? null : projectLabels(state.camera, width, height);
    },
    dispose: () => root.unmount(),
  };
}
