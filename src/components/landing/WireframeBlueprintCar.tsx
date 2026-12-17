import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { LandingMotionRef } from "@/components/landing/LandingFogCanvas";

export interface CarProps {
  motionRef: React.MutableRefObject<LandingMotionRef>;
}

const LINE_VERT = /* glsl */ `
  attribute float aTone;
  varying float vTone;
  varying vec3 vLocal;
  void main() {
    vTone = aTone;
    vLocal = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const LINE_FRAG = /* glsl */ `
  uniform float uOpacity;
  uniform float uReveal;
  varying float vTone;
  varying vec3 vLocal;
  void main() {
    float scan = 1.0 - smoothstep(uReveal - 0.8, uReveal + 0.25, abs(vLocal.x));
    vec3 warmIvory = vec3(0.89, 0.83, 0.70);
    vec3 brass = vec3(0.70, 0.61, 0.46);
    vec3 col = mix(brass, warmIvory, clamp(vTone, 0.0, 1.0));
    gl_FragColor = vec4(col, uOpacity * scan * (0.28 + 0.72 * vTone));
  }
`;

const BEAM_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec3 vViewDir;
  void main() {
    vUv = uv;
    vNormalV = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const BEAM_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uBackscatter;
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec3 vViewDir;
  void main() {
    // vUv.y runs 0 (tip near headlamp) to 1 (far end of cone)
    float along = smoothstep(0.0, 0.05, vUv.y) * pow(max(0.0, 1.0 - vUv.y), 2.1);
    float fresnel = pow(abs(dot(normalize(vNormalV), normalize(vViewDir))), 1.7);
    float veil = uBackscatter * exp(-vUv.y * 5.0) * 0.55;
    float alpha = (along * fresnel + veil * fresnel) * uOpacity;
    gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.42));
  }
`;

function pushSeg(pos: number[], tones: number[], x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, tone: number) {
  pos.push(x1, y1, z1, x2, y2, z2);
  tones.push(tone, tone);
}

function pushPoly(pos: number[], tones: number[], pts: Array<[number, number, number]>, tone: number, closed = false) {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    pushSeg(pos, tones, a[0], a[1], a[2], b[0], b[1], b[2], tone);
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
  axis: "z" | "y" | "x",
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
    else if (axis === "y") pushSeg(pos, tones, cx + c1, cy, cz + s1, cx + c2, cy, cz + s2, tone);
    else pushSeg(pos, tones, cx, cy + c1, cz + s1, cx, cy + c2, cz + s2, tone);
  }
}

function pushBox(pos: number[], tones: number[], cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, tone: number) {
  const hx = sx / 2;
  const hy = sy / 2;
  const hz = sz / 2;
  const corners: Array<[number, number, number]> = [
    [cx - hx, cy - hy, cz - hz],
    [cx + hx, cy - hy, cz - hz],
    [cx + hx, cy + hy, cz - hz],
    [cx - hx, cy + hy, cz - hz],
    [cx - hx, cy - hy, cz + hz],
    [cx + hx, cy - hy, cz + hz],
    [cx + hx, cy + hy, cz + hz],
    [cx - hx, cy + hy, cz + hz],
  ];
  const edges: Array<[number, number]> = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  for (const [i, j] of edges) {
    pushSeg(pos, tones, ...corners[i], ...corners[j], tone);
  }
}

