import * as THREE from "three";
import type { VehicleClass } from "@/types";
import { BLUEPRINTS, type Blueprint, type Point } from "./vehicleBlueprints";

const TAU = Math.PI * 2;
const sides = [-1, 1];

// Keep the skin and ink in the same coordinates so the existing depth pass
// can distinguish visible edges from the fine lines behind each panel.
class Drawing {
  private positions: number[] = [];
  private tones: number[] = [];
  private panels: number[] = [];
  private indices: number[] = [];

  line(points: Point[], tone = .86, closed = false) {
    for (let i = 1; i < points.length + Number(closed); i++) {
      this.positions.push(...points[i - 1], ...points[i % points.length]);
      this.tones.push(tone, tone);
    }
  }

  // Join successive cross-sections with a skin. Outline the sections and
  // longitudinal seams separately to avoid triangulation lines.
  loft(rings: Point[][], ribs = .38, seams = .86, caps = true) {
    const n = rings[0].length;
    for (const [i, ring] of rings.entries()) {
      const start = this.panels.length / 3;
      ring.forEach(p => this.panels.push(...p));
      if (ribs) this.line(ring, i === 0 || i === rings.length - 1 ? .9 : ribs, true);
      for (let j = 0; j < n; j++) {
        const a = start + j, b = start + (j + 1) % n;
        if (i) this.indices.push(a - n, b - n, b, a - n, b, a);
        if (caps && (i === 0 || i === rings.length - 1) && j > 0 && j < n - 1) {
          this.indices.push(start, a, b);
        }
        if (!i && seams) this.line(rings.map(section => section[j]), seams);
      }
    }
  }

  box(x: number, y: number, z: number, length: number, height: number, width: number, tone = .75) {
    const [h, w] = [height / 2, width / 2];
    this.loft(sides.map(s => {
      const px = x + s * length / 2;
      return [[px, y - h, z - w], [px, y + h, z - w], [px, y + h, z + w], [px, y - h, z + w]];
    }), tone, tone);
  }

  tube(a: Point, b: Point, radius: number, tone = .62) {
    const axis = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)).normalize();
    const u = axis.clone().cross(Math.abs(axis.z) < .9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0)).normalize();
    const v = axis.clone().cross(u);
    const rings = [a, b].map(center => Array.from({ length: 16 }, (_, i) => {
      const t = TAU * i / 16;
      return new THREE.Vector3(...center).addScaledVector(u, radius * Math.cos(t))
        .addScaledVector(v, radius * Math.sin(t)).toArray() as Point;
    }));
    this.loft(rings, .5, 0);
    for (let i = 0; i < 16; i += 4) this.line([rings[0][i], rings[1][i]], tone);
  }

  wheel(x: number, z: number, r: number, width: number, bike = false) {
    const pt = (radius: number, depth: number, t: number): Point =>
      [x + radius * r * Math.cos(t), r + radius * r * Math.sin(t), z + depth * width];
    const ring = (radius: number, depth: number) =>
      Array.from({ length: 48 }, (_, i) => pt(radius, depth, TAU * i / 48));
    const rim = bike ? .71 : .57;
    const tire = [[rim, -.43], [.85, -.5], [.96, -.4], [1, -.22], [1, .22], [.96, .4], [.85, .5], [rim, .43], [rim, -.43]];
    this.loft(tire.map(([radius, depth]) => ring(radius, depth)), .56, 0, false);
    for (let i = 0; i < 48; i++) {
      const t = TAU * i / 48;
      this.line([pt(.96, -.4, t), pt(1, 0, t + .04), pt(.96, .4, t)], .34);
    }
    this.tube([x, r, z - width * .47], [x, r, z + width * .47], r * .17);
    for (const s of sides) {
      this.line(ring(rim * .91, s * .44), .86, true);
      this.line(ring(.4, s * .29), .55, true);
      const count = bike ? 10 : 8;
      for (let i = 0; i < count; i++) {
        const t = TAU * i / count;
        this.line([pt(.16, s * .47, t), pt(rim * .91, s * .44, t + .12),
        pt(rim * .91, s * .44, t + .21), pt(.16, s * .47, t + .22)], .84);
      }
    }
  }

  lines(scale: number) {
    const carGeom = new THREE.BufferGeometry();
    carGeom.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    carGeom.setAttribute("aTone", new THREE.Float32BufferAttribute(this.tones, 1));
    carGeom.scale(scale, scale, scale);
    return carGeom;
  }

  geometry(scale: number) {
    const shell = new THREE.BufferGeometry();
    shell.setAttribute("position", new THREE.Float32BufferAttribute(this.panels, 3));
    shell.setIndex(this.indices);
    shell.scale(scale, scale, scale);
    shell.computeVertexNormals();
    return { carGeom: this.lines(scale), shell };
  }
}

