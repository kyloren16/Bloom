import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { LandingMotionRef } from "@/components/landing/LandingFogCanvas";
import type { VehicleClass } from "@/types";
import { BLUEPRINTS, FOG_POSE, lampPosition } from "./vehicleBlueprints";

interface FogFlowProps {
  vehicleClass: VehicleClass;
  motionRef: React.MutableRefObject<LandingMotionRef>;
}

// The streamlines and suspended droplets share the same displacement field.
// Only the air moves, so the dimension leaders and terrain stay registered.
const FLOW = /* glsl */ `
  uniform float uTime;
  vec3 advect(vec3 p) {
    float wave = p.x * 1.6 - uTime * .62 + p.z * 1.3;
    float lift = exp(-pow(abs(p.x-1.25)*.72, 2.));
    p.y += .095*sin(wave) + .065*cos(wave*.55 + p.y*2.) + lift*(.26+.12*p.z);
    p.z += .28*sin(.72*wave + p.y);
    return p;
  }
`;

// Transform the two lamp positions into the fog group's local coordinates.
const LIGHT_FIELD = /* glsl */ `
  uniform vec3 uLamp;
  float illumination(vec3 p, out float dx) {
    vec3 offset = p - vec3(uLamp.xy, 0.);
    dx = max(0., offset.x);
    float radius = .14 + dx * uBeamSpread;
    float distanceToAxis = length(vec2(offset.y - dx*uBeamPitch, abs(offset.z)-uLamp.z));
    return (1.-smoothstep(radius*.25, radius, distanceToAxis)) * exp(-dx*.14);
  }
`;

const STREAM_VERT = /* glsl */ `
  ${FLOW}
  attribute float aTone;
  attribute float aKind; // 0 = ivory streamline, 1 = salmon boundary, 2 = blue gradient, 3 = muted contour/tree
  varying float vTone;
  varying float vKind;
  varying vec3 vPos;
  void main() {
    vTone = aTone;
    vKind = aKind;
    vPos = aKind < 2.5 ? advect(position) : position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(vPos, 1.0);
  }
`;

const STREAM_FRAG = /* glsl */ `
  uniform float uOpacity;
  uniform float uRevealX;
  uniform vec3 uBeamColor;
  uniform float uBeamPitch;
  uniform float uBeamSpread;
  uniform float uBackscatter;
  ${LIGHT_FIELD}
  varying float vTone;
  varying float vKind;
  varying vec3 vPos;

  void main() {
    float draw = 1.0 - smoothstep(uRevealX - 1.2, uRevealX + 0.3, vPos.x);
    vec3 ivory = vec3(0.90, 0.85, 0.75);
    vec3 salmon = vec3(0.86, 0.54, 0.46);
    vec3 coolBlue = vec3(0.46, 0.62, 0.80);
    vec3 muted = vec3(0.55, 0.51, 0.44);

    vec3 base = ivory;
    if (vKind > 2.5) base = muted;
    else if (vKind > 1.5) base = coolBlue;
    else if (vKind > 0.5) base = salmon;

    float dx;
    float inBeam = illumination(vPos, dx);
    vec3 lit = mix(base, uBeamColor * 1.25, inBeam * 0.72);
    float alpha = uOpacity * draw * (vTone * 0.72 + inBeam * 0.38 + uBackscatter * exp(-dx * 0.45) * 0.12);
    gl_FragColor = vec4(lit, clamp(alpha, 0.0, 0.95));
  }
`;

