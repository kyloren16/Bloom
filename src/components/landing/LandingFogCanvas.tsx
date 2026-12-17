import { Bloom, EffectComposer, ToneMapping } from "@react-three/postprocessing";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ToneMappingMode } from "postprocessing";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type * as THREEType from "three";
import type { LandingAnchorTelemetry } from "@/types";
import { AtmosphereRig } from "@/components/three/volumetrics/AtmosphereRig";
import {
  addPointLight,
  LAMP_ROAD_GAIN,
  lightState,
  lightingConfig,
  setAtmosphereTarget,
} from "@/components/three/volumetrics/lightingState";
import { SmogVolumeEffect } from "@/components/three/volumetrics/SmogVolumeEffect";
import { StreetLights } from "@/components/three/volumetrics/StreetLights";
import { ROAD_FRAG, ROAD_VERT } from "@/components/three/shaders";
import { modelAtmosphere } from "@/utils/atmosphere";
import { clamp } from "@/utils/geo";
import { sunPosition } from "@/utils/solar";

export interface LandingMotionRef {
  pointerX: number;
  pointerY: number;
  depart: number;
  speedMult: number;
}

interface DistantCarSpec {
  x: number;
  baseZ: number;
  speedDiff: number;
  hazard: boolean;
  oncoming?: boolean;
}

const DISTANT_CARS: DistantCarSpec[] = [
  { x: -9.8, baseZ: -28, speedDiff: 1.4, hazard: true },
  { x: -7.2, baseZ: -44, speedDiff: -1.2, hazard: false },
  { x: -11.0, baseZ: -68, speedDiff: 0.9, hazard: true },
  { x: 6.4, baseZ: -32, speedDiff: -1.1, hazard: true },
  { x: 9.8, baseZ: -52, speedDiff: 1.2, hazard: false },
  { x: 4.2, baseZ: -86, speedDiff: 18, hazard: false, oncoming: true },
];

const POST_COUNT = 28;
const POST_GAP = 14;
const LOOP_Z = POST_COUNT * POST_GAP;
const ROAD_CENTER_X = -1.2;
const ROAD_HALF = 12.2;
const ROAD_MEDIAN = 0.65;
const LAMP_LAYOUT = { poleX: ROAD_CENTER_X, headX: ROAD_CENTER_X - 2.6, side: -1 as const };

