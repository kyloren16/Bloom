import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { LandingMotionRef } from "@/components/landing/LandingFogCanvas";
import type { VehicleClass } from "@/types";
import { BLUEPRINTS, FOG_POSE, lampPosition } from "./vehicleBlueprints";
import { buildVehicleGeometry } from "./vehicleGeometry";

export interface CarProps {
  vehicleClass: VehicleClass;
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
    vUv = vec2(uv.x, 1.0 - uv.y);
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
  type Point = [number, number, number];
  const point = (px: number, py: number, pz: number): Point => [x(px), y(py), z(pz)];
  // Longitudinal stations in mm: axle direction, roof/hood, belt, half width,
  // half width at the roof rail. The silhouette and skin share the same loft.
  const stations = [
    [-1875, 630, 545, 605, 530],
    [-1810, 825, 765, 735, 620],
    [-1680, 992, 905, 784, 632],
    [-1430, 1350, 936, 790, 575],
    [-1240, 1432, 928, 790, 561],
    [-690, 1473, 914, 780, 558],
    [-170, 1480, 900, 775, 566],
    [205, 1448, 887, 776, 574],
    [420, 1370, 874, 782, 590],
    [1030, 965, 846, 790, 665],
    [1350, 893, 796, 790, 680],
    [1620, 785, 692, 765, 670],
    [1790, 642, 560, 704, 624],
    [1875, 475, 412, 590, 535],
  ];
  const profile = new THREE.CatmullRomCurve3(stations.map(([px, top, belt]) => new THREE.Vector3(px, top, belt)));
  const widths = new THREE.CatmullRomCurve3(stations.map(([px, , , w, rail]) => new THREE.Vector3(px, w, rail)));
  const panels: number[] = [];
  const indices: number[] = [];
  const sections = (stations.length - 1) * 16;
  for (const side of [-1, 1]) {
    const ribs: Point[][] = [];
    const arch: Point[] = [];
    for (let i = 0; i <= sections; i++) {
      const t = i / sections;
      const { x: px, y: top, z: belt } = profile.getPoint(t);
      const { y: w, z: rail } = widths.getPoint(t);
      const dx = Math.abs(px) - 1225;
      const cut = Math.sqrt(Math.max(0, 356 ** 2 - dx * dx));
      const sill = cut > 0 ? 305 + cut : 203 + 46 * THREE.MathUtils.smoothstep(Math.abs(px), 1590, 1875);
      const rib: Point[] = [
        point(px, top, 0),
        point(px, top - 6, side * rail * .72),
        point(px, top - 25, side * rail),
        point(px, belt + 18, side * (w - 55)),
        point(px, belt, side * (w - 9)),
        point(px, belt - 26, side * w),
        point(px, THREE.MathUtils.lerp(belt, sill, .64), side * (w - 14)),
        point(px, sill, side * (w - 5)),
        point(px, sill, side * (w - 94)),
        point(px, sill, 0),
      ];
      const start = panels.length / 3;
      rib.forEach((p, j) => {
        panels.push(...p);
        if (i && j) {
          const a = start + j;
          const b = a - rib.length;
          indices.push(b - 1, b, a, b - 1, a, a - 1);
        }
      });
      if (i === 0 || i === sections) {
        for (let j = 1; j < rib.length - 1; j++) indices.push(start, start + j, start + j + 1);
      }
      ribs.push(rib);
      arch.push(point(px, sill + 24, side * (w + 2)));
      if (i % 16 === 0) pushPoly(pos, tones, rib.slice(0, 8), i === 0 || i === sections ? .95 : .26);
    }
    for (const [index, tone] of [[0, .28], [1, .48], [2, 1], [3, .78], [4, .95], [5, .58], [7, .94]]) {
      pushPoly(pos, tones, ribs.map(rib => rib[index]), tone);
    }
    pushPoly(pos, tones, arch, .68);

    // Parallel glazing rails and inset window frames along the tapered cabin.
    const glass = (i: number, f: number): Point => {
      const [, , a, b] = ribs[i];
      return [a[0], THREE.MathUtils.lerp(a[1], b[1], f), THREE.MathUtils.lerp(a[2], b[2], f) + side * z(4)];
    };
    for (const [lo, hi] of [[34, 93], [99, 141]]) {
      const frame: Point[] = [];
      for (let i = lo; i <= hi; i++) frame.push(glass(i, .09));
      for (let i = hi; i >= lo; i--) frame.push(glass(i, .94));
      pushPoly(pos, tones, frame, .96, true);
    }
    for (const i of [51, 96, 133]) pushPoly(pos, tones, [glass(i, 0), glass(i, 1)], .87);
    const stroke = (pts: Point[], tone: number, close = false) =>
      pushPoly(pos, tones, pts.map(([px, py, pz]) => point(px, py, pz * side)), tone, close);
    // Fender seams, sill, rear and front doors, mirrors and recessed handles.
    stroke([[-1320, 936, 793], [-1240, 730, 799], [-965, 620, 795], [-833, 414, 788], [-820, 262, 782],
      [815, 262, 784], [852, 650, 795], [850, 859, 795]], .84);
    stroke([[-170, 908, 784], [-165, 642, 780], [-156, 265, 781]], .93);
    stroke([[-810, 310, 784], [-325, 298, 782], [830, 345, 787]], .66);
    stroke([[-1750, 787, 781], [-1030, 816, 794], [550, 783, 797], [1460, 735, 798]], .66);
    for (const hx of [-975, -54]) {
      stroke([[hx, 780, 799], [hx + 124, 780, 799], [hx + 140, 810, 799], [hx + 10, 810, 799]], .92, true);
    }
    stroke([[746, 882, 743], [699, 955, 864], [603, 975, 935], [622, 1036, 906], [756, 1022, 845], [765, 957, 802]], .96, true);
    stroke([[603, 975, 935], [735, 987, 864], [765, 957, 802]], .64);
    // Projector lenses, daytime running lights and the rear lamp cluster.
    stroke([[1810, 562, 705], [1720, 708, 715], [1450, 783, 794], [1530, 672, 792]], 1, true);
    stroke([[1760, 656, 723], [1500, 747, 794], [1540, 708, 799]], .96);
    stroke([[-1830, 650, 736], [-1720, 914, 774], [-1515, 895, 795], [-1565, 790, 794]], 1, true);
    for (let k = 0; k < 3; k++) stroke([[-1780, 730 + k * 45, 771], [-1575, 805 + k * 34, 797]], .84);
    stroke([[1870, 496, 348], [1790, 665, 416], [1675, 749, 665], [1814, 567, 708]], 1, true);
    for (const radius of [58, 42, 26]) {
      pushCircle(pos, tones, x(1840), y(568), side * z(515), y(radius), 24, "x", .98);
    }
    stroke([[1875, 274, 437], [1875, 401, 480], [1815, 445, 684], [1815, 316, 691]], .96, true);
    stroke([[1876, 285, 455], [1876, 309, 523], [1816, 346, 687]], .84);
    stroke([[1795, 629, 303], [1610, 802, 408], [1040, 965, 503]], .79);
    pushPoly(pos, tones, ribs.slice(112, 145).map(rib => rib[2]), .96);
  }
  const shell = new THREE.BufferGeometry();
  shell.setAttribute("position", new THREE.Float32BufferAttribute(panels, 3));
  shell.setIndex(indices);
  shell.computeVertexNormals();
  for (let g = 0; g < 6; g++) {
    const gy = y(282 + g * 30);
    const span = z(378 + g * 12);
    pushPoly(pos, tones, [[x(1877), gy, -span], [x(1890), gy, 0], [x(1877), gy, span]], .83);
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
      for (let t = 0; t < 36; t++) {
        const ang = (t / 36) * Math.PI * 2;
        const tx = ax + Math.cos(ang) * wheelR;
        const ty = wheelR + Math.sin(ang) * wheelR;
        pushSeg(pos, tones, tx, ty, wzInner, tx, ty, wzOuter, 0.36);
      }
      for (let bolt = 0; bolt < 5; bolt++) {
        const a = bolt * Math.PI * .4;
        pushCircle(pos, tones, ax + Math.cos(a) * x(36), wheelR + Math.sin(a) * y(36), wzOuter, y(9), 10, "z", .95);
      }
      pushCircle(pos, tones, ax, wheelR, wzOuter, y(182), 48, "z", .93);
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

  // Slash marks at the dimension limits.
  for (const px of [leftX, rightX]) {
    for (const py of [topY, botY]) {
      pushSeg(dimPos, dimTones, px - x(38), py - y(38), 0, px + x(38), py + y(38), 0, 1);
    }
  }
  // Center crosshair
  pushSeg(dimPos, dimTones, 0, y(-320), 0, 0, y(1860), 0, 0.28);
  pushSeg(dimPos, dimTones, leftX - x(460), y(740), 0, rightX + x(460), y(740), 0, 0.28);

  // Windshield reference arc with a radial leader in the dimension plane.
  pushCircle(dimPos, dimTones, x(1020), y(955), 0, y(420), 24, "z", 0.45, 0, 1.24);
  pushSeg(dimPos, dimTones, x(1020), y(955), 0, x(1490), y(955), 0, .42);
  pushSeg(dimPos, dimTones, x(1020), y(955), 0, x(1172), y(1400), 0, .42);

  const dimGeom = new THREE.BufferGeometry();
  dimGeom.setAttribute("position", new THREE.Float32BufferAttribute(dimPos, 3));
  dimGeom.setAttribute("aTone", new THREE.Float32BufferAttribute(dimTones, 1));
  dimGeom.computeBoundingSphere();

  return { carGeom, dimGeom, shell };
}

export function WireframeBlueprintCar({ motionRef, vehicleClass }: CarProps) {
  const model = BLUEPRINTS[vehicleClass];
  const lamps = useMemo(() => ({
    main: lampPosition(model, false),
    fog: lampPosition(model, true),
  }), [model]);
  const groupRef = useRef<THREE.Group>(null);
  const beamGroupRef = useRef<THREE.Group>(null);
  const { carGeom, dimGeom, shell } = useMemo(() => vehicleClass === "hatchback"
    ? buildBlueprintCarGeometry() : buildVehicleGeometry(vehicleClass), [vehicleClass]);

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
  // Write a charcoal depth surface first. The hidden-line pass only draws
  // paths behind this surface, leaving the suspension visible in fine ink.
  const skin = useMemo(() => new THREE.ShaderMaterial({
    uniforms: carMat.uniforms,
    side: THREE.DoubleSide,
    transparent: true,
    forceSinglePass: true,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
    vertexShader: `
      varying vec3 vNormal, vEye, vLocal;
      void main() {
        vLocal = position;
        vNormal = normalMatrix * normal;
        vec4 p = modelViewMatrix * vec4(position, 1.);
        vEye = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying vec3 vNormal, vEye, vLocal;
      uniform float uOpacity, uReveal;
      void main() {
        float scan = 1. - smoothstep(uReveal-.8, uReveal+.25, abs(vLocal.x));
        if(scan < .01) discard;
        float rim = 1. - abs(dot(normalize(vNormal), normalize(vEye)));
        float glass = smoothstep(1.53, 1.62, vLocal.y);
        float shoulder = exp(-abs(vLocal.y-1.43)*6.);
        float value = .086 + rim*rim*.19 + shoulder*.08 - glass*.024;
        gl_FragColor = vec4(vec3(1.,.94,.83)*value, scan*uOpacity);
      }`,
  }), [carMat]);
  const hidden = useMemo(() => {
    const mat = carMat.clone();
    mat.depthFunc = THREE.GreaterDepth;
    return mat;
  }, [carMat]);
  const tire = useMemo(() => new THREE.MeshBasicMaterial({ color: "#12110F", transparent: true }), []);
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
    const g = new THREE.CylinderGeometry(0.14, 2.55, 12, 32, 1, true);
    g.translate(0, -6, 0); // tip at origin, opens down -Y
    g.rotateZ(Math.PI / 2); // opens toward +X
    return g;
  }, []);

  useEffect(() => {
    return () => {
      shell.dispose();
      skin.dispose();
      hidden.dispose();
      tire.dispose();
      carGeom.dispose();
      dimGeom.dispose();
      beamGeom.dispose();
      carMat.dispose();
      dimMat.dispose();
      beamMat.dispose();
    };
  }, [shell, skin, hidden, tire, carGeom, dimGeom, beamGeom, carMat, dimMat, beamMat]);

  const reveal = useRef(0);

  useFrame(({ size }, delta) => {
    const dt = Math.min(delta, 0.05);
    const stageProgress = motionRef.current.smoothedScrollProgress ?? 0;
    const headlightMode = motionRef.current.fogHeadlightMode ?? "low";
    const op = THREE.MathUtils.smoothstep(stageProgress, 0.58, 0.94);
    const min = THREE.MathUtils.smoothstep(stageProgress, 1.25, 1.9);
    reveal.current = THREE.MathUtils.damp(reveal.current, op > 0.05 ? model.span / 2 + 1 : 0, 5, dt);

    carMat.uniforms.uOpacity.value = op;
    carMat.uniforms.uReveal.value = reveal.current;
    tire.opacity = op * THREE.MathUtils.smoothstep(reveal.current, 1.6, 2.65);
    hidden.uniforms.uOpacity.value = op * .145;
    hidden.uniforms.uReveal.value = reveal.current;
    dimMat.uniforms.uOpacity.value = op * (1 - THREE.MathUtils.smoothstep(min, 0.05, 0.55)) * 0.78;

    if (groupRef.current) {
      groupRef.current.visible = op > 0.01;
      // Fit the blueprint between the header and the rising selector. The fog
      // pose stays fixed so the headlamps still meet the atmospheric flow.
      const room = motionRef.current.blueprintRoom ?? 1;
      const fit = THREE.MathUtils.clamp((room - .16) / .55, .44, 1);
      const maxScale = vehicleClass === "hatchback" ? 1.14 : 1.02;
      const previewScale = Math.min(maxScale * fit, size.width / size.height * 1.02);
      const previewY = -1.42 + (1 - fit) * 3.65;
      const posX = THREE.MathUtils.lerp(0.15, FOG_POSE.x, min);
      const posY = THREE.MathUtils.lerp(previewY, FOG_POSE.y, min);
      const scale = THREE.MathUtils.lerp(previewScale, FOG_POSE.scale, min);
      const yaw = THREE.MathUtils.lerp(Math.PI + 0.78, 0, min);
      groupRef.current.position.set(posX, posY, 0);
      groupRef.current.scale.setScalar(scale);
      groupRef.current.rotation.y = yaw;
    }

    // Headlight beam active when minimized toward the fog model (Stage 2)
    const beamVis = THREE.MathUtils.smoothstep(min, 0.45, 0.95) * op;
    if (beamGroupRef.current) {
      beamGroupRef.current.visible = beamVis > 0.01;
      const [x, y, z] = headlightMode === "fog" ? lamps.fog : lamps.main;
      beamGroupRef.current.position.set(x, y, 0);
      beamGroupRef.current.children[0].position.z = -z;
      if (beamGroupRef.current.children[1]) beamGroupRef.current.children[1].position.z = z;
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

  const S = model.span / (model.length / 1000);

  return (
    <group ref={groupRef}>
      <mesh geometry={shell} material={skin} renderOrder={-2} />
      {vehicleClass === "hatchback" && [-1, 1].flatMap(axle => [-1, 1].map(side => (
        <mesh key={axle + ":" + side} material={tire} renderOrder={-2}
          rotation={[Math.PI / 2, 0, 0]} position={[axle * 1.225 * S, .305 * S, side * .696 * S]}>
          <cylinderGeometry args={[.302 * S, .302 * S, .168 * S, 48]} />
        </mesh>
      )))}
      <lineSegments geometry={carGeom} material={hidden} renderOrder={-1} />
      <lineSegments geometry={carGeom} material={carMat} frustumCulled={false} />
      <lineSegments geometry={dimGeom} material={dimMat} frustumCulled={false} />
      <group ref={beamGroupRef}>
        <mesh geometry={beamGeom} material={beamMat} frustumCulled={false} />
        {lamps.main[2] > 0 && <mesh geometry={beamGeom} material={beamMat} frustumCulled={false} />}
      </group>
    </group>
  );
}