function drawSUV(d: Drawing, model: Blueprint) {
  // Hood, windscreen and roof share a continuous shoulder above the arch cutouts.
  const stations = [
    [-2360, 1040, 940, 820, 760], [-2290, 1440, 1100, 920, 790], [-2120, 1750, 1140, 958, 788],
    [-1900, 1800, 1140, 965, 780], [-850, 1810, 1120, 970, 776], [180, 1800, 1100, 970, 770],
    [440, 1730, 1090, 970, 780], [1090, 1160, 1050, 970, 875], [1300, 1130, 1040, 970, 895],
    [2100, 1070, 990, 954, 870], [2310, 1020, 955, 900, 830], [2360, 960, 915, 838, 810],
  ];
  const ribs: Point[][] = [];
  for (let i = 0; i < stations.length - 1; i++) {
    const [x0, ...a] = stations[i], [x1, ...b] = stations[i + 1];
    const steps = Math.ceil((x1 - x0) / 32);
    for (let j = i ? 1 : 0; j <= steps; j++) {
      const x = THREE.MathUtils.lerp(x0, x1, j / steps);
      const [top, belt, w, rail] = a.map((v, k) => THREE.MathUtils.lerp(v, b[k], j / steps));
      const dx = Math.abs(x) - 1420;
      const sill = Math.abs(dx) < 458 ? 400 + Math.sqrt(458 ** 2 - dx ** 2) : 317;
      const half = (s: number): Point[] => [[x, top - 8, s * rail * .86], [x, top - 44, s * rail],
      [x, belt + 24, s * (w - 70)], [x, belt, s * w], [x, belt - 65, s * w], [x, sill, s * (w - 16)]];
      const rib = [...half(1), ...half(-1).reverse()];
      ribs.push(rib);
      if (j === steps) d.line(rib, .34, true);
    }
  }
  d.loft(ribs, 0, .81);
  for (const s of sides) {
    const side = (xy: number[][], z: number, tone = .86, closed = false) =>
      d.line(xy.map(([x, y]) => [x, y, z * s]), tone, closed);
    for (const x of model.axles) {
      d.wheel(x, s * 838, 400, 270);
      for (const r of [450, 505]) {
        side([[x - r, 305], ...Array.from({ length: 33 }, (_, k) =>
          [x + r * Math.cos(Math.PI * (1 - k / 32)), 400 + r * Math.sin(Math.PI * k / 32)]), [x + r, 305]], 981);
      }
    }
    for (const [lo, hi] of [[-2000, -1230], [-1180, -300], [-230, 990]]) {
      const glass = ribs.filter(r => r[0][0] >= lo && r[0][0] <= hi);
      const edge = (r: Point[], t: number): Point => [r[1][0], THREE.MathUtils.lerp(r[1][1], r[2][1], t),
      s * (THREE.MathUtils.lerp(r[1][2], r[2][2], t) + 6)];
      d.line([...glass.map(r => edge(r, .1)), ...glass.reverse().map(r => edge(r, .92))], .98, true);
    }
    side([[-1190, 1120], [-1120, 858], [-900, 610], [-890, 382], [882, 382], [902, 1084]], 974);
    side([[-260, 1118], [-250, 382]], 975);
    side([[-860, 480], [870, 480]], 975, .56);
    for (const x of [-967, -80]) d.box(x, 991, s * 976, 174, 34, 22);
    d.box(0, 300, s * 949, 1810, 62, 149);
    side([[-2010, 1790], [-1830, 1880], [180, 1880], [335, 1779]], 670, 1);
    side([[-1870, 1800], [-1750, 1844], [140, 1844], [260, 1782]], 670);
    d.tube([827, 1130, s * 880], [771, 1220, s * 1020], 28);
    d.box(764, 1240, s * 1050, 145, 104, 195);
    d.box(-2315, 1065, s * 828, 104, 245, 160);
    d.box(2338, 928, s * 695, 45, 135, 332);
    for (const z of [634, 756]) d.tube([2350, 926, s * z], [2366, 926, s * z], 49);
    d.box(2350, 530, s * 725, 38, 115, 205);
    d.line([[1110, 1165, s * 617], [2120, 1071, s * 710], [2290, 1025, s * 705]], .84);
  }
  for (const y of [625, 679, 733, 787, 841, 895, 949]) d.line([[2367, y, -514], [2375, y, 0], [2367, y, 514]]);
  d.box(2325, 409, 0, 112, 108, 1640);
  d.box(-2340, 424, 0, 66, 130, 1650);
  d.box(-2250, 1690, 0, 134, 52, 1570);
  d.box(2370, 618, 0, 25, 119, 403);
}