function LandingExpressway({
  anchor,
  motionRef,
}: {
  anchor: LandingAnchorTelemetry;
  motionRef: React.MutableRefObject<LandingMotionRef>;
}) {
  const { camera } = useThree();
  const scrollRef = useRef(0);
  const smoothPointer = useRef({ x: 0, y: 0 });
  const beamGroupRef = useRef<THREE.Group>(null);
  const postsRef = useRef<THREE.InstancedMesh>(null);
  const catEyesRef = useRef<THREE.InstancedMesh>(null);
  const carRefs = useRef<Array<THREE.Group | null>>([]);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const roadMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uScroll: { value: 0 },
          uRoadWidth: { value: ROAD_HALF * 2 },
          uLaneWidth: { value: 3.6 },
          uDivided: { value: 1 },
          uMedian: { value: ROAD_MEDIAN },
          uCenterX: { value: ROAD_CENTER_X },
          uWet: { value: 1 },
          uBeamColor: { value: new THREE.Color("#fff1d2") },
          uBeamGain: { value: 1.5 },
          uBeamSpread: { value: 0.34 },
          uBeamRange: { value: 52 },
          uEdgeBoost: { value: 0.25 },
          uSunDir: { value: new THREE.Vector3(0, 1, 0) },
          uSunCol: { value: new THREE.Vector3() },
          uAmbient: { value: new THREE.Vector3() },
          uLampOn: { value: 0 },
          uLampCol: { value: new THREE.Vector3() },
          uLampSpacing: { value: 36 },
          uLampX: { value: LAMP_LAYOUT.headX },
          uLampH: { value: 9.15 },
          uViewerXZ: { value: new THREE.Vector2() },
          uPointPos: { value: Array.from({ length: 12 }, () => new THREE.Vector4()) },
          uPointCol: { value: Array.from({ length: 12 }, () => new THREE.Vector4()) },
          uPointCount: { value: 0 },
        },
        vertexShader: ROAD_VERT,
        fragmentShader: ROAD_FRAG,
      }),
    [],
  );

  const tailMat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(4.8, 0.32, 0.28), toneMapped: false }), []);
  const hazardMat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 2.8, 0.3), toneMapped: false }), []);
  const headOnMat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.8, 2.0), toneMapped: false }), []);
  const bodyMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#15171b", roughness: 0.45, metalness: 0.6 }), []);
  const postMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#5f6368", roughness: 0.7 }), []);
  const eyeMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#e0b040", roughness: 0.4 }), []);
  const barrierMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#3c4043", roughness: 0.95 }), []);

  useEffect(
    () => () => {
      roadMat.dispose();
      tailMat.dispose();
      hazardMat.dispose();
      headOnMat.dispose();
      bodyMat.dispose();
      postMat.dispose();
      eyeMat.dispose();
      barrierMat.dispose();
    },
    [roadMat, tailMat, hazardMat, headOnMat, bodyMat, postMat, eyeMat, barrierMat],
  );

  // Urban skyglow so the smog reads as a luminous haze at night rather than a black void
  useEffect(() => {
    lightingConfig.skyglowFloor = 0.11;
    return () => {
      lightingConfig.skyglowFloor = 0;
    };
  }, []);

  // Live calibration: current time + live visibility / PM2.5 / humidity at the Yamuna Expy anchor
  const sun = useMemo(() => sunPosition(Date.now(), { lat: 28.4595, lng: 77.502 }, 0), [anchor.observedAt]);
  useEffect(() => {
    const model = modelAtmosphere({
      visibilityM: anchor.visibility ?? 320,
      weatherVisibilityM: anchor.rawModelVisibilityM ?? undefined,
      pm2_5: anchor.pm2_5 ?? 140,
      humidityPct: anchor.humidity ?? 85,
      temperatureC: anchor.temperature ?? 14,
    });
    setAtmosphereTarget(model, sunPosition(Date.now(), { lat: 28.4595, lng: 77.502 }, 0));
  }, [anchor.visibility, anchor.pm2_5, anchor.humidity, anchor.temperature, anchor.observedAt, sun]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    const t = state.clock.elapsedTime;
    const m = motionRef.current;
    const L = lightState.c;

    smoothPointer.current.x += (m.pointerX - smoothPointer.current.x) * Math.min(1, dt * 4.5);
    smoothPointer.current.y += (m.pointerY - smoothPointer.current.y) * Math.min(1, dt * 4.5);

    scrollRef.current += 12 * m.speedMult * dt;
    const scroll = scrollRef.current;

    const u = roadMat.uniforms;
    u.uScroll.value = scroll;
    (u.uSunDir.value as THREE.Vector3).copy(L.sunDir);
    (u.uSunCol.value as THREE.Vector3).copy(L.sunCol).multiplyScalar(0.9);
    (u.uAmbient.value as THREE.Vector3).copy(L.ambient).multiplyScalar(0.85);
    u.uLampOn.value = L.lampOn;
    (u.uLampCol.value as THREE.Vector3).set(
      lightState.lampColor.x * lightState.lampIntensity * LAMP_ROAD_GAIN,
      lightState.lampColor.y * lightState.lampIntensity * LAMP_ROAD_GAIN,
      lightState.lampColor.z * lightState.lampIntensity * LAMP_ROAD_GAIN,
    );
    (u.uViewerXZ.value as THREE.Vector2).set(camera.position.x, camera.position.z);
    u.uBeamGain.value = 0.34 / (1 + Math.max(L.ambient.x, L.ambient.y, L.ambient.z) * 6);
    const n = lightState.pointCount;
    u.uPointCount.value = n;
    for (let i = 0; i < n; i++) {
      const e = lightState.pointLights[i];
      (u.uPointPos.value as THREE.Vector4[])[i].set(e.x, e.y, e.z, e.radius);
      (u.uPointCol.value as THREE.Vector4[])[i].set(e.r, e.g, e.b, e.intensity * LAMP_ROAD_GAIN);
    }

    // Cinematic low-angle camera with pointer parallax + forward push on departure
    camera.position.x = -1.2 + smoothPointer.current.x * 0.65;
    camera.position.y = 1.05 - smoothPointer.current.y * 0.12 + m.depart * 0.35;
    camera.position.z = 4.0 - m.depart * 18.0;
    camera.lookAt(-1.2 + smoothPointer.current.x * 3.8, 0.96 - smoothPointer.current.y * 1.0, -48 - m.depart * 20);

    // Mouse-steered headlamps registered as the volumetric spot (low beam with cut-line)
    if (beamGroupRef.current) {
      beamGroupRef.current.position.set(-1.2, 0.68, 2.2 - m.depart * 18.0);
      beamGroupRef.current.rotation.y = -smoothPointer.current.x * 0.28;
      beamGroupRef.current.rotation.x = -smoothPointer.current.y * 0.06;
      const yaw = -smoothPointer.current.x * 0.28;
      const pitch = -smoothPointer.current.y * 0.06 - 0.06;
      const sp = lightState.spot;
      sp.x = beamGroupRef.current.position.x;
      sp.y = beamGroupRef.current.position.y;
      sp.z = beamGroupRef.current.position.z - 0.4;
      sp.dx = Math.sin(yaw) * Math.cos(pitch);
      sp.dy = Math.sin(pitch);
      sp.dz = -Math.cos(yaw) * Math.cos(pitch);
      sp.cosInner = Math.cos(0.42);
      sp.cosOuter = Math.cos(0.7);
      sp.cutoff = 0.012;
      sp.radius = 1.0;
      sp.r = 1;
      sp.g = 0.94;
      sp.b = 0.84;
      sp.intensity = 12000 * (1 - m.depart * 0.4);
    }

    const pulse = 0.82 + 0.18 * Math.sin(t * 2.2);
    tailMat.color.setRGB(4.8 * pulse, 0.32 * pulse, 0.28 * pulse);
    const blink = Math.sin(t * Math.PI * 2 * 1.15) > 0.15;
    hazardMat.color.setRGB(blink ? 4.6 : 0.2, blink ? 2.8 : 0.12, blink ? 0.3 : 0.02);

    // Distant vehicles + their tail lamps as volumetric point lights
    const dayFactor = 1 / (1 + Math.max(L.ambient.x, L.ambient.y, L.ambient.z) * 1.5);
    DISTANT_CARS.forEach((spec, idx) => {
      const grp = carRefs.current[idx];
      if (!grp) return;
      if (spec.oncoming) {
        const z = ((t * 22 + Math.abs(spec.baseZ)) % 180) - 165;
        grp.position.set(spec.x, 0, z);
        addPointLight(spec.x - 0.64, 0.72, z + 2.1, 1.0, 0.9, 0.75, 900 * dayFactor, 0.5);
        addPointLight(spec.x + 0.64, 0.72, z + 2.1, 1.0, 0.9, 0.75, 900 * dayFactor, 0.5);
      } else {
        const drift = Math.sin(t * 0.28 + idx * 1.9) * 4.5;
        const z = spec.baseZ + drift - m.depart * 12;
        grp.position.set(spec.x, 0, z);
        addPointLight(spec.x - 0.6, 0.84, z + 2.12, 1.0, 0.08, 0.1, 60 * dayFactor, 0.35);
        addPointLight(spec.x + 0.6, 0.84, z + 2.12, 1.0, 0.08, 0.1, 60 * dayFactor, 0.35);
        if (spec.hazard && blink) {
          addPointLight(spec.x - 0.86, 0.84, z + 2.12, 1.0, 0.55, 0.08, 80 * dayFactor, 0.3);
          addPointLight(spec.x + 0.86, 0.84, z + 2.12, 1.0, 0.55, 0.08, 80 * dayFactor, 0.3);
        }
      }
    });

    if (postsRef.current && catEyesRef.current) {
      for (let i = 0; i < POST_COUNT; i++) {
        const z = ((i * POST_GAP + scroll) % LOOP_Z) - (LOOP_Z - 20);
        dummy.position.set(ROAD_CENTER_X - ROAD_HALF - 1.0, 0.5, z);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postsRef.current.setMatrixAt(i, dummy.matrix);
        dummy.position.set(ROAD_CENTER_X - ROAD_MEDIAN - 0.03, 0.56, z);
        dummy.updateMatrix();
        catEyesRef.current.setMatrixAt(i, dummy.matrix);
      }
      postsRef.current.instanceMatrix.needsUpdate = true;
      catEyesRef.current.instanceMatrix.needsUpdate = true;
    }
    void clamp;
  });

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -740]} material={roadMat} frustumCulled={false}>
        <planeGeometry args={[400, 1600, 1, 1]} />
      </mesh>

      <mesh position={[ROAD_CENTER_X, 0.38, -700]} material={barrierMat} frustumCulled={false}>
        <boxGeometry args={[0.58, 0.76, 1500]} />
      </mesh>

      <instancedMesh ref={postsRef} args={[undefined, undefined, POST_COUNT]} material={postMat} frustumCulled={false}>
        <boxGeometry args={[0.09, 1.0, 0.09]} />
      </instancedMesh>
      <instancedMesh ref={catEyesRef} args={[undefined, undefined, POST_COUNT]} material={eyeMat} frustumCulled={false}>
        <boxGeometry args={[0.04, 0.08, 0.14]} />
      </instancedMesh>

      <StreetLights getScroll={() => scrollRef.current} getLayout={() => LAMP_LAYOUT} viewerZ={4} aheadSign={-1} />

      {/* Overhead gantry silhouette dissolving in the smog + a parked truck on the shoulder */}
      <group position={[ROAD_CENTER_X, 0, -96]}>
        <mesh position={[-ROAD_HALF + 1.4, 3.4, 0]} material={barrierMat}>
          <boxGeometry args={[0.4, 6.8, 0.4]} />
        </mesh>
        <mesh position={[ROAD_HALF - 1.4, 3.4, 0]} material={barrierMat}>
          <boxGeometry args={[0.4, 6.8, 0.4]} />
        </mesh>
        <mesh position={[0, 6.5, 0]} material={barrierMat}>
          <boxGeometry args={[ROAD_HALF * 2 - 1.6, 0.55, 0.35]} />
        </mesh>
        <mesh position={[-3.1, 5.9, 0.3]}>
          <boxGeometry args={[3.4, 1.5, 0.12]} />
          <meshBasicMaterial color="#20303c" />
        </mesh>
      </group>
      <group position={[ROAD_CENTER_X + ROAD_HALF - 2.6, 0, -132]}>
        <mesh position={[0, 1.9, 0]} material={bodyMat}>
          <boxGeometry args={[2.4, 3.2, 7.2]} />
        </mesh>
        <mesh position={[0, 0.55, 0]} material={bodyMat}>
          <boxGeometry args={[2.3, 0.5, 7.2]} />
        </mesh>
        <mesh position={[0, 0.72, 3.62]}>
          <boxGeometry args={[2.1, 0.12, 0.04]} />
          <meshBasicMaterial color="#5a4a44" />
        </mesh>
      </group>

      {/* Distant vehicles fading into the fog curtain */}
      {DISTANT_CARS.map((c, idx) => (
        <group
          key={idx}
          ref={(el) => {
            carRefs.current[idx] = el;
          }}
          position={[c.x, 0, c.baseZ]}
        >
          <mesh position={[0, 0.72, 0]} material={bodyMat}>
            <boxGeometry args={[1.82, 0.58, 4.2]} />
          </mesh>
          <mesh position={[0, 1.24, 0.15]} material={bodyMat}>
            <boxGeometry args={[1.6, 0.48, 2.2]} />
          </mesh>
          {c.oncoming ? (
            <>
              <mesh position={[-0.64, 0.72, 2.12]} material={headOnMat}>
                <boxGeometry args={[0.38, 0.14, 0.05]} />
              </mesh>
              <mesh position={[0.64, 0.72, 2.12]} material={headOnMat}>
                <boxGeometry args={[0.38, 0.14, 0.05]} />
              </mesh>
            </>
          ) : (
            <>
              <mesh position={[-0.6, 0.84, 2.12]} material={tailMat}>
                <boxGeometry args={[0.46, 0.13, 0.05]} />
              </mesh>
              <mesh position={[0.6, 0.84, 2.12]} material={tailMat}>
                <boxGeometry args={[0.46, 0.13, 0.05]} />
              </mesh>
              <mesh position={[0, 1.48, 1.28]} material={tailMat}>
                <boxGeometry args={[0.48, 0.05, 0.04]} />
              </mesh>
              {c.hazard && (
                <>
                  <mesh position={[-0.86, 0.84, 2.12]} material={hazardMat}>
                    <boxGeometry args={[0.14, 0.13, 0.05]} />
                  </mesh>
                  <mesh position={[0.86, 0.84, 2.12]} material={hazardMat}>
                    <boxGeometry args={[0.14, 0.13, 0.05]} />
                  </mesh>
                </>
              )}
            </>
          )}
        </group>
      ))}
    </group>
  );
}

