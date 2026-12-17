import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { activeLeadDistance, sceneState } from "@/components/three/sceneState";
import { RIBBON_FRAG, RIBBON_VERT } from "@/components/three/shaders";
import { WorldLabel } from "@/components/three/WorldLabel";

const NEAR = 2.3;
const CAR_HALF_LENGTH = 2.3;

function ribbonMaterial(color: string) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uTime: { value: 0 },
      uLength: { value: 10 },
      uAlpha: { value: 0.9 },
      uPulse: { value: 0 },
    },
    vertexShader: RIBBON_VERT,
    fragmentShader: RIBBON_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

const headwayLength = () => Math.max(1, activeLeadDistance() - NEAR - CAR_HALF_LENGTH);
const showAR = () => sceneState.hasRoute && !sceneState.reaction.active;
const showWall = () => showAR() && sceneState.unsafe && !sceneState.collision && sceneState.visibility < 420;

/**
 * AR ground ribbon from the bumper to the lead car (= live safe headway) plus the
 * crimson 100 km/h collision-zone projection when d_stop exceeds the visible distance.
 * Automatically clears during the reaction-time mini-sim so drivers rely on true fog cues.
 */
export function ARBrakingOverlay() {
  const headwayMat = useMemo(() => ribbonMaterial("#EEEEEE"), []);
  const collisionMat = useMemo(() => ribbonMaterial("#EA4335"), []);
  const zoneMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(1.6, 0.2, 0.16),
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        toneMapped: false,
      }),
    [],
  );
  const wallMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#FBBC04",
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [],
  );
  useEffect(
    () => () => {
      headwayMat.dispose();
      collisionMat.dispose();
      zoneMat.dispose();
      wallMat.dispose();
    },
    [headwayMat, collisionMat, zoneMat, wallMat],
  );

  const headway = useRef<THREE.Mesh>(null);
  const collision = useRef<THREE.Mesh>(null);
  const zone = useRef<THREE.Mesh>(null);
  const wall = useRef<THREE.Mesh>(null);
  const headwayText = useRef<HTMLSpanElement>(null);
  const zoneText = useRef<HTMLSpanElement>(null);
  const wallText = useRef<HTMLSpanElement>(null);
  const frame = useRef(0);

  useFrame((state) => {
    const s = sceneState;
    const t = state.clock.elapsedTime;
    const inReaction = s.reaction.active;
    frame.current++;

    const L = headwayLength();
    if (headway.current) {
      headway.current.visible = !inReaction;
      headway.current.scale.set(2.3, L, 1);
      headway.current.position.z = -(NEAR + L / 2);
    }
    headwayMat.uniforms.uTime.value = t;
    headwayMat.uniforms.uLength.value = L;
    headwayMat.uniforms.uAlpha.value = s.hasRoute ? 0.85 : 0.3;

    const showCol = !inReaction && s.collision;
    if (collision.current) {
      collision.current.visible = showCol;
      if (showCol) {
        const Lc = Math.max(1, s.stop100 - NEAR);
        collision.current.scale.set(3.6, Lc, 1);
        collision.current.position.z = -(NEAR + Lc / 2);
        collisionMat.uniforms.uTime.value = t;
        collisionMat.uniforms.uLength.value = Lc;
        collisionMat.uniforms.uAlpha.value = 0.72;
        collisionMat.uniforms.uPulse.value = 1;
      }
    }
    if (zone.current) {
      zone.current.visible = showCol;
      zone.current.position.z = -s.leadDistance;
      zoneMat.opacity = 0.16 + 0.12 * (0.5 + 0.5 * Math.sin(t * 9));
    }

    if (wall.current) {
      wall.current.visible = showWall();
      wall.current.position.z = -s.visibility;
      wall.current.position.x = s.roadCenterX;
      wall.current.scale.x = Math.max(8, s.roadWidth + 6) / 10;
    }

    if (frame.current % 6 === 0) {
      if (headwayText.current) headwayText.current.textContent = `${s.leadDistance.toFixed(0)} m`;
      if (zoneText.current) zoneText.current.textContent = `${Math.max(0, s.stop100 - s.visibility).toFixed(0)} m overrun`;
      if (wallText.current) wallText.current.textContent = `${s.visibility.toFixed(0)} m`;
    }
  });

  return (
    <group>
      <mesh ref={headway} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, -10]} material={headwayMat} frustumCulled={false}>
        <planeGeometry args={[1, 1]} />
      </mesh>
      <mesh ref={collision} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, -20]} material={collisionMat} frustumCulled={false} visible={false}>
        <planeGeometry args={[1, 1]} />
      </mesh>
      <mesh ref={zone} position={[0, 1.0, -60]} material={zoneMat} visible={false} frustumCulled={false}>
        <boxGeometry args={[2.6, 2.0, 5.4]} />
      </mesh>
      <mesh ref={wall} position={[0, 2.5, -200]} material={wallMat} visible={false} frustumCulled={false}>
        <planeGeometry args={[10, 5]} />
      </mesh>

      <WorldLabel position={() => [-4.2, 0.35, -(NEAR + headwayLength() * 0.35)]} visible={showAR}>
        <div className="whitespace-nowrap rounded-md border border-line bg-surface px-2.5 py-1.5 text-center">
          <div className="text-[10px] font-medium text-ink-2">Safe headway</div>
          <div className="font-mono tnum text-sm font-semibold text-accent">
            <span ref={headwayText}>— m</span>
          </div>
        </div>
      </WorldLabel>

      <WorldLabel
        position={() => [0, sceneState.hazardMode === "parked_truck" ? 3.8 : 2.3, -sceneState.leadDistance]}
        visible={() => showAR() && sceneState.collision}
      >
        <div className="alert-pulse whitespace-nowrap rounded-md border border-danger bg-[#2B1416] px-3 py-1.5 text-center">
          <div className="text-xs font-semibold text-blackspot">Impact at 100 km/h</div>
          <div className="font-mono tnum text-xs text-ink">
            <span ref={zoneText}>—</span>
          </div>
        </div>
      </WorldLabel>

      <WorldLabel position={() => [0, 3.2, -sceneState.visibility]} visible={showWall}>
        <div className="whitespace-nowrap rounded-md border border-line bg-surface px-2.5 py-1 text-center">
          <div className="text-[10px] font-medium text-ink-2">Visibility limit</div>
          <div className="font-mono tnum text-sm font-semibold text-warn">
            <span ref={wallText}>—</span>
          </div>
        </div>
      </WorldLabel>
    </group>
  );
}
