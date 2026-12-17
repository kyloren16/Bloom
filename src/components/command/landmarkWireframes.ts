import * as THREE from "three";

export interface WireframeBuckets {
  heroPrimary: number[];
  heroAccent: number[];
  coolEnv: number[];
  occluders: THREE.BufferGeometry[];
}

export function createBuckets(): WireframeBuckets {
  return { heroPrimary: [], heroAccent: [], coolEnv: [], occluders: [] };
}

/** Merge several BufferGeometries into one compact position-only BufferGeometry for 1 draw call. */
export function mergePositionGeometries(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const nonIndexed: THREE.BufferGeometry[] = [];
  for (const g of geoms) {
    const ni = g.index ? g.toNonIndexed() : g;
    const pos = ni.getAttribute("position");
    if (pos) {
      totalVerts += pos.count;
      nonIndexed.push(ni);
    }
  }
  const out = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (const g of nonIndexed) {
    const arr = g.getAttribute("position").array as Float32Array;
    out.set(arr, offset);
    offset += arr.length;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(out, 3));
  return merged;
}

/** Push a single line segment [p1 -> p2] into a position bucket. */
export function pushSeg(
  arr: number[],
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
) {
  arr.push(x1, y1, z1, x2, y2, z2);
}

/** Push transformed EdgesGeometry lines and optional solid occluder into buckets. */
export function pushGeom(
  buckets: WireframeBuckets,
  geom: THREE.BufferGeometry,
  target: "primary" | "accent" | "cool",
  pos: [number, number, number] = [0, 0, 0],
  rot: [number, number, number] = [0, 0, 0],
  thresholdDeg = 14,
  addOccluder = true,
) {
  const mat = new THREE.Matrix4().compose(
    new THREE.Vector3(pos[0], pos[1], pos[2]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])),
    new THREE.Vector3(1, 1, 1),
  );

  const edges = new THREE.EdgesGeometry(geom, thresholdDeg);
  const ePos = edges.getAttribute("position");
  const dest =
    target === "primary" ? buckets.heroPrimary : target === "accent" ? buckets.heroAccent : buckets.coolEnv;
  const v = new THREE.Vector3();
  for (let i = 0; i < ePos.count; i++) {
    v.fromBufferAttribute(ePos, i).applyMatrix4(mat);
    dest.push(v.x, v.y, v.z);
  }
  edges.dispose();

  if (addOccluder) {
    const clone = geom.clone();
    clone.applyMatrix4(mat);
    buckets.occluders.push(clone);
  }
}

/** Add a wireframe box (and optional internal architectural grid lines) + occluder. */
function addArchitecturalBox(
  buckets: WireframeBuckets,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  target: "primary" | "accent" | "cool" = "primary",
  subdivsX = 0,
  subdivsY = 0,
  addOccluder = true,
) {
  const box = new THREE.BoxGeometry(w, h, d);
  pushGeom(buckets, box, target, [x, y, z], [0, 0, 0], 10, addOccluder);
  box.dispose();

  const accent = target === "cool" ? buckets.coolEnv : buckets.heroAccent;
  const hw = w / 2;
  const hh = h / 2;
  const hd = d / 2;

  if (subdivsX > 0) {
    for (let i = 1; i < subdivsX; i++) {
      const lx = x - hw + (w * i) / subdivsX;
      pushSeg(accent, lx, y - hh, z + hd, lx, y + hh, z + hd);
      pushSeg(accent, lx, y - hh, z - hd, lx, y + hh, z - hd);
    }
  }
  if (subdivsY > 0) {
    for (let i = 1; i < subdivsY; i++) {
      const ly = y - hh + (h * i) / subdivsY;
      pushSeg(accent, x - hw, ly, z + hd, x + hw, ly, z + hd);
      pushSeg(accent, x - hw, ly, z - hd, x + hw, ly, z - hd);
      pushSeg(accent, x - hw, ly, z - hd, x - hw, ly, z + hd);
      pushSeg(accent, x + hw, ly, z - hd, x + hw, ly, z + hd);
    }
  }
}