function Volumetrics({ motionRef }: { motionRef: React.MutableRefObject<LandingMotionRef> }) {
  const camera = useThree((s) => s.camera);
  // The landing is a cinematic establishing shot: the live-derived extinction is amplified so the
  // corridor reads as genuinely smothered, and the ground-fog layer is thickened to fill the frame.
  const effect = useMemo(
    () =>
      new SmogVolumeEffect(camera, {
        steps: 16,
        maxDist: 460,
        densityScale: 2.15,
        fogHeightScale: 1.95,
      }),
    [camera],
  );
  useEffect(() => () => effect.dispose(), [effect]);

  const ray = useMemo(() => new THREE.Vector3(), []);
  const target = useMemo(() => new THREE.Vector3(-1.2, 0.8, -17), []);
  const smooth = useRef({ x: 0, y: 0 });
  const started = useRef(0);

  useFrame((state, delta) => {
    const m = motionRef.current;
    effect.scroll = m.depart * 40;

    // Cursor → world ray: place the cleared-air sphere along the pointer at ~17 m,
    // so moving the mouse physically sweeps a window through the smoke volume.
    smooth.current.x += (m.pointerX - smooth.current.x) * Math.min(1, delta * 8);
    smooth.current.y += (m.pointerY - smooth.current.y) * Math.min(1, delta * 8);
    ray.set(smooth.current.x, -smooth.current.y, 0.5).unproject(camera).sub(camera.position).normalize();
    target.copy(camera.position).addScaledVector(ray, 9.5);
    target.y = Math.min(Math.max(target.y, 0.6), 6.0);
    effect.clearTarget = target;
    effect.clearRadius = 13;
    // Guaranteed on-screen window under the pointer (the world volume adds parallax on top)
    effect.clearScreen.set(
      Math.min(1, Math.max(0, (smooth.current.x * 0.5 + 0.5))),
      Math.min(1, Math.max(0, (0.5 - smooth.current.y * 0.5))),
    );
    effect.clearScreenRadius.set(0.26, 0.34);

    started.current = Math.min(1, started.current + delta / 1.1);
    // Clearing fades out as the camera plunges forward on the GSAP departure
    effect.clearAmount = 0.97 * started.current * (1 - m.depart * 0.85);
    void state;
  });

  return <primitive object={effect} dispose={null} />;
}