function drawTruck(d: Drawing, model: Blueprint) {
  d.box(-1580, 2600, 0, 6240, 2520, 2500);
  for (const x of model.axles) {
    d.tube([x, 510, -1080], [x, 510, 1080], 100);
    for (const s of sides) {
      d.wheel(x, s * 1050, 510, 302);
      if (x < 0) d.wheel(x, s * 725, 510, 302);
    }
  }
  // Forward control cab with a raked windscreen, inset bumper and roof fairing.
  const cab = [[1780, 3150, 1140], [1980, 3440, 1200], [2800, 3740, 1200], [3660, 3610, 1190],
  [4160, 3110, 1175], [4290, 2960, 1160], [4610, 1830, 1190], [4665, 1700, 1130], [4700, 1170, 1090]];
  d.loft(cab.map(([x, h, w]) => [[x, 1160, -w], [x, h - 95, -w], [x, h, -w + 90],
  [x, h, w - 90], [x, h - 95, w], [x, 1160, w]]), .4, .91);
  d.box(4300, 826, 0, 765, 683, 2310);
  d.box(4500, 443, 0, 416, 163, 2360);
  for (const s of sides) {
    const side = (xy: number[][], z: number, tone = .9, closed = false) =>
      d.line(xy.map(([x, y]) => [x, y, s * z]), tone, closed);
    d.box(-100, 920, s * 541, 9100, 270, 186);
    for (const y of [1400, 1540, 3760, 3830]) side([[-4700, y], [1540, y]], 1255);
    for (let x = -4630; x < 1530; x += 300) {
      side([[x, 1540], [x, 3760]], 1254, .48);
      side([[x + 38, 1540], [x + 38, 3760]], 1254, .3);
    }
    for (const x of [-4590, -3140, -810, 1460]) d.box(x, 2644, s * 1262, 66, 2400, 36);
    d.tube([-1220, 758, s * 900], [451, 758, s * 900], 292);
    for (const x of [-1040, -980, 185, 245]) d.tube([x, 758, s * 900], [x + 22, 758, s * 900], 304);
    d.box(1140, 746, s * 899, 1020, 614, 591);
    for (const y of [518, 742]) d.box(-180, y, s * 1240, 2610, 58, 48);
    for (const x of [-4040, -1310, 2590, 3900]) d.box(x, 697, s * 893, 62, 830, 605);
    side([[2630, 1160], [2630, 3000], [4230, 3000], [4590, 1800], [4510, 1160]], 1205, .91, true);
    side([[2780, 1950], [2780, 2830], [4140, 2830], [4440, 1890], [3990, 1800]], 1215, .94, true);
    side([[3095, 2840], [3095, 1910]], 1218);
    for (const x of [1960, 2050, 2140, 2230, 2320]) side([[x, 1680], [x, 2760]], 1205, .62);
    d.box(2860, 1740, s * 1223, 220, 61, 40);
    for (const y of [530, 758, 986]) d.box(4230, y, s * 1182, 491, 53, 171);
    d.tube([4200, 2730, s * 1170], [4430, 2700, s * 1470], 32);
    d.tube([4460, 1870, s * 1185], [4430, 2100, s * 1470], 32);
    d.box(4430, 2410, s * 1470, 125, 630, 228);
    for (const y of [915, 570]) d.box(4690, y, s * 910, 69, 177, 397);
    for (const z of [826, 994]) d.tube([4720, 915, s * z], [4736, 915, s * z], 66);
    d.line([[4300, 2860, s * 1040], [4625, 1830, s * 1060], [4625, 1830, 0], [4300, 2860, 0]], 1, true);
    d.line([[4626, 1820, s * 880], [4580, 2020, s * 567], [4560, 2095, s * 147]], .82);
    d.box(-4600, 785, s * 945, 193, 180, 460);
  }
  for (let y = 700; y <= 1650; y += 95) {
    const x = y < 1150 ? 4710 : 4782 - y * .065;
    d.line([[x, y, -688], [x + 22, y, 0], [x, y, 688]], .94);
  }
  d.box(4706, 1110, 0, 38, 176, 580);
  d.box(-4640, 498, 0, 110, 145, 2300);
  for (const z of [-1140, -740, -530, 0, 530, 740, 1140]) d.box(-4710, 2620, z, 32, 2300, 39);
}

