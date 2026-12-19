import gsap from "gsap";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { HeadlightMode, VehicleClass } from "@/types";
import { WireframeBlueprintCar } from "@/components/landing/WireframeBlueprintCar";
import { WireframeFogFlow } from "@/components/landing/WireframeFogFlow";

export type LandingStage = 0 | 1 | 2;

export interface LandingMotionRef {
  pointerX: number;
  pointerY: number;
  dive: number;
  routeProgress: number;
  blueprintRoom?: number;
  scrollProgress?: number;
  smoothedScrollProgress?: number;
  wake?: () => void;
  fogHeadlightMode?: Exclude<HeadlightMode, "off">;
}

interface OrbitRef {
  azimuthOffset: number;
  polarOffset: number;
  distanceOffset: number;
  targetAzimuthOffset: number;
  targetPolarOffset: number;
  targetDistanceOffset: number;
  dragging: boolean;
  lastX: number;
  lastY: number;
}

interface BuildingSpec {
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  z0?: number;
  tone: number;
  tint: [number, number, number];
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

function riverCenterV(u: number): number {
  return -5.8 + 1.35 * Math.sin(u * 0.21) + 0.45 * Math.cos(u * 0.43);
}

const RIVER_HALF_W = 0.82;

const PLAZAS: Array<{ u: number; v: number; r: number }> = [
  { u: 1.8, v: 0.8, r: 1.55 },
  { u: -7.5, v: 3.4, r: 1.35 },
  { u: 9.2, v: -2.4, r: 1.25 },
];

function isInCity(u: number, v: number): boolean {
  return Math.abs((u - 1.0) / 18.5) ** 4 + Math.abs((v - 0.3) / 12.5) ** 4 < 1;
}

function isInRiver(u: number, v: number, pad = 0): boolean {
  return Math.abs(v - riverCenterV(u)) < RIVER_HALF_W + pad;
}

function isInPlaza(u: number, v: number): boolean {
  return PLAZAS.some((p) => Math.hypot(u - p.u, v - p.v) < p.r);
}

function pushLine(
  positions: number[],
  tones: number[],
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  tone: number,
) {
  positions.push(x1, y1, z1, x2, y2, z2);
  tones.push(tone, tone);
}

function pushBoxWireframe(
  positions: number[],
  tones: number[],
  cx: number,
  cy: number,
  w: number,
  d: number,
  z0: number,
  z1: number,
  toneBase: number,
  toneTop: number,
) {
  const hw = w / 2;
  const hd = d / 2;
  const local: Array<[number, number]> = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  const world = local.map(([lu, lv]) => {
    const [dx, dy] = cartesian(lu, lv);
    return [cx + dx, cy + dy] as const;
  });

  for (let i = 0; i < 4; i++) {
    const [ax, ay] = world[i];
    const [bx, by] = world[(i + 1) % 4];
    pushLine(positions, tones, ax, ay, z0, bx, by, z0, toneBase * 0.55);
    pushLine(positions, tones, ax, ay, z1, bx, by, z1, toneTop);
    pushLine(positions, tones, ax, ay, z0, ax, ay, z1, toneBase * 0.78);
  }
}

// Keep the existing parchment lighting. Apply the drafting detail in local
// building coordinates, filtering out lines smaller than a screen pixel.
function towerMaterial() {
  const material = new THREE.MeshLambertMaterial({
    polygonOffset: true,
    polygonOffsetFactor: 1.5,
    polygonOffsetUnits: 1.5,
  });
  material.onBeforeCompile = shader => {
    const varyings = "varying vec3 vBlock; varying vec3 vSize; varying vec3 vFace; varying float vStyle;\n";
    shader.vertexShader = varyings + shader.vertexShader.replace("#include <begin_vertex>", `
      #include <begin_vertex>
      vBlock = position + 0.5;
      vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      vFace = abs(normal);
      vStyle = fract(dot(instanceMatrix[3].xy, vec2(5.71, 11.23)));
    `);
    shader.fragmentShader = varyings + shader.fragmentShader.replace("#include <color_fragment>", `
      #include <color_fragment>
      float width = dot(vSize.xy, vFace.yx);
      float u = dot(vBlock.xy, vFace.yx);
      vec2 count = max(vec2(2.), floor(vec2(width*8., vSize.z*6.) + .5));
      vec2 cell = vec2(u, vBlock.z) * count;
      vec2 aa = max(fwidth(cell), vec2(.001));
      vec2 edge = abs(fract(cell + .5)-.5);
      vec2 line = (1. - smoothstep(.15*aa, .95*aa, edge)) * (1. - smoothstep(.28,.8,aa));
      float light = fract(sin(dot(floor(cell), vec2(7.21,31.3)) + vStyle)*783.2);
      float band = mix(line.y, line.x, step(.5,vStyle));
      float panes = (1.-line.x)*(1.-line.y)*step(.87,light)*(1.-smoothstep(.15,.45,max(aa.x,aa.y)));
      float shade = .42 + .48*vBlock.z + .18*band + .07*(line.x+line.y);
      diffuseColor.rgb *= mix(shade, 1.12, vFace.z);
      diffuseColor.rgb += vec3(.16,.128,.083) * panes * (1.-vFace.z);
    `);
  };
  return material;
}

function createCityData() {
  const random = seededRandom();
  const streetPositions: number[] = [];
  const streetTones: number[] = [];
  const bldgEdgePositions: number[] = [];
  const bldgEdgeTones: number[] = [];
  const buildings: BuildingSpec[] = [];

  const uLines = [-24];
  const vLines = [-18];
  while (uLines[uLines.length - 1] < 26) uLines.push(uLines[uLines.length - 1] + 0.78 + random() * 0.52);
  while (vLines[vLines.length - 1] < 19) vLines.push(vLines[vLines.length - 1] + 0.72 + random() * 0.52);

  const rawSegment = (u1: number, v1: number, u2: number, v2: number, tone: number, z = 0.01) => {
    const [x1, y1] = cartesian(u1, v1);
    const [x2, y2] = cartesian(u2, v2);
    pushLine(streetPositions, streetTones, x1, y1, z, x2, y2, z, tone);
  };
  const segment = (u1: number, v1: number, u2: number, v2: number, tone: number, z = 0.01) => {
    const mu = (u1 + u2) / 2;
    const mv = (v1 + v2) / 2;
    if (!isInCity(mu, mv)) return;
    rawSegment(u1, v1, u2, v2, tone, z);
  };

  // Secondary street grid
  for (let i = 0; i < uLines.length; i++) {
    for (let j = 0; j < vLines.length - 1; j++) {
      const u = uLines[i];
      const v = (vLines[j] + vLines[j + 1]) / 2;
      const density = Math.exp(-((u - 1.5) ** 2 / 420 + (v - 0.5) ** 2 / 260));
      if (random() < 0.16 * density + 0.03) continue;
      const bridge = isInRiver(u, v, 0.15);
      segment(u, vLines[j], u, vLines[j + 1], bridge ? 0.62 : 0.36 + random() * 0.34, bridge ? 0.07 : 0.01);
    }
  }
  for (let j = 0; j < vLines.length; j++) {
    for (let i = 0; i < uLines.length - 1; i++) {
      const u = (uLines[i] + uLines[i + 1]) / 2;
      const v = vLines[j];
      const density = Math.exp(-((u - 1.5) ** 2 / 420 + (v - 0.5) ** 2 / 260));
      if (random() < 0.16 * density + 0.03) continue;
      if (isInRiver(u, v, -0.15)) continue;
      segment(uLines[i], v, uLines[i + 1], v, 0.36 + random() * 0.34);
    }
  }

  // City blocks + extruded 3D skyline buildings
  for (let i = 0; i < uLines.length - 1; i++) {
    for (let j = 0; j < vLines.length - 1; j++) {
      const bu = (uLines[i] + uLines[i + 1]) / 2;
      const bv = (vLines[j] + vLines[j + 1]) / 2;
      if (!isInCity(bu, bv)) continue;
      if (isInRiver(bu, bv, 0.25)) continue;

      const blockW = uLines[i + 1] - uLines[i];
      const blockD = vLines[j + 1] - vLines[j];
      const marginU = 0.09 + random() * 0.06;
      const marginV = 0.09 + random() * 0.06;
      const left = uLines[i] + marginU;
      const right = uLines[i + 1] - marginU;
      const bottom = vLines[j] + marginV;
      const top = vLines[j + 1] - marginV;
      if (right <= left + 0.12 || top <= bottom + 0.12) continue;

      // Ground parcel outline
      const parcelTone = 0.24 + random() * 0.18;
      segment(left, bottom, right, bottom, parcelTone);
      segment(right, bottom, right, top, parcelTone);
      segment(right, top, left, top, parcelTone);
      segment(left, top, left, bottom, parcelTone);

      if (isInPlaza(bu, bv)) continue;

      // Two skyline hubs: taller dense downtown core so skyscrapers frame the right/center skyline
      const cbdPrimary = Math.exp(-((bu - 1.5) ** 2 / 42 + (bv - 1.0) ** 2 / 28));
      const cbdSecondary = Math.exp(-((bu + 5.8) ** 2 / 30 + (bv + 1.0) ** 2 / 22));
      const urbanDensity = Math.max(cbdPrimary, cbdSecondary * 0.86);

      if (random() > 0.42 + 0.56 * Math.exp(-((bu - 1) ** 2 / 290 + (bv - 0.5) ** 2 / 160))) continue;

      // Subdivide larger blocks into 1–2 distinct parcels for realistic city massing
      const splitU = blockW > 1.02 && random() < 0.58;
      const splitV = !splitU && blockD > 1.02 && random() < 0.55;
      const subBlocks: Array<[number, number, number, number]> = splitU
        ? [
            [left, (left + right) / 2 - 0.04, bottom, top],
            [(left + right) / 2 + 0.04, right, bottom, top],
          ]
        : splitV
          ? [
              [left, right, bottom, (bottom + top) / 2 - 0.04],
              [left, right, (bottom + top) / 2 + 0.04, top],
            ]
          : [[left, right, bottom, top]];

      for (const [l, r, b, t] of subBlocks) {
        const w = r - l;
        const d = t - b;
        if (w < 0.16 || d < 0.16) continue;
        if (random() < 0.12) continue; // open courtyard

        const cu = (l + r) / 2;
        const cv = (b + t) / 2;
        // Leave clearance for the bridge approaches.
        if (l < -.18 && r > -.62 && t > -7.1 && b < -3.1) continue;
        const [cx, cy] = cartesian(cu, cv);

        const baseH = 0.28 + random() * 0.65;
        const towerBoost = urbanDensity * (1.1 + random() * 3.2);
        const landmarkSpike = urbanDensity > 0.52 && random() < 0.28 ? 1.25 + random() * 1.6 : 0;
        const h = baseH + .86 * towerBoost + .76 * landmarkSpike;

        const isTall = h > 1.8;
        const shade = 0.055 + Math.min(0.04, h * 0.01) + random() * 0.018;
        const warmTint = isTall ? 0.016 : 0.008;
        buildings.push({
          x: cx,
          y: cy,
          w,
          d,
          h,
          tone: 0.48 + Math.min(0.48, h * 0.14),
          tint: [shade + warmTint, shade + warmTint * 0.72, shade + 0.003],
        });

        const edgeTone = Math.min(0.96, 0.45 + h * 0.14);
        pushBoxWireframe(bldgEdgePositions, bldgEdgeTones, cx, cy, w, d, 0, h, edgeTone, Math.min(1, edgeTone + 0.2));

        // Roof parapets, mechanical penthouses and progressively inset crowns.
        // All volumes reuse the same instanced box and batched edge geometry.
        const style = Math.abs(Math.floor(cx * 37 + cy * 71)) % 4;
        if (w > 0.35 && d > 0.35) {
          pushBoxWireframe(bldgEdgePositions, bldgEdgeTones, cx, cy, w - .09, d - .09, h, h + .034, .35, .61);
        }
        if (h > 1.6 && style < 2) {
          for (const side of [-1, 1]) {
            for (const offset of [-.32, .32]) {
              const [dx, dy] = cartesian(side * w * .501, d * offset);
              pushLine(bldgEdgePositions, bldgEdgeTones, cx + dx, cy + dy, .01, cx + dx, cy + dy, h, .55);
            }
          }
        }
        const tiers = h > 3.2 ? 1 + style % 3 : h > 1.45 || style === 2 ? 1 : 0;
        let level = h;
        for (let k = 0; k < tiers; k++) {
          const rise = h > 3.2 ? .42 - .09 * k : .13;
          const ratio = (style === 1 ? .52 : .75) * Math.pow(.68, k);
          const cw = w * ratio;
          const cd = d * (style === 2 ? ratio * .65 : ratio);
          buildings.push({
            x: cx, y: cy, w: cw, d: cd, h: rise, z0: level,
            tone: edgeTone, tint: [shade, shade * .94, shade * .92],
          });
          pushBoxWireframe(bldgEdgePositions, bldgEdgeTones, cx, cy, cw, cd, level, level + rise, .62, .94);
          level += rise;
        }
        if (h > 3.6 && style !== 0) {
          const mast = .35 + .14 * style;
          pushLine(bldgEdgePositions, bldgEdgeTones, cx, cy, level, cx, cy, level + mast, 1);
          for (const sign of [-1, 1]) {
            const [dx, dy] = cartesian(.1 * sign, 0);
            pushLine(bldgEdgePositions, bldgEdgeTones, cx + dx, cy + dy, level, cx, cy, level + mast * .6, .52);
          }
        }
      }
    }
  }

  // Major dual-carriageway arterials + bridges over the river
  for (const v of [-9.2, -3.1, 3.0, 9.0]) {
    for (let u = -24; u < 26; u += 0.8) {
      const bridge = isInRiver(u + 0.4, v, 0.25);
      const z = bridge ? 0.09 : 0.02;
      segment(u, v - 0.065, u + 0.8, v - 0.065, 0.88, z);
      segment(u, v + 0.065, u + 0.8, v + 0.065, 0.88, z);
    }
  }
  for (const u of [-11.2, -0.4, 9.8]) {
    for (let v = -18; v < 19; v += 0.8) {
      const bridge = isInRiver(u, v + 0.4, 0.25);
      const z = bridge ? 0.09 : 0.02;
      segment(u - 0.065, v, u - 0.065, v + 0.8, 0.82, z);
      segment(u + 0.065, v, u + 0.065, v + 0.8, 0.82, z);
    }
  }

  // Twin pylons and paired cable fans along the north-south arterial.
  const crossing = -0.4;
  const mid = riverCenterV(crossing);
  const [deckX, deckY] = cartesian(crossing, mid);
  buildings.push({
    x: deckX, y: deckY, w: .4, d: 2.6, h: .09,
    tone: .85, tint: [.12, .115, .11],
  });
  pushBoxWireframe(bldgEdgePositions, bldgEdgeTones, deckX, deckY, .4, 2.6, 0, .09, .75, 1);
  for (const bank of [-1, 1]) {
    const v = mid + bank * .62;
    for (const side of [-1, 1]) {
      const u = crossing + side * .18;
      const [x, y] = cartesian(u, v);
      const [topX, topY] = cartesian(crossing + side * .07, v);
      pushLine(bldgEdgePositions, bldgEdgeTones, x, y, 0, topX, topY, 1.05, 1);
      for (const dir of [-1, 1]) {
        for (let k = 1; k <= 5; k++) {
          const [ax, ay] = cartesian(u, v + dir * k * .12);
          pushLine(bldgEdgePositions, bldgEdgeTones, ax, ay, .1, topX, topY, .74 + k * .06, .83);
        }
      }
    }
  }

  // River shorelines + water channel mesh + flowing stream lines
  const waterPositions: number[] = [];
  const uSamples = 96;
  for (let s = 0; s < uSamples; s++) {
    const u1 = -24 + (s / uSamples) * 50;
    const u2 = -24 + ((s + 1) / uSamples) * 50;
    const um = (u1 + u2) / 2;
    const v1 = riverCenterV(u1);
    const v2 = riverCenterV(u2);
    if (!isInCity(um, (v1 + v2) / 2)) continue;
    const [ax1, ay1] = cartesian(u1, v1 - RIVER_HALF_W);
    const [bx1, by1] = cartesian(u1, v1 + RIVER_HALF_W);
    const [ax2, ay2] = cartesian(u2, v2 - RIVER_HALF_W);
    const [bx2, by2] = cartesian(u2, v2 + RIVER_HALF_W);
    pushLine(streetPositions, streetTones, ax1, ay1, 0.015, ax2, ay2, 0.015, 0.62);
    pushLine(streetPositions, streetTones, bx1, by1, 0.015, bx2, by2, 0.015, 0.62);
    for (const laneFrac of [-0.48, 0, 0.48]) {
      const [fx1, fy1] = cartesian(u1, v1 + RIVER_HALF_W * laneFrac);
      const [fx2, fy2] = cartesian(u2, v2 + RIVER_HALF_W * laneFrac);
      pushLine(streetPositions, streetTones, fx1, fy1, 0.005, fx2, fy2, 0.005, laneFrac === 0 ? 0.34 : 0.22);
    }
    waterPositions.push(ax1, ay1, -0.02, bx1, by1, -0.02, ax2, ay2, -0.02);
    waterPositions.push(bx1, by1, -0.02, bx2, by2, -0.02, ax2, ay2, -0.02);
  }

  // Architectural CAD calibration frame lines floating over the city skyline
  for (const [uA, vA, uB, vB, zH] of [
    [-8.5, 4.5, 4.5, 4.5, 3.2],
    [-8.5, 4.5, -8.5, -2.5, 3.2],
    [1.5, -7.5, 11.5, -7.5, 2.4],
  ] as const) {
    const [x1, y1] = cartesian(uA, vA);
    const [x2, y2] = cartesian(uB, vB);
    pushLine(streetPositions, streetTones, x1, y1, zH, x2, y2, zH, 0.35);
  }

  // Plaza / park border rings
  for (const plaza of PLAZAS) {
    const segs = 32;
    for (let s = 0; s < segs; s++) {
      const a1 = (s / segs) * Math.PI * 2;
      const a2 = ((s + 1) / segs) * Math.PI * 2;
      segment(
        plaza.u + Math.cos(a1) * plaza.r * 0.72,
        plaza.v + Math.sin(a1) * plaza.r * 0.72,
        plaza.u + Math.cos(a2) * plaza.r * 0.72,
        plaza.v + Math.sin(a2) * plaza.r * 0.72,
        0.52,
        0.02,
      );
    }
  }

  // Cartographic city perimeter
  const perimeter = (index: number): [number, number] => {
    const angle = (index / 256) * Math.PI * 2;
    const radial = 0.97 + 0.015 * Math.sin(angle * 7) + 0.01 * Math.sin(angle * 13 + 1.4);
    return [
      1.0 + 18.5 * Math.sign(Math.cos(angle)) * Math.sqrt(Math.abs(Math.cos(angle))) * radial,
      0.3 + 12.5 * Math.sign(Math.sin(angle)) * Math.sqrt(Math.abs(Math.sin(angle))) * radial,
    ];
  };
  for (let index = 0; index < 256; index++) {
    const [u1, v1] = perimeter(index);
    const [u2, v2] = perimeter(index + 1);
    rawSegment(u1, v1, u2, v2, 0.36);
  }

  const streetGeometry = new THREE.BufferGeometry();
  streetGeometry.setAttribute("position", new THREE.Float32BufferAttribute(streetPositions, 3));
  streetGeometry.setAttribute("aTone", new THREE.Float32BufferAttribute(streetTones, 1));
  streetGeometry.computeBoundingSphere();

  const buildingEdgesGeometry = new THREE.BufferGeometry();
  buildingEdgesGeometry.setAttribute("position", new THREE.Float32BufferAttribute(bldgEdgePositions, 3));
  buildingEdgesGeometry.setAttribute("aTone", new THREE.Float32BufferAttribute(bldgEdgeTones, 1));
  buildingEdgesGeometry.computeBoundingSphere();

  const waterGeometry = new THREE.BufferGeometry();
  waterGeometry.setAttribute("position", new THREE.Float32BufferAttribute(waterPositions, 3));
  waterGeometry.computeBoundingSphere();

  return { streetGeometry, buildingEdgesGeometry, waterGeometry, buildings, uLines, vLines };
}

function buildContourGeometry() {
  const charcoal: number[] = [];
  const warm: number[] = [];
  const clusters = [
    { x: 28, y: 3, aspect: 1.08, phase: 0.2 },
    { x: -29, y: -4, aspect: 1.28, phase: 1.7 },
    { x: 18, y: -23, aspect: 1.56, phase: 2.8 },
    { x: -8, y: 24, aspect: 1.32, phase: 4.1 },
  ];
  for (const cluster of clusters) {
    for (let ring = 0; ring < 42; ring++) {
      const radius = 1.0 + ring * 0.45;
      const target = ring % 8 === 0 ? warm : charcoal;
      for (let step = 0; step < 144; step++) {
        const point = (index: number) => {
          const angle = (index / 144) * Math.PI * 2;
          const ripple = 1 + 0.085 * Math.sin(angle * 3 + cluster.phase) + 0.038 * Math.sin(angle * 7 - cluster.phase);
          const r = radius * ripple;
          return [cluster.x + Math.cos(angle) * r * cluster.aspect, cluster.y + Math.sin(angle) * r * 0.79, -0.14];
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

const ROUTE_STOPS: Array<[number, number]> = [
  [-0.4, -7.1],
  [-0.4, -3.1],
  [4.5, -3.1],
  [4.5, -1.0],
  [9.8, -1.0],
  [9.8, 1.4],
];
const ROUTE_ORIGIN = cartesian(...ROUTE_STOPS[0]);
const ROUTE_DESTINATION = cartesian(...ROUTE_STOPS[ROUTE_STOPS.length - 1]);

/**
 * Generates a street-aligned, strictly monotonic orthogonal route across the city grid
 * so the search animation never backtracks, reverses, or crosses over itself.
 */
function makeSearchStops(uLines: number[], vLines: number[]): Array<[number, number]> {
  const validU = uLines
    .map((u, idx) => ({ u, idx }))
    .filter(({ u }) => u >= -14.5 && u <= 16.5);
  const validV = vLines
    .map((v, idx) => ({ v, idx }))
    .filter(({ v }) => v >= -9.8 && v <= 10.2);

  const dirU = Math.random() > 0.5 ? 1 : -1;
  const dirV = Math.random() > 0.5 ? 1 : -1;

  // Pick a starting intersection in the entry quadrant inside the city footprint
  let iu = dirU > 0
    ? Math.floor(validU.length * (0.12 + Math.random() * 0.22))
    : Math.floor(validU.length * (0.66 + Math.random() * 0.22));
  let iv = dirV > 0
    ? Math.floor(validV.length * (0.12 + Math.random() * 0.22))
    : Math.floor(validV.length * (0.66 + Math.random() * 0.22));

  // Nudge inward until inside city boundary
  for (let tries = 0; tries < 8 && !isInCity(validU[iu].u, validV[iv].v); tries++) {
    iu = THREE.MathUtils.clamp(iu + dirU, 0, validU.length - 1);
    iv = THREE.MathUtils.clamp(iv + dirV, 0, validV.length - 1);
  }

  const stops: Array<[number, number]> = [[validU[iu].u, validV[iv].v]];
  let moveHorizontal = Math.random() > 0.5;

  for (let leg = 0; leg < 11; leg++) {
    const stride = 1 + Math.floor(Math.random() * 3);
    let moved = false;

    for (let attempt = 0; attempt < 2 && !moved; attempt++) {
      const tryHoriz = attempt === 0 ? moveHorizontal : !moveHorizontal;
      for (let step = stride; step >= 1; step--) {
        const nextU = tryHoriz ? iu + dirU * step : iu;
        const nextV = tryHoriz ? iv : iv + dirV * step;
        if (nextU < 0 || nextU >= validU.length || nextV < 0 || nextV >= validV.length) continue;
        const uVal = validU[nextU].u;
        const vVal = validV[nextV].v;
        if (!isInCity(uVal, vVal)) continue;
        iu = nextU;
        iv = nextV;
        stops.push([uVal, vVal]);
        moveHorizontal = !tryHoriz;
        moved = true;
        break;
      }
    }
    if (!moved) break;
  }

  return stops;
}

function buildRouteGeometry(stops: Array<[number, number]>) {
  const positions: number[] = [];
  const progress: number[] = [];
  const lengths = stops.slice(1).map(([u, v], index) =>
    Math.hypot(u - stops[index][0], v - stops[index][1]));
  const total = Math.max(0.001, lengths.reduce((sum, length) => sum + length, 0));
  let distance = 0;
  // A single ribbon keeps the width continuous even at a street corner.
  // Routes only have straight or perpendicular joins, so the two adjacent
  // unit normals sum to the exact corner offset for a right angle.
  const points = stops.map(stop => new THREE.Vector2(...cartesian(...stop)));
  const normals = points.slice(1).map((p, i) => {
    const dir = p.clone().sub(points[i]).normalize();
    return new THREE.Vector2(-dir.y, dir.x);
  });
  const indices: number[] = [];
  points.forEach((p, i) => {
    const normal = new THREE.Vector2();
    if (i > 0) normal.copy(normals[i - 1]);
    if (i < normals.length && normal.dot(normals[i]) < .5) normal.add(normals[i]);
    for (const side of [-.042, .042]) {
      positions.push(p.x + side * normal.x, p.y + side * normal.y, .12);
      progress.push(distance / total);
    }
    if (i < lengths.length) {
      const j = i * 2;
      indices.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
      distance += lengths[i];
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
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
  vTone = aTone * (1.0 - 0.55 * smoothstep(22.,38.,-(modelViewMatrix*vec4(position,1.)).z));
  vRadius = length(position.xy);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const GRID_FRAGMENT = `
uniform float uRevealRadius;
uniform float uAlpha;
varying float vTone;
varying float vRadius;
void main() {
  float reveal = 1.0 - smoothstep(uRevealRadius - 1.4, uRevealRadius + 0.35, vRadius);
  vec3 ivory = vec3(0.89, 0.84, 0.72);
  gl_FragColor = vec4(ivory, reveal * vTone * uAlpha);
}`;
const ROUTE_VERTEX = `
attribute float aRouteT;
varying float vRouteT;
void main() {
  vRouteT = aRouteT;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const ROUTE_FRAGMENT = `
uniform float uFade;
uniform float uRouteProgress;
uniform float uSurge;
uniform float uTime;
varying float vRouteT;
void main() {
  float progress = max(uRouteProgress, uSurge);
  float draw = 1.0 - smoothstep(progress - 0.018, progress + 0.008, vRouteT);
  float sweep = exp(-abs(vRouteT - uSurge) * 20.0) * step(0.01, uSurge) * 0.2;
  float pulse = exp(-abs(fract(vRouteT - uTime * .16) - .5) * 55.);
  vec3 color = mix(vec3(.92,.29,.31), vec3(1.,.84,.72), pulse*.7 + sweep);
  gl_FragColor = vec4(color, draw * .96 * uFade);
}`;

function LandingSceneDirector({
  vehicleClass,
  motionRef,
  orbitRef,
  searching,
  onStageChange,
}: {
  vehicleClass: VehicleClass;
  motionRef: React.MutableRefObject<LandingMotionRef>;
  orbitRef: React.MutableRefObject<OrbitRef>;
  searching: boolean;
  onStageChange?: (stage: LandingStage) => void;
}) {
  const city = useRef<THREE.Group>(null);
  const car = useRef<THREE.Group>(null);
  const fog = useRef<THREE.Group>(null);
  const stage = useRef<LandingStage>(0);
  const pendingWarmup = useRef<THREE.Group[]>([]);
  const { gl, scene, camera, invalidate } = useThree();
  const settleUntil = useRef(0);
  useEffect(() => {
    const motion = motionRef.current;
    const wake = () => {
      settleUntil.current = performance.now() + 1800;
      invalidate();
    };
    motion.wake = wake;
    wake();
    window.addEventListener("click", wake);
    window.addEventListener("pointermove", wake, { passive: true });
    window.addEventListener("pointerup", wake);
    return () => {
      delete motion.wake;
      window.removeEventListener("click", wake);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("pointerup", wake);
    };
  }, [motionRef, invalidate]);
  const scissor = useMemo(() => new THREE.Vector4(), []);

  useFrame(() => {
    const group = pendingWarmup.current.shift();
    if (!group || gl.getContext().isContextLost()) return;

    const visibility = new Map<THREE.Object3D, boolean>();
    for (const root of [city.current, car.current, fog.current]) {
      if (!root) continue;
      visibility.set(root, root.visible);
      root.visible = root === group;
    }
    group.traverse((object) => {
      if (object.visible) return;
      visibility.set(object, false);
      object.visible = true;
    });

    // Draw on the canvas so Three.js uses its final color space and tone mapping.
    // The normal R3F render replaces this small draw before the browser presents it.
    gl.getScissor(scissor);
    const previousScissorTest = gl.getScissorTest();
    try {
      gl.setScissor(0, 0, 16, 16);
      gl.setScissorTest(true);
      gl.render(scene, camera);
    } finally {
      gl.setScissor(scissor);
      gl.setScissorTest(previousScissorTest);
      visibility.forEach((visible, object) => { object.visible = visible; });
    }
  }, -2);

  useFrame((_, delta) => {
    const motion = motionRef.current;
    const progress = THREE.MathUtils.damp(
      motion.smoothedScrollProgress ?? 0,
      searching ? 0 : (motion.scrollProgress ?? 0),
      7,
      Math.min(delta, 0.05),
    );
    motion.smoothedScrollProgress = progress;
    // City pulses and fog particles move continuously. The settled blueprint is static.
    if (progress < 0.6 || progress > 1.32 || performance.now() < settleUntil.current) invalidate();
    const next = progress < 0.58 ? 0 : progress < 1.32 ? 1 : 2;
    if (next !== stage.current) {
      stage.current = next;
      onStageChange?.(next);
    }
  }, -1);

  useEffect(() => {
    if (searching || !gl.extensions.has("KHR_parallel_shader_compile")) return;

    // Let the city paint first and prepare each hidden stage in a separate task.
    let cancelled = false;
    let timer: number;

    const warmUp = async (group: THREE.Group | null) => {
      if (!group || gl.getContext().isContextLost()) return;
      await gl.compileAsync(group, camera, scene);
      if (!cancelled) pendingWarmup.current.push(group);
    };

    timer = window.setTimeout(() => {
      void warmUp(car.current).then(() => {
        if (!cancelled) timer = window.setTimeout(() => { void warmUp(fog.current); }, 100);
      });
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      pendingWarmup.current.length = 0;
    };
  }, [camera, gl, scene, searching]);

  return (
    <>
      <group ref={city}>
        <WireframeCity motionRef={motionRef} orbitRef={orbitRef} searching={searching} />
      </group>
      {!searching && (
        <>
          <group ref={car}>
            <WireframeBlueprintCar key={vehicleClass} vehicleClass={vehicleClass} motionRef={motionRef} />
          </group>
          <group ref={fog}>
            <WireframeFogFlow vehicleClass={vehicleClass} motionRef={motionRef} />
          </group>
        </>
      )}
    </>
  );
}

function WireframeCity({
  motionRef,
  orbitRef,
  searching,
}: {
  motionRef: React.MutableRefObject<LandingMotionRef>;
  orbitRef: React.MutableRefObject<OrbitRef>;
  searching: boolean;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const instancedRef = useRef<THREE.InstancedMesh>(null);
  const routeMeshRef = useRef<THREE.Mesh>(null);
  const originRef = useRef<THREE.Group>(null);
  const destinationRef = useRef<THREE.Group>(null);
  const smooth = useRef({ x: 0, y: 0 });
  const searchElapsed = useRef(0);

  const city = useMemo(createCityData, []);
  const contourGeometry = useMemo(buildContourGeometry, []);
  const initialRoute = useMemo(() => {
    const stops = searching ? makeSearchStops(city.uLines, city.vLines) : ROUTE_STOPS;
    return { stops, geometry: buildRouteGeometry(stops) };
  }, [searching, city]);
  const activeRouteGeometry = useRef(initialRoute.geometry);

  const boxGeometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const buildingBodyMaterial = useMemo(towerMaterial, []);
  const streetMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uRevealRadius: { value: 0 }, uAlpha: { value: 0.72 } },
        vertexShader: GRID_VERTEX,
        fragmentShader: GRID_FRAGMENT,
        transparent: true,
        depthWrite: false,
      }),
    [],
  );
  const buildingEdgeMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uRevealRadius: { value: 0 }, uAlpha: { value: 0.56 } },
        vertexShader: GRID_VERTEX,
        fragmentShader: GRID_FRAGMENT,
        transparent: true,
        depthWrite: false,
      }),
    [],
  );
  const routeMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uFade: { value: 1 }, uRouteProgress: { value: 0 }, uSurge: { value: 0 }, uTime: { value: 0 } },
        side: THREE.DoubleSide,
        forceSinglePass: true,
        vertexShader: ROUTE_VERTEX,
        fragmentShader: ROUTE_FRAGMENT,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    [],
  );
  const waterMaterial = useMemo(
    () => new THREE.MeshBasicMaterial({ color: "#11161F", side: THREE.DoubleSide }),
    [],
  );
  const groundMaterial = useMemo(
    () => new THREE.MeshBasicMaterial({ color: "#0D0E11" }),
    [],
  );
  const charcoalMaterial = useMemo(
    () => new THREE.LineBasicMaterial({ color: "#222226", transparent: true, opacity: 0.58 }),
    [],
  );
  const warmMaterial = useMemo(
    () => new THREE.LineBasicMaterial({ color: "#54514B", transparent: true, opacity: 0.7 }),
    [],
  );
  const originMaterial = useMemo(
    () => new THREE.MeshBasicMaterial({ color: "#E5484D", transparent: true, opacity: 0, depthTest: false }),
    [],
  );
  const destinationMaterial = useMemo(
    () => new THREE.MeshBasicMaterial({ color: "#E5484D", transparent: true, opacity: 0, depthTest: false }),
    [],
  );

  // Populate 3D building instances once
  useEffect(() => {
    const mesh = instancedRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    city.buildings.forEach((b, idx) => {
      dummy.position.set(b.x, b.y, (b.z0 ?? 0) + b.h / 2);
      dummy.rotation.set(0, 0, ANGLE);
      dummy.scale.set(b.w, b.d, b.h);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
      color.setRGB(b.tint[0], b.tint[1], b.tint[2]);
      mesh.setColorAt(idx, color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [city]);

  useEffect(() => {
    const revealStreet = gsap.to(streetMaterial.uniforms.uRevealRadius, {
      value: 46,
      duration: searching ? 0.65 : 1.7,
      ease: "power3.out",
    });
    const revealEdges = gsap.to(buildingEdgeMaterial.uniforms.uRevealRadius, {
      value: 46,
      duration: searching ? 0.75 : 1.9,
      ease: "power3.out",
    });
    const route = searching ? null : gsap.timeline({ delay: 0.65 });
    route?.to(routeMaterial.uniforms.uRouteProgress, { value: 1, duration: 1.7, ease: "power2.inOut" });
    return () => {
      revealStreet.kill();
      revealEdges.kill();
      route?.kill();
      city.streetGeometry.dispose();
      city.buildingEdgesGeometry.dispose();
      city.waterGeometry.dispose();
      boxGeometry.dispose();
      contourGeometry.charcoal.dispose();
      contourGeometry.warm.dispose();
      activeRouteGeometry.current.dispose();
      buildingBodyMaterial.dispose();
      streetMaterial.dispose();
      buildingEdgeMaterial.dispose();
      routeMaterial.dispose();
      waterMaterial.dispose();
      groundMaterial.dispose();
      charcoalMaterial.dispose();
      warmMaterial.dispose();
      originMaterial.dispose();
      destinationMaterial.dispose();
    };
  }, [
    searching,
    city,
    boxGeometry,
    contourGeometry,
    buildingBodyMaterial,
    streetMaterial,
    buildingEdgeMaterial,
    routeMaterial,
    waterMaterial,
    groundMaterial,
    charcoalMaterial,
    warmMaterial,
    originMaterial,
    destinationMaterial,
  ]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const motion = motionRef.current;
    const orbit = orbitRef.current;
    const blend = 1 - Math.exp(-dt * 7);

    smooth.current.x += (THREE.MathUtils.clamp(motion.pointerX, -1, 1) - smooth.current.x) * blend;
    smooth.current.y += (THREE.MathUtils.clamp(motion.pointerY, -1, 1) - smooth.current.y) * blend;
    const sp = motion.smoothedScrollProgress ?? 0;

    orbit.azimuthOffset += (orbit.targetAzimuthOffset - orbit.azimuthOffset) * blend;
    orbit.polarOffset += (orbit.targetPolarOffset - orbit.polarOffset) * blend;
    orbit.distanceOffset += (orbit.targetDistanceOffset - orbit.distanceOffset) * blend;

    const aspect = state.size.width / state.size.height;
    const s01 = THREE.MathUtils.smoothstep(sp, 0.48, 0.95);
    const s12 = THREE.MathUtils.smoothstep(sp, 1.25, 1.92);
    const portrait = searching ? 0 : THREE.MathUtils.smoothstep(1 - aspect, 0, .55);
    const baseAz = searching
      ? -0.45
      : THREE.MathUtils.lerp(THREE.MathUtils.lerp(-0.3 + portrait * .2, 0.2, s01), 0.04, s12);
    const basePol = searching
      ? 0.84
      : THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.90 + portrait * .16, 1.37, s01), 1.51, s12);
    const baseDist = searching
      ? 16.5
      : THREE.MathUtils.lerp(THREE.MathUtils.lerp(22 - portrait, 10.2, s01), Math.max(12.2, 17 / aspect), s12);

    const parallaxAz = orbit.dragging ? 0 : smooth.current.x * 0.055;
    const parallaxPol = orbit.dragging ? 0 : smooth.current.y * 0.035;
    const az = baseAz + orbit.azimuthOffset + parallaxAz;
    const pol = THREE.MathUtils.clamp(basePol + orbit.polarOffset + parallaxPol - motion.dive * 0.14, 0.18, 1.55);
    const dist = THREE.MathUtils.clamp(baseDist + orbit.distanceOffset, 5.5, 48) * (1 - motion.dive * 0.42);
    const lookY = searching ? 0.35 : THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.35, -0.9, s01), -0.85, s12);

    const sinPol = Math.sin(pol);
    state.camera.position.set(
      dist * sinPol * Math.sin(az),
      dist * Math.cos(pol) + lookY,
      dist * sinPol * Math.cos(az),
    );
    state.camera.lookAt(0, lookY, 0);

    // Fade & scale down the city wireframe cleanly before the car enters
    const cityFade = 1 - THREE.MathUtils.smoothstep(sp, 0.2, 0.6);
    if (groupRef.current) {
      // Shift in camera space to leave the lettering over the lower blocks.
      const shift = searching ? 0 : 6.3 * Math.min(aspect, 2.2) - 6.5 + portrait * .35;
      groupRef.current.position.set(shift * Math.cos(az), 5.65 * portrait, -shift * Math.sin(az));
      groupRef.current.visible = cityFade > 0.01;
      groupRef.current.scale.setScalar((1 - portrait * .33) * (1 + motion.dive * 0.12) * THREE.MathUtils.lerp(0.72, 1, cityFade));
    }
    streetMaterial.uniforms.uAlpha.value = (0.72 - .32 * portrait) * cityFade;
    buildingEdgeMaterial.uniforms.uAlpha.value = (0.5 - .18 * portrait) * cityFade;
    buildingBodyMaterial.opacity = cityFade;
    buildingBodyMaterial.transparent = cityFade < 0.99;
    charcoalMaterial.opacity = 0.58 * cityFade;
    warmMaterial.opacity = 0.7 * cityFade;
    waterMaterial.opacity = cityFade;
    waterMaterial.transparent = cityFade < 0.99;

    if (searching) {
      searchElapsed.current += dt;
      if (searchElapsed.current >= 2.05) {
        searchElapsed.current = 0;
        const stops = makeSearchStops(city.uLines, city.vLines);
        const nextGeometry = buildRouteGeometry(stops);
        if (routeMeshRef.current) routeMeshRef.current.geometry = nextGeometry;
        activeRouteGeometry.current.dispose();
        activeRouteGeometry.current = nextGeometry;
        const origin = cartesian(...stops[0]);
        const destination = cartesian(...stops[stops.length - 1]);
        originRef.current?.position.set(origin[0], origin[1], 0.12);
        destinationRef.current?.position.set(destination[0], destination[1], 0.12);
      }
      routeMaterial.uniforms.uRouteProgress.value = Math.min(1, searchElapsed.current / 1.55);
    }

    routeMaterial.uniforms.uSurge.value = searching ? 0 : motion.routeProgress;
    routeMaterial.uniforms.uTime.value = state.clock.elapsedTime;
    routeMaterial.uniforms.uFade.value = cityFade;
    const prog = Math.max(routeMaterial.uniforms.uRouteProgress.value, motion.routeProgress) * cityFade;
    originMaterial.opacity = Math.min(1, prog * 5) * cityFade;
    destinationMaterial.opacity = THREE.MathUtils.clamp((prog - 0.92) * 12, 0, 1) * cityFade;
  });

  const initOrig = searching ? cartesian(...initialRoute.stops[0]) : ROUTE_ORIGIN;
  const initDest = searching ? cartesian(...initialRoute.stops[initialRoute.stops.length - 1]) : ROUTE_DESTINATION;

  return (
    <group ref={groupRef} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh position={[0, 0, -0.18]} material={groundMaterial}>
        <planeGeometry args={[120, 120]} />
      </mesh>
      <lineSegments geometry={contourGeometry.charcoal} material={charcoalMaterial} frustumCulled={false} />
      <lineSegments geometry={contourGeometry.warm} material={warmMaterial} frustumCulled={false} />
      <mesh geometry={city.waterGeometry} material={waterMaterial} frustumCulled={false} />
      <lineSegments geometry={city.streetGeometry} material={streetMaterial} frustumCulled={false} />
      <instancedMesh
        ref={instancedRef}
        args={[boxGeometry, buildingBodyMaterial, city.buildings.length]}
        frustumCulled={false}
      />
      <lineSegments geometry={city.buildingEdgesGeometry} material={buildingEdgeMaterial} frustumCulled={false} />
      <mesh renderOrder={1} ref={routeMeshRef} geometry={initialRoute.geometry} material={routeMaterial} frustumCulled={false} />

      {/* 3D Origin Beacon */}
      <group ref={originRef} position={[initOrig[0], initOrig[1], 0.12]}>
        <mesh material={originMaterial}>
          <ringGeometry args={[0.16, 0.26, 24]} />
        </mesh>
        <mesh position={[0, 0, 0.35]} rotation={[Math.PI / 2, 0, 0]} material={originMaterial}>
          <cylinderGeometry args={[0.03, 0.03, 0.7, 8]} />
        </mesh>
        <mesh position={[0, 0, 0.75]} material={originMaterial}>
          <octahedronGeometry args={[0.15, 0]} />
        </mesh>
      </group>

      {/* 3D Destination Beacon */}
      <group ref={destinationRef} position={[initDest[0], initDest[1], 0.12]}>
        <mesh material={destinationMaterial}>
          <ringGeometry args={[0.2, 0.32, 24]} />
        </mesh>
        <mesh position={[0, 0, 0.4]} rotation={[Math.PI / 2, 0, 0]} material={destinationMaterial}>
          <cylinderGeometry args={[0.03, 0.03, 0.8, 8]} />
        </mesh>
        <mesh position={[0, 0, 0.85]} material={destinationMaterial}>
          <sphereGeometry args={[0.14, 16, 12]} />
        </mesh>
      </group>
    </group>
  );
}

interface LandingFogCanvasProps {
  vehicleClass?: VehicleClass;
  motionRef: React.MutableRefObject<LandingMotionRef>;
  searching?: boolean;
  showOrbitControls?: boolean;
  paused?: boolean;
  onStageChange?: (stage: LandingStage) => void;
}

const maxLandingDpr = () => Math.min(window.devicePixelRatio || 1, 1.5);

function LandingResolution({ setDpr }: { setDpr: React.Dispatch<React.SetStateAction<number>> }) {
  const sample = useRef({ seconds: 0, frames: 0, slowFrames: 0, fastWindows: 0 });
  useFrame((_, delta) => {
    const windowSample = sample.current;
    if (document.hidden || delta > 0.25) {
      sample.current = { seconds: 0, frames: 0, slowFrames: 0, fastWindows: 0 };
      return;
    }
    windowSample.seconds += delta;
    windowSample.frames++;
    if (delta > 0.02) windowSample.slowFrames++;
    if (windowSample.seconds < 0.75) return;

    // Give sustained slow frames time to accumulate and recover more gradually.
    const slowFraction = windowSample.slowFrames / windowSample.frames;
    const lower = slowFraction >= 0.25;
    windowSample.fastWindows = slowFraction <= 0.05 ? windowSample.fastWindows + 1 : 0;
    const raise = windowSample.fastWindows >= 4;
    const maxDpr = maxLandingDpr();
    const minDpr = Math.min(maxDpr, 0.85);
    setDpr((current) =>
      THREE.MathUtils.clamp(current + (lower ? -0.125 : raise ? 0.125 : 0), minDpr, maxDpr),
    );
    sample.current = { seconds: 0, frames: 0, slowFrames: 0, fastWindows: raise ? 0 : windowSample.fastWindows };
  });
  return null;
}

/** Full-bleed interactive 3D procedural cartography, CAD car, and atmospheric fog stage. */
export function LandingFogCanvas({
  vehicleClass = "hatchback",
  motionRef,
  searching = false,
  showOrbitControls = false,
  paused = false,
  onStageChange,
}: LandingFogCanvasProps) {
  const orbitRef = useRef<OrbitRef>({
    azimuthOffset: 0,
    polarOffset: 0,
    distanceOffset: 0,
    targetAzimuthOffset: 0,
    targetPolarOffset: 0,
    targetDistanceOffset: 0,
    dragging: false,
    lastX: 0,
    lastY: 0,
  });
  const [dragging, setDragging] = useState(false);
  const [dpr, setDpr] = useState(maxLandingDpr);

  const resetOrbit = () => {
    orbitRef.current.targetAzimuthOffset = 0;
    orbitRef.current.targetPolarOffset = 0;
    orbitRef.current.targetDistanceOffset = 0;
  };

  return (
    <div
      className={`absolute inset-0 bg-canvas ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        orbitRef.current.dragging = true;
        orbitRef.current.lastX = event.clientX;
        orbitRef.current.lastY = event.clientY;
        setDragging(true);
        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        motionRef.current.pointerX = (event.clientX / window.innerWidth) * 2 - 1;
        motionRef.current.pointerY = (event.clientY / window.innerHeight) * 2 - 1;
        if (!orbitRef.current.dragging) return;
        const dx = event.clientX - orbitRef.current.lastX;
        const dy = event.clientY - orbitRef.current.lastY;
        orbitRef.current.lastX = event.clientX;
        orbitRef.current.lastY = event.clientY;
        orbitRef.current.targetAzimuthOffset -= dx * 0.0075;
        orbitRef.current.targetPolarOffset = THREE.MathUtils.clamp(
          orbitRef.current.targetPolarOffset - dy * 0.0055,
          -0.95,
          0.65,
        );
      }}
      onPointerUp={(event) => {
        if (!orbitRef.current.dragging) return;
        orbitRef.current.dragging = false;
        setDragging(false);
        if ((event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId)) {
          (event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
        }
      }}
      onPointerCancel={() => {
        orbitRef.current.dragging = false;
        setDragging(false);
      }}
      onWheel={
        searching
          ? (event) => {
              orbitRef.current.targetDistanceOffset = THREE.MathUtils.clamp(
                orbitRef.current.targetDistanceOffset + event.deltaY * 0.015,
                -8.5,
                16,
              );
            }
          : undefined
      }
      onDoubleClick={resetOrbit}
    >
      <Canvas
        frameloop={paused ? "never" : "demand"}
        dpr={dpr}
        gl={{ antialias: true, powerPreference: "high-performance", stencil: false }}
        camera={{ fov: 46, near: 0.1, far: 140, position: [0, 14, 14] }}
      >
        <color attach="background" args={["#0C0C0D"]} />
        <ambientLight intensity={0.95} color="#C4C9D4" />
        <hemisphereLight args={["#D6DCE8", "#18191D", 1.1]} />
        <directionalLight position={[18, 28, 16]} intensity={1.7} color="#FFEBD2" />
        <directionalLight position={[-16, 14, -14]} intensity={0.8} color="#8FA8D6" />
        <LandingSceneDirector vehicleClass={vehicleClass} motionRef={motionRef} orbitRef={orbitRef} searching={searching} onStageChange={onStageChange} />
        {!paused && <LandingResolution setDpr={setDpr} />}
      </Canvas>
      {!searching && (
        <div style={{ opacity: showOrbitControls ? 0 : 1 }} className="pointer-events-none absolute inset-0 transition-opacity duration-500 bg-[radial-gradient(ellipse_74%_84%_at_24%_66%,rgba(13,12,11,0.88)_0%,rgba(13,12,11,0.42)_45%,rgba(13,12,11,0)_84%)]" />
      )}
      {searching && (
        <div className="pointer-events-none absolute bottom-4 right-4 z-10 rounded-full border border-line bg-surface px-3 py-1 text-[11px] text-ink-2">
          Drag to orbit · Scroll to zoom · Double-click to reset
        </div>
      )}
      {!searching && showOrbitControls && (
        <div className="pointer-events-auto absolute top-16 right-6 z-20 sm:top-20 flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] text-ink-2">
          <span className="px-1">Drag 3D model to orbit</span>
          <button
            type="button"
            onClick={() => {
              orbitRef.current.targetDistanceOffset = THREE.MathUtils.clamp(
                orbitRef.current.targetDistanceOffset - 1.5,
                -4.5,
                10,
              );
            }}
            className="rounded p-1 hover:bg-surface-3 hover:text-ink"
            title="Zoom in"
            aria-label="Zoom in"
          >
            <ZoomIn size={12} />
          </button>
          <button
            type="button"
            onClick={() => {
              orbitRef.current.targetDistanceOffset = THREE.MathUtils.clamp(
                orbitRef.current.targetDistanceOffset + 1.5,
                -4.5,
                10,
              );
            }}
            className="rounded p-1 hover:bg-surface-3 hover:text-ink"
            title="Zoom out"
            aria-label="Zoom out"
          >
            <ZoomOut size={12} />
          </button>
          <button
            type="button"
            onClick={resetOrbit}
            className="rounded p-1 hover:bg-surface-3 hover:text-ink"
            title="Reset 3D view"
            aria-label="Reset 3D view"
          >
            <RotateCcw size={12} />
          </button>
        </div>
      )}
      <div className="landing-grain pointer-events-none absolute inset-0" />
    </div>
  );
}