interface LandingFogCanvasProps {
  anchor: LandingAnchorTelemetry;
  motionRef: React.MutableRefObject<LandingMotionRef>;
}

/** Full-bleed dawn/night expressway with ray-marched live smog, sun or sodium lamps by real local time. */
export function LandingFogCanvas({ anchor, motionRef }: LandingFogCanvasProps) {
  return (
    <div className="absolute inset-0 bg-canvas">
      <Canvas
        dpr={[1, 1.5]}
        gl={{ antialias: false, powerPreference: "high-performance", stencil: false }}
        camera={{ fov: 52, near: 0.1, far: 2600, position: [-1.2, 1.05, 4.0] }}
      >
        <AtmosphereRig />
        <ambientLight intensity={0.02} />
        <LandingExpressway anchor={anchor} motionRef={motionRef} />
        <EffectComposer multisampling={0}>
          <Volumetrics motionRef={motionRef} />
          <Bloom luminanceThreshold={1.05} luminanceSmoothing={0.3} intensity={0.9} mipmapBlur radius={0.7} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      </Canvas>

      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 88% 80% at 50% 50%, rgba(23,25,28,0.02) 0%, rgba(23,25,28,0.42) 100%), linear-gradient(180deg, rgba(23,25,28,0.42) 0%, rgba(23,25,28,0.02) 30%, rgba(23,25,28,0.04) 74%, rgba(23,25,28,0.55) 100%)",
        }}
      />
    </div>
  );
}

export type { THREEType };