function buildBlueprintCarGeometry() {
  const pos: number[] = [];
  const tones: number[] = [];

  // Car built facing +X (front nose = +1.875, rear = -1.875, ground = 0, roof = +1.48)
  // Scaled by 1.68 (~6.3 world units long) so it commands the stage.
  const S = 1.68;
  const x = (mm: number) => (mm / 1000) * S;
  const y = (mm: number) => (mm / 1000) * S;
  const z = (mm: number) => (mm / 1000) * S;

  const frontAxle = x(1225);
  const rearAxle = x(-1225);
  const wheelR = y(305);
  const rimR = y(195);
  const halfW = z(790);
  const cabinW = z(670);

  // Outer silhouette spline (side profile, mirrored at +/- halfW and inner shoulder +/- z(640))
  const outerProfile: Array<[number, number]> = [
    [x(1760), y(195)], // front lower splitter
    [x(1875), y(265)],
    [x(1875), y(430)], // front bumper
    [x(1810), y(565)], // grille / nose
    [x(1660), y(725)], // headlamp peak
    [x(1320), y(880)], // hood curve
    [x(1020), y(955)], // cowl / base of windshield
    [x(460), y(1365)], // A-pillar top
    [x(80), y(1470)], // roof peak
    [x(-580), y(1475)], // mid roof
    [x(-1180), y(1435)], // rear roof
    [x(-1490), y(1385)], // roof spoiler lip
    [x(-1670), y(1090)], // rear hatch glass
    [x(-1815), y(830)], // rear deck
    [x(-1875), y(580)], // rear bumper upper
    [x(-1860), y(330)], // rear bumper lower
    [x(-1720), y(230)], // rear diffuser
    [x(-1540), y(220)], // rear wheel arch back
  ];

  // Mirror outer & shoulder body lines + cross-section ribs
  for (const side of [-1, 1]) {
    const zOuter = side * halfW;
    const zShoulder = side * z(650);
    const zRoof = side * z(560);

    // Main outer silhouette
    pushPoly(
      pos,
      tones,
      outerProfile.map(([px, py]) => [px, py, zShoulder]),
      0.92,
    );
    // Beltline crease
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
    // Rocker sill (between wheel arches)
    pushPoly(
      pos,
      tones,
      [
        [x(875), y(205), zOuter * 0.96],
        [x(-875), y(205), zOuter * 0.96],
      ],
      0.85,
    );
    pushPoly(
      pos,
      tones,
      [
        [x(875), y(255), zOuter * 0.98],
        [x(-875), y(255), zOuter * 0.98],
      ],
      0.55,
    );

    // Wheel arch flares (front & rear)
    pushCircle(pos, tones, frontAxle, wheelR + y(15), zOuter * 0.97, wheelR + y(68), 22, "z", 0.85, -0.15, Math.PI + 0.15);
    pushCircle(pos, tones, rearAxle, wheelR + y(15), zOuter * 0.97, wheelR + y(68), 22, "z", 0.85, -0.15, Math.PI + 0.15);

    // Greenhouse / side window aperture
    pushPoly(
      pos,
      tones,
      [
        [x(910), y(925), zRoof * 1.08],
        [x(430), y(1330), zRoof],
        [x(-220), y(1415), zRoof],
        [x(-240), y(915), zRoof * 1.12],
      ],
      0.88,
      true,
    );
    // Rear quarter window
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
      0.8,
      true,
    );

    // Door cut & handle
    pushPoly(
      pos,
      tones,
      [
        [x(910), y(920), zOuter * 0.98],
        [x(850), y(275), zOuter * 0.98],
        [x(-235), y(270), zOuter * 0.98],
        [x(-240), y(915), zOuter * 0.98],
      ],
      0.58,
    );
    pushBox(pos, tones, x(-65), y(835), zOuter * 1.01, x(155), y(42), z(26), 0.75);

    // Side mirror
    pushBox(pos, tones, x(695), y(965), zOuter * 1.12, x(135), y(95), z(130), 0.72);

    // Headlight & Taillight housings
    pushPoly(
      pos,
      tones,
      [
        [x(1790), y(595), zOuter * 0.86],
        [x(1670), y(735), zOuter * 0.82],
        [x(1385), y(815), zOuter * 0.88],
        [x(1520), y(625), zOuter * 0.94],
      ],
      0.92,
      true,
    );
    pushPoly(
      pos,
      tones,
      [
        [x(-1815), y(640), zOuter * 0.88],
        [x(-1765), y(910), zOuter * 0.84],
        [x(-1540), y(950), zOuter * 0.9],
        [x(-1605), y(670), zOuter * 0.94],
      ],
      0.88,
      true,
    );
  }

  // Cross-car ribs (windshield frame, roof bows, bumpers, grille, rear hatch)
  const crossRibs: Array<[number, number, number]> = [
    [x(1875), y(265), halfW * 0.84],
    [x(1875), y(430), halfW * 0.92],
    [x(1660), y(725), halfW * 0.88],
    [x(1020), y(955), cabinW],
    [x(460), y(1365), z(560)],
    [x(-240), y(1465), z(560)],
    [x(-1180), y(1435), z(550)],
    [x(-1490), y(1385), z(530)],
    [x(-1815), y(830), halfW * 0.9],
    [x(-1875), y(430), halfW * 0.9],
  ];
  for (const [rx, ry, rz] of crossRibs) {
    pushSeg(pos, tones, rx, ry, -rz, rx, ry, rz, 0.56);
  }
  // Centerline roof & hood contour spine
  pushPoly(
    pos,
    tones,
    [
      [x(1875), y(450), 0],
      [x(1660), y(755), 0],
      [x(1020), y(975), 0],
      [x(460), y(1380), 0],
      [x(-240), y(1480), 0],
      [x(-1180), y(1445), 0],
      [x(-1490), y(1390), 0],
      [x(-1820), y(845), 0],
      [x(-1875), y(445), 0],
    ],
    0.45,
  );
  // Front grille slats
  for (let g = 0; g < 4; g++) {
    const gy = y(350 + g * 55);
    pushSeg(pos, tones, x(1865), gy, -z(420), x(1865), gy, z(420), 0.42);
  }

  // 4x Wheels, 5-Spoke Rims, Brake Discs & Helical Coil-Over Suspension Springs
  const wheelW = z(195);
  for (const ax of [frontAxle, rearAxle]) {
    // Axle beam
    pushSeg(pos, tones, ax, wheelR, -halfW * 0.85, ax, wheelR, halfW * 0.85, 0.42);

    for (const side of [-1, 1]) {
      const wz = side * (halfW - wheelW * 0.48);
      const wzOuter = wz + side * (wheelW * 0.5);
      const wzInner = wz - side * (wheelW * 0.5);

      // Tire outer & inner rings + sidewall contours
      for (const rz of [wzOuter, wzInner]) {
        pushCircle(pos, tones, ax, wheelR, rz, wheelR, 36, "z", 0.92);
        pushCircle(pos, tones, ax, wheelR, rz, wheelR * 0.89, 32, "z", 0.52);
        pushCircle(pos, tones, ax, wheelR, rz, rimR, 30, "z", 0.84);
        pushCircle(pos, tones, ax, wheelR, rz, rimR * 0.82, 24, "z", 0.48);
      }
      // Tread ribs across tire width
      for (let t = 0; t < 18; t++) {
        const ang = (t / 18) * Math.PI * 2;
        const tx = ax + Math.cos(ang) * wheelR;
        const ty = wheelR + Math.sin(ang) * wheelR;
        pushSeg(pos, tones, tx, ty, wzInner, tx, ty, wzOuter, 0.36);
      }
      // 5 twin-spoke alloy wheel + brake disc + center hub
      pushCircle(pos, tones, ax, wheelR, wz, rimR * 0.68, 20, "z", 0.35);
      pushCircle(pos, tones, ax, wheelR, wzOuter * 0.99, y(52), 14, "z", 0.72);
      for (let sp = 0; sp < 5; sp++) {
        const a0 = (sp / 5) * Math.PI * 2;
        for (const off of [-0.11, 0.11]) {
          const a = a0 + off;
          pushSeg(
            pos,
            tones,
            ax + Math.cos(a) * y(52),
            wheelR + Math.sin(a) * y(52),
            wzOuter,
            ax + Math.cos(a) * rimR * 0.86,
            wheelR + Math.sin(a) * rimR * 0.86,
            wzOuter,
            0.76,
          );
        }
      }

      // Helical coil-over suspension spring (S-04 Compact Suspension)
      const sz = side * z(510);
      const springTop = y(830);
      const springBot = wheelR + y(75);
      const coils = 6;
      const stepsPerCoil = 12;
      const totalSteps = coils * stepsPerCoil;
      const coilR = x(58);
      for (let k = 0; k < totalSteps; k++) {
        const t1 = k / totalSteps;
        const t2 = (k + 1) / totalSteps;
        const a1 = t1 * coils * Math.PI * 2;
        const a2 = t2 * coils * Math.PI * 2;
        const y1 = springBot + (springTop - springBot) * t1;
        const y2 = springBot + (springTop - springBot) * t2;
        pushSeg(
          pos,
          tones,
          ax + Math.cos(a1) * coilR,
          y1,
          sz + Math.sin(a1) * coilR,
          ax + Math.cos(a2) * coilR,
          y2,
          sz + Math.sin(a2) * coilR,
          0.62,
        );
      }
      // Damper strut rod
      pushSeg(pos, tones, ax, wheelR, sz, ax, springTop + y(55), sz, 0.72);
    }
  }

  // Internal Mechanical & Cabin Wireframes (H-05 Cabin, C-01 Chassis, P-09 Drive Train, B-18 Battery)
  // Chassis floorpan rails (C-01)
  for (const side of [-1, 1]) {
    const rz = side * z(440);
    pushPoly(
      pos,
      tones,
      [
        [x(1580), y(320), rz],
        [x(960), y(245), rz],
        [x(-1020), y(245), rz],
        [x(-1640), y(320), rz],
      ],
      0.66,
    );
  }
  // Underfloor & rear battery pack (B-18)
  pushBox(pos, tones, x(-760), y(350), 0, x(620), y(240), z(840), 0.56);
  pushBox(pos, tones, x(180), y(265), 0, x(980), y(85), z(780), 0.42);
  // Front motor / drivetrain bay (P-09)
  pushBox(pos, tones, x(1280), y(560), 0, x(520), y(380), z(660), 0.52);
  pushBox(pos, tones, x(1620), y(540), 0, x(95), y(310), z(760), 0.44); // radiator core

  // Front & rear seats (left & right pair)
  for (const sz of [-z(310), z(310)]) {
    // Front seat cushion + backrest + headrest
    pushBox(pos, tones, x(40), y(430), sz, x(460), y(130), z(440), 0.58);
    pushPoly(
      pos,
      tones,
      [
        [x(-160), y(470), sz - z(200)],
        [x(-285), y(1040), sz - z(180)],
        [x(-285), y(1040), sz + z(180)],
        [x(-160), y(470), sz + z(200)],
      ],
      0.62,
      true,
    );
    pushBox(pos, tones, x(-275), y(1145), sz, x(95), y(165), z(210), 0.58);

    // Rear bench + backrest + headrest
    pushBox(pos, tones, x(-790), y(455), sz, x(430), y(135), z(430), 0.48);
    pushPoly(
      pos,
      tones,
      [
        [x(-975), y(505), sz - z(190)],
        [x(-1100), y(1030), sz - z(170)],
        [x(-1100), y(1030), sz + z(170)],
        [x(-975), y(505), sz + z(190)],
      ],
      0.52,
      true,
    );
    pushBox(pos, tones, x(-1105), y(1115), sz, x(85), y(150), z(190), 0.48);
  }

  // Steering wheel & column (driver side z = +310)
  pushSeg(pos, tones, x(860), y(660), z(310), x(460), y(895), z(310), 0.65);
  pushCircle(pos, tones, x(455), y(900), z(310), y(170), 20, "x", 0.72);
  // Dashboard cowl
  pushBox(pos, tones, x(760), y(780), 0, x(360), y(240), z(1180), 0.45);

  const carGeom = new THREE.BufferGeometry();
  carGeom.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  carGeom.setAttribute("aTone", new THREE.Float32BufferAttribute(tones, 1));
  carGeom.computeBoundingSphere();

  // CAD Blueprint Dimension Frame (shown in Stage 1, fades out in Stage 2)
  const dimPos: number[] = [];
  const dimTones: number[] = [];
  const topY = y(1720);
  const botY = y(-230);
  const leftX = x(-1875);
  const rightX = x(1875);

  // Horizontal overall length (3750mm) top & bottom
  pushSeg(dimPos, dimTones, leftX, topY, 0, rightX, topY, 0, 0.55);
  pushSeg(dimPos, dimTones, leftX, y(1350), 0, leftX, topY + y(90), 0, 0.35);
  pushSeg(dimPos, dimTones, rightX, y(460), 0, rightX, topY + y(90), 0, 0.35);

  pushSeg(dimPos, dimTones, leftX, botY, 0, rightX, botY, 0, 0.55);
  pushSeg(dimPos, dimTones, leftX, y(320), 0, leftX, botY - y(80), 0, 0.35);
  pushSeg(dimPos, dimTones, rightX, y(260), 0, rightX, botY - y(80), 0, 0.35);

  // Wheelbase (2450mm) bottom line
  pushSeg(dimPos, dimTones, rearAxle, y(-130), 0, frontAxle, y(-130), 0, 0.65);
  pushSeg(dimPos, dimTones, rearAxle, wheelR, 0, rearAxle, y(-170), 0, 0.35);
  pushSeg(dimPos, dimTones, frontAxle, wheelR, 0, frontAxle, y(-170), 0, 0.35);

  // Ground line & vertical height (1480mm) left & right
  pushSeg(dimPos, dimTones, leftX - x(420), 0, 0, rightX + x(420), 0, 0, 0.6);
  pushSeg(dimPos, dimTones, leftX - x(290), 0, 0, leftX - x(290), y(1480), 0, 0.55);
  pushSeg(dimPos, dimTones, leftX - x(350), y(1480), 0, x(-500), y(1480), 0, 0.3);
  pushSeg(dimPos, dimTones, rightX + x(290), 0, 0, rightX + x(290), y(1480), 0, 0.55);
  pushSeg(dimPos, dimTones, x(100), y(1480), 0, rightX + x(350), y(1480), 0, 0.3);

  // Center crosshair
  pushSeg(dimPos, dimTones, 0, y(-320), 0, 0, y(1860), 0, 0.28);
  pushSeg(dimPos, dimTones, leftX - x(460), y(740), 0, rightX + x(460), y(740), 0, 0.28);

  // Approach/windshield angle arc (71.5 deg)
  pushCircle(pos, tones, x(1020), y(955), z(650), y(420), 14, "z", 0.45, 0, 1.24);

  const dimGeom = new THREE.BufferGeometry();
  dimGeom.setAttribute("position", new THREE.Float32BufferAttribute(dimPos, 3));
  dimGeom.setAttribute("aTone", new THREE.Float32BufferAttribute(dimTones, 1));
  dimGeom.computeBoundingSphere();

  return { carGeom, dimGeom, S };
}