function drawMotorcycle(d: Drawing, model: Blueprint) {
  for (const x of model.axles) d.wheel(x, 0, 320, x < 0 ? 162 : 124, true);

  // Sculpt the tank, seat and tail from octagonal sections.
  const body = (stations: number[][]) => d.loft(stations.map(([x, top, base, w]) => {
    const h = top - base;
    return [[x, top, -w * .57], [x, top, w * .57], [x, top - h * .28, w], [x, base + h * .23, w * .87],
    [x, base, w * .48], [x, base, -w * .48], [x, base + h * .23, -w * .87], [x, top - h * .28, -w]];
  }), .41, .95);
  body([[-974, 862, 821, 80], [-845, 891, 766, 144], [-550, 830, 694, 166], [-246, 733, 595, 140], [-98, 743, 611, 105]]);
  body([[-846, 935, 870, 126], [-586, 917, 810, 154], [-429, 814, 729, 148], [-266, 790, 710, 137], [-112, 823, 724, 123]]);
  body([[-164, 811, 670, 120], [14, 933, 642, 190], [202, 965, 630, 211], [342, 914, 689, 177], [410, 822, 751, 105]]);
  d.tube([148, 964, 0], [148, 975, 0], 58);
  // Curved front mudguard and rear hugger.
  for (const [x, from, to] of [[730, .91, 2.69], [-730, .43, 2.07]]) {
    d.loft(Array.from({ length: 19 }, (_, i) => {
      const a = THREE.MathUtils.lerp(from, to, i / 18);
      return [[334, -97], [356, -68], [363, 0], [356, 68], [334, 97], [332, 0]].map(([r, z]) =>
        [x + r * Math.cos(a), 320 + r * Math.sin(a), z]);
    }), .22, .72);
  }
  d.tube([-35, 407, -171], [-35, 407, 171], 139);
  d.tube([118, 392, -133], [118, 392, 133], 92);
  for (let i = 0; i < 8; i++) d.box(88 + i * 7, 478 + 21 * i, 0, 221, 12, 299);
  d.box(-206, 590, 0, 191, 173, 213);
  for (const s of sides) {
    const rod = (x: number, y: number, x2: number, y2: number, z: number, r: number) =>
      d.tube([x, y, s * z], [x2, y2, s * z], r);
    rod(730, 320, 407, 1008, 103, 21);
    rod(730, 320, 602, 590, 103, 34);
    rod(-730, 320, -168, 393, 118, 37);
    rod(-730, 320, -524, 806, 129, 19);
    for (let i = 0; i < 12; i++) rod(-644 + i * 8, 522 + i * 19, -640 + i * 8, 532 + i * 19, 129, 37);
    rod(-195, 372, 374, 791, 132, 21);
    rod(-184, 388, -385, 730, 132, 21);
    rod(-385, 727, 389, 773, 132, 19);
    rod(365, 778, 261, 280, 114, 21);
    rod(261, 280, -64, 232, 114, 21);
    rod(-555, 706, -169, 408, 98, 16);
    rod(-64, 234, -173, 359, 114, 21);
    rod(-184, 581, -870, 836, 109, 19);
    rod(240, 525, 291, 293, 73, 18);
    rod(291, 293, 148, 201, 73, 18);
    rod(148, 201, -319, 247, 73, 18);
    d.tube([-730, 320, 0], [-730, 320, s * 153], 34);
    d.tube([-137, 315, s * 138], [-137, 315, s * 258], 19);
    d.tube([435, 993, 0], [400, 1058, s * 242], 16);
    d.tube([400, 1058, s * 242], [355, 1057, s * 400], 24);
    d.tube([392, 1056, s * 237], [431, 1190, s * 326], 9);
    d.tube([419, 1179, s * 327], [443, 1179, s * 327], 43);
    d.tube([585, 900, s * 105], [585, 900, s * 214], 19);
    d.tube([577, 900, s * 214], [609, 900, s * 214], 31);
  }
  d.tube([-323, 249, 160], [-798, 431, 204], 72);
  d.tube([-781, 425, 204], [-852, 458, 209], 42);
  d.tube([-73, 386, -202], [-723, 291, -154], 12);
  d.tube([-73, 406, -202], [-723, 364, -154], 12);
  d.tube([424, 928, -119], [424, 928, 119], 35);
  d.tube([497, 896, 0], [678, 900, 0], 122);
  d.tube([678, 900, 0], [690, 900, 0], 102);
  d.tube([567, 745, 0], [660, 745, 0], 42);
  d.tube([462, 973, 0], [483, 1057, 0], 73);
  d.box(-949, 843, 0, 60, 50, 158);
  d.box(-982, 757, 0, 16, 105, 179);
}

