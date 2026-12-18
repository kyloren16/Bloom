import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoadTextureSet } from './proceduralTextures';
import { createSmokeMaterial, createWireMaterial, createWorldDepthMaterial } from './shaders';
import { RoadLayout, computeRoadLayout, wrapZ } from './worldLayout';

export interface RoadsideSystem {
  group: THREE.Group;
  configure: (layout: RoadLayout) => void;
  update: (scrollZ: number, timeS: number) => void;
  setSmog: (smogWarmth: number, dayFactor: number, isNight: boolean) => void;
  dispose: () => void;
}

const TREE_N = 76;
const TREE_SP = 13;
const BUSH_N = 130;
const BUSH_SP = 8;
const GRASS_N = 420;
const GRASS_SPAN = 1020;
const FAR_N = 110;
const FAR_SP = 14;
const POLE_N = 48;
const POLE_SP = 40;
const FENCE_POST_N = 180;
const FENCE_POST_SP = 6;
const KILN_SPAN = 1200;
const SMOKE_PER_KILN = 80;

const hash = (i: number, salt = 0) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

function crossCards(planes: number): THREE.BufferGeometry {
  const geos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < planes; i++) {
    const g = new THREE.PlaneGeometry(1, 1);
    g.translate(0, 0.5, 0);
    g.rotateY((i * Math.PI) / planes);
    geos.push(g);
  }
  return mergeGeometries(geos)!;
}