export function WireframeBlueprintCar({ motionRef }: CarProps) {
  const groupRef = useRef<THREE.Group>(null);
  const beamGroupRef = useRef<THREE.Group>(null);
  const { carGeom, dimGeom, S } = useMemo(buildBlueprintCarGeometry, []);

  const carMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uOpacity: { value: 0 }, uReveal: { value: 0 } },
        vertexShader: LINE_VERT,
        fragmentShader: LINE_FRAG,
        transparent: true,
        depthWrite: false,
      }),
    [],
  );
  const dimMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uOpacity: { value: 0 }, uReveal: { value: 10 } },
        vertexShader: LINE_VERT,
        fragmentShader: LINE_FRAG,
        transparent: true,
        depthWrite: false,
      }),
    [],
  );
  const beamMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color("#FFE082") },
          uOpacity: { value: 0 },
          uBackscatter: { value: 0.2 },
        },
        vertexShader: BEAM_VERT,
        fragmentShader: BEAM_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    [],
  );

  // Open cylinder cone aimed along +X for left/right headlight beams
  const beamGeom = useMemo(() => {
    const g = new THREE.CylinderGeometry(0.14, 1.85, 8.6, 24, 1, true);
    g.translate(0, -4.3, 0); // tip at origin, opens down -Y
    g.rotateZ(Math.PI / 2); // opens toward +X
    return g;
  }, []);

  useEffect(() => {
    return () => {
      carGeom.dispose();
      dimGeom.dispose();
      beamGeom.dispose();
      carMat.dispose();
      dimMat.dispose();
      beamMat.dispose();
    };
  }, [carGeom, dimGeom, beamGeom, carMat, dimMat, beamMat]);

  const smoothState = useRef({ opacity: 0, minimize: 0, reveal: 0 });

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const blend = 1 - Math.exp(-dt * 9);

    const stageProgress = motionRef.current.scrollProgress ?? 0;
    const headlightMode = motionRef.current.fogHeadlightMode ?? "low";
    const visibleWeight = THREE.MathUtils.smoothstep(stageProgress, 0.58, 0.94);
    const minimize = THREE.MathUtils.smoothstep(stageProgress, 1.25, 1.9);
    const revealTarget = visibleWeight > 0.05 ? 4.2 : 0;

    smoothState.current.opacity += (visibleWeight - smoothState.current.opacity) * blend;
    smoothState.current.minimize += (minimize - smoothState.current.minimize) * blend;
    smoothState.current.reveal += (revealTarget - smoothState.current.reveal) * (1 - Math.exp(-dt * 5));

    const op = smoothState.current.opacity;
    const min = smoothState.current.minimize;

    carMat.uniforms.uOpacity.value = op;
    carMat.uniforms.uReveal.value = smoothState.current.reveal;
    dimMat.uniforms.uOpacity.value = op * (1 - THREE.MathUtils.smoothstep(min, 0.05, 0.55)) * 0.78;

    if (groupRef.current) {
      groupRef.current.visible = op > 0.01;
      // Stage 1: centered & slightly angled left-facing (like Image 1).
      // Stage 2: minimized on the left (-5.2), rotated cleanly to face +X into the 3D fog model!
      const posX = THREE.MathUtils.lerp(0.15, -4.95, min);
      const posY = THREE.MathUtils.lerp(-0.95, -0.78, min);
      const scale = THREE.MathUtils.lerp(1.25, 0.56, min);
      const yaw = THREE.MathUtils.lerp(Math.PI, 0, min);
      groupRef.current.position.set(posX, posY, 0);
      groupRef.current.scale.setScalar(scale);
      groupRef.current.rotation.y = yaw;
    }

    // Headlight beam active when minimized toward the fog model (Stage 2)
    const beamVis = THREE.MathUtils.smoothstep(min, 0.45, 0.95) * op;
    if (beamGroupRef.current) {
      beamGroupRef.current.visible = beamVis > 0.01;
      beamGroupRef.current.position.y = headlightMode === "fog" ? (360 / 1000) * S : (690 / 1000) * S;
      const pitchRad =
        headlightMode === "high" ? 0.05 : headlightMode === "fog" ? -0.11 : -0.05;
      beamGroupRef.current.rotation.z = pitchRad;
      const beamScaleY = headlightMode === "high" ? 1.2 : headlightMode === "fog" ? 0.85 : 1.0;
      const beamScaleX = headlightMode === "high" ? 1.25 : headlightMode === "fog" ? 0.95 : 1.05;
      beamGroupRef.current.scale.set(beamScaleX, beamScaleY, beamScaleY);
    }

    if (headlightMode === "high") {
      beamMat.uniforms.uColor.value.set("#A8CCFF");
      beamMat.uniforms.uOpacity.value = beamVis * 0.65;
      beamMat.uniforms.uBackscatter.value = 0.85;
    } else if (headlightMode === "fog") {
      beamMat.uniforms.uColor.value.set("#FBBF24");
      beamMat.uniforms.uOpacity.value = beamVis * 0.55;
      beamMat.uniforms.uBackscatter.value = 0.12;
    } else {
      beamMat.uniforms.uColor.value.set("#FFE49E");
      beamMat.uniforms.uOpacity.value = beamVis * 0.48;
      beamMat.uniforms.uBackscatter.value = 0.25;
    }
  });

  const lampX = (1680 / 1000) * S;
  const lampY = (690 / 1000) * S;
  const lampZ = (560 / 1000) * S;

  return (
    <group ref={groupRef}>
      <lineSegments geometry={carGeom} material={carMat} frustumCulled={false} />
      <lineSegments geometry={dimGeom} material={dimMat} frustumCulled={false} />
      <group ref={beamGroupRef} position={[lampX, lampY, 0]}>
        <mesh geometry={beamGeom} material={beamMat} position={[0, 0, -lampZ]} frustumCulled={false} />
        <mesh geometry={beamGeom} material={beamMat} position={[0, 0, lampZ]} frustumCulled={false} />
      </group>
    </group>
  );
}
