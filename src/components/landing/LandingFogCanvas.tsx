import gsap from "gsap";
import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

export interface LandingMotionRef {
  pointerX: number;
  pointerY: number;
  dive: number;
  routeProgress: number;
}

const ANGLE = (35 * Math.PI) / 180;
const COS = Math.cos(ANGLE);
const SIN = Math.sin(ANGLE);

function cartesian(u: number, v: number): [number, number] {
  return [u * COS - v * SIN, u * SIN + v * COS];
}

function seededRandom() {
  let seed = 42719;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function buildStreetGeometry() {
  const random = seededRandom();
  const positions: number[] = [];
  const tones: number[] = [];
  const uLines = [-22];
  const vLines = [-17];
  while (uLines[uLines.length - 1] < 22) uLines.push(uLines[uLines.length - 1] + 0.72 + random() * 0.5);
  while (vLines[vLines.length - 1] < 17) vLines.push(vLines[vLines.length - 1] + 0.64 + random() * 0.6);

  const inCity = (u: number, v: number) =>
    (Math.abs((u - 1.5) / 11.5) ** 4 + Math.abs((v - 0.5) / 7.5) ** 4) < 1;
  const rawSegment = (u1: number, v1: number, u2: number, v2: number, tone: number) => {
    const [x1, y1] = cartesian(u1, v1);
    const [x2, y2] = cartesian(u2, v2);
    positions.push(x1, y1, 0, x2, y2, 0);
    tones.push(tone, tone);
  };
  const segment = (u1: number, v1: number, u2: number, v2: number, tone: number) => {
    if (!inCity((u1 + u2) / 2, (v1 + v2) / 2)) return;
    rawSegment(u1, v1, u2, v2, tone);
  };

  for (let i = 0; i < uLines.length; i++) {
    for (let j = 0; j < vLines.length - 1; j++) {
      const u = uLines[i];
      const v = (vLines[j] + vLines[j + 1]) / 2;
      const density = Math.exp(-((u - 2) ** 2 / 340 + (v - 1) ** 2 / 210));
      if (random() < 0.23 * density + 0.04) continue;
      segment(u, vLines[j], u, vLines[j + 1], 0.38 + random() * 0.36);
    }
  }
  for (let j = 0; j < vLines.length; j++) {
    for (let i = 0; i < uLines.length - 1; i++) {
      const u = (uLines[i] + uLines[i + 1]) / 2;
      const v = vLines[j];
      const density = Math.exp(-((u - 2) ** 2 / 340 + (v - 1) ** 2 / 210));
      if (random() < 0.21 * density + 0.04) continue;
      segment(uLines[i], v, uLines[i + 1], v, 0.38 + random() * 0.36);
    }
  }

  // Slightly irregular block footprints make the network read as a mapped city.
  for (let i = 0; i < uLines.length - 1; i++) {
    for (let j = 0; j < vLines.length - 1; j++) {
      const u = (uLines[i] + uLines[i + 1]) / 2;
      const v = (vLines[j] + vLines[j + 1]) / 2;
      const density = Math.exp(-((u - 3) ** 2 / 190 + (v - 1) ** 2 / 130));
      if (random() > 0.76 * density) continue;
      const marginU = 0.12 + random() * 0.1;
      const marginV = 0.12 + random() * 0.1;
      const left = uLines[i] + marginU;
      const right = uLines[i + 1] - marginU;
      const bottom = vLines[j] + marginV;
      const top = vLines[j + 1] - marginV;
      if (right <= left || top <= bottom) continue;
      const tone = 0.25 + random() * 0.2;
      segment(left, bottom, right, bottom, tone);
      segment(right, bottom, right, top, tone);
      segment(right, top, left, top, tone);
      segment(left, top, left, bottom, tone);
      if (random() < 0.18) segment((left + right) / 2, bottom, (left + right) / 2, top, tone * 0.7);
    }
  }

  // Parallel arterials supply the long diagonal strokes visible in the opening.
  for (const v of [-8.4, -3.1, 3.2, 9.1]) {
    for (let u = -22; u < 22; u += 0.8) {
      segment(u, v - 0.055, u + 0.8, v - 0.055, 0.86);
      segment(u, v + 0.055, u + 0.8, v + 0.055, 0.86);
    }
  }
  for (const u of [-11.1, 0.6, 10.8]) {
    for (let v = -17; v < 17; v += 0.8) {
      segment(u - 0.055, v, u - 0.055, v + 0.8, 0.78);
      segment(u + 0.055, v, u + 0.055, v + 0.8, 0.78);
    }
  }

  // An irregular cartographic edge keeps the clipped street ends intentional.
  const perimeter = (index: number): [number, number] => {
    const angle = (index / 256) * Math.PI * 2;
    const radial = 0.96 + 0.016 * Math.sin(angle * 7) + 0.012 * Math.sin(angle * 13 + 1.4);
    return [
      1.5 + 11.5 * Math.sign(Math.cos(angle)) * Math.sqrt(Math.abs(Math.cos(angle))) * radial,
      0.5 + 7.5 * Math.sign(Math.sin(angle)) * Math.sqrt(Math.abs(Math.sin(angle))) * radial,
    ];
  };
  for (let index = 0; index < 256; index++) {
    const [u1, v1] = perimeter(index);
    const [u2, v2] = perimeter(index + 1);
    rawSegment(u1, v1, u2, v2, 0.36);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("aTone", new THREE.Float32BufferAttribute(tones, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

function buildContourGeometry() {
  const charcoal: number[] = [];
  const warm: number[] = [];
  const clusters = [
    { x: 21, y: 2, aspect: 1.05, phase: 0.2 },
    { x: -22, y: -3, aspect: 1.28, phase: 1.7 },
    { x: 14, y: -17, aspect: 1.56, phase: 2.8 },
    { x: -6, y: 18, aspect: 1.32, phase: 4.1 },
  ];
  for (const cluster of clusters) {
    for (let ring = 0; ring < 36; ring++) {
      const radius = 0.8 + ring * 0.38;
      const target = ring % 8 === 0 ? warm : charcoal;
      for (let step = 0; step < 144; step++) {
        const point = (index: number) => {
          const angle = (index / 144) * Math.PI * 2;
          const ripple = 1 + 0.085 * Math.sin(angle * 3 + cluster.phase) + 0.038 * Math.sin(angle * 7 - cluster.phase);
          const r = radius * ripple;
          return [cluster.x + Math.cos(angle) * r * cluster.aspect, cluster.y + Math.sin(angle) * r * 0.79, -0.18];
        };
        target.push(...point(step), ...point(step + 1));
      }
    }
  }
  const make = (positions: number[]) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeBoundingSphere();
    return geometry;
  };
  return { charcoal: make(charcoal), warm: make(warm) };
}

const ROUTE_STOPS: Array<[number, number]> = [[3, -5], [9, -5], [9, -2], [12, -2]];
const ROUTE_ORIGIN = cartesian(...ROUTE_STOPS[0]);
const ROUTE_DESTINATION = cartesian(...ROUTE_STOPS[ROUTE_STOPS.length - 1]);

function makeSearchStops(): Array<[number, number]> {
  const stops: Array<[number, number]> = [[-7 + Math.random() * 13, -4 + Math.random() * 8]];
  for (let index = 0; index < 9; index++) {
    const [u, v] = stops[stops.length - 1];
    const horizontal = Math.random() > 0.5;
    const step = (1.2 + Math.random() * 2.2) * (Math.random() > 0.5 ? 1 : -1);
    const next = horizontal
      ? THREE.MathUtils.clamp(u + step, -8.5, 10)
      : THREE.MathUtils.clamp(v + step, -5.5, 6);
    const current = horizontal ? u : v;
    const bounded = Math.abs(next - current) < 0.3 ? current - step : next;
    stops.push(horizontal ? [bounded, v] : [u, bounded]);
  }
  return stops;
}

function buildRouteGeometry(stops: Array<[number, number]>) {
  const positions: number[] = [];
  const progress: number[] = [];
  const lengths = stops.slice(1).map(([u, v], index) =>
    Math.hypot(u - stops[index][0], v - stops[index][1]));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  let distance = 0;
  stops.slice(1).forEach((stop, index) => {
    const start = cartesian(...stops[index]);
    const end = cartesian(...stop);
    const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
    const offsetX = -((end[1] - start[1]) / length) * 0.025;
    const offsetY = ((end[0] - start[0]) / length) * 0.025;
    for (const side of [-1, 1]) {
      positions.push(
        start[0] + offsetX * side, start[1] + offsetY * side, 0.14,
        end[0] + offsetX * side, end[1] + offsetY * side, 0.14,
      );
      progress.push(distance / total, (distance + lengths[index]) / total);
    }
    distance += lengths[index];
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("aRouteT", new THREE.Float32BufferAttribute(progress, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

const GRID_VERTEX = `
attribute float aTone;
varying float vTone;
varying float vRadius;
void main() {
  vTone = aTone;
  vRadius = length(position.xy);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const GRID_FRAGMENT = `
uniform float uRevealRadius;
varying float vTone;
varying float vRadius;
void main() {
  float reveal = 1.0 - smoothstep(uRevealRadius - 1.1, uRevealRadius + 0.25, vRadius);
  vec3 ivory = vec3(0.784, 0.761, 0.722);
  gl_FragColor = vec4(ivory, reveal * vTone * 0.72);
}`;
const ROUTE_VERTEX = `
attribute float aRouteT;
varying float vRouteT;
void main() {
  vRouteT = aRouteT;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const ROUTE_FRAGMENT = `
uniform float uRouteProgress;
uniform float uSurge;
uniform float uTime;
varying float vRouteT;
void main() {
  float progress = max(uRouteProgress, uSurge);
  float draw = 1.0 - smoothstep(progress - 0.018, progress + 0.008, vRouteT);
  float sweep = exp(-abs(vRouteT - uSurge) * 20.0) * step(0.01, uSurge) * 0.18;
  float pulse = 0.86 + 0.06 * sin(uTime * 1.7 - vRouteT * 10.0) + sweep;
  gl_FragColor = vec4(0.898, 0.282, 0.302, draw * pulse);
}`;

function WireframeCity({ motionRef, searching }: { motionRef: React.MutableRefObject<LandingMotionRef>; searching: boolean }) {
  const groupRef = useRef<THREE.Group>(null);
  const routeLineRef = useRef<THREE.LineSegments>(null);
  const originRef = useRef<THREE.Mesh>(null);
  const destinationRef = useRef<THREE.Mesh>(null);
  const smooth = useRef({ x: 0, y: 0 });
  const searchElapsed = useRef(0);
  const streetGeometry = useMemo(buildStreetGeometry, []);
  const contourGeometry = useMemo(buildContourGeometry, []);
  const initialRoute = useMemo(() => {
    const stops = searching ? makeSearchStops() : ROUTE_STOPS;
    return { stops, geometry: buildRouteGeometry(stops) };
  }, [searching]);
  const activeRouteGeometry = useRef(initialRoute.geometry);
  const streetMaterial = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { uRevealRadius: { value: 0 } },
    vertexShader: GRID_VERTEX,
    fragmentShader: GRID_FRAGMENT,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  }), []);
  const routeMaterial = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { uRouteProgress: { value: 0 }, uSurge: { value: 0 }, uTime: { value: 0 } },
    vertexShader: ROUTE_VERTEX,
    fragmentShader: ROUTE_FRAGMENT,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  }), []);
  const charcoalMaterial = useMemo(() => new THREE.LineBasicMaterial({ color: "#222226", transparent: true, opacity: 0.62, depthTest: false }), []);
  const warmMaterial = useMemo(() => new THREE.LineBasicMaterial({ color: "#54514B", transparent: true, opacity: 0.74, depthTest: false }), []);
  const originMaterial = useMemo(() => new THREE.MeshBasicMaterial({ color: "#E5484D", transparent: true, opacity: 0, depthTest: false }), []);
  const destinationMaterial = useMemo(() => new THREE.MeshBasicMaterial({ color: "#E5484D", transparent: true, opacity: 0, depthTest: false }), []);

  useEffect(() => {
    const reveal = gsap.to(streetMaterial.uniforms.uRevealRadius, { value: 38, duration: searching ? 0.65 : 1.8, ease: "power3.out" });
    const route = searching ? null : gsap.timeline({ delay: 1.6 });
    route?.to(routeMaterial.uniforms.uRouteProgress, { value: 1, duration: 1.7, ease: "power2.inOut" });
    route?.to(routeMaterial.uniforms.uRouteProgress, { value: 0.95, duration: 2.5, repeat: -1, yoyo: true, ease: "sine.inOut" });
    return () => {
      reveal.kill();
      route?.kill();
      streetGeometry.dispose();
      contourGeometry.charcoal.dispose();
      contourGeometry.warm.dispose();
      activeRouteGeometry.current.dispose();
      streetMaterial.dispose();
      routeMaterial.dispose();
      charcoalMaterial.dispose();
      warmMaterial.dispose();
      originMaterial.dispose();
      destinationMaterial.dispose();
    };
  }, [searching, streetGeometry, contourGeometry, streetMaterial, routeMaterial, charcoalMaterial, warmMaterial, originMaterial, destinationMaterial]);

  useFrame((state, delta) => {
    const motion = motionRef.current;
    const blend = Math.min(1, delta * 5);
    smooth.current.x += (THREE.MathUtils.clamp(motion.pointerX, -1, 1) - smooth.current.x) * blend;
    smooth.current.y += (THREE.MathUtils.clamp(motion.pointerY, -1, 1) - smooth.current.y) * blend;
    if (groupRef.current) {
      groupRef.current.rotation.x = smooth.current.y * 0.026;
      groupRef.current.rotation.y = smooth.current.x * 0.026;
      groupRef.current.scale.setScalar(1 + motion.dive * 0.17);
    }
    state.camera.position.set(smooth.current.x * 0.25, searching ? 0 : -1.35 + smooth.current.y * 0.2 + motion.dive * 1.35, searching ? 17 : 22 - motion.dive * 11);
    state.camera.lookAt(0, 0, 0);
    if (searching) {
      searchElapsed.current += delta;
      if (searchElapsed.current >= 1.85) {
        searchElapsed.current = 0;
        const stops = makeSearchStops();
        const nextGeometry = buildRouteGeometry(stops);
        if (routeLineRef.current) routeLineRef.current.geometry = nextGeometry;
        activeRouteGeometry.current.dispose();
        activeRouteGeometry.current = nextGeometry;
        const origin = cartesian(...stops[0]);
        const destination = cartesian(...stops[stops.length - 1]);
        originRef.current?.position.set(origin[0], origin[1], 0.18);
        destinationRef.current?.position.set(destination[0], destination[1], 0.18);
      }
      routeMaterial.uniforms.uRouteProgress.value = Math.min(1, searchElapsed.current / 1.5);
    }
    routeMaterial.uniforms.uSurge.value = searching ? 0 : motion.routeProgress;
    routeMaterial.uniforms.uTime.value = state.clock.elapsedTime;
    originMaterial.opacity = Math.min(1, Math.max(routeMaterial.uniforms.uRouteProgress.value, motion.routeProgress) * 5);
    destinationMaterial.opacity = THREE.MathUtils.clamp((Math.max(routeMaterial.uniforms.uRouteProgress.value, motion.routeProgress) - 0.94) * 16, 0, 1);
  });

  return (
    <group ref={groupRef}>
      <lineSegments geometry={contourGeometry.charcoal} material={charcoalMaterial} frustumCulled={false} />
      <lineSegments geometry={contourGeometry.warm} material={warmMaterial} frustumCulled={false} />
      <lineSegments geometry={streetGeometry} material={streetMaterial} frustumCulled={false} />
      <lineSegments ref={routeLineRef} geometry={initialRoute.geometry} material={routeMaterial} frustumCulled={false} />
      <mesh ref={originRef} position={searching ? [...cartesian(...initialRoute.stops[0]), 0.18] : [ROUTE_ORIGIN[0], ROUTE_ORIGIN[1], 0.18]} material={originMaterial}>
        <planeGeometry args={[0.27, 0.35]} />
      </mesh>
      <mesh ref={destinationRef} position={searching ? [...cartesian(...initialRoute.stops[initialRoute.stops.length - 1]), 0.18] : [ROUTE_DESTINATION[0], ROUTE_DESTINATION[1], 0.18]} material={destinationMaterial}>
        <circleGeometry args={[0.075, 20]} />
      </mesh>
    </group>
  );
}

interface LandingFogCanvasProps {
  motionRef: React.MutableRefObject<LandingMotionRef>;
  searching?: boolean;
}

/** Full-bleed procedural cartography; only uniforms and the camera change each frame. */
export function LandingFogCanvas({ motionRef, searching = false }: LandingFogCanvasProps) {
  return (
    <div className="absolute inset-0 bg-canvas">
      <Canvas
        dpr={[1, 1.5]}
        gl={{ antialias: true, powerPreference: "high-performance", stencil: false }}
        camera={{ fov: 45, near: 0.1, far: 100, position: [0, -1.35, 22] }}
      >
        <color attach="background" args={["#0C0C0D"]} />
        <WireframeCity motionRef={motionRef} searching={searching} />
      </Canvas>
      {!searching && <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_78%_88%_at_28%_69%,rgba(12,12,13,0.94)_0%,rgba(12,12,13,0.68)_45%,rgba(12,12,13,0)_85%)]" />}
      <div className="landing-grain pointer-events-none absolute inset-0" />
    </div>
  );
}
