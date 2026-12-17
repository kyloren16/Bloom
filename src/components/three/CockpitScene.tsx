import { Bloom, EffectComposer, ToneMapping } from "@react-three/postprocessing";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ToneMappingMode } from "postprocessing";
import type * as THREE from "three";
import { createRef, useEffect, useMemo, useRef, type RefObject } from "react";
import { useShallow } from "zustand/react/shallow";
import { ARBrakingOverlay } from "@/components/three/ARBrakingOverlay";
import { AtmosphereRig } from "@/components/three/volumetrics/AtmosphereRig";
import { HazardVehicle } from "@/components/three/HazardVehicle";
import { HeadlightRig } from "@/components/three/HeadlightRig";
import { Highway } from "@/components/three/Highway";
import { PiPMinimap } from "@/components/three/PiPMinimap";
import { ReactionTestOverlay } from "@/components/three/ReactionTestOverlay";
import { ParticulatePass, SmogParticulates } from "@/components/three/SmogParticulates";
import { PREVIEW_FPS, PREVIEW_HEIGHT, PREVIEW_WIDTH, publishPreviewFrame } from "@/components/three/previewFrames";
import { activeSpeedKmh, sceneState, useSceneDriver } from "@/components/three/sceneState";
import { SmogVolumeEffect } from "@/components/three/volumetrics/SmogVolumeEffect";
import { StreetLights, lampLayout } from "@/components/three/volumetrics/StreetLights";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import { audioEngine } from "@/utils/audioEngine";
import { clamp } from "@/utils/geo";

/** Per-frame integration: road scroll, vehicle-class eye height, braking nose-dive & audio hum. */
type Windshield = Record<"mist" | "wipers" | "warning", RefObject<HTMLDivElement | null>>;

function FrameDriver({ active, windshield }: { active: boolean; windshield: Windshield }) {
  const { camera } = useThree();
  const prevCollision = useRef(false);

  useFrame((state, delta) => {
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

    audioEngine.updateSpeed(speed, active);
    const isUnsafeNow = active && sceneState.collision && !sceneState.reaction.active;
    if (isUnsafeNow && !prevCollision.current) audioEngine.playWarningChime(false);
    prevCollision.current = isUnsafeNow;

    if (active) {
      const { humidity, vehicleClass, defoggerOn, headlightMode, effectiveVisibility, hasRoute } = sceneState;
      const mist = hasRoute && humidity >= 88 && vehicleClass !== "two_wheeler";
      const opacity = mist && !defoggerOn ? clamp((humidity - 86) / 14, 0.28, 0.72).toFixed(3) : "0";
      const glareWarning = hasRoute && headlightMode === "high" && effectiveVisibility < 450;
      if (windshield.mist.current && windshield.mist.current.style.opacity !== opacity) {
        windshield.mist.current.style.opacity = opacity;
      }
      if (windshield.wipers.current && windshield.wipers.current.hidden === (mist && defoggerOn)) {
        windshield.wipers.current.hidden = !(mist && defoggerOn);
      }
      if (windshield.warning.current && windshield.warning.current.hidden === glareWarning) {
        windshield.warning.current.hidden = !glareWarning;
      }
    }
  });

  return null;
}

/** Vehicle-class foreground silhouettes (unlit, immune to fog so the cabin reads crisply). */
function VehicleForeground() {
  const vc = useDrishtiStore((s) => s.vehicleClass);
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

function Lamps() {
  return (
    <StreetLights
      getScroll={() => sceneState.scroll}
      getLayout={() => lampLayout(sceneState.divided === 1, sceneState.roadCenterX, sceneState.roadWidth)}
      viewerZ={0.2}
      aheadSign={-1}
    />
  );
}

function PreviewFrames({ enabled }: { enabled: boolean }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => { if (!document.hidden) invalidate(); }, 1000 / PREVIEW_FPS);
    invalidate();
    return () => window.clearInterval(timer);
  }, [enabled, invalidate]);
  // Priority 2 runs after the composer's fog, particles, bloom and tone mapping.
  useFrame(({ gl }) => { if (enabled) publishPreviewFrame(gl.domElement); }, 2);
  return null;
}

