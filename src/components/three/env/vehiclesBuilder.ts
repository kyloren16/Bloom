import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { HeadlightMode } from '@/types';
export type LeadHazardType = 'car' | 'parked_truck' | 'unlit_truck';
import { RoadTextureSet } from './proceduralTextures';
import { createBackscatterMaterial, createHighBeamWallMaterial, createWorldDepthMaterial } from './shaders';
import { RoadLayout } from './worldLayout';

type VehicleKind = 'sedan' | 'hatchback' | 'suv' | 'truck' | 'bus';

interface VehicleRig {
  group: THREE.Group;
  kind: VehicleKind;
  rearZ: number;
  frontZ: number;
  wheels: THREE.Mesh[];
  headlightSprites: THREE.Sprite[];
  taillightSprites: THREE.Sprite[];
  headlightMat: THREE.SpriteMaterial;
  taillightMat: THREE.SpriteMaterial;
  ledMat: THREE.MeshStandardMaterial;
  headlampMat: THREE.MeshStandardMaterial;
  reflectionMats: THREE.MeshBasicMaterial[];
  poolMat: THREE.MeshBasicMaterial;
}

interface Section {
  z: number;
  w: number;
  bottom: number;
  top: number;
  shoulder: number;
}

/** Smooth vehicle body from longitudinal sections and rounded cross-sections. */
function bodyGeometry(sections: Section[]): THREE.BufferGeometry {
  const rings = sections.map((s) => {
    const half: [number, number][] = [
      [0, s.bottom],
      [0.58 * s.w, s.bottom],
      [0.88 * s.w, s.bottom + 0.07],
      [s.w, s.bottom + 0.25],
      [0.99 * s.w, s.shoulder],
      [0.88 * s.w, s.top - 0.07],
      [0.58 * s.w, s.top],
      [0, s.top],
    ];
    return [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y] as [number, number])];
  });
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  sections.forEach((section, si) => {
    rings[si].forEach(([x, y], pi) => {
      positions.push(x, y, section.z);
      uvs.push(pi / (rings[si].length - 1), (section.z + 2.4) / 4.8);
    });
  });
  const ringSize = rings[0].length;
  for (let si = 0; si < sections.length - 1; si++) {
    for (let pi = 0; pi < ringSize; pi++) {
      const a = si * ringSize + pi;
      const b = si * ringSize + ((pi + 1) % ringSize);
      const c = (si + 1) * ringSize + pi;
      const d = (si + 1) * ringSize + ((pi + 1) % ringSize);
      indices.push(a, b, c, b, d, c);
    }
  }
  // End caps
  [0, sections.length - 1].forEach((si, capIndex) => {
    const section = sections[si];
    const center = positions.length / 3;
    positions.push(0, (section.bottom + section.top) / 2, section.z);
    uvs.push(0.5, capIndex);
    for (let pi = 0; pi < ringSize; pi++) {
      const a = si * ringSize + pi;
      const b = si * ringSize + ((pi + 1) % ringSize);
      if (capIndex === 0) indices.push(center, a, b);
      else indices.push(center, b, a);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

const hash = (i: number, salt = 0) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

function createVehicleFactory(tx: RoadTextureSet) {
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };
  const depthMaterial = track(createWorldDepthMaterial());

  const glassMat = track(new THREE.MeshPhysicalMaterial({
    color: 0x0d1319, metalness: 0.08, roughness: 0.055, clearcoat: 1, clearcoatRoughness: 0.035,
    envMapIntensity: 1.5,
  }));
  const trimMat = track(new THREE.MeshStandardMaterial({ color: 0x191b1e, roughness: 0.72 }));
  const chromeMat = track(new THREE.MeshStandardMaterial({ color: 0xc7ccd2, metalness: 0.95, roughness: 0.18 }));
  const tyreMat = track(new THREE.MeshStandardMaterial({ map: tx.tire, roughness: 0.94 }));
  const wheelFaceMat = track(new THREE.MeshStandardMaterial({ map: tx.wheelFace, roughness: 0.34, metalness: 0.55 }));
  const darkMat = track(new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.86 }));
  const plateWhiteMat = track(new THREE.MeshStandardMaterial({ map: tx.plateWhite, roughness: 0.38 }));
  const plateYellowMat = track(new THREE.MeshStandardMaterial({ map: tx.plateYellow, roughness: 0.42 }));
  const shadowMat = track(new THREE.MeshBasicMaterial({
    map: tx.contactShadow, transparent: true, opacity: 0.72, depthWrite: false,
  }));

  const sedanBody = track(bodyGeometry([
    { z: -2.28, w: 0.74, bottom: 0.32, top: 0.7, shoulder: 0.62 },
    { z: -2.08, w: 0.88, bottom: 0.19, top: 0.82, shoulder: 0.74 },
    { z: -1.55, w: 0.92, bottom: 0.15, top: 0.88, shoulder: 0.8 },
    { z: -0.7, w: 0.93, bottom: 0.14, top: 0.92, shoulder: 0.84 },
    { z: 0.25, w: 0.93, bottom: 0.14, top: 0.94, shoulder: 0.86 },
    { z: 1.2, w: 0.92, bottom: 0.15, top: 0.97, shoulder: 0.88 },
    { z: 1.92, w: 0.9, bottom: 0.18, top: 1.0, shoulder: 0.9 },
    { z: 2.2, w: 0.85, bottom: 0.28, top: 0.96, shoulder: 0.86 },
    { z: 2.28, w: 0.76, bottom: 0.42, top: 0.88, shoulder: 0.8 },
  ]));
  const sedanCabin = track(bodyGeometry([
    { z: -1.22, w: 0.72, bottom: 0.86, top: 0.96, shoulder: 0.92 },
    { z: -0.72, w: 0.8, bottom: 0.86, top: 1.34, shoulder: 1.12 },
    { z: -0.1, w: 0.82, bottom: 0.86, top: 1.45, shoulder: 1.18 },
    { z: 0.62, w: 0.81, bottom: 0.86, top: 1.43, shoulder: 1.17 },
    { z: 1.22, w: 0.77, bottom: 0.86, top: 1.18, shoulder: 1.05 },
    { z: 1.55, w: 0.7, bottom: 0.86, top: 0.99, shoulder: 0.94 },
  ]));
  const suvBody = track(bodyGeometry([
    { z: -2.32, w: 0.8, bottom: 0.36, top: 0.92, shoulder: 0.82 },
    { z: -2.08, w: 0.94, bottom: 0.22, top: 1.02, shoulder: 0.92 },
    { z: -1.2, w: 0.97, bottom: 0.18, top: 1.08, shoulder: 0.98 },
    { z: 0.4, w: 0.97, bottom: 0.18, top: 1.1, shoulder: 1.0 },
    { z: 1.8, w: 0.95, bottom: 0.2, top: 1.12, shoulder: 1.0 },
    { z: 2.28, w: 0.88, bottom: 0.32, top: 1.08, shoulder: 0.96 },
  ]));
  const suvCabin = track(bodyGeometry([
    { z: -1.25, w: 0.78, bottom: 1.02, top: 1.14, shoulder: 1.08 },
    { z: -0.7, w: 0.86, bottom: 1.02, top: 1.68, shoulder: 1.38 },
    { z: 0.2, w: 0.88, bottom: 1.02, top: 1.76, shoulder: 1.42 },
    { z: 1.5, w: 0.87, bottom: 1.02, top: 1.74, shoulder: 1.4 },
    { z: 2.05, w: 0.82, bottom: 1.02, top: 1.62, shoulder: 1.34 },
    { z: 2.24, w: 0.76, bottom: 1.02, top: 1.18, shoulder: 1.1 },
  ]));

  const tyreGeo = track(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 22));
  tyreGeo.rotateZ(Math.PI / 2);
  const truckTyreGeo = track(new THREE.CylinderGeometry(0.5, 0.5, 0.34, 20));
  truckTyreGeo.rotateZ(Math.PI / 2);
  const rimGeo = track(new THREE.CircleGeometry(0.215, 24));
  const truckRimGeo = track(new THREE.CircleGeometry(0.29, 24));
  const archGeo = track(new THREE.CircleGeometry(0.43, 24));
  const mirrorGeo = track(new RoundedBoxGeometry(0.17, 0.13, 0.2, 2, 0.04));
  const plateGeo = track(new THREE.PlaneGeometry(0.52, 0.12));
  const shadowGeo = track(new THREE.PlaneGeometry(1, 1));
  shadowGeo.rotateX(-Math.PI / 2);
  const streakGeo = track(new THREE.PlaneGeometry(0.58, 9));
  streakGeo.rotateX(-Math.PI / 2);
  const streakReverseGeo = track(streakGeo.clone());
  streakReverseGeo.rotateY(Math.PI);

  const mesh = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material | THREE.Material[],
    x = 0,
    y = 0,
    z = 0
  ) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    // Only bodies, cabins and wheels cast; trim would cost hundreds of
    // shadow draw calls across the traffic pool for no visible gain.
    m.castShadow = false;
    m.receiveShadow = true;
    m.customDepthMaterial = depthMaterial;
    parent.add(m);
    return m;
  };
  const box = (
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    rounded = 0
  ) => {
    const geo = track(rounded > 0 ? new RoundedBoxGeometry(w, h, d, 2, rounded) : new THREE.BoxGeometry(w, h, d));
    return mesh(parent, geo, mat, x, y, z);
  };

  const createVehicle = (kind: VehicleKind, color: number, unlit = false): VehicleRig => {
    const group = new THREE.Group();
    const paintMat = track(new THREE.MeshPhysicalMaterial({
      color, metalness: 0.52, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.07,
      envMapIntensity: 1.15,
    }));
    const ledMat = track(new THREE.MeshStandardMaterial({
      color: unlit ? 0x2a1c1c : 0xff2a2a,
      emissive: unlit ? 0x000000 : 0xff1e1e,
      emissiveIntensity: unlit ? 0 : 2.4,
      roughness: 0.18,
    }));
    const headlampMat = track(new THREE.MeshStandardMaterial({
      color: unlit ? 0x2c3034 : 0xeaf2ff,
      emissive: unlit ? 0x000000 : 0xdceaff,
      emissiveIntensity: unlit ? 0 : 3.2,
      roughness: 0.12,
    }));
    const headlightMat = track(new THREE.SpriteMaterial({
      map: tx.haloWhite, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, fog: false,
    }));
    const taillightMat = track(new THREE.SpriteMaterial({
      map: tx.haloRed, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, fog: false,
    }));
    const reflectionRed = track(new THREE.MeshBasicMaterial({
      map: tx.reflectionStreak, color: 0xff2a24, transparent: true, opacity: 0,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    const reflectionWhite = track(new THREE.MeshBasicMaterial({
      map: tx.reflectionStreak, color: 0xdceaff, transparent: true, opacity: 0,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    const poolMat = track(new THREE.MeshBasicMaterial({
      map: tx.lightPool, color: 0xdceaff, transparent: true, opacity: 0,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    const wheels: THREE.Mesh[] = [];
    const headlightSprites: THREE.Sprite[] = [];
    const taillightSprites: THREE.Sprite[] = [];
    let rearZ = 2.28;
    let frontZ = -2.28;

    const addWheel = (x: number, z: number, truck = false) => {
      const radius = truck ? 0.5 : 0.34;
      const wheel = mesh(group, truck ? truckTyreGeo : tyreGeo, tyreMat, x, radius, z);
      wheel.castShadow = true;
      const rim = new THREE.Mesh(truck ? truckRimGeo : rimGeo, wheelFaceMat);
      rim.position.set(x + Math.sign(x) * (truck ? 0.18 : 0.125), radius, z);
      rim.rotation.y = x > 0 ? Math.PI / 2 : -Math.PI / 2;
      group.add(rim);
      wheels.push(wheel);
      return wheel;
    };
    const addLights = (frontX: number, frontY: number, rearX: number, rearY: number) => {
      const poolGeo = track(new THREE.PlaneGeometry(5.4, 19));
      poolGeo.rotateX(-Math.PI / 2);
      const pool = new THREE.Mesh(poolGeo, poolMat);
      pool.position.set(0, 0.052, frontZ - 8.5);
      pool.renderOrder = 4;
      group.add(pool);
      [-frontX, frontX].forEach((x) => {
        const sprite = new THREE.Sprite(headlightMat);
        sprite.position.set(x, frontY, frontZ - 0.18);
        sprite.scale.set(1.5, 1.1, 1);
        group.add(sprite);
        headlightSprites.push(sprite);
        const streak = new THREE.Mesh(streakReverseGeo, reflectionWhite);
        streak.position.set(x, 0.055, frontZ - 4.5);
        streak.renderOrder = 5;
        group.add(streak);
      });
      [-rearX, rearX].forEach((x) => {
        const sprite = new THREE.Sprite(taillightMat);
        sprite.position.set(x, rearY, rearZ + 0.18);
        sprite.scale.set(1.4, 0.95, 1);
        sprite.visible = !unlit;
        group.add(sprite);
        taillightSprites.push(sprite);
        const streak = new THREE.Mesh(streakGeo, reflectionRed);
        streak.position.set(x, 0.055, rearZ + 4.5);
        streak.renderOrder = 5;
        group.add(streak);
      });
    };
    const addShadow = (w: number, l: number) => {
      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      shadow.scale.set(w, 1, l);
      shadow.position.y = 0.045;
      shadow.renderOrder = 1;
      group.add(shadow);
    };

    if (kind === 'sedan' || kind === 'hatchback' || kind === 'suv') {
      const suv = kind === 'suv';
      rearZ = suv ? 2.3 : 2.28;
      frontZ = suv ? -2.32 : -2.28;
      mesh(group, suv ? suvBody : sedanBody, paintMat).castShadow = true;
      mesh(group, suv ? suvCabin : sedanCabin, glassMat).castShadow = true;
      const roofY = suv ? 1.78 : 1.47;
      box(group, suv ? 1.42 : 1.3, 0.055, suv ? 2.2 : 1.55, paintMat, 0, roofY, suv ? 0.45 : 0.25, 0.025);
      if (suv) {
        [-0.62, 0.62].forEach((x) => box(group, 0.05, 0.05, 2.0, chromeMat, x, roofY + 0.07, 0.45, 0.02));
      }
      // Wheel arches, wheels, skirts, seams and handles.
      [-1, 1].forEach((side) => {
        [-1.38, 1.38].forEach((z) => {
          const arch = new THREE.Mesh(archGeo, darkMat);
          arch.position.set(side * (suv ? 0.975 : 0.935), 0.37, z);
          arch.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
          group.add(arch);
          addWheel(side * (suv ? 0.88 : 0.86), z);
        });
        box(group, 0.04, 0.13, 2.15, trimMat, side * (suv ? 0.96 : 0.92), 0.2, 0, 0.02);
        [-0.28, 0.72].forEach((z) => box(group, 0.014, 0.52, 0.018, darkMat, side * (suv ? 0.975 : 0.935), 0.68, z));
        [-0.05, 0.95].forEach((z) => box(group, 0.025, 0.035, 0.18, chromeMat, side * (suv ? 0.985 : 0.945), 0.84, z, 0.01));
        const mirror = mesh(group, mirrorGeo, paintMat, side * 1.02, suv ? 1.22 : 1.04, -0.72);
        mirror.rotation.y = side * 0.12;
        box(group, 0.14, 0.035, 0.04, trimMat, side * 0.94, suv ? 1.16 : 0.99, -0.72);
      });
      // Face: grille, swept lamps, intake and plate.
      box(group, 0.92, 0.2, 0.08, darkMat, 0, suv ? 0.72 : 0.62, frontZ + 0.02, 0.035);
      box(group, 1.35, 0.16, 0.08, trimMat, 0, 0.34, frontZ + 0.05, 0.03);
      [-0.64, 0.64].forEach((x) => {
        const housing = box(group, 0.5, 0.15, 0.08, trimMat, x, suv ? 0.86 : 0.76, frontZ + 0.04, 0.035);
        housing.rotation.y = -Math.sign(x) * 0.16;
        const lamp = box(group, 0.42, 0.075, 0.045, headlampMat, x, suv ? 0.86 : 0.76, frontZ - 0.015, 0.02);
        lamp.rotation.y = -Math.sign(x) * 0.16;
      });
      const frontPlate = mesh(group, plateGeo, plateWhiteMat, 0, 0.48, frontZ - 0.015);
      frontPlate.rotation.y = Math.PI;
      // Rear: segmented LED lamps, chrome garnish, diffuser and exhausts.
      [-0.64, 0.64].forEach((x) => {
        box(group, 0.54, 0.17, 0.09, trimMat, x, suv ? 0.96 : 0.84, rearZ - 0.03, 0.035);
        [-0.15, 0, 0.15].forEach((offset) => {
          box(group, 0.12, 0.085, 0.045, ledMat, x + offset, suv ? 0.96 : 0.84, rearZ + 0.025, 0.015);
        });
      });
      box(group, 0.78, 0.035, 0.035, chromeMat, 0, suv ? 0.96 : 0.84, rearZ + 0.01);
      box(group, suv ? 0.7 : 0.9, 0.045, 0.04, ledMat, 0, suv ? 1.68 : 1.12, suv ? 2.18 : 1.92);
      mesh(group, plateGeo, plateWhiteMat, 0, 0.62, rearZ + 0.025);
      box(group, 1.35, 0.18, 0.1, darkMat, 0, 0.3, rearZ + 0.01, 0.03);
      [-0.52, 0.52].forEach((x) => {
        const exhaustGeo = track(new THREE.CylinderGeometry(0.055, 0.055, 0.14, 12));
        const exhaust = mesh(group, exhaustGeo, chromeMat, x, 0.28, rearZ + 0.08);
        exhaust.rotation.x = Math.PI / 2;
      });
      box(group, 1.45, 0.05, 0.24, paintMat, 0, suv ? 1.72 : 1.03, suv ? 2.05 : 1.98, 0.02);
      const fin = box(group, 0.035, 0.13, 0.24, paintMat, 0, roofY + 0.08, 0.92, 0.015);
      fin.rotation.x = -0.25;
      addShadow(2.5, 5.4);
      addLights(0.64, suv ? 0.86 : 0.76, 0.64, suv ? 0.96 : 0.84);
    } else if (kind === 'truck') {
      rearZ = 3.62;
      frontZ = -5.95;
      const cabMat = paintMat;
      const cargoSide = track(new THREE.MeshStandardMaterial({ map: tx.truckSide, roughness: 0.78, metalness: 0.08 }));
      const cargoRear = track(new THREE.MeshStandardMaterial({ map: tx.truckRear, roughness: 0.82, metalness: 0.06 }));
      const cargoPlain = track(new THREE.MeshStandardMaterial({ color: 0x777d84, roughness: 0.85 }));
      const cargoGeo = track(new THREE.BoxGeometry(2.52, 3.12, 7.2));
      mesh(group, cargoGeo, [cargoSide, cargoSide, cargoPlain, darkMat, cargoRear, cargoPlain], 0, 2.52, 0).castShadow = true;
      box(group, 2.62, 0.14, 7.35, darkMat, 0, 4.12, 0, 0.03);
      box(group, 2.2, 0.48, 8.6, darkMat, 0, 0.82, -0.7);
      box(group, 2.42, 0.38, 0.12, darkMat, 0, 0.68, rearZ - 0.02);
      // Cab with sloped windscreen, grille, mirrors, steps and tanks.
      const cab = box(group, 2.48, 2.35, 2.15, cabMat, 0, 2.05, -4.85, 0.16);
      cab.castShadow = true;
      cab.rotation.x = 0.015;
      const windscreen = box(group, 2.08, 1.08, 0.06, glassMat, 0, 2.48, -5.92, 0.03);
      windscreen.rotation.x = -0.1;
      box(group, 1.55, 0.62, 0.09, darkMat, 0, 1.25, frontZ + 0.02, 0.04);
      box(group, 2.5, 0.42, 0.18, trimMat, 0, 0.62, frontZ + 0.05, 0.05);
      [-0.92, 0.92].forEach((x) => {
        box(group, 0.46, 0.24, 0.08, trimMat, x, 1.05, frontZ + 0.02, 0.04);
        box(group, 0.38, 0.16, 0.05, headlampMat, x, 1.05, frontZ - 0.025, 0.025);
        const mirror = box(group, 0.12, 0.58, 0.28, trimMat, Math.sign(x) * 1.48, 2.55, -5.65, 0.035);
        mirror.rotation.y = Math.sign(x) * 0.08;
        box(group, 0.38, 0.045, 0.045, darkMat, Math.sign(x) * 1.34, 2.92, -5.65);
        box(group, 0.5, 0.08, 0.72, darkMat, Math.sign(x) * 1.18, 0.48, -4.7);
      });
      const tankGeo = track(new THREE.CylinderGeometry(0.34, 0.34, 1.7, 16));
      [-1.08, 1.08].forEach((x) => {
        const tank = mesh(group, tankGeo, chromeMat, x, 0.72, -2.7);
        tank.rotation.x = Math.PI / 2;
      });
      const stackGeo = track(new THREE.CylinderGeometry(0.07, 0.07, 3.2, 10));
      mesh(group, stackGeo, darkMat, 1.18, 2.7, -3.72);
      // Rear lamps or, for the hazard, dead housings and dusty tape only.
      [-1.02, 1.02].forEach((x) => {
        box(group, 0.38, 0.22, 0.09, darkMat, x, 0.92, rearZ + 0.02, 0.025);
        box(group, 0.3, 0.14, 0.05, ledMat, x, 0.92, rearZ + 0.075, 0.018);
      });
      const tapeRed = track(new THREE.MeshStandardMaterial({ color: 0x6b2d28, roughness: 0.72 }));
      const tapeWhite = track(new THREE.MeshStandardMaterial({ color: 0x8b857b, roughness: 0.7 }));
      [1.45, 3.85].forEach((y, row) => {
        for (let i = 0; i < 6; i++) {
          box(group, 0.38, 0.11, 0.025, (i + row) % 2 ? tapeWhite : tapeRed, -1.02 + i * 0.41, y, rearZ + 0.025);
        }
      });
      mesh(group, plateGeo, plateYellowMat, 0, 0.92, rearZ + 0.07).scale.set(1.25, 1.25, 1);
      [-1.12, 1.12].forEach((x) => {
        addWheel(x, -4.65, true);
        addWheel(x, 1.55, true);
        addWheel(x, 2.75, true);
        box(group, 0.56, 0.58, 0.04, darkMat, x, 0.42, 3.42);
      });
      addShadow(3.4, 10.8);
      addLights(0.92, 1.05, 1.02, 0.92);
    } else {
      rearZ = 4.5;
      frontZ = -4.5;
      box(group, 2.55, 3.0, 9.0, paintMat, 0, 1.95, 0, 0.18).castShadow = true;
      box(group, 2.58, 0.72, 9.04, trimMat, 0, 0.62, 0, 0.08);
      [-1, 1].forEach((side) => {
        for (let i = 0; i < 8; i++) {
          box(group, 0.035, 0.92, 0.86, glassMat, side * 1.29, 2.55, -3.55 + i * 1.02, 0.025);
        }
        box(group, 0.04, 0.18, 8.4, chromeMat, side * 1.29, 1.72, 0);
        addWheel(side * 1.08, -3.1, true);
        addWheel(side * 1.08, 2.9, true);
      });
      box(group, 2.18, 1.25, 0.07, glassMat, 0, 2.55, frontZ + 0.02, 0.04);
      box(group, 2.0, 1.0, 0.07, glassMat, 0, 2.6, rearZ - 0.02, 0.04);
      box(group, 1.25, 0.28, 0.08, darkMat, 0, 3.32, frontZ + 0.01);
      [-0.88, 0.88].forEach((x) => {
        box(group, 0.48, 0.22, 0.08, headlampMat, x, 1.05, frontZ - 0.01, 0.035);
        box(group, 0.34, 0.62, 0.08, ledMat, x, 1.35, rearZ + 0.01, 0.03);
      });
      mesh(group, plateGeo, plateYellowMat, 0, 0.82, rearZ + 0.04).scale.set(1.2, 1.2, 1);
      addShadow(3.5, 10.2);
      addLights(0.88, 1.05, 0.88, 1.35);
    }

    return {
      group, kind, rearZ, frontZ, wheels, headlightSprites, taillightSprites,
      headlightMat, taillightMat, ledMat, headlampMat,
      reflectionMats: [reflectionRed, reflectionWhite], poolMat,
    };
  };

  return { createVehicle, dispose: () => disposables.forEach((d) => d.dispose()) };
}

export interface LeadVehicleSystem {
  group: THREE.Group;
  setHazardType: (type: LeadHazardType) => void;
  setPlacement: (
    gapM: number,
    brakeLamps: boolean,
    effectiveVisibilityM: number,
    timeS: number,
    travelM?: number,
    speedMs?: number,
    wet?: boolean
  ) => void;
  dispose: () => void;
}

export function createLeadVehicleSystem(tx: RoadTextureSet): LeadVehicleSystem {
  const factory = createVehicleFactory(tx);
  const group = new THREE.Group();
  const car = factory.createVehicle('sedan', 0xc3c8cf);
  const truck = factory.createVehicle('truck', 0x2f465f, true);
  group.add(car.group, truck.group);
  truck.group.visible = false;

  // Tyre spray and cold exhaust vapour follow the active hazard.
  const makePoints = (count: number, color: number, size: number) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const mat = new THREE.PointsMaterial({
      map: tx.smoke, color, transparent: true, opacity: 0, size,
      depthWrite: false, sizeAttenuation: true,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    group.add(points);
    return { points, geo, mat, count };
  };
  const spray = makePoints(180, 0xd9e1e8, 0.34);
  const exhaust = makePoints(54, 0xc8ccd0, 0.42);
  let activeType: LeadHazardType = 'car';

  return {
    group,
    setHazardType: (type) => {
      activeType = type;
      const isTruck = type === 'unlit_truck' || type === 'parked_truck';
      car.group.visible = !isTruck;
      truck.group.visible = isTruck;
    },
    setPlacement: (gapM, brakeLamps, vis, timeS, travelM = 0, speedMs = 0, wet = false) => {
      const rig = activeType === 'car' ? car : truck;
      group.position.set(0, 0, -(gapM + rig.rearZ));
      const bob = Math.sin(travelM * 1.7) * 0.012 + Math.sin(travelM * 4.3) * 0.006;
      rig.group.position.y = bob * Math.min(1, speedMs / 16);
      rig.group.rotation.x = brakeLamps ? -0.018 : Math.sin(travelM * 0.8) * 0.004;
      rig.wheels.forEach((wheel) => {
        wheel.rotation.x = travelM / (activeType === 'car' ? 0.34 : 0.5);
      });

      if (activeType === 'car') {
        const trans = Math.exp(-(1.2 / Math.max(35, vis)) * Math.max(0, gapM - 10));
        const pulse = brakeLamps ? 0.96 + Math.sin(timeS * 26) * 0.04 : 1;
        car.ledMat.emissiveIntensity = (brakeLamps ? 7.5 : 2.6) * pulse;
        car.taillightMat.opacity = Math.max(0.34, Math.min(0.96, trans * (brakeLamps ? 1.15 : 0.72)));
        const s = (brakeLamps ? 3.2 : 2.1) * Math.min(1.65, Math.max(0.8, gapM / 52));
        car.taillightSprites.forEach((sprite) => sprite.scale.set(s, s * 0.68, 1));
        car.reflectionMats[0].opacity = wet ? (brakeLamps ? 0.72 : 0.44) * Math.max(0.25, trans) : 0;
        car.reflectionMats[1].opacity = 0;
        car.poolMat.opacity = 0.2;
      } else {
        truck.taillightMat.opacity = 0;
        truck.reflectionMats.forEach((mat) => {
          mat.opacity = 0;
        });
        truck.poolMat.opacity = 0;
      }

      const sprayPos = spray.geo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < spray.count; i++) {
        const cycle = (hash(i, 41) + timeS * (0.7 + speedMs * 0.055)) % 1;
        const side = i % 2 === 0 ? -1 : 1;
        sprayPos.setXYZ(
          i,
          side * (activeType === 'car' ? 0.82 : 1.05) + (hash(i, 42) - 0.5) * (0.25 + cycle * 1.1),
          0.08 + cycle * (0.55 + hash(i, 43) * 0.9),
          rig.rearZ + cycle * (3 + speedMs * 0.22)
        );
      }
      sprayPos.needsUpdate = true;
      spray.mat.opacity = wet && speedMs > 5 ? 0.34 * Math.min(1, speedMs / 22) : 0;

      const exhaustPos = exhaust.geo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < exhaust.count; i++) {
        const cycle = (hash(i, 44) + timeS * 0.55) % 1;
        exhaustPos.setXYZ(
          i,
          0.52 + (hash(i, 45) - 0.5) * (0.12 + cycle * 0.7),
          0.3 + cycle * 0.65,
          rig.rearZ + 0.15 + cycle * 3.4
        );
      }
      exhaustPos.needsUpdate = true;
      exhaust.mat.opacity = speedMs > 2 ? 0.16 : 0.07;
    },
    dispose: () => {
      factory.dispose();
      [spray, exhaust].forEach((item) => {
        item.geo.dispose();
        item.mat.dispose();
      });
    },
  };
}

export interface TrafficSystem {
  group: THREE.Group;
  configure: (layout: RoadLayout) => void;
  update: (
    dt: number,
    scrollM: number,
    visibilityM: number,
    wet: boolean,
    timeS: number,
    dayFactor: number
  ) => void;
  dispose: () => void;
}

interface TrafficAgent {
  rig: VehicleRig;
  direction: 1 | -1;
  laneIndex: number;
  s: number;
  speed: number;
  currentSpeed: number;
  lateral: number;
  currentX?: number;
  phase: number;
  seed: number;
}

export function createTrafficSystem(tx: RoadTextureSet): TrafficSystem {
  const factory = createVehicleFactory(tx);
  const group = new THREE.Group();
  let layout: RoadLayout | null = null;
  const colors = [0xe8e8e6, 0xb9bec6, 0x4a4f57, 0x1f2227, 0x8e2f2c, 0x2d4d6d, 0xcabfa8, 0x40584e];
  const sameKinds: VehicleKind[] = ['sedan', 'truck', 'suv', 'hatchback', 'sedan', 'bus', 'truck', 'suv'];
  const oppKinds: VehicleKind[] = ['truck', 'sedan', 'suv', 'sedan', 'bus', 'hatchback', 'truck', 'sedan'];
  const speedFor = (kind: VehicleKind, i: number) =>
    kind === 'truck' ? 16.5 + hash(i, 51) * 5 : kind === 'bus' ? 18 + hash(i, 51) * 5 : 20 + hash(i, 51) * 11;

  const agents: TrafficAgent[] = [];
  const sameStarts = [92, 185, 325, 475, -85, -180, 630, 790];
  const oppStarts = [130, 275, 430, 610, 790, 960, 65, 540];
  sameKinds.forEach((kind, i) => {
    const rig = factory.createVehicle(kind, colors[i % colors.length]);
    group.add(rig.group);
    agents.push({
      rig, direction: 1, laneIndex: i, s: sameStarts[i], speed: speedFor(kind, i), currentSpeed: speedFor(kind, i),
      lateral: (hash(i, 52) - 0.5) * 0.22, phase: hash(i, 53) * 10, seed: i,
    });
  });
  oppKinds.forEach((kind, i) => {
    const rig = factory.createVehicle(kind, colors[(i + 3) % colors.length]);
    group.add(rig.group);
    agents.push({
      rig, direction: -1, laneIndex: i, s: oppStarts[i], speed: speedFor(kind, i + 20), currentSpeed: speedFor(kind, i + 20),
      lateral: (hash(i, 54) - 0.5) * 0.22, phase: hash(i, 55) * 10, seed: i + 20,
    });
  });

  return {
    group,
    configure: (next) => {
      layout = next;
    },
    update: (dt, scrollM, visibilityM, wet, timeS, dayFactor) => {
      if (!layout) return;
      const sameLanes = layout.laneCenters.filter((x) => Math.abs(x) > 0.1);
      const fogLight = 0.5 + 0.5 * Math.min(1, (1 - dayFactor) + (visibilityM < 350 ? 0.65 : 0));
      agents.forEach((agent) => {
        const lanes = agent.direction === 1 ? sameLanes : layout!.oppLaneCenters;
        if (lanes.length === 0) {
          agent.rig.group.visible = false;
          return;
        }
        agent.rig.group.visible = true;
        const laneForFollowing = lanes[agent.laneIndex % lanes.length];
        let targetSpeed = agent.speed;
        agents.forEach((other) => {
          if (other === agent || other.direction !== agent.direction) return;
          if (lanes[other.laneIndex % lanes.length] !== laneForFollowing) return;
          const gap = (other.s - agent.s) * agent.direction;
          if (gap > 0 && gap < 75) {
            targetSpeed = Math.min(targetSpeed, Math.max(0, other.currentSpeed + (gap - 30) * 0.18));
          }
        });
        agent.currentSpeed += Math.min(1.8 * dt, Math.max(-3.6 * dt, targetSpeed - agent.currentSpeed));
        agent.s += agent.direction * agent.currentSpeed * dt;
        let z = scrollM - agent.s;
        if (agent.direction === 1) {
          if (z > 230) agent.s = scrollM + 390 + hash(agent.seed, Math.floor(scrollM / 500)) * 460;
          if (z < -920) agent.s = scrollM - 150 - hash(agent.seed, Math.floor(scrollM / 700)) * 130;
        } else {
          if (z > 95) agent.s = scrollM + 640 + hash(agent.seed, Math.floor(scrollM / 500)) * 560;
          if (z < -1250) agent.s = scrollM + 760;
        }
        z = scrollM - agent.s;
        const lane = lanes[agent.laneIndex % lanes.length];
        const targetX = lane + agent.lateral + Math.sin(timeS * 0.24 + agent.phase) * 0.055;
        if (agent.currentX === undefined || Math.abs(targetX - agent.currentX) > 4.5) {
          agent.currentX = targetX;
        } else {
          agent.currentX += (targetX - agent.currentX) * Math.min(1, dt * 4.5);
        }
        const x = agent.currentX;
        const bob = Math.sin(agent.s * 1.55 + agent.phase) * 0.011;
        agent.rig.group.position.set(x, bob, z);
        agent.rig.group.rotation.set(Math.sin(agent.s * 0.75) * 0.004, agent.direction === 1 ? 0 : Math.PI, 0);
        agent.rig.wheels.forEach((wheel) => {
          wheel.rotation.x = (agent.direction * agent.s) / (agent.rig.kind === 'truck' || agent.rig.kind === 'bus' ? 0.5 : 0.34);
        });

        const distance = Math.abs(z);
        const trans = Math.exp(-(1.15 / Math.max(35, visibilityM)) * Math.max(0, distance - 8));
        const haloScale = Math.min(4.2, 1.25 + distance / 75 + (visibilityM < 250 ? 0.8 : 0));
        agent.rig.headlightSprites.forEach((sprite) => {
          sprite.visible = agent.direction === -1;
          sprite.scale.set(haloScale, haloScale * 0.76, 1);
        });
        agent.rig.taillightSprites.forEach((sprite) => {
          sprite.visible = agent.direction === 1;
          sprite.scale.set(haloScale * 0.82, haloScale * 0.56, 1);
        });
        agent.rig.headlightMat.opacity = agent.direction === -1 ? Math.max(0.08, trans) * fogLight : 0;
        agent.rig.taillightMat.opacity = agent.direction === 1 ? Math.max(0.07, trans * 0.88) * fogLight : 0;
        agent.rig.headlampMat.emissiveIntensity = 3.4 * fogLight;
        agent.rig.ledMat.emissiveIntensity = 2.7 * fogLight;
        agent.rig.reflectionMats[0].opacity = wet && agent.direction === 1 ? 0.42 * trans * fogLight : 0;
        agent.rig.reflectionMats[1].opacity = wet && agent.direction === -1 ? 0.58 * trans * fogLight : 0;
        agent.rig.poolMat.opacity = 0.3 * fogLight * Math.max(0.12, trans);
      });
    },
    dispose: () => factory.dispose(),
  };
}

export interface HeadlightRig {
  group: THREE.Group;
  updateConfig: (
    mode: HeadlightMode,
    effectiveVisibilityM: number,
    isNight: boolean,
    eyeHeightM: number,
    dayFactor?: number
  ) => void;
  updateTime: (timeS: number) => void;
  dispose: () => void;
}

export function createHeadlightRig(tx: RoadTextureSet): HeadlightRig {
  const group = new THREE.Group();
  const leftSpot = new THREE.SpotLight(0xf6f8ff, 60, 70, Math.PI * 0.21, 0.52, 1.35);
  const rightSpot = new THREE.SpotLight(0xf6f8ff, 60, 70, Math.PI * 0.21, 0.52, 1.35);
  const leftTarget = new THREE.Object3D();
  const rightTarget = new THREE.Object3D();
  leftSpot.position.set(-0.75, 0.72, -1.0);
  rightSpot.position.set(0.75, 0.72, -1.0);
  leftTarget.position.set(-0.75, -0.6, -38);
  rightTarget.position.set(0.75, -0.6, -38);
  group.add(leftSpot, rightSpot, leftTarget, rightTarget);
  leftSpot.target = leftTarget;
  rightSpot.target = rightTarget;

  const backscatterMat = createBackscatterMaterial();
  const coneGeo = new THREE.ConeGeometry(4.6, 38, 28, 1, true);
  coneGeo.translate(0, -19, 0);
  coneGeo.rotateX(Math.PI / 2);
  const leftCone = new THREE.Mesh(coneGeo, backscatterMat);
  const rightCone = new THREE.Mesh(coneGeo, backscatterMat);
  leftCone.position.set(-0.76, 0.68, -0.6);
  rightCone.position.set(0.76, 0.68, -0.6);
  group.add(leftCone, rightCone);

  const poolMat = new THREE.MeshBasicMaterial({
    map: tx.lightPool, color: 0xdceaff, transparent: true, opacity: 0.24,
    depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
  const poolGeo = new THREE.PlaneGeometry(5.6, 36);
  poolGeo.rotateX(-Math.PI / 2);
  const pools = [-0.85, 0.85].map((x) => {
    const pool = new THREE.Mesh(poolGeo, poolMat);
    pool.position.set(x, 0.06, -19);
    pool.renderOrder = 4;
    group.add(pool);
    return pool;
  });

  const wallMat = createHighBeamWallMaterial();
  const wallGeo = new THREE.PlaneGeometry(18, 9);
  const glareWall = new THREE.Mesh(wallGeo, wallMat);
  glareWall.position.set(0, 1.3, -6.5);
  group.add(glareWall);

  return {
    group,
    updateConfig: (mode, vis, isNight, eyeHeightM, dayFactor = 0) => {
      const fogFactor = Math.max(0, Math.min(1, 1 - (vis - 55) / 260));
      // Beams matter most at night and in smog; clear midday should not look
      // as though two studio lights are following the car.
      const beamAmt = isNight ? 1.35 : vis < 300 ? 0.9 : 0.22 + (1 - dayFactor) * 0.45;
      if (mode === 'low') {
        leftSpot.color.setHex(0xf2f5ff);
        rightSpot.color.setHex(0xf2f5ff);
        leftSpot.intensity = 190 * beamAmt;
        rightSpot.intensity = 190 * beamAmt;
        leftSpot.distance = 68;
        rightSpot.distance = 68;
        leftSpot.angle = Math.PI * 0.21;
        rightSpot.angle = Math.PI * 0.21;
        leftSpot.position.set(-0.75, 0.72, -1.0);
        rightSpot.position.set(0.75, 0.72, -1.0);
        leftTarget.position.set(-0.8, -0.65, -40);
        rightTarget.position.set(0.8, -0.65, -40);
        leftCone.position.set(-0.75, 0.66, -0.8);
        rightCone.position.set(0.75, 0.66, -0.8);
        leftCone.rotation.set(-0.08, 0.015, 0);
        rightCone.rotation.set(-0.08, -0.015, 0);
        leftCone.scale.set(0.65, 0.5, 0.78);
        rightCone.scale.set(0.65, 0.5, 0.78);
        backscatterMat.uniforms.uColor.value.set('#e8eeff');
        backscatterMat.uniforms.uIntensity.value = (0.035 + fogFactor * 0.1) * beamAmt;
        wallMat.uniforms.uOpacity.value = 0;
        poolMat.color.set(0xdceaff);
        poolMat.opacity = 0.26 * beamAmt;
        pools.forEach((pool, i) => pool.position.set(i === 0 ? -0.85 : 0.85, 0.06, -19));
      } else if (mode === 'high') {
        leftSpot.color.setHex(0xffffff);
        rightSpot.color.setHex(0xffffff);
        leftSpot.intensity = 390 * beamAmt;
        rightSpot.intensity = 390 * beamAmt;
        leftSpot.distance = 135;
        rightSpot.distance = 135;
        leftSpot.angle = Math.PI * 0.27;
        rightSpot.angle = Math.PI * 0.27;
        leftSpot.position.set(-0.75, 0.76, -1.0);
        rightSpot.position.set(0.75, 0.76, -1.0);
        leftTarget.position.set(-0.6, 1.3, -80);
        rightTarget.position.set(0.6, 1.3, -80);
        leftCone.position.set(-0.75, 0.72, -0.6);
        rightCone.position.set(0.75, 0.72, -0.6);
        leftCone.rotation.set(0.05, 0, 0);
        rightCone.rotation.set(0.05, 0, 0);
        leftCone.scale.set(1.22, 1.1, 1.25);
        rightCone.scale.set(1.22, 1.1, 1.25);
        backscatterMat.uniforms.uColor.value.set('#f5f8ff');
        backscatterMat.uniforms.uIntensity.value = (0.09 + fogFactor * 0.44) * beamAmt;
        wallMat.uniforms.uColor.value.set('#eef3fb');
        wallMat.uniforms.uOpacity.value = Math.max(0, Math.min(0.68, ((250 - vis) / 195) * 0.62)) * Math.min(1, beamAmt);
        glareWall.position.y = eyeHeightM * 0.88;
        poolMat.color.set(0xeaf2ff);
        poolMat.opacity = 0.2 * beamAmt;
        pools.forEach((pool, i) => pool.position.set(i === 0 ? -0.7 : 0.7, 0.06, -27));
      } else {
        leftSpot.color.setHex(0xf5b82e);
        rightSpot.color.setHex(0xf5b82e);
        leftSpot.intensity = 170 * beamAmt;
        rightSpot.intensity = 170 * beamAmt;
        leftSpot.distance = 52;
        rightSpot.distance = 52;
        leftSpot.angle = Math.PI * 0.34;
        rightSpot.angle = Math.PI * 0.34;
        leftSpot.position.set(-0.82, 0.36, -1.0);
        rightSpot.position.set(0.82, 0.36, -1.0);
        leftTarget.position.set(-2.5, -0.35, -25);
        rightTarget.position.set(2.5, -0.35, -25);
        leftCone.position.set(-0.84, 0.34, -0.8);
        rightCone.position.set(0.84, 0.34, -0.8);
        leftCone.rotation.set(-0.11, 0.08, 0);
        rightCone.rotation.set(-0.11, -0.08, 0);
        leftCone.scale.set(0.98, 0.3, 0.58);
        rightCone.scale.set(0.98, 0.3, 0.58);
        backscatterMat.uniforms.uColor.value.set('#f5b82e');
        backscatterMat.uniforms.uIntensity.value = (0.03 + fogFactor * 0.06) * beamAmt;
        wallMat.uniforms.uOpacity.value = 0;
        poolMat.color.set(0xf5b82e);
        poolMat.opacity = 0.34 * beamAmt;
        pools.forEach((pool, i) => pool.position.set(i === 0 ? -1.5 : 1.5, 0.06, -13));
      }
    },
    updateTime: (timeS) => {
      backscatterMat.uniforms.uTime.value = timeS;
      wallMat.uniforms.uTime.value = timeS;
    },
    dispose: () => {
      coneGeo.dispose();
      poolGeo.dispose();
      poolMat.dispose();
      backscatterMat.dispose();
      wallGeo.dispose();
      wallMat.dispose();
    },
  };
}