/** Extruded arch wall panel (pointed Mughal / Indo-Saracenic OR semicircular Roman/British). */
function addArchFacade(
  buckets: WireframeBuckets,
  width: number,
  height: number,
  depth: number,
  archW: number,
  archSpringY: number,
  archApexY: number,
  pointed: boolean,
  pos: [number, number, number],
  rotY = 0,
  target: "primary" | "accent" = "primary",
  vaultRibs = 5,
) {
  const hw = width / 2;
  const haw = archW / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(-haw, 0);
  shape.lineTo(-haw, archSpringY);

  if (pointed) {
    shape.quadraticCurveTo(-haw * 0.85, archApexY * 0.88, 0, archApexY);
    shape.quadraticCurveTo(haw * 0.85, archApexY * 0.88, haw, archSpringY);
  } else {
    shape.absarc(0, archSpringY, haw, Math.PI, 0, true);
  }

  shape.lineTo(haw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(hw, height);
  shape.lineTo(-hw, height);
  shape.closePath();

  const extrude = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 16,
  });
  extrude.translate(0, 0, -depth / 2);
  pushGeom(buckets, extrude, target, pos, [0, rotY, 0], 14, true);
  extrude.dispose();

  // Add inner coffered barrel-vault ribs inside the arch soffit
  if (vaultRibs > 0) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0));
    const origin = new THREE.Vector3(...pos);
    const pt = new THREE.Vector3();
    const pt2 = new THREE.Vector3();
    const ringSteps = 12;

    const archPoint = (t: number): [number, number] => {
      if (pointed) {
        if (t <= 0.5) {
          const u = t * 2;
          const x = (1 - u) * (1 - u) * -haw + 2 * (1 - u) * u * (-haw * 0.85);
          const y = (1 - u) * (1 - u) * archSpringY + 2 * (1 - u) * u * (archApexY * 0.88) + u * u * archApexY;
          return [x, y];
        }
        const u = (t - 0.5) * 2;
        const x = 2 * (1 - u) * u * (haw * 0.85) + u * u * haw;
        const y = (1 - u) * (1 - u) * archApexY + 2 * (1 - u) * u * (archApexY * 0.88) + u * u * archSpringY;
        return [x, y];
      }
      const ang = Math.PI * (1 - t);
      return [Math.cos(ang) * haw, archSpringY + Math.sin(ang) * haw];
    };

    for (let r = 1; r < vaultRibs; r++) {
      const zOff = -depth / 2 + (depth * r) / vaultRibs;
      for (let s = 0; s < ringSteps; s++) {
        const [x1, y1] = archPoint(s / ringSteps);
        const [x2, y2] = archPoint((s + 1) / ringSteps);
        pt.set(x1, y1, zOff).applyQuaternion(q).add(origin);
        pt2.set(x2, y2, zOff).applyQuaternion(q).add(origin);
        pushSeg(buckets.heroAccent, pt.x, pt.y, pt.z, pt2.x, pt2.y, pt2.z);
      }
    }
    // Longitudinal coffer purlins along the vault
    for (let s = 1; s < ringSteps; s += 2) {
      const [x1, y1] = archPoint(s / ringSteps);
      pt.set(x1, y1, -depth / 2).applyQuaternion(q).add(origin);
      pt2.set(x1, y1, depth / 2).applyQuaternion(q).add(origin);
      pushSeg(buckets.heroAccent, pt.x, pt.y, pt.z, pt2.x, pt2.y, pt2.z);
    }
  }
}

/** Add a ring medallion detail in XY plane. */
function addMedallion(
  arr: number[],
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  rotY = 0,
  spokes = 8,
) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0));
  const origin = new THREE.Vector3(cx, cy, cz);
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  const segs = 16;

  for (const r of [radius, radius * 0.68]) {
    for (let i = 0; i < segs; i++) {
      const a1 = (i / segs) * Math.PI * 2;
      const a2 = ((i + 1) / segs) * Math.PI * 2;
      p1.set(Math.cos(a1) * r, Math.sin(a1) * r, 0).applyQuaternion(q).add(origin);
      p2.set(Math.cos(a2) * r, Math.sin(a2) * r, 0).applyQuaternion(q).add(origin);
      pushSeg(arr, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
    }
  }
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    p1.set(Math.cos(a) * radius * 0.3, Math.sin(a) * radius * 0.3, 0).applyQuaternion(q).add(origin);
    p2.set(Math.cos(a) * radius, Math.sin(a) * radius, 0).applyQuaternion(q).add(origin);
    pushSeg(arr, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
  }
}

/** Add bulbous onion dome with crisp lathe rings and lotus/kalasha finial. */
function addOnionDome(
  buckets: WireframeBuckets,
  radius: number,
  height: number,
  pos: [number, number, number],
  target: "primary" | "accent" = "primary",
  meridians = 16,
  rings = 10,
) {
  // Lathe profile for classic Indo-Islamic onion dome + spire finial
  const profile: THREE.Vector2[] = [];
  const profileSteps = 18;
  for (let i = 0; i <= profileSteps; i++) {
    const t = i / profileSteps;
    let r: number;
    let y: number;
    if (t < 0.72) {
      const u = t / 0.72;
      // Swells wider above collar, then curves to pointed shoulder
      r = radius * (0.88 + 0.24 * Math.sin(u * Math.PI * 0.92)) * Math.cos(u * Math.PI * 0.44);
      y = u * height * 0.76;
    } else {
      const u = (t - 0.72) / 0.28;
      // Lotus necking -> tapering kalasha spire
      const bulge = u < 0.35 ? 0.14 * Math.sin((u / 0.35) * Math.PI) : 0;
      r = Math.max(0.01, radius * (0.16 * (1 - u) + bulge * 0.6));
      y = height * (0.76 + u * 0.28);
    }
    profile.push(new THREE.Vector2(Math.max(0.01, r), y));
  }

  const lathe = new THREE.LatheGeometry(profile, meridians);
  pushGeom(buckets, lathe, target, pos, [0, 0, 0], 10, true);
  lathe.dispose();

  // Explicit latitude & meridian highlight lines for architectural wireframe shimmer
  const dest = target === "primary" ? buckets.heroPrimary : buckets.heroAccent;
  for (let r = 1; r <= rings; r++) {
    const idx = Math.min(profile.length - 1, Math.round((r / rings) * (profile.length - 4)));
    const pt = profile[idx];
    for (let m = 0; m < meridians; m++) {
      const a1 = (m / meridians) * Math.PI * 2;
      const a2 = ((m + 1) / meridians) * Math.PI * 2;
      pushSeg(
        dest,
        pos[0] + Math.cos(a1) * pt.x,
        pos[1] + pt.y,
        pos[2] + Math.sin(a1) * pt.x,
        pos[0] + Math.cos(a2) * pt.x,
        pos[1] + pt.y,
        pos[2] + Math.sin(a2) * pt.x,
      );
    }
  }
}

