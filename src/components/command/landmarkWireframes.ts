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
  // Read the index directly. Expanding normals and UVs here used to create
  // hundreds of temporary buffers that never reached the renderer.
  const count = geoms.reduce((sum, g) => sum + (g.index?.count ?? g.getAttribute("position").count), 0);
  const out = new Float32Array(count * 3);
  let offset = 0;
  for (const g of geoms) {
    const positions = g.getAttribute("position");
    if (g.index) {
      for (const i of g.index.array) {
        out[offset++] = positions.getX(i);
        out[offset++] = positions.getY(i);
        out[offset++] = positions.getZ(i);
      }
    } else {
      out.set(positions.array, offset);
      offset += positions.array.length;
    }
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
  outline?: THREE.EdgesGeometry,
) {
  const mat = new THREE.Matrix4().compose(
    new THREE.Vector3(pos[0], pos[1], pos[2]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])),
    new THREE.Vector3(1, 1, 1),
  );

  const edges = outline ?? new THREE.EdgesGeometry(geom, thresholdDeg);
  const ePos = edges.getAttribute("position");
  const dest =
    target === "primary" ? buckets.heroPrimary : target === "accent" ? buckets.heroAccent : buckets.coolEnv;
  const v = new THREE.Vector3();
  for (let i = 0; i < ePos.count; i++) {
    v.fromBufferAttribute(ePos, i).applyMatrix4(mat);
    dest.push(v.x, v.y, v.z);
  }
  if (!outline) edges.dispose();

  if (addOccluder) {
    const clone = new THREE.BufferGeometry();
    clone.setAttribute("position", geom.getAttribute("position").clone());
    clone.setIndex(geom.index);
    clone.applyMatrix4(mat);
    buckets.occluders.push(clone);
  }
}

// Reuse one box topology for the repeated masonry, posts and cornices.
const unitBox = new THREE.BoxGeometry();
const boxEdges = new THREE.EdgesGeometry(unitBox).getAttribute("position");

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
  const dest = target === "primary" ? buckets.heroPrimary : target === "accent" ? buckets.heroAccent : buckets.coolEnv;
  for (let i = 0; i < boxEdges.count; i++) {
    dest.push(x + w * boxEdges.getX(i), y + h * boxEdges.getY(i), z + d * boxEdges.getZ(i));
  }
  if (addOccluder) {
    const box = new THREE.BufferGeometry();
    box.setAttribute("position", unitBox.getAttribute("position").clone());
    box.setIndex(unitBox.index);
    buckets.occluders.push(box.scale(w, h, d).translate(x, y, z));
  }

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

// Facade ornament shares the monument's line buffers and depth pass.
function facade(b: WireframeBuckets, x: number, y: number, z: number, yaw = 0) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  function line(u: number, v: number, endU: number, endV: number, bright = false) {
    pushSeg(bright ? b.heroPrimary : b.heroAccent, x + u * cos, y + v, z - u * sin,
      x + endU * cos, y + endV, z - endU * sin);
  }
  function frame(cx: number, base: number, w: number, h: number, bright = false) {
    const l = cx - w / 2, r = cx + w / 2;
    line(l, base, r, base, bright);
    line(l, base + h, r, base + h, bright);
    line(l, base, l, base + h, bright);
    line(r, base, r, base + h, bright);
  }
  function niche(cx: number, base: number, w: number, h: number, bright = false) {
    const spring = base + h * .62;
    for (const sign of [-1, 1]) {
      let u = cx + sign * w / 2, v = spring;
      line(u, base, u, v, bright);
      for (let i = 1; i <= 8; i++) {
        const t = i / 8;
        const nextU = cx + sign * w * .5 * (1 - t) * (1 + .7 * t);
        const nextV = spring + (base + h - spring) * t * (1.6 - .6 * t);
        line(u, v, nextU, nextV, bright);
        u = nextU;
        v = nextV;
      }
    }
    line(cx - w / 2, base, cx + w / 2, base, bright);
  }
  function lattice(cx: number, base: number, cols: number, rows: number, pitch: number) {
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const u = cx + (i - cols / 2) * pitch, v = base + j * pitch;
        const r = pitch / 2;
        line(u, v + r, u + r, v);
        line(u + r, v, u + pitch, v + r);
        line(u + pitch, v + r, u + r, v + pitch);
        line(u + r, v + pitch, u, v + r);
      }
    }
  }
  return { line, frame, niche, lattice };
}

