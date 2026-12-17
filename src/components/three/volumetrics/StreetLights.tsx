import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { addPointLight, lightState } from "@/components/three/volumetrics/lightingState";

export const LAMP_SPACING = 36; // m (typical Indian expressway median lighting)
export const LAMP_HEIGHT = 9.4; // m pole
export const LAMP_ARM = 2.6; // m outreach over the carriageway
export const LAMP_HEAD_Y = 9.15;
const LAMP_COUNT = 46;
const VOLUMETRIC_LAMPS = 7;

export interface LampLayout {
  poleX: number;
  headX: number;
  side: 1 | -1;
}

/** Median-mounted lamps on divided highways; left-verge lamps on undivided two-lane roads. */
export function lampLayout(divided: boolean, roadCenterX: number, roadWidth: number): LampLayout {
  if (divided) {
    return { poleX: roadCenterX, headX: roadCenterX - LAMP_ARM, side: -1 };
  }
  const poleX = roadCenterX - roadWidth / 2 - 1.1;
  return { poleX, headX: poleX + LAMP_ARM, side: 1 };
}

interface Props {
  getScroll: () => number;
  getLayout: () => LampLayout;
  /** World z of the camera (lamps are placed ahead of it). */
  viewerZ?: number;
  /** Forward direction sign for "ahead" (−1 means ahead is −z). */
  aheadSign?: -1 | 1;
}

/**
 * Instanced high-pressure sodium street lamps along the carriageway.
 * Registers the nearest lamps as point lights for the volumetric pass and keeps two real
 * PointLights on the closest heads so standard materials receive lamp light at night.
 */
export function StreetLights({ getScroll, getLayout, viewerZ = 0.2, aheadSign = -1 }: Props) {
  const { camera } = useThree();
  const poles = useRef<THREE.InstancedMesh>(null);
  const arms = useRef<THREE.InstancedMesh>(null);
  const heads = useRef<THREE.InstancedMesh>(null);
  const lenses = useRef<THREE.InstancedMesh>(null);
  const lampA = useRef<THREE.PointLight>(null);
  const lampB = useRef<THREE.PointLight>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const poleMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#5f6368", roughness: 0.7, metalness: 0.4 }), []);
  const headMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#3c4043", roughness: 0.6, metalness: 0.5 }), []);
  const lensMat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#222222" }), []);
  useEffect(
    () => () => {
      poleMat.dispose();
      headMat.dispose();
      lensMat.dispose();
    },
    [poleMat, headMat, lensMat],
  );

  useFrame(() => {
    const layout = getLayout();
    const scroll = getScroll();
    const phase = ((scroll % LAMP_SPACING) + LAMP_SPACING) % LAMP_SPACING;
    const lampOn = lightState.c.lampOn;
    const lc = lightState.lampColor;
    const li = lightState.lampIntensity;

    // emissive lens: HDR sodium orange at night, dark grey housing by day
    lensMat.color.setRGB(
      0.12 + lc.x * lampOn * 3.2,
      0.12 + lc.y * lampOn * 3.2,
      0.12 + lc.z * lampOn * 3.2,
    );

    let nearest: Array<{ x: number; y: number; z: number }> = [];
    for (let k = -1; k < LAMP_COUNT; k++) {
      const z = aheadSign * (k * LAMP_SPACING - phase) + viewerZ;
      const i = k + 1;
      dummy.position.set(layout.poleX, LAMP_HEIGHT / 2, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.current?.setMatrixAt(i, dummy.matrix);

      dummy.position.set(layout.poleX + layout.side * LAMP_ARM * 0.5, LAMP_HEIGHT - 0.12, z);
      dummy.rotation.set(0, 0, layout.side * 0.12);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      arms.current?.setMatrixAt(i, dummy.matrix);

      dummy.position.set(layout.headX, LAMP_HEAD_Y, z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      heads.current?.setMatrixAt(i, dummy.matrix);
      dummy.position.set(layout.headX, LAMP_HEAD_Y - 0.11, z);
      dummy.updateMatrix();
      lenses.current?.setMatrixAt(i, dummy.matrix);

      const rel = (z - viewerZ) * aheadSign; // positive = ahead
      if (rel > -LAMP_SPACING && rel < 420) nearest.push({ x: layout.headX, y: LAMP_HEAD_Y - 0.2, z });
    }
    if (poles.current) poles.current.instanceMatrix.needsUpdate = true;
    if (arms.current) arms.current.instanceMatrix.needsUpdate = true;
    if (heads.current) heads.current.instanceMatrix.needsUpdate = true;
    if (lenses.current) lenses.current.instanceMatrix.needsUpdate = true;

    nearest = nearest.sort((a, b) => Math.abs(a.z - viewerZ) - Math.abs(b.z - viewerZ));
    if (lampOn > 0.01) {
      for (let i = 0; i < Math.min(VOLUMETRIC_LAMPS, nearest.length); i++) {
        const p = nearest[i];
        addPointLight(p.x, p.y, p.z, lc.x, lc.y, lc.z, li * lampOn, 0.9);
      }
    }
    // two real lights on the closest heads (so the lead vehicle and posts catch sodium light)
    const placeReal = (light: THREE.PointLight | null, p?: { x: number; y: number; z: number }) => {
      if (!light) return;
      if (p && lampOn > 0.01) {
        light.position.set(p.x, p.y - 0.3, p.z);
        light.intensity = 1600 * lampOn;
        light.visible = true;
      } else {
        light.visible = false;
      }
    };
    placeReal(lampA.current, nearest[0]);
    placeReal(lampB.current, nearest[1]);
    if (lampA.current) lampA.current.color.setRGB(lightState.lampColor.x, lightState.lampColor.y, lightState.lampColor.z);
    if (lampB.current) lampB.current.color.setRGB(lightState.lampColor.x, lightState.lampColor.y, lightState.lampColor.z);
    void camera;
  });

  return (
    <group>
      <instancedMesh ref={poles} args={[undefined, undefined, LAMP_COUNT + 1]} material={poleMat} frustumCulled={false}>
        <cylinderGeometry args={[0.09, 0.14, LAMP_HEIGHT, 8]} />
      </instancedMesh>
      <instancedMesh ref={arms} args={[undefined, undefined, LAMP_COUNT + 1]} material={poleMat} frustumCulled={false}>
        <boxGeometry args={[LAMP_ARM, 0.1, 0.1]} />
      </instancedMesh>
      <instancedMesh ref={heads} args={[undefined, undefined, LAMP_COUNT + 1]} material={headMat} frustumCulled={false}>
        <boxGeometry args={[0.7, 0.2, 0.34]} />
      </instancedMesh>
      <instancedMesh ref={lenses} args={[undefined, undefined, LAMP_COUNT + 1]} material={lensMat} frustumCulled={false}>
        <planeGeometry args={[0.6, 0.26]} />
      </instancedMesh>
      <pointLight ref={lampA} intensity={0} distance={70} decay={2} />
      <pointLight ref={lampB} intensity={0} distance={70} decay={2} />
    </group>
  );
}
