import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
export interface WaypointOsmMeta { lanes: 2 | 4 | 6; divided: boolean; speedLimitKmh: number; lit: boolean; surface?: string; roadName?: string; }
import { RoadTextureSet } from './proceduralTextures';
import { createWorldDepthMaterial } from './shaders';
import {
  ROAD_LEN,
  ROAD_NEAR_Z,
  RoadLayout,
  computeRoadLayout,
  roadCurveOffset,
  wrapZ,
} from './worldLayout';

export interface HighwaySystem {
  group: THREE.Group;
  configure: (osm: WaypointOsmMeta, isWet: boolean, lampsLit: boolean, sheenStrength: number) => void;
  setSmoothLayout: (nextLayout: RoadLayout, dividedBlend: number) => void;
  setAppearance: (isWet: boolean, lampsLit: boolean, sheenStrength: number, litRoad?: boolean, surface?: string) => void;
  update: (scrollZ: number, lampLightAmt: number) => void;
  setTextureScroll: (scrollZ: number) => void;
  dispose: () => void;
}

const DASH_N = 90;
const DASH_SP = 12;
const CAT_N = 90;
const CAT_SP = 12;
const BAR_N = 170;
const BAR_SP = 6;
const RAIL_N = 56;
const RAIL_SP = 18;
const POST_N = 140;
const POST_SP = 7.2;
const LAMP_N = 28;
const LAMP_SP = 38;
const KM_N = 16;
const KM_SP = 80;
const DELIN_N = 72;
const DELIN_SP = 16;
const RUMBLE_N = 560;
const RUMBLE_SP = 0.9;

interface GroundOptions {
  segmentsX?: number;
  segmentsZ?: number;
  stripUv?: boolean;
  y?: (localX: number) => number;
}

/** Segmented ground plane; the segments let the shader bend it through the corridor curve. */
function groundPlane(
  width: number,
  length: number,
  zCenter: number,
  xCenter: number,
  options: GroundOptions = {}
): THREE.BufferGeometry {
  const segmentsZ = options.segmentsZ ?? Math.max(1, Math.round(length / 5));
  const g = new THREE.PlaneGeometry(width, length, options.segmentsX ?? 1, segmentsZ);
  g.rotateX(-Math.PI / 2);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const localX = pos.getX(i);
    if (options.y) pos.setY(i, options.y(localX));
    uv.setX(i, options.stripUv ? uv.getX(i) : xCenter + localX);
    uv.setY(i, uv.getY(i) * length);
  }
  g.translate(xCenter, 0, zCenter);
  g.computeVertexNormals();
  return g;
}

function stripe(x: number, z0: number, len: number, width: number, y = 0.02): THREE.BufferGeometry {
  return groundPlane(width, len, z0, x, {
    stripUv: true,
    segmentsZ: Math.max(1, Math.round(len / 5)),
    y: () => y,
  });
}

