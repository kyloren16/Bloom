import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

const S = 1.18;
const x = (mm: number) => (mm / 1000) * S;
const y = (mm: number) => (mm / 1000) * S;
const z = (mm: number) => (mm / 1000) * S;

const FRONT_AXLE = x(1225);
const REAR_AXLE = x(-1225);
const WHEEL_R = y(305);
const RIM_R = y(195);
const HALF_W = z(790);
const WHEEL_W = z(195);

function pushSeg(
  pos: number[],
  tones: number[],
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  tone: number,
) {
  pos.push(x1, y1, z1, x2, y2, z2);
  tones.push(tone, tone);
}

function pushPoly(pos: number[], tones: number[], pts: Array<[number, number, number]>, tone: number, closed = false) {
  for (let i = 0; i < pts.length - 1; i++) {
    pushSeg(pos, tones, pts[i][0], pts[i][1], pts[i][2], pts[i + 1][0], pts[i + 1][1], pts[i + 1][2], tone);
  }
  if (closed && pts.length > 2) {
    const a = pts[pts.length - 1];
    const b = pts[0];
    pushSeg(pos, tones, a[0], a[1], a[2], b[0], b[1], b[2], tone);
  }
}

function pushCircle(
  pos: number[],
  tones: number[],
  cx: number,
  cy: number,
  cz: number,
  r: number,
  segs: number,
  axis: "z" | "x",
  tone: number,
  startAng = 0,
  endAng = Math.PI * 2,
) {
  for (let i = 0; i < segs; i++) {
    const a1 = startAng + (i / segs) * (endAng - startAng);
    const a2 = startAng + ((i + 1) / segs) * (endAng - startAng);
    const c1 = Math.cos(a1) * r;
    const s1 = Math.sin(a1) * r;
    const c2 = Math.cos(a2) * r;
    const s2 = Math.sin(a2) * r;
    if (axis === "z") pushSeg(pos, tones, cx + c1, cy + s1, cz, cx + c2, cy + s2, cz, tone);
    else pushSeg(pos, tones, cx, cy + c1, cz + s1, cx, cy + c2, cz + s2, tone);
  }
}

function pushBox(pos: number[], tones: number[], cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, tone: number) {
  const hx = sx / 2;
  const hy = sy / 2;
  const hz = sz / 2;
  const c: Array<[number, number, number]> = [
    [cx - hx, cy - hy, cz - hz],
    [cx + hx, cy - hy, cz - hz],
    [cx + hx, cy + hy, cz - hz],
    [cx - hx, cy + hy, cz - hz],
    [cx - hx, cy - hy, cz + hz],
    [cx + hx, cy - hy, cz + hz],
    [cx + hx, cy + hy, cz + hz],
    [cx - hx, cy + hy, cz + hz],
  ];
  for (const [i, j] of [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ] as const) {
    pushSeg(pos, tones, ...c[i], ...c[j], tone);
  }
}