const PARTICLE_VERT = /* glsl */ `
  attribute float aPhase;
  attribute float aBand;
  ${FLOW}
  uniform float uOpacity;
  uniform float uPixelRatio;
  uniform vec3 uBeamColor;
  uniform float uBeamPitch;
  uniform float uBeamSpread;
  uniform float uBackscatter;
  ${LIGHT_FIELD}
  varying float vAlpha;
  varying vec3 vCol;

  float flowY(float x, float band) {
    float t = (x + 2.8) / 10.6;
    float wave = -0.68 * sin(t * 4.4 - 0.5) + 0.34 * cos(t * 2.5) - t * 0.52;
    return wave + (-.88 + band*2.3) * (1. - t*.28) + .25;
  }

  void main() {
    vec3 p = position;
    float span = 10.6;
    float shift = mod((p.x + 2.8) + uTime * (0.45 + (1.0 - aBand) * 0.35), span);
    p.x = -2.8 + shift;
    p.y = flowY(p.x, aBand) + 0.08 * sin(uTime * 1.4 + aPhase + p.x * 1.3);

    p = advect(p);
    float dx;
    float inBeam = illumination(p, dx);
    float glare = uBackscatter * exp(-dx * 0.5) * inBeam;

    vec3 baseCol = mix(vec3(0.84, 0.80, 0.72), vec3(0.68, 0.76, 0.86), aBand * 0.35);
    vCol = mix(baseCol, uBeamColor * 1.35, clamp(inBeam * 0.85 + glare * 0.4, 0.0, 1.0));
    vAlpha = uOpacity * (0.28 + 0.38 * (1.0 - aBand) + inBeam * 0.55 + glare * 0.45);

    vAlpha *= smoothstep(0., .65, shift) * smoothstep(0., .65, span-shift);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp((1.5 + inBeam * 1.8) * uPixelRatio, 1.4, 5.0);
  }
`;

const PARTICLE_FRAG = /* glsl */ `
  varying float vAlpha;
  varying vec3 vCol;
  void main() {
    float r2 = dot(gl_PointCoord * 2.0 - 1.0, gl_PointCoord * 2.0 - 1.0);
    if (r2 > 1.0) discard;
    float soft = exp(-2.2 * r2);
    gl_FragColor = vec4(vCol, soft * vAlpha);
  }
`;

const HAZE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const HAZE_FRAG = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    vec2 d = vUv * 2.0 - 1.0;
    float g = exp(-dot(d, d) * 3.1);
    gl_FragColor = vec4(uColor, g * uOpacity);
  }