function beamGeometry(a: THREE.Vector3, b: THREE.Vector3, r: number): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r, r, len, 5);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return g;
}

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function createRoadsideSystem(tx: RoadTextureSet): RoadsideSystem {
  const group = new THREE.Group();
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const depthMaterial = createWorldDepthMaterial();
  const foliageDepth = createWorldDepthMaterial(tx.foliage, 0.32);
  let layout: RoadLayout = computeRoadLayout(6, true);

  const concreteTex = tx.concreteAlbedo.clone();
  concreteTex.repeat.set(4, 1);
  concreteTex.needsUpdate = true;
  const concreteMat = new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.92 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x646a72, roughness: 0.48, metalness: 0.72 });
  const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x3d4249, roughness: 0.58, metalness: 0.65 });

  // ── Trees: alpha foliage cards over tapered trunks and real branch structure
  const canopyGeo = crossCards(4);
  const canopyMat = new THREE.MeshStandardMaterial({
    map: tx.foliage, alphaTest: 0.32, side: THREE.DoubleSide, roughness: 1,
  });
  const trunkGeo = new THREE.CylinderGeometry(0.11, 0.24, 1, 8);
  trunkGeo.translate(0, 0.5, 0);
  const branchGeo = new THREE.CylinderGeometry(0.025, 0.055, 1, 5);
  branchGeo.translate(0, 0.5, 0);
  const barkMat = new THREE.MeshStandardMaterial({ map: tx.bark, roughness: 1 });
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, TREE_N * 2);
  const trunks = new THREE.InstancedMesh(trunkGeo, barkMat, TREE_N * 2);
  const branches = new THREE.InstancedMesh(branchGeo, barkMat, TREE_N * 2 * 3);
  [canopies, trunks, branches].forEach((mesh) => {
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  });
  canopies.customDepthMaterial = foliageDepth;
  trunks.customDepthMaterial = depthMaterial;
  branches.customDepthMaterial = depthMaterial;
  const tints = ['#ffffff', '#dfe8d2', '#cbd8bd', '#e8e0c8', '#b8c8ae', '#d8d2b8'];
  for (let i = 0; i < TREE_N * 2; i++) {
    color.set(tints[i % tints.length]);
    canopies.setColorAt(i, color);
  }
  canopies.instanceColor!.needsUpdate = true;

  const bushes = new THREE.InstancedMesh(canopyGeo, canopyMat, BUSH_N * 2);
  bushes.frustumCulled = false;
  bushes.castShadow = true;
  bushes.customDepthMaterial = foliageDepth;
  for (let i = 0; i < BUSH_N * 2; i++) {
    color.set(tints[(i + 2) % tints.length]);
    bushes.setColorAt(i, color);
  }
  bushes.instanceColor!.needsUpdate = true;
  group.add(bushes);

  const grassGeo = crossCards(2);
  const grassMat = new THREE.MeshStandardMaterial({
    map: tx.grass, alphaTest: 0.22, side: THREE.DoubleSide, roughness: 1,
  });
  const grass = new THREE.InstancedMesh(grassGeo, grassMat, GRASS_N * 2);
  grass.frustumCulled = false;
  group.add(grass);

  const farMat = new THREE.MeshStandardMaterial({
    map: tx.foliage, color: 0x93a08a, alphaTest: 0.28, side: THREE.DoubleSide, roughness: 1,
  });
  const far = new THREE.InstancedMesh(canopyGeo, farMat, FAR_N * 2);
  far.frustumCulled = false;
  group.add(far);

  // ── Boundary fencing: chain-link mesh on concrete posts
  const fenceGeo = new THREE.PlaneGeometry(1800, 1.7, 360, 1);
  fenceGeo.rotateY(Math.PI / 2);
  fenceGeo.translate(0, 0.88, 0);
  const fenceUv = fenceGeo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < fenceUv.count; i++) fenceUv.setXY(i, fenceUv.getX(i) * 1800, fenceUv.getY(i) * 1.7);
  const fenceMat = new THREE.MeshStandardMaterial({
    map: tx.chainlink, transparent: true, alphaTest: 0.08, side: THREE.DoubleSide,
    color: 0xb4bcc4, roughness: 0.45, metalness: 0.65,
  });
  const fences = [0, 1].map(() => {
    const mesh = new THREE.Mesh(fenceGeo, fenceMat);
    mesh.position.z = -860;
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  });
  const fencePostGeo = new THREE.BoxGeometry(0.11, 1.85, 0.11);
  const fencePosts = new THREE.InstancedMesh(fencePostGeo, concreteMat, FENCE_POST_N * 2);
  fencePosts.frustumCulled = false;
  fencePosts.castShadow = true;
  fencePosts.customDepthMaterial = depthMaterial;
  group.add(fencePosts);

  // ── Utility poles with segmented, sagging conductors
  const poleGeo = new THREE.CylinderGeometry(0.12, 0.19, 9.4, 9);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x7c7a74, roughness: 0.92 });
  const armGeo = new THREE.BoxGeometry(3.2, 0.12, 0.12);
  const insulatorGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.22, 7);
  const insulatorMat = new THREE.MeshStandardMaterial({ color: 0x2f4b57, roughness: 0.25 });
  const poles = new THREE.InstancedMesh(poleGeo, poleMat, POLE_N);
  const arms = new THREE.InstancedMesh(armGeo, poleMat, POLE_N);
  const insulators = new THREE.InstancedMesh(insulatorGeo, insulatorMat, POLE_N * 3);
  [poles, arms, insulators].forEach((mesh) => {
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.customDepthMaterial = depthMaterial;
    group.add(mesh);
  });

  const wirePositions: number[] = [];
  const wireAlong: number[] = [];
  const wireBase: number[] = [];
  const wireLen: number[] = [];
  const WIRE_SEGMENTS = 10;
  for (let i = 0; i < POLE_N; i++) {
    const zi = -i * POLE_SP;
    [-1.35, 0, 1.35].forEach((x) => {
      for (let s = 0; s < WIRE_SEGMENTS; s++) {
        [s / WIRE_SEGMENTS, (s + 1) / WIRE_SEGMENTS].forEach((t) => {
          wirePositions.push(x, 8.35, zi);
          wireBase.push(x, 8.35, zi);
          wireAlong.push(t);
          wireLen.push(POLE_SP);
        });
      }
    });
  }
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wirePositions, 3));
  wireGeo.setAttribute('aBase', new THREE.Float32BufferAttribute(wireBase, 3));
  wireGeo.setAttribute('aAlong', new THREE.Float32BufferAttribute(wireAlong, 1));
  wireGeo.setAttribute('aLen', new THREE.Float32BufferAttribute(wireLen, 1));
  const wireMat = createWireMaterial();
  wireMat.uniforms.uSpan.value = POLE_N * POLE_SP;
  const wires = new THREE.LineSegments(wireGeo, wireMat);
  wires.frustumCulled = false;
  group.add(wires);

  // ── Transmission towers: merged lattice geometry, one draw call each
  const towerGeos: THREE.BufferGeometry[] = [];
  const levels = [0, 8, 16, 24, 34];
  const halfAt = (y: number) => 5.2 - (y / 34) * 3.6;
  const corners = (y: number) => {
    const h = halfAt(y);
    return [v3(-h, y, -h), v3(h, y, -h), v3(h, y, h), v3(-h, y, h)];
  };
  levels.forEach((y, li) => {
    const c = corners(y);
    for (let i = 0; i < 4; i++) towerGeos.push(beamGeometry(c[i], c[(i + 1) % 4], 0.09));
    if (li < levels.length - 1) {
      const n = corners(levels[li + 1]);
      for (let i = 0; i < 4; i++) {
        towerGeos.push(beamGeometry(c[i], n[i], 0.14));
        towerGeos.push(beamGeometry(c[i], n[(i + 1) % 4], 0.07));
        towerGeos.push(beamGeometry(c[(i + 1) % 4], n[i], 0.07));
      }
    }
  });
  towerGeos.push(beamGeometry(v3(0, 34, 0), v3(0, 47, 0), 0.16));
  [[38, 12], [42.5, 10], [46.5, 8]].forEach(([y, half]) => {
    towerGeos.push(beamGeometry(v3(-half, y, 0), v3(half, y, 0), 0.11));
    towerGeos.push(beamGeometry(v3(-half, y, 0), v3(0, y - 3.2, 0), 0.07));
    towerGeos.push(beamGeometry(v3(half, y, 0), v3(0, y - 3.2, 0), 0.07));
    [-half + 0.6, half - 0.6].forEach((x) => {
      towerGeos.push(beamGeometry(v3(x, y, 0), v3(x, y - 2.6, 0), 0.09));
    });
  });
  const towerGeo = mergeGeometries(towerGeos)!;
  towerGeos.forEach((g) => g.dispose());
  const towerDefs = [
    { x: 118, z0: -260 },
    { x: 118, z0: -1160 },
    { x: -138, z0: -720 },
    { x: -138, z0: -1620 },
  ];
  const towers = towerDefs.map((def) => {
    const mesh = new THREE.Mesh(towerGeo, darkSteelMat);
    mesh.position.set(def.x, 0, def.z0);
    mesh.castShadow = true;
    mesh.customDepthMaterial = depthMaterial;
    group.add(mesh);
    return mesh;
  });

  // ── Brick kilns with smoke plumes
  const brickMat = new THREE.MeshStandardMaterial({ map: tx.brick, roughness: 0.96 });
  const chimneyGeo = new THREE.CylinderGeometry(1.35, 2.0, 39, 16, 1, true);
  const kilnBodyGeo = new THREE.BoxGeometry(20, 6.5, 28);
  const kilnCapGeo = new THREE.CylinderGeometry(1.7, 1.7, 0.7, 16);
  const kilnDefs = [
    { x: -72, z0: -420 },
    { x: 86, z0: -980 },
  ];
  const kilns = kilnDefs.map((k) => {
    const g = new THREE.Group();
    const chimney = new THREE.Mesh(chimneyGeo, brickMat);
    chimney.position.y = 19.5;
    const body = new THREE.Mesh(kilnBodyGeo, brickMat);
    body.position.y = 3.25;
    const cap = new THREE.Mesh(kilnCapGeo, darkSteelMat);
    cap.position.y = 39.2;
    [chimney, body, cap].forEach((mesh) => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = depthMaterial;
    });
    g.add(chimney, body, cap);
    g.position.set(k.x, 0, k.z0);
    group.add(g);
    return g;
  });
  const smokeCount = SMOKE_PER_KILN * kilnDefs.length;
  const smokePos = new Float32Array(smokeCount * 3);
  const smokeSeed = new Float32Array(smokeCount);
  kilnDefs.forEach((k, ki) => {
    for (let i = 0; i < SMOKE_PER_KILN; i++) {
      const idx = ki * SMOKE_PER_KILN + i;
      smokePos[idx * 3] = k.x + (hash(idx, 1) - 0.5) * 2.2;
      smokePos[idx * 3 + 1] = 38;
      smokePos[idx * 3 + 2] = k.z0 + (hash(idx, 2) - 0.5) * 3;
      smokeSeed[idx] = hash(idx, 3);
    }
  });
  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePos.slice(), 3));
  smokeGeo.setAttribute('aBase', new THREE.BufferAttribute(smokePos, 3));
  smokeGeo.setAttribute('aSeed', new THREE.BufferAttribute(smokeSeed, 1));
  const smokeMat = createSmokeMaterial(tx.smoke);
  smokeMat.uniforms.uSpan.value = KILN_SPAN;
  const smoke = new THREE.Points(smokeGeo, smokeMat);
  smoke.frustumCulled = false;
  group.add(smoke);

  // ── Village clusters, billboards and overpasses
  const buildingMat = new THREE.MeshStandardMaterial({ map: tx.building, roughness: 0.94 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x6d6258, roughness: 0.96 });
  const tankMat = new THREE.MeshStandardMaterial({ color: 0x202226, roughness: 0.72 });
  const buildingGeos: THREE.BufferGeometry[] = [];
  const villageDefs = [
    { x: 72, z0: -360, flip: 1 },
    { x: -84, z0: -900, flip: -1 },
    { x: 96, z0: -1420, flip: 1 },
  ];
  const villages = villageDefs.map((def, vi) => {
    const g = new THREE.Group();
    for (let i = 0; i < 7; i++) {
      const w = 9 + hash(vi * 20 + i, 4) * 10;
      const hgt = 4.5 + hash(vi * 20 + i, 5) * 6.5;
      const d = 8 + hash(vi * 20 + i, 6) * 7;
      const geo = new THREE.BoxGeometry(w, hgt, d);
      buildingGeos.push(geo);
      const building = new THREE.Mesh(geo, buildingMat);
      building.position.set((hash(i, 7) - 0.5) * 42, hgt / 2, (hash(i, 8) - 0.5) * 54);
      building.rotation.y = (hash(i, 9) - 0.5) * 0.5;
      building.castShadow = true;
      building.customDepthMaterial = depthMaterial;
      const roofGeo = new THREE.BoxGeometry(w + 0.5, 0.35, d + 0.5);
      buildingGeos.push(roofGeo);
      const roof = new THREE.Mesh(roofGeo, roofMat);
      roof.position.copy(building.position);
      roof.position.y = hgt + 0.18;
      roof.rotation.y = building.rotation.y;
      g.add(building, roof);
      if (i % 2 === 0) {
        const tankGeo = new THREE.CylinderGeometry(1.1, 1.1, 1.5, 12);
        buildingGeos.push(tankGeo);
        const tank = new THREE.Mesh(tankGeo, tankMat);
        tank.position.set(building.position.x + 2.5, hgt + 1.1, building.position.z + 1.5);
        g.add(tank);
      }
    }
    g.position.set(def.x, 0, def.z0);
    group.add(g);
    return g;
  });

  const billboardMat = new THREE.MeshStandardMaterial({ map: tx.billboard, roughness: 0.62 });
  const billboardGeo = new THREE.PlaneGeometry(15, 5.6);
  const billboardBackGeo = new THREE.BoxGeometry(15.3, 5.9, 0.28);
  const billboardPoleGeo = new THREE.CylinderGeometry(0.22, 0.3, 8.5, 10);
  const billboardDefs = [
    { x: 34, z0: -300, ry: -0.12 },
    { x: -40, z0: -820, ry: 0.1 },
    { x: 38, z0: -1320, ry: -0.08 },
  ];
  const billboards = billboardDefs.map((def) => {
    const g = new THREE.Group();
    const back = new THREE.Mesh(billboardBackGeo, darkSteelMat);
    back.position.y = 9.6;
    const face = new THREE.Mesh(billboardGeo, billboardMat);
    face.position.set(0, 9.6, 0.17);
    [-4.5, 4.5].forEach((x) => {
      const pole = new THREE.Mesh(billboardPoleGeo, steelMat);
      pole.position.set(x, 4.25, -0.3);
      pole.castShadow = true;
      pole.customDepthMaterial = depthMaterial;
      g.add(pole);
    });
    [back, face].forEach((mesh) => {
      mesh.castShadow = true;
      mesh.customDepthMaterial = depthMaterial;
    });
    g.add(back, face);
    g.position.set(def.x, 0, def.z0);
    g.rotation.y = def.ry;
    group.add(g);
    return g;
  });

  const overpassGeos: THREE.BufferGeometry[] = [];
  const makeOverpass = () => {
    const g = new THREE.Group();
    const addBox = (w: number, hgt: number, d: number, x: number, y: number, z: number, mat = concreteMat) => {
      const geo = new THREE.BoxGeometry(w, hgt, d);
      overpassGeos.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = depthMaterial;
      g.add(mesh);
      return mesh;
    };
    addBox(82, 1.05, 9.5, 0, 6.55, 0);
    [-3.8, -1.9, 0, 1.9, 3.8].forEach((z) => addBox(82, 0.78, 0.46, 0, 5.72, z, darkSteelMat));
    [-4.55, 4.55].forEach((z) => {
      addBox(82, 1.15, 0.36, 0, 7.62, z);
      addBox(82, 0.12, 0.12, 0, 8.35, z, steelMat);
    });
    [-27, 27].forEach((x) => {
      addBox(3.2, 1.1, 8.6, x, 5.55, 0);
      [-2.9, 2.9].forEach((z) => {
        const geo = new THREE.CylinderGeometry(1.05, 1.25, 5.4, 14);
        overpassGeos.push(geo);
        const pier = new THREE.Mesh(geo, concreteMat);
        pier.position.set(x, 2.7, z);
        pier.castShadow = true;
        pier.customDepthMaterial = depthMaterial;
        g.add(pier);
      });
    });
    [-42, 42].forEach((x) => addBox(7, 6.4, 11, x, 3.2, 0));
    group.add(g);
    return g;
  };
  const overpasses = [makeOverpass(), makeOverpass()];

  // ── Sign gantries with a proper truss and two panels
  const trussGeos: THREE.BufferGeometry[] = [];
  [-18.5, 18.5].forEach((x) => {
    trussGeos.push(beamGeometry(v3(x, 0, -0.42), v3(x, 9.7, -0.42), 0.13));
    trussGeos.push(beamGeometry(v3(x, 0, 0.42), v3(x, 9.7, 0.42), 0.13));
    for (let y = 0; y < 9; y += 1.8) {
      trussGeos.push(beamGeometry(v3(x, y, -0.42), v3(x, y + 1.8, 0.42), 0.06));
      trussGeos.push(beamGeometry(v3(x, y, 0.42), v3(x, y + 1.8, -0.42), 0.06));
    }
  });
  [-0.42, 0.42].forEach((z) => {
    trussGeos.push(beamGeometry(v3(-18.5, 9.7, z), v3(18.5, 9.7, z), 0.11));
    trussGeos.push(beamGeometry(v3(-18.5, 8.35, z), v3(18.5, 8.35, z), 0.11));
    for (let x = -18.5; x < 18.5; x += 3.08) {
      trussGeos.push(beamGeometry(v3(x, 8.35, z), v3(x + 3.08, 9.7, z), 0.06));
      trussGeos.push(beamGeometry(v3(x, 9.7, z), v3(x + 3.08, 8.35, z), 0.06));
    }
  });
  const trussGeo = mergeGeometries(trussGeos)!;
  trussGeos.forEach((g) => g.dispose());
  const signGreenMat = new THREE.MeshStandardMaterial({ map: tx.signGreen, roughness: 0.5 });
  const signBlueMat = new THREE.MeshStandardMaterial({ map: tx.signBlue, roughness: 0.5 });
  const signGeo = new THREE.PlaneGeometry(10.5, 4.3);
  const signBlueGeo = new THREE.PlaneGeometry(7.4, 3.7);
  const signBackGeo = new THREE.BoxGeometry(10.8, 4.6, 0.16);
  const signBlueBackGeo = new THREE.BoxGeometry(7.7, 4.0, 0.16);
  const gantries = [0, 1].map(() => {
    const g = new THREE.Group();
    const truss = new THREE.Mesh(trussGeo, steelMat);
    const back = new THREE.Mesh(signBackGeo, darkSteelMat);
    back.position.set(-5.2, 6.15, 0.35);
    const face = new THREE.Mesh(signGeo, signGreenMat);
    face.position.set(-5.2, 6.15, 0.46);
    const blueBack = new THREE.Mesh(signBlueBackGeo, darkSteelMat);
    blueBack.position.set(7.2, 6.3, 0.35);
    const blue = new THREE.Mesh(signBlueGeo, signBlueMat);
    blue.position.set(7.2, 6.3, 0.46);
    [truss, back, face, blueBack, blue].forEach((mesh) => {
      mesh.castShadow = true;
      mesh.customDepthMaterial = depthMaterial;
      g.add(mesh);
    });
    group.add(g);
    return g;
  });

  const rightBase = () => layout.xR;
  const leftBase = () => (layout.divided ? layout.oppOuterX : layout.xL);

  // Precompute static rotation+scale (3x3) and offsets once so per-frame updates do zero trig/Euler math.
  interface CachedRS {
    z0: number;
    xOff: number;
    y: number;
    m: Float32Array; // 9 floats: upper-left 3x3 of column-major Matrix4
  }
  const bakeRS = (z0: number, xOff: number, y: number, rx: number, ry: number, rz: number, sx: number, sy: number, sz: number): CachedRS => {
    dummy.position.set(0, 0, 0);
    dummy.rotation.set(rx, ry, rz);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    const e = dummy.matrix.elements;
    return { z0, xOff, y, m: new Float32Array([e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]]) };
  };
  const writeCached = (mesh: THREE.InstancedMesh, index: number, c: CachedRS, x: number, z: number) => {
    const arr = mesh.instanceMatrix.array as Float32Array;
    const o = index * 16;
    const m = c.m;
    arr[o] = m[0]; arr[o + 1] = m[1]; arr[o + 2] = m[2]; arr[o + 3] = 0;
    arr[o + 4] = m[3]; arr[o + 5] = m[4]; arr[o + 6] = m[5]; arr[o + 7] = 0;
    arr[o + 8] = m[6]; arr[o + 9] = m[7]; arr[o + 10] = m[8]; arr[o + 11] = 0;
    arr[o + 12] = x; arr[o + 13] = c.y; arr[o + 14] = z; arr[o + 15] = 1;
  };
  const writeTranslate = (mesh: THREE.InstancedMesh, index: number, x: number, y: number, z: number) => {
    const arr = mesh.instanceMatrix.array as Float32Array;
    const o = index * 16;
    arr[o] = 1; arr[o + 1] = 0; arr[o + 2] = 0; arr[o + 3] = 0;
    arr[o + 4] = 0; arr[o + 5] = 1; arr[o + 6] = 0; arr[o + 7] = 0;
    arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = 1; arr[o + 11] = 0;
    arr[o + 12] = x; arr[o + 13] = y; arr[o + 14] = z; arr[o + 15] = 1;
  };

  const trunkCache: CachedRS[] = [];
  const canopyCache: CachedRS[] = [];
  const branchCache: CachedRS[] = [];
  const bushCache: CachedRS[] = [];
  const grassCache: CachedRS[] = [];
  const farCache: CachedRS[] = [];

  for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
    const side = sideIndex === 0 ? 1 : -1;
    for (let i = 0; i < TREE_N; i++) {
      const z0 = i * TREE_SP + sideIndex * 6.5 + hash(i, sideIndex) * 5;
      const xOff = side * hash(i, sideIndex + 10) * 13;
      const species = (i + sideIndex * 3) % 9;
      const trunkH = species === 0 ? 6.5 + hash(i, 11) * 2 : 3.4 + hash(i, 11) * 2.2;
      const canopyW = species === 0 ? 3.2 + hash(i, 12) * 1.2 : species === 1 ? 8.5 + hash(i, 12) * 3 : 6 + hash(i, 12) * 3.2;
      const canopyH = species === 0 ? 9 + hash(i, 13) * 3 : species === 1 ? 3.6 + hash(i, 13) * 1.2 : 5.2 + hash(i, 13) * 2.4;
      trunkCache.push(bakeRS(z0, xOff, -0.05, (hash(i, 14) - 0.5) * 0.06, hash(i, 15) * Math.PI, (hash(i, 16) - 0.5) * 0.06, 1, trunkH, 1));
      canopyCache.push(bakeRS(z0, xOff, trunkH * 0.58, 0, hash(i, 17) * Math.PI, 0, canopyW, canopyH, canopyW));
      for (let b = 0; b < 3; b++) {
        branchCache.push(bakeRS(z0, xOff, trunkH * (0.72 + b * 0.09), 0.55 + hash(i + b, 18) * 0.5, hash(i + b * 7, 19) * Math.PI * 2, 0.2, 1, 1.6 + hash(i + b, 20) * 1.6, 1));
      }
    }
    for (let i = 0; i < BUSH_N; i++) {
      const s = 1.2 + hash(i, 23) * 1.9;
      bushCache.push(bakeRS(i * BUSH_SP + hash(i, 21 + sideIndex) * 5, side * hash(i, 22 + sideIndex) * 7, -0.05, 0, hash(i, 24) * Math.PI, 0, s * 1.5, s, s * 1.5));
    }
    for (let i = 0; i < GRASS_N; i++) {
      const s = (0.78 + hash(i, 27) * 1.05);
      grassCache.push(bakeRS((i / GRASS_N) * GRASS_SPAN + hash(i, 25 + sideIndex) * 3, side * Math.pow(hash(i, 26 + sideIndex), 1.5) * 11, -0.06, 0, hash(i, 28) * Math.PI, 0, s, s * (0.75 + hash(i, 29) * 0.55), s));
    }
    for (let i = 0; i < FAR_N; i++) {
      const w = 17 + hash(i, 32) * 18;
      farCache.push(bakeRS(i * FAR_SP + hash(i, 30 + sideIndex) * 8, side * (125 + hash(i, 31 + sideIndex) * 165), -0.1, 0, hash(i, 33) * Math.PI, 0, w, 9 + hash(i, 34) * 8, w));
    }
  }

  let layoutDirty = true;
  let lastScrollZ = -1e9;

  const configure = (next: RoadLayout) => {
    layout = next;
    layoutDirty = true;
    fences[0].position.x = rightBase() + 7.2;
    fences[1].position.x = leftBase() - 7.2;
    wires.position.x = rightBase() + 8.8;
    const roadCenter = (rightBase() + leftBase()) / 2;
    for (let i = 0; i < gantries.length; i++) gantries[i].position.x = roadCenter;
    for (let i = 0; i < overpasses.length; i++) overpasses[i].position.x = roadCenter;
  };
  configure(layout);

  const update = (scrollZ: number, timeS: number) => {
    if (layoutDirty || Math.abs(scrollZ - lastScrollZ) > 0.002) {
      layoutDirty = false;
      lastScrollZ = scrollZ;
      const rBase = rightBase();
      const lBase = leftBase();

      for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
        const side = sideIndex === 0 ? 1 : -1;
        const treeBase = side === 1 ? rBase + 11 : lBase - 11;
        for (let i = 0; i < TREE_N; i++) {
          const index = sideIndex * TREE_N + i;
          const c = trunkCache[index];
          const z = wrapZ(c.z0, scrollZ, TREE_N * TREE_SP);
          const x = treeBase + c.xOff;
          writeCached(trunks, index, c, x, z);
          writeCached(canopies, index, canopyCache[index], x, z);
          const b0 = index * 3;
          writeCached(branches, b0, branchCache[b0], x, z);
          writeCached(branches, b0 + 1, branchCache[b0 + 1], x, z);
          writeCached(branches, b0 + 2, branchCache[b0 + 2], x, z);
        }
        const bushBase = side === 1 ? rBase + 5.2 : lBase - 5.2;
        for (let i = 0; i < BUSH_N; i++) {
          const index = sideIndex * BUSH_N + i;
          const c = bushCache[index];
          writeCached(bushes, index, c, bushBase + c.xOff, wrapZ(c.z0, scrollZ, BUSH_N * BUSH_SP));
        }
        const grassBase = side === 1 ? rBase + 3.2 : lBase - 3.2;
        for (let i = 0; i < GRASS_N; i++) {
          const index = sideIndex * GRASS_N + i;
          const c = grassCache[index];
          writeCached(grass, index, c, grassBase + c.xOff, wrapZ(c.z0, scrollZ, GRASS_SPAN));
        }
        for (let i = 0; i < FAR_N; i++) {
          const index = sideIndex * FAR_N + i;
          const c = farCache[index];
          writeCached(far, index, c, c.xOff, wrapZ(c.z0, scrollZ, FAR_N * FAR_SP));
        }
        const fenceX = side === 1 ? rBase + 7.2 : lBase - 7.2;
        for (let i = 0; i < FENCE_POST_N; i++) {
          writeTranslate(fencePosts, sideIndex * FENCE_POST_N + i, fenceX, 0.92, wrapZ(i * FENCE_POST_SP, scrollZ, FENCE_POST_N * FENCE_POST_SP));
        }
      }
      canopies.instanceMatrix.needsUpdate = true;
      trunks.instanceMatrix.needsUpdate = true;
      branches.instanceMatrix.needsUpdate = true;
      bushes.instanceMatrix.needsUpdate = true;
      grass.instanceMatrix.needsUpdate = true;
      far.instanceMatrix.needsUpdate = true;
      fencePosts.instanceMatrix.needsUpdate = true;

      const poleX = rBase + 8.8;
      wires.position.x = poleX;
      for (let i = 0; i < POLE_N; i++) {
        const z = wrapZ(-i * POLE_SP, scrollZ, POLE_N * POLE_SP);
        writeTranslate(poles, i, poleX, 4.7, z);
        writeTranslate(arms, i, poleX, 8.42, z);
        writeTranslate(insulators, i * 3, poleX - 1.35, 8.58, z);
        writeTranslate(insulators, i * 3 + 1, poleX, 8.58, z);
        writeTranslate(insulators, i * 3 + 2, poleX + 1.35, 8.58, z);
      }
      poles.instanceMatrix.needsUpdate = true;
      arms.instanceMatrix.needsUpdate = true;
      insulators.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < kilns.length; i++) kilns[i].position.z = wrapZ(kilnDefs[i].z0, scrollZ, KILN_SPAN);
      for (let i = 0; i < towers.length; i++) towers[i].position.z = wrapZ(towerDefs[i].z0, scrollZ, 1800);
      for (let i = 0; i < villages.length; i++) villages[i].position.z = wrapZ(villageDefs[i].z0, scrollZ, 1600);
      for (let i = 0; i < billboards.length; i++) billboards[i].position.z = wrapZ(billboardDefs[i].z0, scrollZ, 1500);
      for (let i = 0; i < overpasses.length; i++) overpasses[i].position.z = wrapZ(-560 - i * 900, scrollZ, 1800);
      for (let i = 0; i < gantries.length; i++) gantries[i].position.z = wrapZ(-150 - i * 900, scrollZ, 1800);
      wireMat.uniforms.uScroll.value = scrollZ;
      smokeMat.uniforms.uScroll.value = scrollZ;
    }

    smokeMat.uniforms.uTime.value = timeS;
  };

  return {
    group,
    configure,
    update,
    setSmog: (smogWarmth, dayFactor, isNight) => {
      const lum = 0.32 + dayFactor * 0.62;
      smokeMat.uniforms.uColor.value
        .setRGB(0.55 + smogWarmth * 0.25, 0.5 + smogWarmth * 0.12, 0.44 - smogWarmth * 0.05)
        .multiplyScalar(lum);
      smokeMat.uniforms.uSize.value = isNight ? 27 : 23;
      farMat.color.set(isNight ? 0x4a5548 : 0x93a08a);
      wireMat.uniforms.uColor.value.set(isNight ? 0x050506 : 0x111214);
    },
    dispose: () => {
      [
        canopyGeo, trunkGeo, branchGeo, grassGeo, fenceGeo, fencePostGeo, poleGeo, armGeo,
        insulatorGeo, wireGeo, towerGeo, chimneyGeo, kilnBodyGeo, kilnCapGeo, smokeGeo,
        billboardGeo, billboardBackGeo, billboardPoleGeo, trussGeo, signGeo, signBlueGeo,
        signBackGeo, signBlueBackGeo, ...buildingGeos, ...overpassGeos,
      ].forEach((g) => g.dispose());
      [
        canopyMat, barkMat, grassMat, farMat, fenceMat, poleMat, insulatorMat, wireMat, brickMat,
        smokeMat, buildingMat, roofMat, tankMat, billboardMat, concreteMat, steelMat, darkSteelMat,
        signGreenMat, signBlueMat, depthMaterial, foliageDepth,
      ].forEach((m) => m.dispose());
      concreteTex.dispose();
    },
  };
}