function buildBodyGeometry() {
  const pos: number[] = [];
  const tones: number[] = [];

  const profile: Array<[number, number]> = [
    [x(1760), y(195)],
    [x(1875), y(265)],
    [x(1875), y(430)],
    [x(1810), y(565)],
    [x(1660), y(725)],
    [x(1320), y(880)],
    [x(1020), y(955)],
    [x(460), y(1365)],
    [x(80), y(1470)],
    [x(-580), y(1475)],
    [x(-1180), y(1435)],
    [x(-1490), y(1385)],
    [x(-1670), y(1090)],
    [x(-1815), y(830)],
    [x(-1875), y(580)],
    [x(-1860), y(330)],
    [x(-1720), y(230)],
    [x(-1540), y(220)],
  ];

  for (const side of [-1, 1]) {
    const zOuter = side * HALF_W;
    const zShoulder = side * z(650);
    const zRoof = side * z(560);

    pushPoly(pos, tones, profile.map(([px, py]) => [px, py, zShoulder]), 0.92);
    pushPoly(
      pos,
      tones,
      [
        [x(1640), y(665), zOuter],
        [x(1020), y(875), zOuter],
        [x(-100), y(875), zOuter],
        [x(-1280), y(915), zOuter],
        [x(-1790), y(840), zOuter],
      ],
      0.78,
    );
    pushSeg(pos, tones, x(875), y(205), zOuter * 0.96, x(-875), y(205), zOuter * 0.96, 0.84);
    pushCircle(pos, tones, FRONT_AXLE, WHEEL_R + y(15), zOuter * 0.97, WHEEL_R + y(68), 20, "z", 0.86, -0.15, Math.PI + 0.15);
    pushCircle(pos, tones, REAR_AXLE, WHEEL_R + y(15), zOuter * 0.97, WHEEL_R + y(68), 20, "z", 0.86, -0.15, Math.PI + 0.15);

    pushPoly(
      pos,
      tones,
      [
        [x(910), y(925), zRoof * 1.08],
        [x(430), y(1330), zRoof],
        [x(-220), y(1415), zRoof],
        [x(-240), y(915), zRoof * 1.12],
      ],
      0.86,
      true,
    );
    pushPoly(
      pos,
      tones,
      [
        [x(-310), y(920), zRoof * 1.11],
        [x(-300), y(1410), zRoof],
        [x(-980), y(1365), zRoof],
        [x(-1280), y(1145), zRoof * 1.05],
        [x(-1180), y(945), zRoof * 1.1],
      ],
      0.78,
      true,
    );

    // Suspension coil struts (above each wheel)
    for (const ax of [FRONT_AXLE, REAR_AXLE]) {
      const sz = side * z(510);
      const sTop = y(830);
      const sBot = WHEEL_R + y(75);
      for (let k = 0; k < 48; k++) {
        const t1 = k / 48;
        const t2 = (k + 1) / 48;
        const a1 = t1 * 5 * Math.PI * 2;
        const a2 = t2 * 5 * Math.PI * 2;
        pushSeg(
          pos,
          tones,
          ax + Math.cos(a1) * x(55),
          sBot + (sTop - sBot) * t1,
          sz + Math.sin(a1) * x(55),
          ax + Math.cos(a2) * x(55),
          sBot + (sTop - sBot) * t2,
          sz + Math.sin(a2) * x(55),
          0.6,
        );
      }
    }
  }

  // Cross-car ribs & centerline roof spine
  for (const [rx, ry, rz] of [
    [x(1875), y(390), HALF_W * 0.9],
    [x(1660), y(725), HALF_W * 0.88],
    [x(1020), y(955), z(670)],
    [x(460), y(1365), z(560)],
    [x(-240), y(1465), z(560)],
    [x(-1180), y(1435), z(550)],
    [x(-1815), y(830), HALF_W * 0.9],
  ] as const) {
    pushSeg(pos, tones, rx, ry, -rz, rx, ry, rz, 0.56);
  }

  // Cabin seats + steering + chassis rails
  for (const sz of [-z(310), z(310)]) {
    pushBox(pos, tones, x(40), y(430), sz, x(450), y(130), z(430), 0.55);
    pushBox(pos, tones, x(-220), y(770), sz, x(120), y(560), z(380), 0.52);
    pushBox(pos, tones, x(-820), y(455), sz, x(420), y(130), z(420), 0.45);
  }
  pushCircle(pos, tones, x(455), y(900), z(310), y(165), 16, "x", 0.7);
  pushBox(pos, tones, x(1280), y(560), 0, x(500), y(360), z(640), 0.48);

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aTone", new THREE.Float32BufferAttribute(tones, 1));
  g.computeBoundingSphere();
  return g;
}