function ring(arr: number[], x: number, y: number, z: number, radius: number, n = 32) {
  for (let i = 0; i < n; i++) {
    const a = i * 2 * Math.PI / n, b = (i + 1) * 2 * Math.PI / n;
    pushSeg(arr, x + radius * Math.sin(a), y, z + radius * Math.cos(a),
      x + radius * Math.sin(b), y, z + radius * Math.cos(b));
  }
}

// Portals with identical proportions repeat across each facade. Triangulate
// the shape and extract its edges just once per distinct set of dimensions.
const portals = new Map<string, { solid: THREE.BufferGeometry; outline: THREE.EdgesGeometry }>();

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
  const key = [width, height, depth, archW, archSpringY, archApexY, pointed].join("/");
  let portal = portals.get(key);
  if (!portal) {
    const shape = new THREE.Shape();
    shape.moveTo(-hw, 0);
    shape.lineTo(-haw, 0);
    shape.lineTo(-haw, archSpringY);
    if (pointed) {
      shape.quadraticCurveTo(-haw * .85, archApexY * .88, 0, archApexY);
      shape.quadraticCurveTo(haw * .85, archApexY * .88, haw, archSpringY);
    } else {
      shape.absarc(0, archSpringY, haw, Math.PI, 0, true);
    }
    shape.lineTo(haw, 0);
    shape.lineTo(hw, 0);
    shape.lineTo(hw, height);
    shape.lineTo(-hw, height);
    shape.closePath();

    const solid = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 16 });
    solid.translate(0, 0, -depth / 2);
    solid.deleteAttribute("normal");
    solid.deleteAttribute("uv");
    const outline = new THREE.EdgesGeometry(solid, 14);
    portal = { solid, outline };
    portals.set(key, portal);
  }
  pushGeom(buckets, portal.solid, target, pos, [0, rotY, 0], 14, true, portal.outline);

  // Add inner coffered barrel-vault ribs inside the arch soffit
  if (vaultRibs > 0) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0));
    const origin = new THREE.Vector3(...pos);
    const pt = new THREE.Vector3();
    const pt2 = new THREE.Vector3();
    const ringSteps = 24;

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

    // Concentric mouldings and individual wedge stones follow the same
    // profile as the opening, including the returns on the rear face.
    const band = Math.min((hw - haw) * .55, (height - archApexY) * .58, haw * .24);
    for (const face of [-1, 1]) {
      const offset = face * (depth / 2 + .025);
      const f = facade(buckets, pos[0] + Math.sin(rotY) * offset, pos[1], pos[2] + Math.cos(rotY) * offset, rotY);
      for (const amount of [.18, .84, 1]) {
        const k = 1 + amount * band / haw;
        const ky = 1 + amount * band / (archApexY - archSpringY);
        for (const side of [-1, 1]) f.line(side * haw * k, 0, side * haw * k, archSpringY);
        for (let i = 0; i < ringSteps; i++) {
          const [x, y] = archPoint(i / ringSteps);
          const [x2, y2] = archPoint((i + 1) / ringSteps);
          const v = archSpringY + (y - archSpringY) * ky;
          f.line(x * k, v, x2 * k, archSpringY + (y2 - archSpringY) * ky, amount === 1);
          if (amount === 1 && (haw > 2 || i % 2 === 0)) f.line(x, y, x * k, v);
        }
      }
    }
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
  // A continuous ogee silhouette, lotus crown and bead finial. Drawing the
  // ribs explicitly avoids the diagonal edges of a triangulated sphere.
  const [x, y, z] = pos;
  const shape = [
    [.84, 0], [.92, .03], [.92, .06], [1, .16], [1.035, .26], [1, .37],
    [.91, .46], [.76, .54], [.56, .60], [.35, .66], [.20, .73],
    [.14, .76], [.15, .79], [.06, .81], [.09, .85], [.045, .89], [.008, 1],
  ];
  const profile = shape.map(([r, h]) => new THREE.Vector2(r * radius, h * height));
  const lathe = new THREE.LatheGeometry(profile, meridians);
  lathe.translate(x, y, z);
  buckets.occluders.push(lathe);
  const ink = target === "primary" ? buckets.heroPrimary : buckets.heroAccent;
  for (const index of [0, 2, 10, 12, 14]) {
    const p = profile[index];
    ring(ink, x, y + p.y, z, p.x, meridians);
  }
  const courses = Math.min(8, rings);
  for (let j = 1; j < courses; j++) {
    const p = profile[2 + Math.round(8 * j / courses)];
    ring(buckets.heroAccent, x, y + p.y, z, p.x, meridians);
  }
  for (let i = 0; i < meridians; i++) {
    const a = i * Math.PI * 2 / meridians;
    const dx = Math.sin(a), dz = Math.cos(a);
    for (let j = 1; j < profile.length; j++) {
      const p = profile[j - 1], q = profile[j];
      pushSeg(i % 2 ? buckets.heroAccent : ink,
        x + p.x * dx, y + p.y, z + p.x * dz, x + q.x * dx, y + q.y, z + q.x * dz);
    }
    if (radius > 2) {
      for (const sign of [-1, 1]) {
        const side = a + sign * Math.PI / meridians;
        pushSeg(ink, x + .59 * radius * dx, y + .60 * height, z + .59 * radius * dz,
          x + .255 * radius * Math.sin(side), y + .72 * height, z + .255 * radius * Math.cos(side));
      }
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
    // Balcony rails, corbels and stone courses around the shaft.
    ring(buckets.heroPrimary, pos[0], by + .69, pos[2], curR * 1.48, 16);
    ring(buckets.heroAccent, pos[0], by + .43, pos[2], curR * 1.48, 16);
    ring(buckets.heroAccent, pos[0], by - .38, pos[2], curR * 1.12, 16);
    for (let i = 0; i < 16; i++) {
      const dx = curR * Math.sin(i * Math.PI / 8), dz = curR * Math.cos(i * Math.PI / 8);
      pushSeg(buckets.heroAccent, pos[0] + 1.48 * dx, by + .19, pos[2] + 1.48 * dz,
        pos[0] + 1.48 * dx, by + .69, pos[2] + 1.48 * dz);
      pushSeg(buckets.heroAccent, pos[0] + dx, by - .68, pos[2] + dz,
        pos[0] + 1.45 * dx, by + .14, pos[2] + 1.45 * dz);
    }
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
  for (const h of [0, .12, chhatriH - .15, chhatriH]) ring(buckets.heroPrimary, pos[0], topY + h, pos[2], topR * 1.25, 16);
  for (let j = 1; j < 16; j++) {
    ring(buckets.heroAccent, pos[0], pos[1] + height * j / 16, pos[2], THREE.MathUtils.lerp(baseR, topR, j / 16), radial);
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
      color: 0x80796f,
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

  // Projecting imposts, masonry joints, and recessed stone panels.
  for (const side of [-1, 1]) {
    const cx = side * 7.9;
    for (const h of [1.94, 7.42, 7.78, 14.58]) {
      addArchitecturalBox(b, 5.1, .16, 7.04, cx, h, 0);
    }
    const end = facade(b, side * 10.35, 0, 0, side * Math.PI / 2);
    end.frame(0, 2.24, 5.65, 11.9, true);
    end.niche(0, 2.26, 4.65, 9.74, true);
    end.niche(0, 2.26, 4.16, 9.18);
    for (const face of [-1, 1]) {
      const f = facade(b, cx, 0, face * 3.37);
      f.frame(0, 2.25, 3.95, 4.83, true);
      f.frame(0, 2.48, 3.52, 4.38);
      f.frame(0, 8.18, 3.95, 5.94);
      for (let j = 0; j < 8; j++) {
        const y = 2.56 + j * .59;
        f.line(-1.76, y, 1.76, y);
        const u = j % 2 ? .65 : -.65;
        f.line(u, y, u, y + .59);
      }
      for (const u of [-2.24, 2.24]) f.line(u, 2, u, 14.5, true);
      f.frame(side * .44, 8.52, 2.72, 1.54, true);
      f.lattice(side * .44, 8.69, 6, 3, .4);
    }
  }
  for (const [h, w, d] of [[14.92, 21.3, 7.15], [16.18, 21.1, 7.22], [18.46, 20.1, 6.1], [20.21, 18.2, 5.4]]) {
    addArchitecturalBox(b, w, .15, d, 0, h, 0);
  }
  for (let i = -19; i <= 19; i++) addArchitecturalBox(b, .29, .32, 7.28, i * .53, 14.75, 0, "accent");
  const frieze = facade(b, 0, 0, 2.96);
  frieze.frame(0, 16.44, 8.74, 1.67, true);
  frieze.frame(0, 16.63, 8.36, 1.29);
  for (let i = -5; i <= 5; i++) addMedallion(b.heroAccent, i * .7, 17.25, 2.99, .26);
  for (const h of [21.52, 21.85, 22.06]) ring(b.heroPrimary, 0, h, 0, 4.48 - (h - 21.52) * .84);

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

  // Inner outlines of the front arcade
  for (let i = -5; i <= 5; i++) {
    const nx = i * 2.25;
    pushSeg(b.heroPrimary, nx - 0.55, 0.25, 13.56, nx - 0.55, 1.85, 13.56);
    pushSeg(b.heroPrimary, nx - 0.55, 1.85, 13.56, nx, 2.32, 13.56);
    pushSeg(b.heroPrimary, nx, 2.32, 13.56, nx + 0.55, 1.85, 13.56);
    pushSeg(b.heroPrimary, nx + 0.55, 1.85, 13.56, nx + 0.55, 0.25, 13.56);
  }

  const py = 2.8;

  // Set the walls back behind the projecting portals so the inner screens
  // remain visible across the full camera sweep.
  addArchitecturalBox(b, 14.6, 10.6, 14.6, 0, py + 5.3, 0, "accent");
  for (let i = 0; i < 4; i++) {
    const angle = i * Math.PI / 2;
    const dx = Math.sin(angle), dz = Math.cos(angle);
    const at = (u: number, h: number, depth: number): [number, number, number] =>
      [u * dz + depth * dx, py + h, depth * dz - u * dx];
    addArchFacade(b, 7.6, 12.6, 1.7, 5.1, 4.2, 9.8, true, at(0, 0, 7.75), angle);
    const outer = facade(b, ...at(0, 0, 8.63), angle);
    outer.frame(0, .16, 7.22, 12.16, true);
    outer.frame(0, .3, 6.91, 11.84);
    outer.lattice(0, 10.74, 14, 2, .44);
    const inner = facade(b, ...at(0, 0, 7.335), angle);
    inner.niche(0, 0, 4.42, 8.98, true);
    inner.frame(0, .04, 3.4, 5.37, true);
    inner.niche(0, 0, 2.4, 4.8, true);
    inner.lattice(0, .16, 6, 8, .39);
    addMedallion(b.heroPrimary, ...at(0, 6.4, 7.36), .62, angle);
    const plinth = facade(b, ...at(0, -py, 13.57), angle);
    for (let j = -5; j <= 5; j++) plinth.niche(j * 2.25, .21, 1.65, 2.26);
    for (const side of [-1, 1]) {
      const u = side * 5.59;
      for (const h of [0, 5.25]) {
        addArchFacade(b, 3.58, 5.24, .92, 2.44, 2.1, 4.16, true, at(u, h, 7.52), angle, "primary", 2);
        const bay = facade(b, ...at(u, h, 8.01), angle);
        bay.frame(0, .1, 3.28, 4.94);
        inner.niche(u, h + .26, 1.78, 3.32, true);
        inner.lattice(u, h + .32, 5, 6, .32);
      }
      for (const u of [side * 3.69, side * 7.33]) {
        const top = Math.abs(u) < 4 ? 13.21 : 11.8;
        const [px, , pz] = at(u, 0, Math.abs(u) < 4 ? 8.65 : 8.02);
        for (const off of [-.08, .08]) {
          pushSeg(b.heroPrimary, px + off * dz, py, pz - off * dx, px + off * dz, py + top, pz - off * dx);
        }
        addOnionDome(b, .2, .95, [px, py + top, pz], "accent", 8, 3);
      }
      addMedallion(b.heroPrimary, ...at(side * 2.45, 9.24, 8.65), .43, angle);
    }
  }
  for (const h of [10.55, 10.94, 11.18]) addArchitecturalBox(b, 16, .13, 16, 0, py + h, 0);

  // Tall circular drum + iconic bulbous Onion Dome + Lotus Finial
  const drum = new THREE.CylinderGeometry(4.2, 4.25, 3.4, 24);
  pushGeom(b, drum, "primary", [0, py + 12.6, 0], [0, 0, 0], 10, true);
  drum.dispose();
  for (const h of [11.28, 11.59, 13.92, 14.24]) ring(b.heroPrimary, 0, py + h, 0, 4.34);
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12;
    facade(b, 4.28 * Math.sin(a), py, 4.28 * Math.cos(a), a).niche(0, 11.63, .88, 2.15);
  }
  addOnionDome(b, 4.45, 9.8, [0, py + 14.3, 0], "primary", 24, 12);

  // 4 Octagonal Chhatri domes around the central dome
  for (const [cx, cz] of [[-4.8, 4.8], [4.8, 4.8], [-4.8, -4.8], [4.8, -4.8]]) {
    const baseC = new THREE.CylinderGeometry(1.4, 1.4, 2.2, 8);
    pushGeom(b, baseC, "accent", [cx, py + 12.1, cz], [0, 0, 0], 14, true);
    baseC.dispose();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      facade(b, cx + 1.43 * Math.sin(a), py, cz + 1.43 * Math.cos(a), a).niche(0, 11.23, .83, 1.86, true);
    }
    ring(b.heroPrimary, cx, py + 13.17, cz, 1.73, 16);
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
  addWireframeTree(b.coolEnv, 9, 18, 0.95);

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
    const frontGap = Math.abs(Math.sin((a1 + a2) / 2)) < .26 && Math.cos(a1) > 0;
    const px = Math.sin(a1) * outerR;
    const pz = Math.cos(a1) * outerR;
    if (!frontGap || Math.abs(Math.sin(a1)) > .26) {
      addArchitecturalBox(b, .36, 2.32, .36, px, 1.16, pz, "accent");
    }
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

  // Staggered masonry follows the hemisphere, with fewer joints near the top.
  for (let row = 0; row < 18; row++) {
    const a = row * Math.PI / 36;
    const r = domeR + .035;
    ring(row % 3 ? b.heroAccent : b.heroPrimary, 0, domeBaseY + r * Math.sin(a), 0, r * Math.cos(a), 56);
    const count = Math.max(8, Math.round(40 * Math.cos(a)));
    for (let j = 0; j < count; j++) {
      const az = (j + (row % 2) * .5) * 2 * Math.PI / count;
      const point = (angle: number): [number, number, number] =>
        [r * Math.cos(angle) * Math.sin(az), domeBaseY + r * Math.sin(angle), r * Math.cos(angle) * Math.cos(az)];
      pushSeg(b.heroAccent, ...point(a), ...point(a + Math.PI / 36));
    }
  }
  for (const h of [.22, .57, 1.16, 1.78, 2.37, 2.85, 3.13]) {
    ring(b.heroAccent, 0, h, 0, medhiR + .42 - h * .11, 48);
  }
  for (let i = 0; i < 10; i++) {
    const h = (i + 1) * medhiH / 10;
    addArchitecturalBox(b, 3.9, h, .43, 0, h / 2, 15.5 - i * .42, "primary", 4);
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
  addMedallion(b.heroPrimary, 0, 8.86, tz, .81, 0, 16);
  for (const side of [-1, 1]) {
    const x = side * 2.05;
    for (const h of [.36, 1.15, 4.43, 5.28]) addArchitecturalBox(b, 1.04, .16, .98, x, h, tz);
    const post = facade(b, x, 0, tz + .38);
    post.frame(0, 1.32, .52, 2.97, true);
    for (const h of [1.75, 2.77, 3.81]) addMedallion(b.heroAccent, x, h, tz + .4, .23);
    for (const h of [5.5, 6.65, 7.8]) {
      const beam = facade(b, 0, h, tz + .32);
      for (let i = 1; i <= 8; i++) {
        const u = side * .42 * i;
        beam.line(u - .2, 0, u, .22);
        beam.line(u, .22, u + .2, 0);
      }
      for (const dy of [-.24, .24]) {
        beam.line(3.72 * side, dy, 4.42 * side, dy + .24, true);
        beam.line(4.42 * side, dy + .24, 4.65 * side, dy + .62, true);
      }
    }
  }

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

  // Projecting cornices, pierced screens and crenellated roof edges.
  for (const h of [13.07, 14.08]) addArchitecturalBox(b, 27.86, .13, 8.46, 0, py + h, 0);
  for (const h of [17.42, 20.74]) addArchitecturalBox(b, 11.34, .26, 7.66, 0, py + h, 0);
  for (const face of [-1, 1]) {
    const attic = facade(b, 0, py, face * 3.25);
    for (let j = -4; j <= 4; j++) {
      attic.niche(j * 1.03, 17.9, .74, 2.36, true);
      attic.niche(j * 1.03, 18.02, .47, 1.76);
    }
    const center = facade(b, 0, py, face * 3.65);
    center.frame(0, 14.34, 8.44, 2.63, true);
    center.lattice(0, 14.66, 20, 5, .4);
    for (const side of [-1, 1]) {
      const x = side * 9.4;
      const wing = facade(b, x, py, face * 3.04);
      wing.frame(0, 9.35, 4.78, 2.56, true);
      wing.lattice(0, 9.62, 10, 5, .4);
      wing.frame(0, .28, 4.99, 8.54);
      for (let i = -3; i <= 3; i++) wing.niche(i * .96, 14.03, .84, .89, true);
      for (const offset of [-2.73, 2.73]) {
        addArchitecturalBox(b, .36, 12.92, .55, x + offset, py + 6.46, face * 3);
        for (const h of [.4, 3.6, 8.15, 12.74]) addArchitecturalBox(b, .65, .21, .81, x + offset, py + h, face * 3);
      }
      for (let i = 0; i < 5; i++) {
        const u = side * (7.21 + i * 1.31);
        addArchitecturalBox(b, .86, .67, .68, u, py + 15.43, face * 3.13);
      }
      addArchitecturalBox(b, 6.96, .22, .8, x, py + 15, face * 3.13);
    }
  }
  for (let j = -5; j <= 5; j++) {
    addArchitecturalBox(b, .52, .64, 6.82, j * .9, py + 21.13, 0, "accent");
  }

  // 4 Corner octagonal projecting turrets bounding the central bay
  for (const [tx, tz] of [[-5.6, 3.5], [5.6, 3.5], [-5.6, -3.5], [5.6, -3.5]]) {
    const turret = new THREE.CylinderGeometry(1.15, 1.32, 18.8, 8, 5);
    pushGeom(b, turret, "primary", [tx, py + 9.4, tz], [0, Math.PI / 8, 0], 12, true);
    turret.dispose();

    const collar = new THREE.CylinderGeometry(1.48, 1.25, 0.55, 8);
    pushGeom(b, collar, "primary", [tx, py + 13.6, tz], [0, Math.PI / 8, 0], 14, true);
    collar.dispose();
    for (const h of [.52, 1.07, 5.73, 6.16, 12.97, 14, 17.98, 18.83, 20.72]) {
      ring(b.heroPrimary, tx, py + h, tz, h > 13 ? 1.37 : 1.44, 16);
    }
    for (let j = 0; j < 8; j++) {
      const a = j * Math.PI / 4;
      facade(b, tx + 1.29 * Math.sin(a), py, tz + 1.29 * Math.cos(a), a).niche(0, 6.5, .72, 5.96);
    }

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

  // Four clock faces and two levels of arcades, aligned with the main openings.
  addArchitecturalBox(b, 13.8, .65, 13.8, 0, py + 11.2, 0, "primary", 10);
  addArchitecturalBox(b, 12.03, 3.6, 12.03, 0, py + 13.3, 0, "accent");
  for (const h of [10.81, 11.62, 13.83, 14.99]) addArchitecturalBox(b, 13.18, .14, 13.18, 0, py + h, 0);
  for (let i = 0; i < 4; i++) {
    const yaw = i * Math.PI / 2;
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    const front = facade(b, 6.1 * dx, py, 6.1 * dz, yaw);
    const gallery = facade(b, 6.37 * dx, py, 6.37 * dz, yaw);
    addMedallion(b.heroPrimary, 6.21 * dx, py + 10.01, 6.21 * dz, .71, yaw, 12);
    front.line(0, 10.01, -.28, 10.29, true);
    front.line(0, 10.01, .41, 10.24, true);
    for (const side of [-1, 1]) {
      front.frame(side * 4.37, .35, .84, 4.55);
      front.niche(side * 4.37, .58, .6, 3.94, true);
      addMedallion(b.heroPrimary, dx * 6.12 + side * dz * 3.24, py + 9.25, dz * 6.12 - side * dx * 3.24, .56, yaw, 12);
      for (const h of [1.07, 5, 5.27]) front.line(side * 3.21, h, side * 5.56, h, true);
    }
    for (let j = -3; j <= 3; j++) {
      const u = j * 1.42;
      gallery.niche(u, 11.71, 1.12, 1.94, true);
      front.niche(u, 11.74, .78, 1.64);
      gallery.lattice(u, 11.78, 4, 2, .26);
      const x = dx * 6.32 + dz * (u + .67), z = dz * 6.32 - dx * (u + .67);
      addArchitecturalBox(b, .33, 1.98, .33, x, py + 12.67, z);
    }
    for (let j = -6; j <= 6; j++) {
      gallery.niche(j * .76, 14.04, .58, .86, true);
      gallery.niche(j * .76, 15.98, .58, .51);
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
    for (const h of [.25, .47, 1.14, 4.84, 5.2, 5.47, 9.9, 10.26, 10.85]) {
      ring(b.heroPrimary, mx, py + h, mz, 2.02 - h * .012, 24);
    }
    for (let j = 0; j < 12; j++) {
      const a = j * Math.PI / 6;
      const panel = facade(b, mx + 1.88 * Math.sin(a), py, mz + 1.88 * Math.cos(a), a);
      panel.niche(0, 1.33, .71, 3.24);
      panel.niche(0, 5.72, .71, 3.86);
    }
    // Soaring fluted minaret rising high above gallery
    addMinaret(b, 1.48, 1.12, 11.5, [mx, py + 11.2, mz], 2, true);
  }

  addBollardPerimeter(b.coolEnv, 0, 0, 10.6, 10.6, 0, 2.4, 3.2);
  addWireframeTree(b.coolEnv, -15, 4, 1.1);
  addWireframeTree(b.coolEnv, 15, -5, 1.15);

  return finalizeMonumentGroup(b, mats);
}

/** Build the continuous multi-lane NH wireframe highway deck, poles, roadside trees & sky perspective rays. */
export function buildHighwayCorridor(mats: LandmarkMaterials, zStart = 32, zEnd = -500) {
  const group = new THREE.Group();
  const length = zStart - zEnd;
  const zMid = (zStart + zEnd) / 2;

  // Matte dark road deck plane (prevents distant star/ground lines bleeding under road)
  const deckGeo = new THREE.PlaneGeometry(24, length);
  deckGeo.rotateX(-Math.PI / 2);
  // Project the guide lights onto the asphalt in world units. Derivatives
  // keep the highlights thin and stable at the vanishing point.
  const deckMat = new THREE.ShaderMaterial({
    vertexShader: `
      varying vec3 world;
      void main() {
        world = (modelMatrix * vec4(position, 1.)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
      }`,
    fragmentShader: `
      varying vec3 world;
      void main() {
        float x = abs(world.x);
        float z = world.z;
        float dist = length(world - cameraPosition);
        float aa = max(fwidth(x), .008);
        float edge = abs(x - 5.18);
        float center = abs(x - .24);
        float glow = .19 * exp(-edge * 3.) + .11 * exp(-center * 5.);
        float strip = 1. - smoothstep(.015, .038 + aa, min(edge, center));
        float pools = pow(.5 + .5 * cos(z * .2617994), 5.) * exp(-abs(x - 5.5) * .48);
        vec3 gold = vec3(1., .57, .21);
        vec3 base = vec3(.046, .045, .051) + vec3(.038, .043, .058) * exp(-x*.25);
        base += gold * (glow + .78 * strip / (1. + 8. * aa) + pools * .18);
        gl_FragColor = vec4(mix(base, vec3(.035), smoothstep(30., 118., dist)), 1.);
      }`,
  });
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

  // Guard rails and reflectors provide a close depth reference during banks.
  for (const side of [-1, 1]) {
    for (const h of [.46, .67]) pushSeg(roadLines, side * 5.9, h, zStart, side * 5.9, h, zEnd);
    for (let z = zStart; z >= zEnd; z -= 4) {
      pushSeg(roadLines, side * 5.9, 0, z, side * 5.9, .72, z);
      pushSeg(accentLines, side * 5.9, .72, z, side * 5.9, .72, z - 1.8);
    }
  }

  // Dashed lane markings, transverse grid expansion joints, lampposts & roadside trees
  for (let z = Math.floor(zStart / 8) * 8; z >= zEnd; z -= 8) {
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