/** Add a tapering Mughal/Charminar minaret with cantilevered balcony collars & cupola. */
function addMinaret(
  buckets: WireframeBuckets,
  baseR: number,
  topR: number,
  height: number,
  pos: [number, number, number],
  balconies = 3,
  fluted = false,
) {
  const radial = fluted ? 12 : 8;
  const shaft = new THREE.CylinderGeometry(topR, baseR, height, radial, fluted ? 6 : 4);
  pushGeom(buckets, shaft, "primary", [pos[0], pos[1] + height / 2, pos[2]], [0, 0, 0], 10, true);
  shaft.dispose();

  if (fluted) {
    for (let i = 0; i < radial; i++) {
      const a = (i / radial) * Math.PI * 2;
      pushSeg(
        buckets.heroAccent,
        pos[0] + Math.cos(a) * (baseR * 1.01),
        pos[1],
        pos[2] + Math.sin(a) * (baseR * 1.01),
        pos[0] + Math.cos(a) * (topR * 1.01),
        pos[1] + height,
        pos[2] + Math.sin(a) * (topR * 1.01),
      );
    }
  }

  for (let b = 1; b <= balconies; b++) {
    const frac = (b / (balconies + 0.35)) * 0.92;
    const by = pos[1] + height * frac;
    const curR = baseR + (topR - baseR) * frac;
    const balc = new THREE.CylinderGeometry(curR * 1.48, curR * 1.15, 0.45, 10);
    pushGeom(buckets, balc, "primary", [pos[0], by, pos[2]], [0, 0, 0], 14, true);
    balc.dispose();
  }

  // Open top lantern colonnade + onion cupola
  const topY = pos[1] + height;
  const posts = 8;
  const chhatriH = 1.6;
  for (let i = 0; i < posts; i++) {
    const a = (i / posts) * Math.PI * 2;
    const px = pos[0] + Math.cos(a) * topR * 0.9;
    const pz = pos[2] + Math.sin(a) * topR * 0.9;
    pushSeg(buckets.heroPrimary, px, topY, pz, px, topY + chhatriH, pz);
  }
  addOnionDome(buckets, topR * 1.18, 2.4, [pos[0], topY + chhatriH, pos[2]], "primary", 12, 5);
}

/** Add perimeter cylindrical bollards linked by draped catenary wireframe chains. */
function addBollardPerimeter(
  arr: number[],
  cx: number,
  cz: number,
  halfX: number,
  halfZ: number,
  y = 0,
  step = 2.6,
  gapCenterX = 0,
) {
  const pts: Array<[number, number]> = [];
  for (let x = -halfX; x <= halfX; x += step) {
    if (gapCenterX > 0 && Math.abs(x) < gapCenterX) continue;
    pts.push([cx + x, cz + halfZ]);
  }
  for (let z = halfZ - step; z >= -halfZ; z -= step) pts.push([cx + halfX, cz + z]);
  for (let x = halfX - step; x >= -halfX; x -= step) pts.push([cx + x, cz - halfZ]);
  for (let z = -halfZ + step; z < halfZ; z += step) pts.push([cx - halfX, cz + z]);

  for (let i = 0; i < pts.length; i++) {
    const [bx, bz] = pts[i];
    const h = 0.95;
    pushSeg(arr, bx - 0.12, y, bz - 0.12, bx - 0.12, y + h, bz - 0.12);
    pushSeg(arr, bx + 0.12, y, bz - 0.12, bx + 0.12, y + h, bz - 0.12);
    pushSeg(arr, bx + 0.12, y, bz + 0.12, bx + 0.12, y + h, bz + 0.12);
    pushSeg(arr, bx - 0.12, y, bz + 0.12, bx - 0.12, y + h, bz + 0.12);
    pushSeg(arr, bx - 0.12, y + h, bz - 0.12, bx + 0.12, y + h, bz + 0.12);

    const next = pts[(i + 1) % pts.length];
    const dist = Math.hypot(next[0] - bx, next[1] - bz);
    if (dist < step * 1.45) {
      const mx = (bx + next[0]) / 2;
      const mz = (bz + next[1]) / 2;
      const sag = y + 0.56;
      pushSeg(arr, bx, y + 0.78, bz, mx, sag, mz);
      pushSeg(arr, mx, sag, mz, next[0], y + 0.78, next[1]);
    }
  }
}

/** Add a sparse architectural wireframe tree in muted cool charcoal-silver. */
function addWireframeTree(arr: number[], x: number, z: number, scale = 1) {
  const trunkH = 2.6 * scale;
  pushSeg(arr, x, 0, z, x, trunkH, z);
  pushSeg(arr, x - 0.15 * scale, 0, z, x, trunkH * 0.7, z);
  pushSeg(arr, x + 0.15 * scale, 0, z, x, trunkH * 0.7, z);

  // Branch forks + delicate spherical crown wireframe
  const crownY = trunkH + 1.4 * scale;
  const r = 1.65 * scale;
  const rings = 3;
  const segs = 10;
  for (let b = 0; b < 5; b++) {
    const ba = (b / 5) * Math.PI * 2;
    pushSeg(arr, x, trunkH * 0.75, z, x + Math.cos(ba) * r * 0.6, crownY, z + Math.sin(ba) * r * 0.6);
  }
  for (let l = 0; l < rings; l++) {
    const phi = ((l + 0.5) / rings) * Math.PI * 0.8 + 0.2;
    const ry = crownY + Math.cos(phi) * r;
    const rr = Math.sin(phi) * r;
    for (let s = 0; s < segs; s++) {
      const a1 = (s / segs) * Math.PI * 2;
      const a2 = ((s + 1) / segs) * Math.PI * 2;
      pushSeg(
        arr,
        x + Math.cos(a1) * rr,
        ry,
        z + Math.sin(a1) * rr,
        x + Math.cos(a2) * rr,
        ry,
        z + Math.sin(a2) * rr,
      );
    }
  }
}