`;

function seededRand() {
  let s = 91823;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function streamY(x: number, lane: number): number {
  const t = (x + 2.8) / 10.6;
  const valley = -0.68 * Math.sin(t * 4.4 - 0.5) + 0.34 * Math.cos(t * 2.5) - t * 0.52;
  const spread = 1.0 - t * 0.28;
  return valley + lane * spread + 0.25;
}

function pushSeg(pos: number[], tones: number[], kinds: number[], x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, tone: number, kind: number) {
  pos.push(x1, y1, z1, x2, y2, z2);
  tones.push(tone, tone);
  kinds.push(kind, kind);
}

function buildFogFlowGeometry() {
  const rand = seededRand();
  const pos: number[] = [];
  const tones: number[] = [];
  const kinds: number[] = [];

  // 1. Undulating 3D atmospheric streamlines (Image 2: laminar upper vapor + lower dense fog layers)
  const layers = 26;
  const segs = 76;
  for (let l = 0; l < layers; l++) {
    const frac = l / (layers - 1); // 0 = bottom dense fog boundary, 1 = top vapor flow
    const lane = -0.9 + frac * 2.35;
    const zDepth = Math.sin(frac * Math.PI * 2) * .68 + (frac - .5) * 1.45;
    const isSalmonBoundary = l === 0 || l === 9 || l === 16;
    const isBlueGrad = l === 12;
    const kind = isSalmonBoundary ? 1 : isBlueGrad ? 2 : 0;
    const tone = isSalmonBoundary ? .92 : l % 4 === 0 ? .78 : .46;

    for (let i = 0; i < segs; i++) {
      const x1 = -2.8 + (i / segs) * 10.6;
      const x2 = -2.8 + ((i + 1) / segs) * 10.6;
      const y1 = streamY(x1, lane);
      const y2 = streamY(x2, lane);
      pushSeg(pos, tones, kinds, x1, y1, zDepth, x2, y2, zDepth, tone, kind);

      // Directional flow arrows on upper streamlines
      if (frac > 0.58 && l % 3 === 0 && (i === 18 || i === 44 || i === 73)) {
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.hypot(dx, dy) || 1;
        const nx = dx / len;
        const ny = dy / len;
        pushSeg(pos, tones, kinds, x2, y2, zDepth, x2 - nx * 0.12 + ny * 0.06, y2 - ny * 0.12 - nx * 0.06, zDepth, 0.95, 0);
        pushSeg(pos, tones, kinds, x2, y2, zDepth, x2 - nx * 0.12 - ny * 0.06, y2 - ny * 0.12 + nx * 0.06, zDepth, 0.95, 0);
      }
    }
  }

  // 2. 3D Curl Turbulence Vortices (T-05 Turbulence Zone)
  const vortices: Array<{ cx: number; cy: number; cz: number; rMax: number; turns: number; dir: number; kind: number }> = [
    { cx: 0.45, cy: -1.18, cz: 0.35, rMax: 0.62, turns: 3.1, dir: 1, kind: 0 },
    { cx: 3.65, cy: -0.78, cz: 0.25, rMax: 0.54, turns: 2.8, dir: -1, kind: 0 },
    { cx: 4.55, cy: -0.92, cz: -0.25, rMax: 0.46, turns: 2.6, dir: 1, kind: 1 },
    { cx: 2.05, cy: 0.72, cz: 0.42, rMax: 0.34, turns: 2.1, dir: -1, kind: 3 },
    { cx: -0.75, cy: -1.28, cz: -0.35, rMax: 0.36, turns: 2.2, dir: 1, kind: 3 },
  ];
  for (const v of vortices) {
    const steps = 68;
    for (let s = 0; s < steps; s++) {
      const t1 = s / steps;
      const t2 = (s + 1) / steps;
      const a1 = t1 * v.turns * Math.PI * 2 * v.dir;
      const a2 = t2 * v.turns * Math.PI * 2 * v.dir;
      const r1 = t1 * v.rMax;
      const r2 = t2 * v.rMax;
      pushSeg(
        pos,
        tones,
        kinds,
        v.cx + Math.cos(a1) * r1,
        v.cy + Math.sin(a1) * r1,
        v.cz + (t1 - 0.5) * 0.72,
        v.cx + Math.cos(a2) * r2,
        v.cy + Math.sin(a2) * r2,
        v.cz + (t2 - 0.5) * 0.72,
        0.78,
        v.kind,
      );
    }
  }

  // 3. Terrain Contour Ridge & Wireframe Roadside Trees
  const terrainY = (x: number) => -1.85 + 0.16 * Math.sin(x * 0.8 + 0.6) + 0.12 * Math.cos(x * 1.5) - (x + 2.8) * 0.035;
  // Survey contours wrap over a bank, with transverse traces at intervals.
  const bank = (x: number, z: number) => terrainY(x) - .26 * z * z + .11 * z * Math.cos(x * 2);
  for (let row = -4; row <= 4; row++) {
    const z = row * .24;
    for (let i = 0; i < 96; i++) {
      const x1 = -2.8 + (i / 96) * 10.6;
      const x2 = -2.8 + ((i + 1) / 96) * 10.6;
      pushSeg(pos, tones, kinds, x1, bank(x1, z), z, x2, bank(x2, z), z, row === 0 ? .95 : .34, 3);
      if (row < 4 && i % 3 === 0) {
        pushSeg(pos, tones, kinds, x1, bank(x1, z), z, x1, bank(x1, z + .24), z + .24, .25, 3);
      }
    }
  }
  const treePositions = [-2.25, -1.78, 3.15, 3.68, 4.15];
  for (const tx of treePositions) {
    const tz = (rand() - 0.5) * 0.6;
    const ty = bank(tx, tz);
    const h = 0.65 + rand() * 0.45;
    pushSeg(pos, tones, kinds, tx, ty, tz, tx, ty + h, tz, 0.6, 3);
    for (let b = 0; b < 5; b++) {
      const by = ty + h * (0.28 + b * 0.14);
      const span = (1 - b * 0.16) * h * .26;
      for (let j = 0; j < 5; j++) {
        const a = j * Math.PI * .4 + b * .45;
        const x = tx + Math.cos(a) * span;
        const z = tz + Math.sin(a) * span;
        pushSeg(pos, tones, kinds, tx, by + span * .8, tz, x, by, z, .78, 3);
        pushSeg(pos, tones, kinds, x, by, z, tx, by + span * .22, tz, .34, 3);
      }
    }
  }

  // 4. CAD Dimension Ruler & Leader Ticks (Scale 1:250)
  pushSeg(pos, tones, kinds, -2.8, 2.35, 0, 7.8, 2.35, 0, 0.48, 3);
  for (let tick = 0; tick <= 44; tick++) {
    const tx = -2.8 + (tick / 44) * 10.6;
    const th = tick % 4 === 0 ? 0.11 : 0.055;
    pushSeg(pos, tones, kinds, tx, 2.35, 0, tx, 2.35 - th, 0, 0.42, 3);
  }
  // Vertical reference leaders matching Image 2 callouts
  const leaders: Array<[number, number, number]> = [
    [-2.0, streamY(-2.0, 0.85), 1.85], // P-09
    [0.5, streamY(0.5, 1.35), 1.9], // V-01
    [2.1, streamY(2.1, 1.2), 1.85], // F-04
    [3.5, -0.5, 1.45], // T-05
    [5.0, streamY(5.0, 0.9), 1.75], // D-03
    [6.6, streamY(6.6, 0.45), 1.45], // M-02
  ];
  for (const [lx, ly0, ly1] of leaders) {
    pushSeg(pos, tones, kinds, lx, ly0, 0.35, lx, ly1, 0.35, 0.42, 3);
  }

  const streamGeom = new THREE.BufferGeometry();
  streamGeom.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  streamGeom.setAttribute("aTone", new THREE.Float32BufferAttribute(tones, 1));
  streamGeom.setAttribute("aKind", new THREE.Float32BufferAttribute(kinds, 1));
  streamGeom.computeBoundingSphere();

  // 5. Particulate Stipple Field (PM2.5 & 10-15 µm droplets)
  const pCount = 2200;
  const pPos = new Float32Array(pCount * 3);
  const pPhase = new Float32Array(pCount);
  const pBand = new Float32Array(pCount);
  for (let i = 0; i < pCount; i++) {
    const px = -2.8 + rand() * 10.6;
    const band = Math.pow(rand(), 1.35); // denser near lower condensation boundary
    pPos[i * 3] = px;
    pPos[i * 3 + 1] = streamY(px, -0.85 + band * 1.9);
    pPos[i * 3 + 2] = (rand() - 0.5) * 1.65;
    pPhase[i] = rand() * Math.PI * 2;
    pBand[i] = band;
  }
  const particleGeom = new THREE.BufferGeometry();
  particleGeom.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
  particleGeom.setAttribute("aPhase", new THREE.BufferAttribute(pPhase, 1));
  particleGeom.setAttribute("aBand", new THREE.BufferAttribute(pBand, 1));

  return { streamGeom, particleGeom };
}

export function WireframeFogFlow({ motionRef, vehicleClass }: FogFlowProps) {
  const lamps = useMemo(() => {
    const position = (fog: boolean) => new THREE.Vector3(...lampPosition(BLUEPRINTS[vehicleClass], fog))
      .multiplyScalar(FOG_POSE.scale).add(new THREE.Vector3(FOG_POSE.x, FOG_POSE.y, 0));
    return { main: position(false), fog: position(true) };
  }, [vehicleClass]);
  const groupRef = useRef<THREE.Group>(null);
  const { streamGeom, particleGeom } = useMemo(buildFogFlowGeometry, []);

  const streamMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uOpacity: { value: 0 },
          uRevealX: { value: -3.2 },
          uTime: { value: 0 },
          uLamp: { value: new THREE.Vector3() },
          uBeamColor: { value: new THREE.Color("#FFE082") },
          uBeamPitch: { value: -0.05 },
          uBeamSpread: { value: 0.24 },
          uBackscatter: { value: 0.25 },
        },
        vertexShader: STREAM_VERT,
        fragmentShader: STREAM_FRAG,
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  const particleMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 0 },
          uPixelRatio: { value: 1 },
          uLamp: { value: new THREE.Vector3() },
          uBeamColor: { value: new THREE.Color("#FFE082") },
          uBeamPitch: { value: -0.05 },
          uBeamSpread: { value: 0.24 },
          uBackscatter: { value: 0.25 },
        },
        vertexShader: PARTICLE_VERT,
        fragmentShader: PARTICLE_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  const hazeMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uOpacity: { value: 0 },
          uColor: { value: new THREE.Color("#A8A399") },
        },
        vertexShader: HAZE_VERT,
        fragmentShader: HAZE_FRAG,
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  useEffect(() => {
    return () => {
      streamGeom.dispose();
      particleGeom.dispose();
      streamMat.dispose();
      particleMat.dispose();
      hazeMat.dispose();
    };
  }, [streamGeom, particleGeom, streamMat, particleMat, hazeMat]);

  const smoothReveal = useRef(-3.2);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const stageProgress = motionRef.current.smoothedScrollProgress ?? 0;
    const headlightMode = motionRef.current.fogHeadlightMode ?? "low";
    const op = THREE.MathUtils.smoothstep(stageProgress, 1.32, 1.92);
    smoothReveal.current = THREE.MathUtils.damp(smoothReveal.current, op > 0.05 ? 8.2 : -3.2, 4, dt);
    if (groupRef.current) {
      groupRef.current.visible = op > 0.01;
      streamMat.uniforms.uLamp.value.copy(headlightMode === "fog" ? lamps.fog : lamps.main)
        .sub(groupRef.current.position);
      particleMat.uniforms.uLamp.value.copy(streamMat.uniforms.uLamp.value);
    }

    const beamColor = headlightMode === "high" ? "#A8CCFF" : headlightMode === "fog" ? "#FBBF24" : "#FFE49E";
    const beamPitch = headlightMode === "high" ? 0.05 : headlightMode === "fog" ? -0.11 : -0.05;
    const beamSpread = headlightMode === "high" ? 0.28 : headlightMode === "fog" ? 0.22 : 0.24;
    const backscatter = headlightMode === "high" ? 0.95 : headlightMode === "fog" ? 0.14 : 0.32;

    streamMat.uniforms.uTime.value = state.clock.elapsedTime;
    streamMat.uniforms.uOpacity.value = op;
    streamMat.uniforms.uRevealX.value = smoothReveal.current;
    streamMat.uniforms.uBeamColor.value.set(beamColor);
    streamMat.uniforms.uBeamPitch.value = beamPitch;
    streamMat.uniforms.uBeamSpread.value = beamSpread;
    streamMat.uniforms.uBackscatter.value = backscatter;

    particleMat.uniforms.uTime.value = state.clock.elapsedTime;
    particleMat.uniforms.uOpacity.value = op;
    particleMat.uniforms.uPixelRatio.value = state.gl.getPixelRatio();
    particleMat.uniforms.uBeamColor.value.set(beamColor);
    particleMat.uniforms.uBeamPitch.value = beamPitch;
    particleMat.uniforms.uBeamSpread.value = beamSpread;
    particleMat.uniforms.uBackscatter.value = backscatter;

    hazeMat.uniforms.uOpacity.value = op * (headlightMode === "high" ? 0.36 : 0.24);
    hazeMat.uniforms.uColor.value.set(headlightMode === "fog" ? "#B89A68" : headlightMode === "high" ? "#B5C3D4" : "#A6A096");
  });

  return (
    <group ref={groupRef} position={[1.45, 0.1, 0]}>
      {/* Dense fog bloom cloud at right-hand boundary (VISIBILITY < 30m) + headlight scatter */}
      <mesh position={[5.6, -0.5, -0.2]} material={hazeMat} frustumCulled={false}>
        <planeGeometry args={[5.4, 3.6]} />
      </mesh>
      <mesh position={[-1.4, -0.4, -0.1]} material={hazeMat} frustumCulled={false}>
        <planeGeometry args={[3.4, 2.2]} />
      </mesh>
      <lineSegments geometry={streamGeom} material={streamMat} frustumCulled={false} />
      <points geometry={particleGeom} material={particleMat} frustumCulled={false} />
    </group>
  );
}
