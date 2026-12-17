import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { lampLayout } from "@/components/three/volumetrics/StreetLights";
import { LAMP_ROAD_GAIN, lightState } from "@/components/three/volumetrics/lightingState";
import { sceneState } from "@/components/three/sceneState";
import { ROAD_FRAG, ROAD_VERT } from "@/components/three/shaders";

const ROAD_LENGTH = 1600;
const LOOP = 1440;
const POSTS_PER_SIDE = 70;
const POST_SPACING = 20;
const REFLECTOR_COUNT = 120;
const REFLECTOR_SPACING = 12;

export function Highway() {
  const { camera } = useThree();
  const roadMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uScroll: { value: 0 },
          uRoadWidth: { value: 15 },
          uLaneWidth: { value: 3.5 },
          uDivided: { value: 1 },
          uMedian: { value: 0.5 },
          uCenterX: { value: 2.25 },
          uWet: { value: 0 },
          uBeamColor: { value: new THREE.Color("#fff1d2") },
          uBeamGain: { value: 1.15 },
          uBeamSpread: { value: 0.34 },
          uBeamRange: { value: 48 },
          uEdgeBoost: { value: 0.25 },
          uSunDir: { value: new THREE.Vector3(0, 1, 0) },
          uSunCol: { value: new THREE.Vector3() },
          uAmbient: { value: new THREE.Vector3() },
          uLampOn: { value: 0 },
          uLampCol: { value: new THREE.Vector3() },
          uLampSpacing: { value: 36 },
          uLampX: { value: -0.3 },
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

  const barrier = useRef<THREE.Mesh>(null);
  const posts = useRef<THREE.InstancedMesh>(null);
  const postCaps = useRef<THREE.InstancedMesh>(null);
  const reflectors = useRef<THREE.InstancedMesh>(null);
  const leftEyes = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const capMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#c43a32", roughness: 0.5 }), []);
  const reflMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#e0b040", roughness: 0.4, metalness: 0.3 }), []);
  const eyeMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#d8d2b8", roughness: 0.4 }), []);

  useEffect(
    () => () => {
      roadMat.dispose();
      capMat.dispose();
      reflMat.dispose();
      eyeMat.dispose();
    },
    [roadMat, capMat, reflMat, eyeMat],
  );

  useFrame(() => {
    const s = sceneState;
    const L = lightState.c;
    const u = roadMat.uniforms;
    u.uScroll.value = s.scroll;
    u.uRoadWidth.value = s.roadWidth;
    u.uLaneWidth.value = s.laneWidth;
    u.uDivided.value = s.divided;
    u.uMedian.value = s.median;
    u.uCenterX.value = s.roadCenterX;
    u.uWet.value = s.wet;
    u.uBeamColor.value.copy(s.beamColor);
    const ambMax = Math.max(L.ambient.x, L.ambient.y, L.ambient.z);
    const modeGain = s.headlightMode === "off" ? 0 : s.headlightMode === "high" ? 0.45 : s.headlightMode === "fog" ? 0.95 : 1.0;
    const denseBoost = s.effectiveVisibility < 260 ? 1.5 : 1.0;
    u.uBeamGain.value = ((0.34 * modeGain) / (1 + ambMax * 5)) * denseBoost;
    u.uBeamSpread.value = s.beamSpread;
    u.uBeamRange.value = s.beamRange;
    u.uEdgeBoost.value = s.edgeBoost;
    (u.uSunDir.value as THREE.Vector3).copy(L.sunDir);
    (u.uSunCol.value as THREE.Vector3).copy(L.sunCol).multiplyScalar(0.9);
    (u.uAmbient.value as THREE.Vector3).copy(L.ambient).multiplyScalar(0.85);
    u.uLampOn.value = L.lampOn;
    (u.uLampCol.value as THREE.Vector3).set(
      lightState.lampColor.x * lightState.lampIntensity * LAMP_ROAD_GAIN,
      lightState.lampColor.y * lightState.lampIntensity * LAMP_ROAD_GAIN,
      lightState.lampColor.z * lightState.lampIntensity * LAMP_ROAD_GAIN,
    );
    u.uLampSpacing.value = 36;
    const layout = lampLayout(s.divided === 1, s.roadCenterX, s.roadWidth);
    u.uLampX.value = layout.headX;
    u.uLampH.value = 9.15;
    (u.uViewerXZ.value as THREE.Vector2).set(camera.position.x, camera.position.z);
    const n = lightState.pointCount;
    u.uPointCount.value = n;
    for (let i = 0; i < n; i++) {
      const e = lightState.pointLights[i];
      (u.uPointPos.value as THREE.Vector4[])[i].set(e.x, e.y, e.z, e.radius);
      (u.uPointCol.value as THREE.Vector4[])[i].set(e.r, e.g, e.b, e.intensity * LAMP_ROAD_GAIN);
    }

    // Jersey barrier rises/sinks when the carriageway becomes divided/undivided
    if (barrier.current) {
      const target = s.divided ? 1 : 0.001;
      barrier.current.scale.y += (target - barrier.current.scale.y) * 0.08;
      barrier.current.position.x = s.roadCenterX;
      barrier.current.position.y = 0.42 * barrier.current.scale.y;
      barrier.current.visible = barrier.current.scale.y > 0.02;
    }

    const left = s.roadCenterX - s.roadWidth / 2 - 1.4;
    const right = s.roadCenterX + s.roadWidth / 2 + 1.4;
    if (posts.current && postCaps.current) {
      for (let i = 0; i < POSTS_PER_SIDE * 2; i++) {
        const side = i % 2 === 0 ? left : right;
        const k = Math.floor(i / 2);
        const z = ((k * POST_SPACING + s.scroll) % LOOP) - (LOOP - 30);
        dummy.position.set(side, 0.55, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        posts.current.setMatrixAt(i, dummy.matrix);
        dummy.position.y = 1.0;
        dummy.updateMatrix();
        postCaps.current.setMatrixAt(i, dummy.matrix);
      }
      posts.current.instanceMatrix.needsUpdate = true;
      postCaps.current.instanceMatrix.needsUpdate = true;
    }

    const edgeX = s.roadCenterX - s.roadWidth / 2 + 0.35;
    if (reflectors.current && leftEyes.current) {
      reflectors.current.visible = s.divided === 1;
      for (let i = 0; i < REFLECTOR_COUNT; i++) {
        const z = ((i * REFLECTOR_SPACING + s.scroll) % LOOP) - (LOOP - 30);
        dummy.position.set(s.roadCenterX - 0.27, 0.62, z);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        reflectors.current.setMatrixAt(i, dummy.matrix);
        dummy.position.set(edgeX, 0.035, z);
        dummy.updateMatrix();
        leftEyes.current.setMatrixAt(i, dummy.matrix);
      }
      reflectors.current.instanceMatrix.needsUpdate = true;
      leftEyes.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -ROAD_LENGTH / 2 + 60]} material={roadMat} frustumCulled={false}>
        <planeGeometry args={[400, ROAD_LENGTH, 1, 1]} />
      </mesh>

      <mesh ref={barrier} position={[2.25, 0.42, -700]} frustumCulled={false}>
        <boxGeometry args={[0.5, 0.84, LOOP]} />
        <meshStandardMaterial color="#6a6a66" roughness={0.95} metalness={0} />
      </mesh>
      <instancedMesh ref={reflectors} args={[undefined, undefined, REFLECTOR_COUNT]} material={reflMat} frustumCulled={false}>
        <boxGeometry args={[0.04, 0.1, 0.12]} />
      </instancedMesh>
      <instancedMesh ref={leftEyes} args={[undefined, undefined, REFLECTOR_COUNT]} material={eyeMat} frustumCulled={false}>
        <boxGeometry args={[0.14, 0.05, 0.14]} />
      </instancedMesh>

      <instancedMesh ref={posts} args={[undefined, undefined, POSTS_PER_SIDE * 2]} frustumCulled={false}>
        <boxGeometry args={[0.1, 1.1, 0.1]} />
        <meshStandardMaterial color="#d8dde2" roughness={0.6} />
      </instancedMesh>
      <instancedMesh ref={postCaps} args={[undefined, undefined, POSTS_PER_SIDE * 2]} material={capMat} frustumCulled={false}>
        <boxGeometry args={[0.11, 0.14, 0.11]} />
      </instancedMesh>
    </group>
  );
}