function dimensions(model: Blueprint) {
  const d = new Drawing();
  const x = model.length / 2, h = model.height, gap = model.length * .065;
  const left = -x - gap, right = x + gap;
  for (const y of [-gap, h + gap]) {
    d.line([[-x, y, 0], [x, y, 0]], .54);
    for (const s of sides) {
      const tick = gap * .16;
      d.line([[s * x, y - tick, 0], [s * x, y + tick, 0]], .45);
      d.line([[s * x - tick, y - tick, 0], [s * x + tick, y + tick, 0]], 1);
    }
  }
  d.line([[left - gap, 0, 0], [right + gap, 0, 0]], .62);
  d.line([[left, h, 0], [right, h, 0]], .32);
  for (const end of [left, right]) d.line([[end, 0, 0], [end, h, 0]], .58);
  d.line([[0, -gap, 0], [0, h + gap, 0]], .28);
  d.line([[left, h / 2, 0], [right, h / 2, 0]], .28);
  for (const axle of model.axles) d.line([[axle, -gap * .76, 0], [axle, h * .32, 0]], .51);
  d.line(model.axles.map(a => [a, -gap * .5, 0]), .58);
  return d.lines(model.span / model.length);
}

export function buildVehicleGeometry(vehicle: Exclude<VehicleClass, "hatchback">) {
  const model = BLUEPRINTS[vehicle];
  const drawing = new Drawing();
  const draw = { suv: drawSUV, two_wheeler: drawMotorcycle, heavy_truck: drawTruck };
  draw[vehicle](drawing, model);
  return { ...drawing.geometry(model.span / model.length), dimGeom: dimensions(model) };
}