/** Build a Group with 3 merged LineSegments (primary gold, accent amber grid, cool silver env) + dark inner occluder. */
function finalizeMonumentGroup(
  buckets: WireframeBuckets,
  mats: LandmarkMaterials,
): THREE.Group {
  const group = new THREE.Group();

  if (buckets.occluders.length > 0) {
    const occGeo = mergePositionGeometries(buckets.occluders);
    const occMesh = new THREE.Mesh(occGeo, mats.occluder);
    group.add(occMesh);
  }

  const addLines = (coords: number[], mat: THREE.LineBasicMaterial) => {
    if (coords.length === 0) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(coords, 3));
    group.add(new THREE.LineSegments(geo, mat));
  };

  addLines(buckets.heroAccent, mats.heroAccentLine);
  addLines(buckets.heroPrimary, mats.heroLine);
  addLines(buckets.coolEnv, mats.envLine);
  return group;
}

export interface LandmarkMaterials {
  heroLine: THREE.LineBasicMaterial;
  heroAccentLine: THREE.LineBasicMaterial;
  envLine: THREE.LineBasicMaterial;
  occluder: THREE.MeshBasicMaterial;
}

export function createLandmarkMaterials(): LandmarkMaterials {
  return {
    heroLine: new THREE.LineBasicMaterial({
      color: 0xe8c388,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    heroAccentLine: new THREE.LineBasicMaterial({
      color: 0xd4a36a,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    envLine: new THREE.LineBasicMaterial({
      color: 0x484c54,
      transparent: true,
      opacity: 0.56,
    }),
    occluder: new THREE.MeshBasicMaterial({
      color: 0x09090b,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    }),
  };
}

/** 1. India Gate (New Delhi) — Straddling the highway portal with coffered barrel vault, stepped attic & rear canopy. */
export function buildIndiaGate(mats: LandmarkMaterials): THREE.Group {
  const b = createBuckets();

  // Main triumphal arch wall with wide highway-straddling semicircular arch opening
  addArchFacade(b, 20.6, 15.2, 6.2, 11.2, 7.6, 13.2, false, [0, 0, 0], 0, "primary", 6);

  // Monumental pier plinths & pilasters
  addArchitecturalBox(b, 5.2, 1.8, 7.2, -7.7, 0.9, 0, "primary", 2, 2);
  addArchitecturalBox(b, 5.2, 1.8, 7.2, 7.7, 0.9, 0, "primary", 2, 2);
  addArchitecturalBox(b, 4.9, 13.8, 6.6, -7.65, 7.0, 0, "accent", 3, 6, false);
  addArchitecturalBox(b, 4.9, 13.8, 6.6, 7.65, 7.0, 0, "accent", 3, 6, false);

  // Overhanging classical cornice & frieze belt
  addArchitecturalBox(b, 22.0, 1.05, 7.6, 0, 15.5, 0, "primary", 8, 1);

  // Stepped 3-tier rectangular attic
  addArchitecturalBox(b, 19.8, 2.4, 5.8, 0, 17.2, 0, "primary", 8, 2);
  addArchitecturalBox(b, 17.6, 1.8, 5.0, 0, 19.3, 0, "primary", 6, 2);
  addArchitecturalBox(b, 14.4, 1.2, 4.2, 0, 20.8, 0, "primary", 4, 1);
  // Subtle curved top crowning bowl
  const crown = new THREE.CylinderGeometry(3.8, 4.5, 0.7, 16);
  pushGeom(b, crown, "primary", [0, 21.75, 0], [0, 0, 0], 14, true);
  crown.dispose();

  // Circular medallions on left/right pier spandrels + upper attic flanks
  addMedallion(b.heroPrimary, -7.65, 11.9, 3.35, 1.15, 0, 8);
  addMedallion(b.heroPrimary, 7.65, 11.9, 3.35, 1.15, 0, 8);
  addMedallion(b.heroPrimary, -5.8, 17.2, 2.95, 0.85, 0, 8);
  addMedallion(b.heroPrimary, 5.8, 17.2, 2.95, 0.85, 0, 8);

  // Transverse side-arch recesses along left/right side elevations
  for (const sx of [-7.7, 7.7]) {
    addArchitecturalBox(b, 5.4, 0.5, 6.9, sx, 7.4, 0, "primary", 0, 0, false);
  }

  // Rear Canopy (Chhatri) offset slightly behind and to the right
  const cx = 13.5;
  const cz = -16.0;
  addArchitecturalBox(b, 5.2, 0.65, 5.2, cx, 0.32, cz, "accent", 2, 1);
  for (const [dx, dz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) {
    const col = new THREE.CylinderGeometry(0.22, 0.25, 6.2, 8);
    pushGeom(b, col, "accent", [cx + dx, 3.7, cz + dz], [0, 0, 0], 14, true);
    col.dispose();
  }
  const chhajja = new THREE.CylinderGeometry(3.2, 3.8, 0.45, 8);
  pushGeom(b, chhajja, "primary", [cx, 7.0, cz], [0, Math.PI / 8, 0], 12, true);
  chhajja.dispose();
  addOnionDome(b, 2.1, 3.2, [cx, 7.25, cz], "accent", 12, 5);

  // Perimeter bollard chain apron around piers & cool flanking trees
  addBollardPerimeter(b.coolEnv, 0, 0, 14.5, 8.0, 0, 2.8, 6.0);
  addWireframeTree(b.coolEnv, -19, -4, 1.25);
  addWireframeTree(b.coolEnv, -23, -11, 1.05);
  addWireframeTree(b.coolEnv, 20, -6, 1.2);
  addWireframeTree(b.coolEnv, 24, -14, 1.1);

  return finalizeMonumentGroup(b, mats);
}

/** 2. Taj Mahal (Agra) — Plinth arcade, Pishtaq pointed arch, bulbous onion dome, 4 chhatris & 4 minarets. */
export function buildTajMahal(mats: LandmarkMaterials): THREE.Group {
  const b = createBuckets();

  // Raised square marble terrace plinth
  addArchitecturalBox(b, 27.0, 2.8, 27.0, 0, 1.4, 0, "primary", 11, 2);

  // Blind arcade niches etched along the front & side plinth wall
  for (let i = -5; i <= 5; i++) {
    const nx = i * 2.25;
    pushSeg(b.heroPrimary, nx - 0.55, 0.25, 13.56, nx - 0.55, 1.85, 13.56);
    pushSeg(b.heroPrimary, nx - 0.55, 1.85, 13.56, nx, 2.32, 13.56);
    pushSeg(b.heroPrimary, nx, 2.32, 13.56, nx + 0.55, 1.85, 13.56);
    pushSeg(b.heroPrimary, nx + 0.55, 1.85, 13.56, nx + 0.55, 0.25, 13.56);
  }

  const py = 2.8;

  // Main chamfered cube mausoleum core
  addArchitecturalBox(b, 15.6, 10.6, 15.6, 0, py + 5.3, 0, "accent", 6, 5);

  // Monumental protruding front Pishtaq with pointed Mughal arch
  addArchFacade(b, 7.6, 12.6, 1.8, 5.1, 4.2, 9.8, true, [0, py, 7.6], 0, "primary", 5);
  // Inner recessed arch screens inside the Pishtaq iwan
  addArchFacade(b, 4.9, 9.4, 0.6, 2.8, 3.0, 6.2, true, [0, py, 6.7], 0, "accent", 2);

  // Symmetrical two-story flanking pointed bays
  for (const sx of [-5.5, 5.5]) {
    addArchFacade(b, 3.8, 5.2, 1.2, 2.2, 2.1, 4.1, true, [sx, py, 7.4], 0, "primary", 2);
    addArchFacade(b, 3.8, 5.2, 1.2, 2.2, 2.1, 4.1, true, [sx, py + 5.3, 7.4], 0, "primary", 2);
  }
  // Side iwan facades (for 3/4 view angle)
  addArchFacade(b, 7.2, 12.2, 1.6, 4.8, 4.0, 9.5, true, [7.6, py, 0], Math.PI / 2, "primary", 4);
  addArchFacade(b, 7.2, 12.2, 1.6, 4.8, 4.0, 9.5, true, [-7.6, py, 0], Math.PI / 2, "primary", 4);

  // Roof parapet & slender guldasta pinnacles on corners
  addArchitecturalBox(b, 16.0, 0.65, 16.0, 0, py + 10.9, 0, "primary", 8, 1);

  // Tall circular drum + iconic bulbous Onion Dome + Lotus Finial
  const drum = new THREE.CylinderGeometry(4.2, 4.25, 3.4, 24);
  pushGeom(b, drum, "primary", [0, py + 12.6, 0], [0, 0, 0], 10, true);
  drum.dispose();
  addOnionDome(b, 4.45, 9.8, [0, py + 14.3, 0], "primary", 24, 12);

  // 4 Octagonal Chhatri domes around the central dome
  for (const [cx, cz] of [[-4.8, 4.8], [4.8, 4.8], [-4.8, -4.8], [4.8, -4.8]]) {
    const baseC = new THREE.CylinderGeometry(1.4, 1.4, 2.2, 8);
    pushGeom(b, baseC, "accent", [cx, py + 12.1, cz], [0, 0, 0], 14, true);
    baseC.dispose();
    addOnionDome(b, 1.55, 3.0, [cx, py + 13.2, cz], "primary", 12, 5);
  }

  // 4 Tall slender corner minarets with 3 balconies
  for (const [mx, mz] of [[-12.2, 12.2], [12.2, 12.2], [-12.2, -12.2], [12.2, -12.2]]) {
    addMinaret(b, 1.05, 0.68, 16.2, [mx, py, mz], 3, false);
  }

  // Reflecting pool Charbagh axial perspective wireframe leading toward the highway
  for (let z = 14; z <= 32; z += 3.0) {
    pushSeg(b.coolEnv, -4.5, 0.04, z, 4.5, 0.04, z);
  }
  for (const px of [-4.5, -2.2, 2.2, 4.5]) {
    pushSeg(b.coolEnv, px, 0.04, 13.6, px, 0.04, 32.0);
  }
  addWireframeTree(b.coolEnv, -15, 18, 0.95);
  addWireframeTree(b.coolEnv, 15, 18, 0.95);

  return finalizeMonumentGroup(b, mats);
}

/** 3. Sanchi Stupa (MP) — Circular medhi drum, hemispherical anda dome, harmika + 3-tier chattra, ornate torana gate. */
export function buildSanchiStupa(mats: LandmarkMaterials): THREE.Group {
  const b = createBuckets();

  // Wide raised circular terrace (medhi)
  const medhiR = 11.4;
  const medhiH = 3.1;
  const medhi = new THREE.CylinderGeometry(medhiR, medhiR + 0.35, medhiH, 36, 2);
  pushGeom(b, medhi, "primary", [0, medhiH / 2, 0], [0, 0, 0], 10, true);
  medhi.dispose();

  // Outer vedika railing upright posts + triple crossbars at ground perimeter (gap at front torana)
  const outerR = 13.2;
  const posts = 44;
  for (let i = 0; i < posts; i++) {
    const a1 = (i / posts) * Math.PI * 2;
    const a2 = ((i + 1) / posts) * Math.PI * 2;
    // Leave clean opening around +Z axis (angle ~ Math.PI/2 in cos/sin? Wait: z = cos(a), x = sin(a))
    const frontGap = Math.abs(Math.sin(a1)) < 0.22 && Math.cos(a1) > 0;
    const px = Math.sin(a1) * outerR;
    const pz = Math.cos(a1) * outerR;
    pushSeg(b.heroAccent, px, 0, pz, px, 2.2, pz);
    if (!frontGap) {
      const nx = Math.sin(a2) * outerR;
      const nz = Math.cos(a2) * outerR;
      for (const h of [0.65, 1.35, 2.05]) {
        pushSeg(b.heroPrimary, px, h, pz, nx, h, nz);
      }
    }
  }

  // Upper ambulatory terrace balustrade on top of medhi
  const upperR = 11.1;
  for (let i = 0; i < 36; i++) {
    const a1 = (i / 36) * Math.PI * 2;
    const a2 = ((i + 1) / 36) * Math.PI * 2;
    const px = Math.sin(a1) * upperR;
    const pz = Math.cos(a1) * upperR;
    const nx = Math.sin(a2) * upperR;
    const nz = Math.cos(a2) * upperR;
    pushSeg(b.heroAccent, px, medhiH, pz, px, medhiH + 1.25, pz);
    pushSeg(b.heroPrimary, px, medhiH + 1.25, pz, nx, medhiH + 1.25, nz);
  }

  // Hemispherical Anda dome with rich wireframe meridians and masonry latitude rings
  const domeR = 9.4;
  const domeBaseY = medhiH + 0.1;
  const sphere = new THREE.SphereGeometry(domeR, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.49);
  pushGeom(b, sphere, "primary", [0, domeBaseY, 0], [0, 0, 0], 10, true);
  sphere.dispose();

  for (let lat = 1; lat <= 9; lat++) {
    const phi = (lat / 10) * (Math.PI * 0.48);
    const rr = Math.sin(phi) * domeR * 1.004;
    const ry = domeBaseY + Math.cos(phi) * domeR * 1.004;
    const segs = 32;
    for (let s = 0; s < segs; s++) {
      const a1 = (s / segs) * Math.PI * 2;
      const a2 = ((s + 1) / segs) * Math.PI * 2;
      pushSeg(
        b.heroAccent,
        Math.cos(a1) * rr,
        ry,
        Math.sin(a1) * rr,
        Math.cos(a2) * rr,
        ry,
        Math.sin(a2) * rr,
      );
    }
  }

  // Crown: Square Harmika enclosure + 3-tier Chattra umbrella spire
  const harmY = domeBaseY + domeR - 0.15;
  addArchitecturalBox(b, 3.6, 1.35, 3.6, 0, harmY + 0.65, 0, "primary", 4, 2);
  pushSeg(b.heroPrimary, 0, harmY + 1.3, 0, 0, harmY + 3.6, 0);
  for (const [tierY, tierR] of [[harmY + 2.0, 1.35], [harmY + 2.65, 1.0], [harmY + 3.2, 0.68]]) {
    const disc = new THREE.CylinderGeometry(tierR * 0.85, tierR, 0.25, 16);
    pushGeom(b, disc, "primary", [0, tierY, 0], [0, 0, 0], 12, true);
    disc.dispose();
  }

  // Ornate Front Torana Gateway (+Z facing the highway)
  const tz = outerR + 0.6;
  addArchitecturalBox(b, 0.72, 7.6, 0.72, -2.05, 3.8, tz, "primary", 1, 8);
  addArchitecturalBox(b, 0.72, 7.6, 0.72, 2.05, 3.8, tz, "primary", 1, 8);
  // Lion capitals
  addArchitecturalBox(b, 1.15, 0.9, 1.0, -2.05, 4.9, tz, "primary", 2, 2);
  addArchitecturalBox(b, 1.15, 0.9, 1.0, 2.05, 4.9, tz, "primary", 2, 2);
  // 3 stacked slightly curved Torana architraves with spiral volute ends
  for (const ay of [5.5, 6.65, 7.8]) {
    addArchitecturalBox(b, 7.4, 0.52, 0.55, 0, ay, tz, "primary", 6, 1);
    for (const sx of [-3.95, 3.95]) {
      addMedallion(b.heroPrimary, sx, ay, tz + 0.3, 0.38, 0, 6);
      addMedallion(b.heroPrimary, sx, ay, tz - 0.3, 0.38, 0, 6);
    }
  }
  // Spacer blocks & Dharmachakra wheel finial
  for (const ay of [6.05, 7.2]) {
    for (const sx of [-0.95, 0, 0.95]) {
      addArchitecturalBox(b, 0.34, 0.58, 0.45, sx, ay, tz, "accent");
    }
  }
  addMedallion(b.heroPrimary, 0, 8.65, tz, 0.62, 0, 8);

  addWireframeTree(b.coolEnv, -17, -4, 1.15);
  addWireframeTree(b.coolEnv, 17, 2, 1.2);
  addWireframeTree(b.coolEnv, -15, 11, 0.95);

  return finalizeMonumentGroup(b, mats);
}

/** 4. Gateway of India (Mumbai) — Indo-Saracenic pointed triumphal arch, flanking side bays & 4 domed corner turrets. */
export function buildGatewayOfIndia(mats: LandmarkMaterials): THREE.Group {
  const b = createBuckets();

  // Wide waterfront stepped plinth
  addArchitecturalBox(b, 28.0, 1.4, 11.2, 0, 0.7, 0, "primary", 10, 1);
  const py = 1.4;

  // Central monumental triumphal arch block with coffered pointed arch
  addArchFacade(b, 10.6, 17.4, 7.2, 6.2, 6.2, 12.2, true, [0, py, 0], 0, "primary", 5);
  addMedallion(b.heroPrimary, -3.5, py + 11.5, 3.65, 0.65, 0, 8);
  addMedallion(b.heroPrimary, 3.5, py + 11.5, 3.65, 0.65, 0, 8);

  // Flanking symmetric side wings with recessed pointed arches + lattice grille patterns
  for (const sx of [-9.4, 9.4]) {
    addArchFacade(b, 7.6, 13.4, 5.8, 3.1, 3.6, 6.8, true, [sx, py, 0], 0, "primary", 3);
    addArchitecturalBox(b, 7.6, 13.4, 5.8, sx, py + 6.7, 0, "accent", 4, 5, false);
    // Decorative lattice square above side arch
    addArchitecturalBox(b, 4.2, 2.0, 6.0, sx, py + 10.6, 0, "primary", 6, 3, false);
  }

  // Deep cantilevered chhajja cornice & bracket row across full width
  addArchitecturalBox(b, 27.6, 0.7, 8.2, 0, py + 13.6, 0, "primary", 14, 1);
  for (let bx = -12; bx <= 12; bx += 1.6) {
    pushSeg(b.heroPrimary, bx, py + 12.6, 3.1, bx, py + 13.3, 4.0);
  }

  // Perforated central parapet & domed attic pavilion above central arch
  addArchitecturalBox(b, 10.8, 3.4, 6.4, 0, py + 19.1, 0, "primary", 8, 2);
  addOnionDome(b, 2.15, 3.2, [0, py + 20.8, 0], "accent", 12, 5);

  // 4 Corner octagonal projecting turrets bounding the central bay
  for (const [tx, tz] of [[-5.6, 3.5], [5.6, 3.5], [-5.6, -3.5], [5.6, -3.5]]) {
    const turret = new THREE.CylinderGeometry(1.15, 1.32, 18.8, 8, 5);
    pushGeom(b, turret, "primary", [tx, py + 9.4, tz], [0, Math.PI / 8, 0], 12, true);
    turret.dispose();

    const collar = new THREE.CylinderGeometry(1.48, 1.25, 0.55, 8);
    pushGeom(b, collar, "primary", [tx, py + 13.6, tz], [0, Math.PI / 8, 0], 14, true);
    collar.dispose();

    // Open turret lantern ring & ribbed onion dome
    for (let p = 0; p < 8; p++) {
      const a = (p / 8) * Math.PI * 2;
      pushSeg(
        b.heroPrimary,
        tx + Math.cos(a) * 1.0,
        py + 18.8,
        tz + Math.sin(a) * 1.0,
        tx + Math.cos(a) * 1.0,
        py + 20.8,
        tz + Math.sin(a) * 1.0,
      );
    }
    addOnionDome(b, 1.35, 2.8, [tx, py + 20.8, tz], "primary", 12, 5);
  }

  // Waterfront bollard perimeter & subtle harbor horizon grid
  addBollardPerimeter(b.coolEnv, 0, 0, 15.8, 7.6, 0, 2.6, 0);
  addWireframeTree(b.coolEnv, -18, 2, 1.1);
  addWireframeTree(b.coolEnv, 18, -3, 1.0);

  return finalizeMonumentGroup(b, mats);
}

/** 5. Charminar (Hyderabad) — Square arcaded block with 4 grand pointed arches, upper gallery & 4 tall fluted minarets. */
export function buildCharminar(mats: LandmarkMaterials): THREE.Group {
  const b = createBuckets();

  // Elevated square terrace plinth
  addArchitecturalBox(b, 16.4, 1.4, 16.4, 0, 0.7, 0, "primary", 8, 1);
  const py = 1.4;

  // 4 Grand Pointed Arches on N / S / E / W faces framing a vaulted open central chamber
  addArchFacade(b, 11.4, 11.0, 1.8, 6.4, 5.2, 9.6, true, [0, py, 5.1], 0, "primary", 4);
  addArchFacade(b, 11.4, 11.0, 1.8, 6.4, 5.2, 9.6, true, [0, py, -5.1], 0, "primary", 4);
  addArchFacade(b, 11.4, 11.0, 1.8, 6.4, 5.2, 9.6, true, [5.1, py, 0], Math.PI / 2, "primary", 4);
  addArchFacade(b, 11.4, 11.0, 1.8, 6.4, 5.2, 9.6, true, [-5.1, py, 0], Math.PI / 2, "primary", 4);

  // Medallions above the pointed arches on every face
  for (const [mx, mz, ry] of [[0, 6.08, 0], [0, -6.08, 0], [6.08, 0, Math.PI / 2], [-6.08, 0, Math.PI / 2]]) {
    addMedallion(b.heroPrimary, mx, py + 9.4, mz, 0.68, ry, 8);
  }

  // Overhanging upper gallery cornice
  addArchitecturalBox(b, 13.8, 0.65, 13.8, 0, py + 11.2, 0, "primary", 10, 1);

  // Double-tier open arcade gallery wrapping all 4 faces
  addArchitecturalBox(b, 12.6, 3.6, 12.6, 0, py + 13.3, 0, "primary", 12, 2);
  // Row of 7 arched openings etched on each upper gallery face
  for (let i = -3; i <= 3; i++) {
    const off = i * 1.45;
    for (const sgn of [-1, 1]) {
      pushSeg(b.heroPrimary, off - 0.35, py + 11.8, sgn * 6.34, off - 0.35, py + 13.4, sgn * 6.34);
      pushSeg(b.heroPrimary, off - 0.35, py + 13.4, sgn * 6.34, off, py + 13.9, sgn * 6.34);
      pushSeg(b.heroPrimary, off, py + 13.9, sgn * 6.34, off + 0.35, py + 13.4, sgn * 6.34);
      pushSeg(b.heroPrimary, off + 0.35, py + 13.4, sgn * 6.34, off + 0.35, py + 11.8, sgn * 6.34);

      pushSeg(b.heroPrimary, sgn * 6.34, py + 11.8, off - 0.35, sgn * 6.34, py + 13.4, off - 0.35);
      pushSeg(b.heroPrimary, sgn * 6.34, py + 13.4, off - 0.35, sgn * 6.34, py + 13.9, off);
      pushSeg(b.heroPrimary, sgn * 6.34, py + 13.9, off, sgn * 6.34, py + 13.4, off + 0.35);
      pushSeg(b.heroPrimary, sgn * 6.34, py + 13.4, off + 0.35, sgn * 6.34, py + 11.8, off + 0.35);
    }
  }
  // Ornate parapet roof cresting
  addArchitecturalBox(b, 13.2, 0.9, 13.2, 0, py + 15.5, 0, "primary", 14, 1);

  // 4 Tall Fluted Corner Minarets with double overhanging balconies & bulbous domes
  for (const [mx, mz] of [[-6.5, 6.5], [6.5, 6.5], [-6.5, -6.5], [6.5, -6.5]]) {
    // Corner buttress base cylinder
    const buttress = new THREE.CylinderGeometry(1.72, 1.88, 11.2, 12, 4);
    pushGeom(b, buttress, "primary", [mx, py + 5.6, mz], [0, 0, 0], 12, true);
    buttress.dispose();
    // Soaring fluted minaret rising high above gallery
    addMinaret(b, 1.48, 1.12, 11.5, [mx, py + 11.2, mz], 2, true);
  }

  addBollardPerimeter(b.coolEnv, 0, 0, 10.6, 10.6, 0, 2.4, 3.2);
  addWireframeTree(b.coolEnv, -15, 4, 1.1);
  addWireframeTree(b.coolEnv, 15, -5, 1.15);

  return finalizeMonumentGroup(b, mats);
}

/** Build the continuous multi-lane NH wireframe highway deck, poles, roadside trees & sky perspective rays. */
export function buildHighwayCorridor(mats: LandmarkMaterials, zStart = 30, zEnd = -500) {
  const group = new THREE.Group();
  const length = zStart - zEnd;
  const zMid = (zStart + zEnd) / 2;

  // Matte dark road deck plane (prevents distant star/ground lines bleeding under road)
  const deckGeo = new THREE.PlaneGeometry(24, length);
  deckGeo.rotateX(-Math.PI / 2);
  const deckMat = new THREE.MeshBasicMaterial({ color: 0x070709 });
  const deck = new THREE.Mesh(deckGeo, deckMat);
  deck.position.set(0, -0.02, zMid);
  group.add(deck);

  const roadLines: number[] = [];
  const accentLines: number[] = [];

  // Continuous perspective carriageway lane boundaries
  for (const x of [-5.2, -2.6, 2.6, 5.2]) {
    pushSeg(roadLines, x, 0.01, zStart, x, 0.01, zEnd);
  }
  // Dual median curb lines
  for (const x of [-0.25, 0.25]) {
    pushSeg(accentLines, x, 0.04, zStart, x, 0.04, zEnd);
  }
  // Outer shoulder & roadside grid rails
  for (const x of [-7.6, -12.0, 7.6, 12.0]) {
    pushSeg(roadLines, x, 0.01, zStart, x, 0.01, zEnd);
  }

  // Dashed lane markings, transverse grid expansion joints, lampposts & roadside trees
  for (let z = zStart; z >= zEnd; z -= 8) {
    // Dashed lane dividers
    pushSeg(accentLines, -3.9, 0.02, z, -3.9, 0.02, z - 3.6);
    pushSeg(accentLines, 3.9, 0.02, z, 3.9, 0.02, z - 3.6);
    // Faint transverse ground grid lines (signature blueprint perspective depth)
    if (Math.abs(z % 16) < 0.1) {
      pushSeg(roadLines, -38, -0.01, z, -5.2, -0.01, z);
      pushSeg(roadLines, 5.2, -0.01, z, 38, -0.01, z);
    }
    // Modernist highway lampposts alternating outside shoulders
    if (Math.abs(z % 24) < 0.1) {
      for (const side of [-1, 1]) {
        const px = side * 6.8;
        pushSeg(roadLines, px, 0, z, px, 5.6, z);
        pushSeg(roadLines, px, 5.6, z, px - side * 1.4, 5.9, z);
      }
    }
    // Cool wireframe trees scattered safely off shoulder
    if (Math.abs(z % 32) < 0.1) {
      addWireframeTree(roadLines, -14.5 - (Math.abs(z * 7) % 6), z - 4, 0.9);
      addWireframeTree(roadLines, 14.5 + (Math.abs(z * 11) % 6), z + 4, 0.95);
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute("position", new THREE.Float32BufferAttribute(roadLines, 3));
  group.add(new THREE.LineSegments(roadGeo, mats.envLine));

  const accentGeo = new THREE.BufferGeometry();
  accentGeo.setAttribute("position", new THREE.Float32BufferAttribute(accentLines, 3));
  group.add(new THREE.LineSegments(accentGeo, mats.heroAccentLine));

  // Dotted architectural perspective guide rays through the upper dark sky (matching monument images)
  const rayPts: number[] = [];
  const rayCoords: Array<[number, number]> = [
    [-22, 24],
    [-11, 29],
    [11, 29],
    [22, 24],
    [-34, 15],
    [34, 15],
  ];
  for (const [rx, ry] of rayCoords) {
    for (let z = zStart; z >= zEnd; z -= 4.2) {
      rayPts.push(rx, ry, z);
    }
  }
  const rayGeo = new THREE.BufferGeometry();
  rayGeo.setAttribute("position", new THREE.Float32BufferAttribute(rayPts, 3));
  const rayMat = new THREE.PointsMaterial({
    color: 0x5e5a52,
    size: 0.24,
    transparent: true,
    opacity: 0.28,
    sizeAttenuation: true,
  });
  group.add(new THREE.Points(rayGeo, rayMat));

  return group;
}
