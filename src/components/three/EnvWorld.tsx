import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { createHighwaySystem, type HighwaySystem } from "@/components/three/env/highwayBuilder";
import { createRoadTextureSet, type RoadTextureSet } from "@/components/three/env/proceduralTextures";
import { createRoadsideSystem, type RoadsideSystem } from "@/components/three/env/roadsideBuilder";
import {
  applyExpFog,
  createRainMaterial,
  createSmogVeilMaterial,
  sharedFog,
  sharedWorld,
} from "@/components/three/env/shaders";
import {
  createLeadVehicleSystem,
  createTrafficSystem,
  type LeadVehicleSystem,
  type TrafficSystem,
} from "@/components/three/env/vehiclesBuilder";
import { computeRoadLayout, roadCurveOffset, type RoadLayout } from "@/components/three/env/worldLayout";
import { activeLeadDistance, activeSpeedKmh, sceneState } from "@/components/three/sceneState";
import { addPointLight, lightState } from "@/components/three/volumetrics/lightingState";

const RAIN_N = 1800;

interface EnvSystems {
  tx: RoadTextureSet;
  highway: HighwaySystem;
  roadside: RoadsideSystem;
  lead: LeadVehicleSystem;
  traffic: TrafficSystem;
  smogVeilMat: THREE.ShaderMaterial;
  veilGeo: THREE.PlaneGeometry;
  veilGroup: THREE.Group;
  veilPlanes: THREE.Mesh[];
  rainMat: THREE.ShaderMaterial;
  rainGeo: THREE.BufferGeometry;
  rain: THREE.LineSegments;
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpArray(cur: number[], target: number[], t: number): number[] {
  const len = Math.max(cur.length, target.length);
  const out: number[] = [];
  for (let i = 0; i < target.length; i++) {
    const a = cur[i] ?? target[i];
    out.push(lerpNum(a, target[i], t));
  }
  // If shrinking, keep length matched to target immediately once converged
  void len;
  return out;
}

/**
 * Integrates the procedural curved highway, roadside environment, multi-lane traffic,
 * detailed lead hazard vehicle, drifting smog veils, and precipitation streaks into R3F,
 * while staying 100% driven by Drishti's live telemetry, time-of-day solar model, and
 * 2-lane / 4-lane / 6-lane layout rules.
 */
export function EnvWorld() {
  const rootRef = useRef<THREE.Group>(null);
  const systemsRef = useRef<EnvSystems | null>(null);
  const targetKeyRef = useRef("");
  const targetLayoutRef = useRef<RoadLayout>(computeRoadLayout(4, true));
  const smoothLayoutRef = useRef<RoadLayout>(computeRoadLayout(4, true));
  const dividedBlendRef = useRef(1);
  const outerLeftRef = useRef(targetLayoutRef.current.oppOuterX);
  const layoutSettledRef = useRef(false);
  const hazardRef = useRef<"car" | "parked_truck" | null>(null);
  const leadTravelRef = useRef(0);

  useEffect(() => {
    const group = rootRef.current;
    if (!group) return;

    const tx = createRoadTextureSet();
    const highway = createHighwaySystem(tx);
    const roadside = createRoadsideSystem(tx);
    const lead = createLeadVehicleSystem(tx);
    const traffic = createTrafficSystem(tx);

    // Apply vertex road-curve bending to all world-space meshes.
    // Keep sharedFog.uSigma = 0 because SmogVolumeEffect handles optical extinction & scattering.
    sharedFog.uSigma.value = 0;
    [highway.group, roadside.group, lead.group, traffic.group].forEach((g) => applyExpFog(g));

    // Drifting smog veil planes
    const smogVeilMat = createSmogVeilMaterial();
    const veilGeo = new THREE.PlaneGeometry(180, 28);
    const veilGroup = new THREE.Group();
    const veilPlanes: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const mesh = new THREE.Mesh(veilGeo, smogVeilMat);
      mesh.position.set(0, 6.5, -28 - i * 28);
      mesh.renderOrder = 8;
      veilPlanes.push(mesh);
      veilGroup.add(mesh);
    }

    // World-space rain streaks
    const rainPos = new Float32Array(RAIN_N * 2 * 3);
    const rainSeed = new Float32Array(RAIN_N * 2);
    const rainEnd = new Float32Array(RAIN_N * 2);
    for (let i = 0; i < RAIN_N; i++) {
      const seed = Math.random();
      rainSeed[i * 2] = seed;
      rainSeed[i * 2 + 1] = seed;
      rainEnd[i * 2] = 0;
      rainEnd[i * 2 + 1] = 1;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute("position", new THREE.BufferAttribute(rainPos, 3));
    rainGeo.setAttribute("aSeed", new THREE.BufferAttribute(rainSeed, 1));
    rainGeo.setAttribute("aEnd", new THREE.BufferAttribute(rainEnd, 1));
    const rainMat = createRainMaterial();
    const rain = new THREE.LineSegments(rainGeo, rainMat);
    rain.frustumCulled = false;
    rain.visible = false;

    group.add(highway.group, roadside.group, lead.group, traffic.group, veilGroup, rain);
    targetKeyRef.current = "";
    layoutSettledRef.current = false;
    hazardRef.current = null;

    const sys: EnvSystems = {
      tx,
      highway,
      roadside,
      lead,
      traffic,
      smogVeilMat,
      veilGeo,
      veilGroup,
      veilPlanes,
      rainMat,
      rainGeo,
      rain,
    };
    systemsRef.current = sys;

    return () => {
      systemsRef.current = null;
      group.remove(highway.group, roadside.group, lead.group, traffic.group, veilGroup, rain);
      highway.dispose();
      roadside.dispose();
      lead.dispose();
      traffic.dispose();
      smogVeilMat.dispose();
      veilGeo.dispose();
      rainGeo.dispose();
      rainMat.dispose();
      tx.dispose();
    };
  }, []);

  useFrame((state, delta) => {
    const sys = systemsRef.current;
    if (!sys) return;

    const dt = Math.min(delta, 0.1);
    const s = sceneState;
    const L = lightState.c;
    const t = state.clock.elapsedTime;

    // 1. Preserve Drishti's exact 2-lane / 4-lane / 6-lane simulation with smooth damped transitions
    const divided = s.divided >= 0.5;
    const lanes: 2 | 4 | 6 = !divided || s.lanesPerSide < 1.5 ? 2 : s.lanesPerSide >= 2.5 ? 6 : 4;
    const targetKey = `${lanes}:${divided ? 1 : 0}`;
    if (targetKey !== targetKeyRef.current) {
      const firstInit = targetKeyRef.current === "";
      targetKeyRef.current = targetKey;
      const nextTarget = computeRoadLayout(lanes, divided);
      targetLayoutRef.current = nextTarget;
      if (firstInit) {
        smoothLayoutRef.current = { ...nextTarget, dividerXs: [...nextTarget.dividerXs], oppDividerXs: [...nextTarget.oppDividerXs], laneCenters: [...nextTarget.laneCenters], oppLaneCenters: [...nextTarget.oppLaneCenters] };
        dividedBlendRef.current = divided ? 1 : 0;
        outerLeftRef.current = divided ? nextTarget.oppOuterX : nextTarget.xL;
      }
      sys.traffic.configure(nextTarget);
      layoutSettledRef.current = false;
    }

    const target = targetLayoutRef.current;
    const targetDiv = divided ? 1 : 0;
    const targetOuterLeft = divided ? target.oppOuterX : target.xL;
    if (!layoutSettledRef.current) {
      const k = 1 - Math.exp(-dt * 5.2);
      const cur = smoothLayoutRef.current;
      cur.divided = divided;
      cur.lanesPerDir = target.lanesPerDir;
      cur.xL = lerpNum(cur.xL, target.xL, k);
      cur.xR = lerpNum(cur.xR, target.xR, k);
      cur.medianX = lerpNum(cur.medianX, target.medianX, k);
      cur.yellowX = lerpNum(cur.yellowX, target.yellowX, k);
      cur.oppEdgeX = lerpNum(cur.oppEdgeX, target.oppEdgeX, k);
      cur.oppOuterX = lerpNum(cur.oppOuterX, target.oppOuterX, k);
      cur.dividerXs = lerpArray(cur.dividerXs, target.dividerXs, k);
      cur.oppDividerXs = lerpArray(cur.oppDividerXs, target.oppDividerXs, k);
      cur.laneCenters = lerpArray(cur.laneCenters, target.laneCenters, k);
      cur.oppLaneCenters = lerpArray(cur.oppLaneCenters, target.oppLaneCenters, k);
      dividedBlendRef.current = lerpNum(dividedBlendRef.current, targetDiv, k);
      outerLeftRef.current = lerpNum(outerLeftRef.current, targetOuterLeft, k);

      const err =
        Math.abs(cur.xL - target.xL) +
        Math.abs(cur.xR - target.xR) +
        Math.abs(dividedBlendRef.current - targetDiv) +
        Math.abs(outerLeftRef.current - targetOuterLeft);
      if (err < 0.002) {
        smoothLayoutRef.current = { ...target, dividerXs: [...target.dividerXs], oppDividerXs: [...target.oppDividerXs], laneCenters: [...target.laneCenters], oppLaneCenters: [...target.oppLaneCenters] };
        dividedBlendRef.current = targetDiv;
        outerLeftRef.current = targetOuterLeft;
        layoutSettledRef.current = true;
      }

      sys.highway.setSmoothLayout(smoothLayoutRef.current, dividedBlendRef.current);
      // Pass smoothly interpolated outerLeftX as oppOuterX with divided=true so roadside props glide smoothly
      sys.roadside.configure({
        ...smoothLayoutRef.current,
        divided: true,
        oppOuterX: outerLeftRef.current,
      });
    }

    const isWet = s.wet > 0.35;
    const isNight = L.lampOn > 0.35;
    sys.highway.setAppearance(isWet, isNight, s.wet * 0.85, true);

    if (hazardRef.current !== s.hazardMode) {
      hazardRef.current = s.hazardMode;
      sys.lead.setHazardType(s.hazardMode);
    }

    // 2. Sync world curve & time-based atmosphere uniforms
    sharedFog.uSigma.value = 0; // SmogVolumeEffect handles optical extinction
    sharedWorld.uWorldScroll.value = s.scroll;
    sharedWorld.uFogSunDir.value.copy(L.sunDir);
    sharedWorld.uFogSunColor.value.setRGB(L.sunCol.x, L.sunCol.y, L.sunCol.z);
    sharedWorld.uFogSunStrength.value = Math.min(1, Math.max(L.sunCol.x, L.sunCol.y, L.sunCol.z));

    const dayFactor = Math.min(1, Math.max(0, (L.sunDir.y + 0.06) / 0.42));
    sys.roadside.setSmog(s.smogRatio, dayFactor, isNight);

    // 3. Advance highway, roadside, and ambient traffic
    sys.highway.setTextureScroll(s.scroll);
    sys.highway.update(s.scroll, s.effectiveVisibility < 220 ? 0.78 : 1.0);
    sys.roadside.update(s.scroll, t);

    const egoV = activeSpeedKmh() / 3.6;
    const leadV = s.hazardMode === "parked_truck" ? 0 : Math.max(0, egoV * 0.85);
    leadTravelRef.current += leadV * dt;
    const gapM = activeLeadDistance();
    const hardBrake = s.reaction.hardBrakeFlash;

    sys.traffic.update(dt, s.scroll, s.effectiveVisibility, isWet, t, dayFactor);
    sys.lead.setPlacement(gapM, hardBrake, s.effectiveVisibility, t, leadTravelRef.current, leadV, isWet);

    // 4. Register lead vehicle tail/brake/hazard point lights along the curved road for SmogVolumeEffect halos
    if (s.hazardMode === "car") {
      const curve = roadCurveOffset(-gapM, s.scroll);
      const laneWobble = s.reaction.active ? 0 : Math.sin(t * 0.6) * 0.12;
      const lx = curve.x + laneWobble;
      const ly = curve.y;
      const tailI = (hardBrake ? 0.95 : 0.3) * (1 / (1 + Math.max(L.ambient.x, L.sunCol.x * 0.5) * 1.5));
      addPointLight(lx - 0.72, ly + 0.78, -gapM + 2.1, 1.0, 0.05, 0.05, tailI, 18);
      addPointLight(lx + 0.72, ly + 0.78, -gapM + 2.1, 1.0, 0.05, 0.05, tailI, 18);
      const on = Math.sin(t * Math.PI * 2 * (hardBrake ? 3.2 : 1.3)) > 0;
      if (on) {
        const blinkI = 0.28 * (1 / (1 + Math.max(L.ambient.x, L.sunCol.x * 0.5) * 1.5));
        addPointLight(lx - 0.82, ly + 0.74, -gapM + 2.1, 1.0, 0.52, 0.06, blinkI, 12);
        addPointLight(lx + 0.82, ly + 0.74, -gapM + 2.1, 1.0, 0.52, 0.06, blinkI, 12);
      }
    }

    // 5. Drifting smog veils (only visible when smog/fog is present)
    const hazeStrength = Math.min(1, s.smogRatio * 0.6 + (s.effectiveVisibility < 1200 ? (1200 - s.effectiveVisibility) / 1200 : 0) * 0.5);
    sys.smogVeilMat.uniforms.uTime.value = t;
    sys.smogVeilMat.uniforms.uColor.value.copy(s.fogColor);
    sys.smogVeilMat.uniforms.uOpacity.value = hazeStrength * 0.45;
    for (let i = 0; i < systemsRef.current!.veilPlanes.length; i++) {
      sys.veilPlanes[i].visible = hazeStrength > 0.03;
      sys.veilPlanes[i].position.z = -116 + ((s.scroll + i * 28) % 92);
    }

    // 6. Live precipitation rain streaks
    const precip = s.precipitation;
    sys.rain.visible = precip > 0.05;
    if (sys.rain.visible) {
      sys.rainMat.uniforms.uTime.value = t;
      sys.rainMat.uniforms.uScroll.value = s.scroll;
      sys.rainMat.uniforms.uEgoSpeed.value = egoV;
      sys.rainMat.uniforms.uIntensity.value = Math.min(1, precip / 8);
    }
  });

  return <group ref={rootRef} />;
}