export function CockpitScene({ active }: { active: boolean }) {
  useSceneDriver();
  const particles = useMemo(() => new ParticulatePass(), []);
  const windshield = useMemo<Windshield>(() => ({
    mist: createRef<HTMLDivElement>(), wipers: createRef<HTMLDivElement>(), warning: createRef<HTMLDivElement>(),
  }), []);
  const { hasRoute, preview, audioEnabled, voiceEnabled } = useDrishtiStore(
    useShallow((s) => ({
      hasRoute: s.analysis !== null,
      preview: s.activeTab === "map" && s.analysis !== null,
      audioEnabled: s.audioEnabled,
      voiceEnabled: s.voiceEnabled,
    })),
  );

  useEffect(() => {
    audioEngine.setEnabled(audioEnabled && active);
    if (!active) audioEngine.cancelSpeech();
  }, [audioEnabled, active]);

  useEffect(() => {
    if (!voiceEnabled) audioEngine.cancelSpeech();
  }, [voiceEnabled]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-canvas">
      <Canvas
        style={preview ? { width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT } : undefined}
        resize={{ offsetSize: true }}
        dpr={preview ? 1 : [1, 1.5]}
        frameloop={active ? "always" : preview ? "demand" : "never"}
        gl={{ antialias: false, powerPreference: "high-performance", stencil: false }}
        camera={{ fov: 58, near: 0.1, far: 2600, position: [0, 1.18, 0.2] }}
        onCreated={({ camera }) => {
          camera.lookAt(0, 0.95, -42);
        }}
      >
        <AtmosphereRig />
        <FrameDriver active={active} windshield={windshield} />
        <ambientLight intensity={0.02} />
        <HeadlightRig />
        <SmogParticulates pass={particles} />
        <Lamps />
        <Highway />
        <HazardVehicle />
        <ARBrakingOverlay />
        <VehicleForeground />
        <EffectComposer multisampling={0}>
          <Volumetrics />
          <primitive object={particles} dispose={null} />
          <Bloom luminanceThreshold={1.05} luminanceSmoothing={0.3} intensity={0.9} mipmapBlur radius={0.7} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
        <PreviewFrames enabled={preview} />
      </Canvas>

      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 86% 78% at 50% 46%, transparent 58%, rgba(23,25,28,0.42) 100%), linear-gradient(180deg, rgba(23,25,28,0.55) 0%, transparent 16%, transparent 90%, rgba(23,25,28,0.75) 100%)",
        }}
      />

      <div
        ref={windshield.mist}
        className="pointer-events-none absolute inset-0 transition-opacity duration-700"
        style={{
          opacity: 0,
          background:
            "radial-gradient(ellipse 58% 52% at 50% 48%, rgba(206,216,226,0) 40%, rgba(202,212,222,0.34) 76%, rgba(190,202,214,0.62) 100%)",
        }}
      />
      <div hidden ref={windshield.wipers} className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="wiper-blade absolute bottom-0 left-[38%] h-[68%] w-[3px] origin-bottom bg-[#17191c]/70" />
        <div className="wiper-blade wiper-blade-r absolute bottom-0 left-[72%] h-[62%] w-[3px] origin-bottom bg-[#17191c]/70" />
      </div>

      <div hidden ref={windshield.warning} className="pointer-events-none absolute left-1/2 top-[68px] z-20 -translate-x-1/2 whitespace-nowrap rounded-full border border-warn/60 bg-[#3A2F10] px-3 py-1 text-[11px] font-medium text-warn">
        High-beam backscatter glare — switch to Low Beam or Yellow Fog (3000K)
      </div>
      <ReactionTestOverlay />
      <PiPMinimap />

      {!hasRoute && (
        <div className="pointer-events-none absolute bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-line bg-surface px-4 py-1.5 text-xs text-ink-2">
          Standby · Analyze a route to drive the scene with live telemetry
        </div>
      )}
    </div>
  );
}