/** Extrudes an x/y profile along z, preserving crisp faces and useful UVs. */
function profileGeometry(
  points: [number, number][],
  length: number,
  closed = true,
  uScale = 1
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const z0 = -length / 2;
  const z1 = length / 2;
  const push = (x: number, y: number, z: number, u: number, v: number) => {
    positions.push(x, y, z);
    uvs.push(u, v);
  };
  const edges = closed ? points.length : points.length - 1;
  for (let i = 0; i < edges; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    const u0 = 0;
    const u1 = uScale;
    push(x0, y0, z0, u0, y0);
    push(x1, y1, z0, u0, y1);
    push(x1, y1, z1, u1, y1);
    push(x0, y0, z0, u0, y0);
    push(x1, y1, z1, u1, y1);
    push(x0, y0, z1, u1, y0);
  }
  if (closed) {
    const cx = points.reduce((s, p) => s + p[0], 0) / points.length;
    const cy = points.reduce((s, p) => s + p[1], 0) / points.length;
    for (let i = 0; i < points.length; i++) {
      const [x0, y0] = points[i];
      const [x1, y1] = points[(i + 1) % points.length];
      push(cx, cy, z1, 0.5, cy);
      push(x0, y0, z1, 0.5, y0);
      push(x1, y1, z1, 0.5, y1);
      push(cx, cy, z0, 0.5, cy);
      push(x1, y1, z0, 0.5, y1);
      push(x0, y0, z0, 0.5, y0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

export function createHighwaySystem(tx: RoadTextureSet): HighwaySystem {
  const group = new THREE.Group();
  const dummy = new THREE.Object3D();
  const zCenter = (ROAD_NEAR_Z - ROAD_LEN) / 2;
  const depthMaterial = createWorldDepthMaterial();

  // Metric UVs: each map repeats at its own physical tile size, so the road
  // can carry an 18 m tonal pattern and a 3.2 m aggregate normal map at once.
  tx.albedo.repeat.set(1 / 18, 1 / 18);
  tx.roughness.repeat.set(1 / 18, 1 / 18);
  tx.asphaltNormal.repeat.set(1 / 3.2, 1 / 3.2);
  tx.concreteAlbedo.repeat.set(1 / 12, 1 / 12);
  tx.concreteNormal.repeat.set(1 / 4, 1 / 4);
  tx.shoulderAlbedo.repeat.set(1 / 8, 1 / 8);
  tx.vergeAlbedo.repeat.set(1 / 10, 1 / 10);
  tx.fieldAlbedo.repeat.set(1 / 260, 1 / 260);
  tx.paintWhite.repeat.set(1, 1 / 9);
  tx.paintYellow.repeat.set(1, 1 / 9);
  tx.laneWear.repeat.set(1, 1 / 28);

  const roadMat = new THREE.MeshStandardMaterial({
    map: tx.albedo,
    roughnessMap: tx.roughness,
    normalMap: tx.asphaltNormal,
    normalScale: new THREE.Vector2(0.72, 0.72),
    roughness: 0.94,
    metalness: 0,
    envMapIntensity: 0.62,
  });
  const shoulderMat = new THREE.MeshStandardMaterial({ map: tx.shoulderAlbedo, roughness: 0.98 });
  const vergeMat = new THREE.MeshStandardMaterial({ map: tx.vergeAlbedo, roughness: 1 });
  const medianMat = new THREE.MeshStandardMaterial({ map: tx.vergeAlbedo, color: 0xb8b0a2, roughness: 1 });
  const lineMat = new THREE.MeshStandardMaterial({
    map: tx.paintWhite, transparent: true, roughness: 0.58, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -3,
  });
  const dashMat = new THREE.MeshStandardMaterial({
    map: tx.paintWhiteDash, transparent: true, roughness: 0.58, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -3,
  });
  const yellowMat = new THREE.MeshStandardMaterial({
    map: tx.paintYellow, transparent: true, roughness: 0.58, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -3,
  });
  const wearMat = new THREE.MeshBasicMaterial({
    map: tx.laneWear, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  });
  const barrierMat = new THREE.MeshStandardMaterial({ map: tx.barrierAlbedo, roughness: 0.88 });
  const railMat = new THREE.MeshStandardMaterial({
    map: tx.metalAlbedo, roughness: 0.72, metalness: 0.35, side: THREE.DoubleSide,
  });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x5d6167, roughness: 0.75, metalness: 0.35 });
  const catAmberMat = new THREE.MeshStandardMaterial({ color: 0xf5a623, emissive: 0xf5a623, emissiveIntensity: 1.5, roughness: 0.2 });
  const catWhiteMat = new THREE.MeshStandardMaterial({ color: 0xefefef, emissive: 0xdde6f0, emissiveIntensity: 1.2, roughness: 0.2 });
  const chevronMat = new THREE.MeshStandardMaterial({
    map: tx.chevronMap, emissive: 0x4a2d05, emissiveMap: tx.chevronMap, emissiveIntensity: 1.1,
    roughness: 0.35, side: THREE.DoubleSide,
  });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x59606a, roughness: 0.46, metalness: 0.72 });
  const lampHeadMat = new THREE.MeshStandardMaterial({ color: 0x343840, roughness: 0.38, metalness: 0.55 });
  const lampLensMat = new THREE.MeshStandardMaterial({ color: 0xfff0cd, emissive: 0xffdfa6, emissiveIntensity: 0, roughness: 0.2 });
  const kmMat = new THREE.MeshStandardMaterial({ map: tx.kmStone, roughness: 0.82 });
  const delineatorMat = new THREE.MeshStandardMaterial({ color: 0xe4e2dc, roughness: 0.7 });
  const reflectorRedMat = new THREE.MeshStandardMaterial({ color: 0xb52b26, emissive: 0x7d1210, emissiveIntensity: 0.9, roughness: 0.25 });
  const rumbleMat = new THREE.MeshStandardMaterial({ color: 0x2d2e32, roughness: 0.95 });
  const poolMat = new THREE.MeshBasicMaterial({
    map: tx.lightPool, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
  const streakMat = new THREE.MeshBasicMaterial({
    map: tx.reflectionStreak, color: 0xffd9a0, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
  const haloMat = new THREE.SpriteMaterial({
    map: tx.haloAmber, transparent: true, opacity: 0, depthWrite: false,
    blending: THREE.AdditiveBlending, fog: false,
  });

  // Static surfaces, rebuilt only when OSM lane geometry changes.
  const roadGroup = new THREE.Group();
  const roadMesh = new THREE.Mesh(new THREE.BufferGeometry(), roadMat);
  const oppRoadMesh = new THREE.Mesh(new THREE.BufferGeometry(), roadMat);
  const shoulderL = new THREE.Mesh(new THREE.BufferGeometry(), shoulderMat);
  const shoulderR = new THREE.Mesh(new THREE.BufferGeometry(), shoulderMat);
  const shoulderOpp = new THREE.Mesh(new THREE.BufferGeometry(), shoulderMat);
  const medianMesh = new THREE.Mesh(new THREE.BufferGeometry(), medianMat);
  const vergeL = new THREE.Mesh(new THREE.BufferGeometry(), vergeMat);
  const vergeR = new THREE.Mesh(new THREE.BufferGeometry(), vergeMat);
  const staticMeshes = [roadMesh, oppRoadMesh, shoulderL, shoulderR, shoulderOpp, medianMesh, vergeL, vergeR];
  staticMeshes.forEach((mesh) => {
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
  });
  roadGroup.add(...staticMeshes);
  group.add(roadGroup);

  const terrainGeo = groundPlane(1800, 2300, -950, 0, {
    segmentsX: 36,
    segmentsZ: 180,
    y: () => -0.09,
  });
  const terrainMat = new THREE.MeshStandardMaterial({ map: tx.fieldAlbedo, roughness: 1 });
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  terrain.frustumCulled = false;
  group.add(terrain);

  const lineGroup = new THREE.Group();
  group.add(lineGroup);

  const makeInstanced = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number, shadows = false) => {
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.frustumCulled = false;
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    if (shadows) mesh.customDepthMaterial = depthMaterial;
    group.add(mesh);
    return mesh;
  };

  const dashGeo = stripe(0, 0, 4.2, 0.16, 0.042);
  const dashes = makeInstanced(dashGeo, dashMat, DASH_N * 5);
  dashes.renderOrder = 2;

  const catGeo = new RoundedBoxGeometry(0.13, 0.035, 0.13, 2, 0.012);
  const catL = makeInstanced(catGeo, catAmberMat, CAT_N);
  const catR = makeInstanced(catGeo, catWhiteMat, CAT_N);

  // Real Jersey profile rather than a box: wide foot, sloped face, narrow cap.
  const barrierGeo = profileGeometry(
    [[-0.31, 0], [0.31, 0], [0.29, 0.13], [0.16, 0.5], [0.115, 0.84], [-0.115, 0.84], [-0.16, 0.5], [-0.29, 0.13]],
    BAR_SP - 0.1,
    true,
    1
  );
  const barriers = makeInstanced(barrierGeo, barrierMat, BAR_N, true);
  const chevGeo = new THREE.PlaneGeometry(0.3, 0.3);
  const chevrons = makeInstanced(chevGeo, chevronMat, BAR_N / 2);

  // W-beam guardrail profile with posts and red delineators on both verges.
  const railGeo = profileGeometry(
    [[0.035, 0.8], [-0.035, 0.73], [0.055, 0.645], [-0.035, 0.56], [0.035, 0.49]],
    RAIL_SP - 0.05,
    false,
    RAIL_SP / 6
  );
  const rails = makeInstanced(railGeo, railMat, RAIL_N * 2, true);
  const postGeo = new THREE.BoxGeometry(0.13, 0.78, 0.09);
  const posts = makeInstanced(postGeo, postMat, POST_N * 2, true);
  const railReflectorGeo = new THREE.BoxGeometry(0.035, 0.09, 0.14);
  const railReflectors = makeInstanced(railReflectorGeo, reflectorRedMat, RAIL_N * 2);

  // Median streetlamps have curved double arms; undivided roads use one arm.
  const poleGeo = new THREE.CylinderGeometry(0.075, 0.16, 9.5, 10);
  const armCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 8.95, 0),
    new THREE.Vector3(0.45, 9.42, 0),
    new THREE.Vector3(1.35, 9.68, 0),
    new THREE.Vector3(2.45, 9.7, 0),
  ]);
  const armGeo = new THREE.TubeGeometry(armCurve, 14, 0.055, 7, false);
  const headGeo = new RoundedBoxGeometry(0.82, 0.11, 0.36, 2, 0.035);
  const lensGeo = new THREE.PlaneGeometry(0.68, 0.26);
  lensGeo.rotateX(Math.PI / 2);
  const poles = makeInstanced(poleGeo, poleMat, LAMP_N, true);
  const arms = makeInstanced(armGeo, poleMat, LAMP_N * 2, true);
  const heads = makeInstanced(headGeo, lampHeadMat, LAMP_N * 2, true);
  const lenses = makeInstanced(lensGeo, lampLensMat, LAMP_N * 2);
  const poolGeo = new THREE.PlaneGeometry(10, 16);
  poolGeo.rotateX(-Math.PI / 2);
  const pools = makeInstanced(poolGeo, poolMat, LAMP_N * 2);
  pools.renderOrder = 3;
  const streakGeo = new THREE.PlaneGeometry(1.5, 17);
  streakGeo.rotateX(-Math.PI / 2);
  const streaks = makeInstanced(streakGeo, streakMat, LAMP_N * 2);
  streaks.renderOrder = 4;
  const halos: THREE.Sprite[] = [];
  for (let i = 0; i < LAMP_N * 2; i++) {
    const sprite = new THREE.Sprite(haloMat);
    sprite.scale.set(4.8, 3.6, 1);
    halos.push(sprite);
    group.add(sprite);
  }
  // Four pooled point lights follow the nearest lit lamps, giving real
  // illumination on barriers and vehicles without dozens of dynamic lights.
  const lampLights = Array.from({ length: 4 }, () => {
    const light = new THREE.PointLight(0xffd9a3, 0, 58, 2);
    group.add(light);
    return light;
  });

  const kmGeo = new THREE.BoxGeometry(0.42, 0.82, 0.12);
  const kmPosts = makeInstanced(kmGeo, kmMat, KM_N, true);
  const delineatorGeo = new THREE.BoxGeometry(0.09, 1.0, 0.05);
  const delineators = makeInstanced(delineatorGeo, delineatorMat, DELIN_N * 2, true);
  const delineatorReflectorGeo = new THREE.BoxGeometry(0.1, 0.16, 0.025);
  const delineatorReflectors = makeInstanced(delineatorReflectorGeo, reflectorRedMat, DELIN_N * 2);
  const rumbleGeo = new RoundedBoxGeometry(0.36, 0.028, 0.18, 2, 0.01);
  const rumbles = makeInstanced(rumbleGeo, rumbleMat, RUMBLE_N * 2);

  // Speed-limit signs on galvanised posts.
  const signPoleGeo = new THREE.CylinderGeometry(0.045, 0.06, 3.2, 8);
  const speedGeo = new THREE.CircleGeometry(0.48, 36);
  const speedMat = new THREE.MeshStandardMaterial({ map: tx.speedSign, roughness: 0.42, side: THREE.DoubleSide });
  const speedSigns = Array.from({ length: 3 }, () => {
    const sign = new THREE.Group();
    const pole = new THREE.Mesh(signPoleGeo, poleMat);
    pole.position.y = 1.6;
    pole.castShadow = true;
    pole.customDepthMaterial = depthMaterial;
    const face = new THREE.Mesh(speedGeo, speedMat);
    face.position.y = 3.15;
    face.castShadow = true;
    face.customDepthMaterial = depthMaterial;
    sign.add(pole, face);
    group.add(sign);
    return sign;
  });

  let layout: RoadLayout = computeRoadLayout(6, true);
  let dividedBlend = 1;
  let lampsOn = false;
  let wet = false;
  let lastConcrete = false;

  const wearMeshes: THREE.Mesh[] = [];
  let lineInnerL!: THREE.Mesh;
  let lineOuterR!: THREE.Mesh;
  let lineInnerOpp!: THREE.Mesh;
  let lineOuterOpp!: THREE.Mesh;
  let lineYellowL!: THREE.Mesh;
  let lineYellowR!: THREE.Mesh;

  const disposeStatic = () => {
    staticMeshes.forEach((mesh) => mesh.geometry.dispose());
    lineGroup.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
    while (lineGroup.children.length) lineGroup.remove(lineGroup.children[0]);
  };

  const buildStaticOnce = () => {
    disposeStatic();
    const L = ROAD_LEN;
    const shoulderW = 2.8;
    const crown = (width: number) => (localX: number) =>
      0.028 * Math.max(0, 1 - Math.pow(localX / Math.max(1, width / 2), 2));

    roadMesh.geometry = groundPlane(7.2, L, zCenter, 0, { segmentsX: 14, y: crown(7.2) });
    oppRoadMesh.geometry = groundPlane(7.2, L, zCenter, 0, { segmentsX: 14, y: crown(7.2) });
    shoulderR.geometry = groundPlane(shoulderW, L, zCenter, 0, {
      segmentsX: 4,
      y: (x) => 0.008 - ((x + shoulderW / 2) / shoulderW) * 0.085,
    });
    shoulderL.geometry = groundPlane(shoulderW, L, zCenter, 0, {
      segmentsX: 4,
      y: (x) => 0.008 - ((shoulderW / 2 - x) / shoulderW) * 0.085,
    });
    shoulderOpp.geometry = groundPlane(shoulderW, L, zCenter, 0, {
      segmentsX: 4,
      y: (x) => 0.008 - ((shoulderW / 2 - x) / shoulderW) * 0.085,
    });
    vergeR.geometry = groundPlane(24, L, zCenter, 0, {
      segmentsX: 6,
      y: (x) => -0.075 - ((x + 12) / 24) * 0.12,
    });
    vergeL.geometry = groundPlane(24, L, zCenter, 0, {
      segmentsX: 6,
      y: (x) => -0.075 - ((12 - x) / 24) * 0.12,
    });
    medianMesh.geometry = groundPlane(1.7, L, zCenter, 0, { segmentsX: 4, y: () => 0.045 });

    for (let i = 0; i < 6; i++) {
      const wear = new THREE.Mesh(stripe(0, zCenter, L, 2.35, 0.034), wearMat);
      wear.receiveShadow = true;
      wear.frustumCulled = false;
      wear.renderOrder = 1;
      wearMeshes.push(wear);
      lineGroup.add(wear);
    }

    const mkLine = (mat: THREE.Material, width = 0.15) => {
      const line = new THREE.Mesh(stripe(0, zCenter, L, width, 0.04), mat);
      line.receiveShadow = true;
      line.frustumCulled = false;
      line.renderOrder = 2;
      lineGroup.add(line);
      return line;
    };
    lineInnerL = mkLine(yellowMat);
    lineOuterR = mkLine(lineMat);
    lineInnerOpp = mkLine(yellowMat);
    lineOuterOpp = mkLine(lineMat);
    lineYellowL = mkLine(yellowMat, 0.12);
    lineYellowR = mkLine(yellowMat, 0.12);
  };

  const applySmoothLayout = (nextLayout: RoadLayout, divBlend: number) => {
    layout = nextLayout;
    dividedBlend = divBlend;
    const shoulderW = 2.8;
    const egoW = Math.max(0.5, layout.xR - layout.xL);
    roadMesh.scale.x = egoW / 7.2;
    roadMesh.position.x = (layout.xL + layout.xR) * 0.5;
    shoulderR.position.x = layout.xR + shoulderW / 2;
    vergeR.position.x = layout.xR + shoulderW + 12;

    const showDiv = divBlend > 0.02;
    oppRoadMesh.visible = showDiv;
    medianMesh.visible = showDiv;
    shoulderOpp.visible = showDiv;
    shoulderL.visible = divBlend < 0.98;
    if (showDiv) {
      const oppW = Math.max(0.5, layout.oppEdgeX - layout.oppOuterX);
      oppRoadMesh.scale.x = oppW / 7.2;
      oppRoadMesh.position.x = (layout.oppEdgeX + layout.oppOuterX) * 0.5;
      medianMesh.scale.x = Math.max(0.1, layout.xL - layout.oppEdgeX) / 1.7;
      medianMesh.position.x = (layout.xL + layout.oppEdgeX) * 0.5;
      shoulderOpp.position.x = layout.oppOuterX - shoulderW / 2;
    }
    shoulderL.position.x = layout.xL - shoulderW / 2;
    const outerLeftX = layout.xL * (1 - divBlend) + layout.oppOuterX * divBlend;
    vergeL.position.x = outerLeftX - shoulderW - 12;

    let wi = 0;
    for (let i = 0; i < layout.laneCenters.length && wi < wearMeshes.length; i++) {
      wearMeshes[wi].visible = true;
      wearMeshes[wi].position.x = layout.laneCenters[i];
      wi++;
    }
    if (showDiv) {
      for (let i = 0; i < layout.oppLaneCenters.length && wi < wearMeshes.length; i++) {
        wearMeshes[wi].visible = true;
        wearMeshes[wi].position.x = layout.oppLaneCenters[i];
        wi++;
      }
    }
    for (; wi < wearMeshes.length; wi++) wearMeshes[wi].visible = false;

    lineOuterR.position.x = layout.xR - 0.14;
    lineInnerL.visible = showDiv;
    lineInnerOpp.visible = showDiv;
    lineOuterOpp.visible = showDiv;
    if (showDiv) {
      lineInnerL.position.x = layout.xL + 0.14;
      lineInnerOpp.position.x = layout.oppEdgeX - 0.14;
      lineOuterOpp.position.x = layout.oppOuterX + 0.14;
    }
    const showUndiv = divBlend < 0.98;
    lineYellowL.visible = showUndiv;
    lineYellowR.visible = showUndiv;
    if (showUndiv) {
      lineYellowL.position.x = layout.yellowX - 0.18;
      lineYellowR.position.x = layout.yellowX + 0.18;
    }
    // Left carriageway outer white edge when undivided
    if (!showDiv) {
      lineOuterOpp.visible = true;
      lineOuterOpp.position.x = layout.xL + 0.14;
    }
  };

  buildStaticOnce();
  applySmoothLayout(layout, 1);

  const hideInstance = (mesh: THREE.InstancedMesh, index: number) => {
    const arr = mesh.instanceMatrix.array as Float32Array;
    const o = index * 16;
    arr[o] = 0; arr[o + 1] = 0; arr[o + 2] = 0; arr[o + 3] = 0;
    arr[o + 4] = 0; arr[o + 5] = 0; arr[o + 6] = 0; arr[o + 7] = 0;
    arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = 0; arr[o + 11] = 0;
    arr[o + 12] = 0; arr[o + 13] = -30; arr[o + 14] = 0; arr[o + 15] = 1;
  };
  const placeFast = (mesh: THREE.InstancedMesh, index: number, x: number, y: number, z: number, sy = 1) => {
    const arr = mesh.instanceMatrix.array as Float32Array;
    const o = index * 16;
    arr[o] = 1; arr[o + 1] = 0; arr[o + 2] = 0; arr[o + 3] = 0;
    arr[o + 4] = 0; arr[o + 5] = sy; arr[o + 6] = 0; arr[o + 7] = 0;
    arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = 1; arr[o + 11] = 0;
    arr[o + 12] = x; arr[o + 13] = y; arr[o + 14] = z; arr[o + 15] = 1;
  };
  const place = (mesh: THREE.InstancedMesh, index: number, x: number, y: number, z: number, ry = 0) => {
    if (ry === 0) {
      placeFast(mesh, index, x, y, z, 1);
      return;
    }
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  };

  const dashXs = new Float32Array(5);
  const lampZs = new Float32Array(LAMP_N);
  const topLampIdx = new Int32Array(lampLights.length);
  const topLampDist = new Float32Array(lampLights.length);

  const updateInstances = (scrollZ: number, lampLightAmt: number) => {
    let dxCount = 0;
    for (let k = 0; k < layout.dividerXs.length && dxCount < 5; k++) dashXs[dxCount++] = layout.dividerXs[k];
    if (dividedBlend > 0.02) {
      for (let k = 0; k < layout.oppDividerXs.length && dxCount < 5; k++) dashXs[dxCount++] = layout.oppDividerXs[k];
    }
    let idx = 0;
    for (let line = 0; line < 5; line++) {
      if (line >= dxCount) {
        for (let i = 0; i < DASH_N; i++) hideInstance(dashes, idx++);
      } else {
        const x = dashXs[line];
        for (let i = 0; i < DASH_N; i++) {
          placeFast(dashes, idx++, x, 0, wrapZ(i * DASH_SP, scrollZ, DASH_N * DASH_SP));
        }
      }
    }
    dashes.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < CAT_N; i++) {
      const z = wrapZ(i * CAT_SP + 6, scrollZ, CAT_N * CAT_SP);
      placeFast(catL, i, layout.xL + 0.24, 0.045, z);
      placeFast(catR, i, layout.xR - 0.24, 0.045, z);
    }
    catL.instanceMatrix.needsUpdate = true;
    catR.instanceMatrix.needsUpdate = true;

    const showDiv = dividedBlend > 0.02;
    for (let i = 0; i < BAR_N; i++) {
      const z = wrapZ(i * BAR_SP, scrollZ, BAR_N * BAR_SP);
      if (showDiv) placeFast(barriers, i, layout.medianX, 0.04 * dividedBlend, z, dividedBlend);
      else hideInstance(barriers, i);
      if ((i & 1) === 0) {
        if (showDiv) place(chevrons, i >> 1, layout.medianX + 0.34, 0.92 * dividedBlend, z, 0.32);
        else hideInstance(chevrons, i >> 1);
      }
    }
    barriers.instanceMatrix.needsUpdate = true;
    chevrons.instanceMatrix.needsUpdate = true;

    const outerLeftX = layout.xL * (1 - dividedBlend) + layout.oppOuterX * dividedBlend;
    const railRightX = layout.xR + 3.05;
    const railLeftX = outerLeftX - 3.05;
    for (let side = 0; side < 2; side++) {
      const railX = side === 0 ? railRightX : railLeftX;
      const ry = side === 0 ? 0 : Math.PI;
      const postOffset = side === 0 ? 0.14 : -0.14;
      const reflOffset = side === 0 ? -0.075 : 0.075;
      for (let i = 0; i < RAIL_N; i++) {
        const z = wrapZ(i * RAIL_SP, scrollZ, RAIL_N * RAIL_SP);
        place(rails, side * RAIL_N + i, railX, 0, z, ry);
        place(railReflectors, side * RAIL_N + i, railX + reflOffset, 0.72, z, ry);
      }
      for (let i = 0; i < POST_N; i++) {
        const z = wrapZ(i * POST_SP, scrollZ, POST_N * POST_SP);
        placeFast(posts, side * POST_N + i, railX + postOffset, 0.39, z);
      }
      const delinX = railX + (side === 0 ? 0.55 : -0.55);
      for (let i = 0; i < DELIN_N; i++) {
        const z = wrapZ(i * DELIN_SP + 8, scrollZ, DELIN_N * DELIN_SP);
        placeFast(delineators, side * DELIN_N + i, delinX, 0.5, z);
        placeFast(delineatorReflectors, side * DELIN_N + i, delinX, 0.88, z + 0.04);
      }
    }
    rails.instanceMatrix.needsUpdate = true;
    posts.instanceMatrix.needsUpdate = true;
    railReflectors.instanceMatrix.needsUpdate = true;
    delineators.instanceMatrix.needsUpdate = true;
    delineatorReflectors.instanceMatrix.needsUpdate = true;

    const lampX = layout.medianX * dividedBlend + (layout.xL - 3.4) * (1 - dividedBlend);
    topLampIdx.fill(-1);
    topLampDist.fill(1e9);
    for (let i = 0; i < LAMP_N; i++) {
      const z = wrapZ(i * LAMP_SP + 14, scrollZ, LAMP_N * LAMP_SP);
      lampZs[i] = z;
      if (z < 35 && z > -170) {
        const d = Math.abs(z + 34);
        for (let k = 0; k < lampLights.length; k++) {
          if (d < topLampDist[k]) {
            for (let m = lampLights.length - 1; m > k; m--) {
              topLampDist[m] = topLampDist[m - 1];
              topLampIdx[m] = topLampIdx[m - 1];
            }
            topLampDist[k] = d;
            topLampIdx[k] = i;
            break;
          }
        }
      }
      placeFast(poles, i, lampX, 4.75, z);
      const off = roadCurveOffset(z, scrollZ);
      for (let side = 0; side < 2; side++) {
        const dir = side === 0 ? 1 : -1;
        const index = side * LAMP_N + i;
        const visible = dir === 1 || dividedBlend > 0.35;
        if (!visible) {
          hideInstance(arms, index);
          hideInstance(heads, index);
          hideInstance(lenses, index);
          hideInstance(pools, index);
          hideInstance(streaks, index);
          halos[index].visible = false;
          continue;
        }
        place(arms, index, lampX, 0, z, dir === 1 ? 0 : Math.PI);
        placeFast(heads, index, lampX + dir * 2.62, 9.66, z);
        placeFast(lenses, index, lampX + dir * 2.62, 9.6, z);
        placeFast(pools, index, lampX + dir * 2.5, 0.045, z - 1);
        placeFast(streaks, index, lampX + dir * 2.55, 0.052, z + 7.5);
        halos[index].position.set(lampX + dir * 2.62 + off.x, 9.55 + off.y, z);
        halos[index].visible = lampsOn;
      }
    }
    poles.instanceMatrix.needsUpdate = true;
    arms.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    lenses.instanceMatrix.needsUpdate = true;
    pools.instanceMatrix.needsUpdate = true;
    streaks.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < lampLights.length; i++) {
      const light = lampLights[i];
      const li = topLampIdx[i];
      if (!lampsOn || li < 0) {
        light.intensity = 0;
        continue;
      }
      const lz = lampZs[li];
      const off = roadCurveOffset(lz, scrollZ);
      light.position.set(lampX + off.x, 9.35 + off.y, lz);
      light.intensity = 185 * lampLightAmt;
    }

    const kmX = (layout.xR + 3.8) * dividedBlend + (layout.xL - 3.8) * (1 - dividedBlend);
    for (let i = 0; i < KM_N; i++) {
      placeFast(kmPosts, i, kmX, 0.41, wrapZ(i * KM_SP + 40, scrollZ, KM_N * KM_SP));
    }
    kmPosts.instanceMatrix.needsUpdate = true;

    const rLeftX = layout.xL - 0.34 * dividedBlend - 0.42 * (1 - dividedBlend);
    const rRightX = layout.xR + 0.42;
    for (let i = 0; i < RUMBLE_N; i++) {
      const z = wrapZ(i * RUMBLE_SP, scrollZ, RUMBLE_N * RUMBLE_SP);
      placeFast(rumbles, i, rRightX, 0.018, z);
      placeFast(rumbles, RUMBLE_N + i, rLeftX, 0.018, z);
    }
    rumbles.instanceMatrix.needsUpdate = true;

    const signX = (layout.xR + 4.3) * dividedBlend + (layout.xL - 4.3) * (1 - dividedBlend);
    for (let i = 0; i < speedSigns.length; i++) {
      speedSigns[i].position.set(signX, 0, wrapZ(-190 - i * 620, scrollZ, 1860));
    }
  };

  const setAppearance = (isWet: boolean, lampsLit: boolean, sheenStrength: number, litRoad = true, surface?: string) => {
    lampsOn = litRoad && lampsLit;
    wet = isWet;
    const concrete = surface === 'concrete';
    if (concrete !== lastConcrete) {
      lastConcrete = concrete;
      roadMat.map = concrete ? tx.concreteAlbedo : tx.albedo;
      roadMat.normalMap = concrete ? tx.concreteNormal : tx.asphaltNormal;
      roadMat.needsUpdate = true;
    }
    roadMat.normalScale.setScalar(concrete ? 0.38 : 0.72);
    roadMat.roughness = isWet ? 0.34 - 0.1 * sheenStrength : 0.94;
    roadMat.envMapIntensity = isWet ? 1.35 : 0.62;
    roadMat.color.setHex(concrete ? 0xffffff : isWet ? 0x9ea3ab : 0xffffff);
    lampLensMat.emissiveIntensity = lampsOn ? 5.5 : litRoad ? 0.25 : 0;
    haloMat.opacity = lampsOn ? 0.72 : 0;
    poolMat.opacity = lampsOn ? (isWet ? 0.2 : 0.3) : 0;
    streakMat.opacity = lampsOn && isWet ? 0.5 : 0;
  };

  return {
    group,
    configure: (osm, isWet, lampsLit, sheenStrength) => {
      applySmoothLayout(computeRoadLayout(osm.lanes, osm.divided), osm.divided ? 1 : 0);
      setAppearance(isWet, lampsLit, sheenStrength, osm.lit, osm.surface);
    },
    setSmoothLayout: applySmoothLayout,
    setAppearance,
    update: (scrollZ, lampLightAmt) => {
      updateInstances(scrollZ, lampLightAmt);
      haloMat.opacity = lampsOn ? 0.72 * (0.65 + 0.35 * lampLightAmt) : 0;
      poolMat.opacity = lampsOn ? (wet ? 0.2 : 0.3) * lampLightAmt : 0;
      streakMat.opacity = lampsOn && wet ? 0.52 * lampLightAmt : 0;
    },
    setTextureScroll: (scrollZ) => {
      tx.albedo.offset.y = scrollZ / 18;
      tx.roughness.offset.y = scrollZ / 18;
      tx.asphaltNormal.offset.y = scrollZ / 3.2;
      tx.concreteAlbedo.offset.y = scrollZ / 12;
      tx.concreteNormal.offset.y = scrollZ / 4;
      tx.shoulderAlbedo.offset.y = scrollZ / 8;
      tx.vergeAlbedo.offset.y = scrollZ / 10;
      tx.fieldAlbedo.offset.y = scrollZ / 260;
      tx.paintWhite.offset.y = scrollZ / 9;
      tx.paintYellow.offset.y = scrollZ / 9;
      tx.laneWear.offset.y = scrollZ / 28;
    },
    dispose: () => {
      disposeStatic();
      [
        dashGeo, catGeo, barrierGeo, chevGeo, railGeo, postGeo, railReflectorGeo, poleGeo, armGeo,
        headGeo, lensGeo, poolGeo, streakGeo, kmGeo, delineatorGeo, delineatorReflectorGeo,
        rumbleGeo, signPoleGeo, speedGeo, terrainGeo,
      ].forEach((g) => g.dispose());
      [
        roadMat, shoulderMat, vergeMat, medianMat, lineMat, dashMat, yellowMat, wearMat, barrierMat,
        railMat, postMat, catAmberMat, catWhiteMat, chevronMat, poleMat, lampHeadMat, lampLensMat,
        kmMat, delineatorMat, reflectorRedMat, rumbleMat, poolMat, streakMat, haloMat, terrainMat,
        speedMat, depthMaterial,
      ].forEach((m) => m.dispose());
    },
  };
}