/** Single 3D wheel geometry centered at (0, 0, 0) so rotating around Z spins spokes & treads cleanly. */
function buildWheelGeometry(side: -1 | 1) {
  const pos: number[] = [];
  const tones: number[] = [];
  const wzOuter = side * (WHEEL_W * 0.5);
  const wzInner = -side * (WHEEL_W * 0.5);

  for (const rz of [wzOuter, wzInner]) {
    pushCircle(pos, tones, 0, 0, rz, WHEEL_R, 32, "z", 0.95);
    pushCircle(pos, tones, 0, 0, rz, WHEEL_R * 0.88, 28, "z", 0.52);
    pushCircle(pos, tones, 0, 0, rz, RIM_R, 26, "z", 0.85);
  }
  for (let t = 0; t < 16; t++) {
    const ang = (t / 16) * Math.PI * 2;
    const tx = Math.cos(ang) * WHEEL_R;
    const ty = Math.sin(ang) * WHEEL_R;
    pushSeg(pos, tones, tx, ty, wzInner, tx, ty, wzOuter, 0.45);
  }
  pushCircle(pos, tones, 0, 0, wzOuter * 0.99, y(52), 12, "z", 0.8);
  for (let sp = 0; sp < 5; sp++) {
    const a0 = (sp / 5) * Math.PI * 2;
    for (const off of [-0.11, 0.11]) {
      const a = a0 + off;
      pushSeg(
        pos,
        tones,
        Math.cos(a) * y(50),
        Math.sin(a) * y(50),
        wzOuter,
        Math.cos(a) * RIM_R * 0.86,
        Math.sin(a) * RIM_R * 0.86,
        wzOuter,
        0.85,
      );
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aTone", new THREE.Float32BufferAttribute(tones, 1));
  g.computeBoundingSphere();
  return g;
}

/** Aerodynamic wind-tunnel curves blowing from front (+X) over/around the car toward rear (-X). */
function buildWindGeometry() {
  const pos: number[] = [];
  const phase: number[] = [];

  const profileY = (px: number) => {
    const xm = px / S;
    if (xm > 1.88) return 0.25;
    if (xm > 1.02) return 0.72 + (1.88 - xm) * 0.34;
    if (xm > 0.08) return 1.01 + (1.02 - xm) * 0.55;
    if (xm > -1.35) return 1.53;
    if (xm > -1.9) return 1.53 - (-1.35 - xm) * 0.85;
    return 0.78 + 0.12 * Math.sin(xm * 2.2);
  };

  const lanes = 16;
  const segs = 56;
  for (let l = 0; l < lanes; l++) {
    const band = l / (lanes - 1);
    const zOff = (Math.sin(l * 2.3) * 0.75) * HALF_W;
    const yLift = 0.08 + band * 0.95;
    const isSideFlow = l % 3 === 1 && band < 0.45;

    for (let i = 0; i < segs; i++) {
      const t1 = i / segs;
      const t2 = (i + 1) / segs;
      const x1 = THREE.MathUtils.lerp(4.4, -4.4, t1);
      const x2 = THREE.MathUtils.lerp(4.4, -4.4, t2);
      const env1 = Math.exp(-Math.pow(x1 / 2.2, 2));
      const env2 = Math.exp(-Math.pow(x2 / 2.2, 2));

      const y1 = isSideFlow
        ? y(420) + band * 0.4 + 0.04 * Math.sin(x1 * 1.4 + l)
        : 0.35 + band * 1.15 + env1 * Math.max(0, profileY(x1) * S * 0.82 - (0.35 + band * 0.95)) + yLift * 0.18;
      const y2 = isSideFlow
        ? y(420) + band * 0.4 + 0.04 * Math.sin(x2 * 1.4 + l)
        : 0.35 + band * 1.15 + env2 * Math.max(0, profileY(x2) * S * 0.82 - (0.35 + band * 0.95)) + yLift * 0.18;

      const z1 = isSideFlow ? (l % 2 === 0 ? 1 : -1) * (HALF_W * 1.05 + env1 * 0.35) : zOff;
      const z2 = isSideFlow ? (l % 2 === 0 ? 1 : -1) * (HALF_W * 1.05 + env2 * 0.35) : zOff;

      pos.push(x1, y1, z1, x2, y2, z2);
      phase.push(t1 + l * 0.17, t2 + l * 0.17);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aFlowT", new THREE.Float32BufferAttribute(phase, 1));
  g.computeBoundingSphere();
  return g;
}

const CAR_VERT = /* glsl */ `
  attribute float aTone;
  varying float vTone;
  void main() {
    vTone = aTone;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CAR_FRAG = /* glsl */ `
  varying float vTone;
  void main() {
    vec3 ivory = vec3(0.91, 0.85, 0.73);
    vec3 brass = vec3(0.68, 0.59, 0.45);
    gl_FragColor = vec4(mix(brass, ivory, clamp(vTone, 0.0, 1.0)), 0.32 + 0.68 * vTone);
  }
`;

const WIND_VERT = /* glsl */ `
  attribute float aFlowT;
  varying float vFlowT;
  varying float vX;
  void main() {
    vFlowT = aFlowT;
    vX = position.x;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const WIND_FRAG = /* glsl */ `
  uniform float uTime;
  varying float vFlowT;
  varying float vX;
  void main() {
    // Animate wind pulses blowing head-on (+X -> -X) toward & past the car
    float dash = smoothstep(0.32, 0.72, sin((vFlowT * 6.0 - uTime * 2.4) * 6.2831853));
    float edgeFade = smoothstep(-4.4, -2.9, vX) * (1.0 - smoothstep(2.9, 4.4, vX));
    vec3 windCol = mix(vec3(0.75, 0.70, 0.60), vec3(0.90, 0.64, 0.35), dash * 0.45);
    gl_FragColor = vec4(windCol, edgeFade * (0.14 + 0.58 * dash));
  }
`;

const DUST_VERT = /* glsl */ `
  attribute float aSpeed;
  attribute float aPhase;
  uniform float uTime;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    float span = 8.4;
    float px = 4.2 - mod((4.2 - p.x) + uTime * aSpeed, span);
    p.x = px;
    // Deflect dust smoothly up over the hood/roof when passing the car
    float overCar = exp(-pow(px / 1.85, 2.0));
    p.y += overCar * 0.48 + 0.03 * sin(uTime * 3.0 + aPhase);
    vAlpha = smoothstep(-4.2, -3.0, px) * (1.0 - smoothstep(3.0, 4.2, px)) * 0.7;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = 2.2;
  }
`;

const DUST_FRAG = /* glsl */ `
  varying float vAlpha;
  void main() {
    float r2 = dot(gl_PointCoord * 2.0 - 1.0, gl_PointCoord * 2.0 - 1.0);
    if (r2 > 1.0) discard;
    gl_FragColor = vec4(0.91, 0.84, 0.69, (1.0 - r2) * vAlpha);
  }
`;

function WindTunnelCarScene() {
  const carGroupRef = useRef<THREE.Group>(null);
  const wheelsRef = useRef<Array<THREE.LineSegments | null>>([]);
  const roadTicksRef = useRef<THREE.Group>(null);

  const bodyGeom = useMemo(buildBodyGeometry, []);
  const wheelGeomRight = useMemo(() => buildWheelGeometry(1), []);
  const wheelGeomLeft = useMemo(() => buildWheelGeometry(-1), []);
  const windGeom = useMemo(buildWindGeometry, []);

  const dustGeom = useMemo(() => {
    const count = 130;
    const p = new Float32Array(count * 3);
    const sp = new Float32Array(count);
    const ph = new Float32Array(count);
    let seed = 31337;
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < count; i++) {
      p[i * 3] = -4.2 + rnd() * 8.4;
      p[i * 3 + 1] = 0.25 + rnd() * 1.55;
      p[i * 3 + 2] = (rnd() - 0.5) * 2.2;
      sp[i] = 3.6 + rnd() * 2.4;
      ph[i] = rnd() * Math.PI * 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    g.setAttribute("aSpeed", new THREE.BufferAttribute(sp, 1));
    g.setAttribute("aPhase", new THREE.BufferAttribute(ph, 1));
    return g;
  }, []);

  const roadGeom = useMemo(() => {
    const pos: number[] = [];
    for (let i = -8; i <= 8; i++) {
      const rx = i * 0.55;
      pos.push(rx, 0, -1.0, rx - 0.22, 0, -1.0);
      pos.push(rx, 0, 1.0, rx - 0.22, 0, 1.0);
      if (i % 2 === 0) pos.push(rx, 0, -0.05, rx - 0.24, 0, -0.05);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    return g;
  }, []);

  const carMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: CAR_VERT,
        fragmentShader: CAR_FRAG,
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  const windMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        vertexShader: WIND_VERT,
        fragmentShader: WIND_FRAG,
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  const dustMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        vertexShader: DUST_VERT,
        fragmentShader: DUST_FRAG,
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  const roadMat = useMemo(
    () => new THREE.LineBasicMaterial({ color: "#5B5244", transparent: true, opacity: 0.6 }),
    [],
  );

  useEffect(() => {
    return () => {
      bodyGeom.dispose();
      wheelGeomRight.dispose();
      wheelGeomLeft.dispose();
      windGeom.dispose();
      dustGeom.dispose();
      roadGeom.dispose();
      carMat.dispose();
      windMat.dispose();
      dustMat.dispose();
      roadMat.dispose();
    };
  }, [bodyGeom, wheelGeomRight, wheelGeomLeft, windGeom, dustGeom, roadGeom, carMat, windMat, dustMat, roadMat]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    windMat.uniforms.uTime.value = t;
    dustMat.uniforms.uTime.value = t;

    // Spin all 4 wheels forward (+X travel => negative Z rotation)
    for (const w of wheelsRef.current) {
      if (w) w.rotation.z -= dt * 11.5;
    }

    // Scroll road dashes backward in sync with wheel spin
    if (roadTicksRef.current) {
      roadTicksRef.current.position.x = -((t * 4.1) % 1.1);
    }

    // Subtle chassis micro-suspension bob
    if (carGroupRef.current) {
      carGroupRef.current.position.y = Math.sin(t * 7.5) * 0.012;
      carGroupRef.current.rotation.z = Math.sin(t * 3.8) * 0.006;
    }
  });

  const wz = HALF_W - WHEEL_W * 0.48;

  return (
    <group position={[0, -0.85, 0]} rotation={[0, 0, 0]}>
      <group ref={roadTicksRef}>
        <lineSegments geometry={roadGeom} material={roadMat} />
      </group>
      <group ref={carGroupRef}>
        <lineSegments geometry={bodyGeom} material={carMat} />
        <lineSegments
          ref={(el) => { wheelsRef.current[0] = el; }}
          geometry={wheelGeomRight}
          material={carMat}
          position={[FRONT_AXLE, WHEEL_R, wz]}
        />
        <lineSegments
          ref={(el) => { wheelsRef.current[1] = el; }}
          geometry={wheelGeomLeft}
          material={carMat}
          position={[FRONT_AXLE, WHEEL_R, -wz]}
        />
        <lineSegments
          ref={(el) => { wheelsRef.current[2] = el; }}
          geometry={wheelGeomRight}
          material={carMat}
          position={[REAR_AXLE, WHEEL_R, wz]}
        />
        <lineSegments
          ref={(el) => { wheelsRef.current[3] = el; }}
          geometry={wheelGeomLeft}
          material={carMat}
          position={[REAR_AXLE, WHEEL_R, -wz]}
        />
      </group>
      <lineSegments geometry={windGeom} material={windMat} />
      <points geometry={dustGeom} material={dustMat} />
    </group>
  );
}

/** Borderless side-view 3D CAD car with rotating wheels and wind-tunnel airflow for sidebar loading. */
export function CarLoader3D() {
  return (
    <div className="relative pt-1">
      <div className="h-[220px] w-full">
        <Canvas
          dpr={[1, 1.5]}
          gl={{ antialias: true, alpha: true, powerPreference: "high-performance", stencil: false }}
          camera={{ fov: 34, near: 0.1, far: 40, position: [0, 0.12, 7.2] }}
          onCreated={({ camera }) => camera.lookAt(0, 0.12, 0)}
        >
          <WindTunnelCarScene />
        </Canvas>
      </div>
      <div className="pointer-events-none mt-1 text-center font-mono tnum text-[11px] text-ink-2">
        Calibrating corridor…
      </div>
    </div>
  );
}
