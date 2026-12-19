import * as THREE from 'three';

export interface RoadTextureSet {
  albedo: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  roughness: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  asphaltNormal: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  concreteAlbedo: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  concreteNormal: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  fieldAlbedo: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  shoulderAlbedo: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  vergeAlbedo: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  barrierAlbedo: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  metalAlbedo: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  paintWhite: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  paintWhiteDash: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  paintYellow: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  laneWear: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  foliage: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  grass: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  bark: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  chainlink: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  building: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  billboard: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  truckRear: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  truckSide: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  tire: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  wheelFace: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  contactShadow: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  reflectionStreak: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  leather: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  haloRed: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  haloAmber: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  haloWhite: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  lightPool: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  smoke: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  soft: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  chevronMap: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  plateWhite: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  plateYellow: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  signGreen: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  signBlue: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  speedSign: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  kmStone: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  brick: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>;
  dispose: () => void;
}

function seededRand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

type DrawingContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Surface = HTMLCanvasElement | OffscreenCanvas;

function canvas(w: number, h: number, readPixels = false): [Surface, DrawingContext] {
  const settings = { willReadFrequently: readPixels };
  if (typeof document === "undefined") {
    const surface = new OffscreenCanvas(w, h);
    return [surface, surface.getContext("2d", settings)!];
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', settings) as CanvasRenderingContext2D];
}

function tex(c: Surface, srgb: boolean, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  t.anisotropy = 16;
  return t;
}

/** Draws a feature with the copies needed to make a square texture tile cleanly. */
function wrapped(
  ctx: DrawingContext,
  size: number,
  x: number,
  y: number,
  margin: number,
  draw: (x: number, y: number) => void
) {
  void ctx;
  const xs = [x];
  const ys = [y];
  if (x < margin) xs.push(x + size);
  if (x > size - margin) xs.push(x - size);
  if (y < margin) ys.push(y + size);
  if (y > size - margin) ys.push(y - size);
  xs.forEach((xx) => ys.forEach((yy) => draw(xx, yy)));
}

function blotch(ctx: DrawingContext, x: number, y: number, r: number, rgb: string, alpha: number) {
  const g = ctx.createRadialGradient(x, y, 1, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${alpha})`);
  g.addColorStop(0.65, `rgba(${rgb},${alpha * 0.45})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function normalFromHeight(src: Surface, strength = 2.4): Surface {
  const w = src.width;
  const h = src.height;
  const data = (src.getContext('2d') as DrawingContext).getImageData(0, 0, w, h).data;
  const [out, ctx] = canvas(w, h);
  const image = ctx.createImageData(w, h);
  const height = (x: number, y: number) => data[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (height(x + 1, y) - height(x - 1, y)) * strength;
      const dy = (height(x, y + 1) - height(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      image.data[i] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      image.data[i + 1] = Math.round(((dy / len) * 0.5 + 0.5) * 255);
      image.data[i + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return out;
}

export function createRoadTextureSet(): RoadTextureSet {
  const rand = seededRand(42069);
  const S = 1024;

  // ── Asphalt: broad tonal variation first, then aggregate at real stone scale.
  const [aC, a] = canvas(S, S);
  a.fillStyle = '#37393e';
  a.fillRect(0, 0, S, S);
  for (let i = 0; i < 130; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 70 + rand() * 230;
    const rgb = rand() > 0.52 ? '24,25,29' : rand() > 0.5 ? '82,82,84' : '92,80,64';
    wrapped(a, S, x, y, r, (xx, yy) => blotch(a, xx, yy, r, rgb, 0.1 + rand() * 0.13));
  }
  for (let i = 0; i < 340; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 14 + rand() * 58;
    wrapped(a, S, x, y, r, (xx, yy) =>
      blotch(a, xx, yy, r, rand() > 0.5 ? '18,19,22' : '96,94,90', 0.08 + rand() * 0.12)
    );
  }
  // Exposed aggregate stones with a lit top edge and a dark bitumen socket.
  for (let i = 0; i < 30000; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 0.7 + Math.pow(rand(), 2) * 2.7;
    const v = 42 + Math.floor(rand() * 86);
    const warm = rand() > 0.82 ? 12 : 0;
    const angle = rand() * Math.PI;
    wrapped(a, S, x, y, 5, (xx, yy) => {
      a.fillStyle = 'rgba(12,12,15,0.55)';
      a.beginPath();
      a.ellipse(xx + 0.5, yy + 0.7, r, r * 0.72, angle, 0, Math.PI * 2);
      a.fill();
      a.fillStyle = `rgba(${v + warm},${v + 2},${v + 6 - warm},${0.55 + rand() * 0.4})`;
      a.beginPath();
      a.ellipse(xx, yy, r, r * 0.72, angle, 0, Math.PI * 2);
      a.fill();
      if (r > 1.6) {
        a.fillStyle = 'rgba(190,190,184,0.35)';
        a.beginPath();
        a.ellipse(xx - r * 0.25, yy - r * 0.25, r * 0.42, r * 0.2, angle, 0, Math.PI * 2);
        a.fill();
      }
    });
  }
  // Fuel stains, rectangular utility cuts and tar-filled cracks.
  for (let i = 0; i < 42; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 8 + rand() * 42;
    wrapped(a, S, x, y, r, (xx, yy) => blotch(a, xx, yy, r, '8,9,12', 0.34 + rand() * 0.3));
  }
  for (let i = 0; i < 5; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const w = 90 + rand() * 190;
    const h = 60 + rand() * 150;
    wrapped(a, S, x, y, 300, (xx, yy) => {
      a.fillStyle = 'rgba(62,63,68,0.58)';
      a.fillRect(xx, yy, w, h);
      a.strokeStyle = 'rgba(10,10,13,0.82)';
      a.lineWidth = 4;
      a.strokeRect(xx, yy, w, h);
      a.strokeStyle = 'rgba(150,148,140,0.18)';
      a.lineWidth = 1;
      a.strokeRect(xx + 3, yy + 3, w - 6, h - 6);
    });
  }
  a.lineCap = 'round';
  for (let c = 0; c < 13; c++) {
    let cx = rand() * S;
    let cy = rand() * S;
    const points: [number, number][] = [[cx, cy]];
    for (let k = 0; k < 20; k++) {
      cx += (rand() - 0.5) * 34;
      cy += 12 + rand() * 28;
      points.push([cx, cy]);
    }
    a.strokeStyle = 'rgba(9,9,12,0.72)';
    a.lineWidth = 2.4;
    a.beginPath();
    points.forEach(([x, y], i) => (i === 0 ? a.moveTo(x, y) : a.lineTo(x, y)));
    a.stroke();
  }
  for (let i = 0; i < 5000; i++) {
    a.fillStyle = `rgba(166,142,104,${0.08 + rand() * 0.2})`;
    a.fillRect(rand() * S, rand() * S, 1.5, 1.5);
  }
  const albedo = tex(aC, true);

  // Roughness has the same broad structure, plus glossy standing-water patches.
  const [rC, r] = canvas(512, 512);
  r.fillStyle = '#c9c9c9';
  r.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 180; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const rad = 18 + rand() * 90;
    const v = rand() > 0.5 ? '150,150,150' : '225,225,225';
    wrapped(r, 512, x, y, rad, (xx, yy) => blotch(r, xx, yy, rad, v, 0.28));
  }
  for (let i = 0; i < 34; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const rad = 12 + rand() * 54;
    wrapped(r, 512, x, y, rad, (xx, yy) => {
      r.save();
      r.translate(xx, yy);
      r.scale(1, 0.45 + rand() * 0.5);
      blotch(r, 0, 0, rad, '34,34,34', 0.88);
      r.restore();
    });
  }
  for (let i = 0; i < 14000; i++) {
    const v = 130 + Math.floor(rand() * 110);
    r.fillStyle = `rgba(${v},${v},${v},0.42)`;
    r.fillRect(rand() * 512, rand() * 512, 2, 2);
  }
  const roughness = tex(rC, false);

  const [hC, h] = canvas(512, 512, true);
  h.fillStyle = '#777';
  h.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 22000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const rad = 0.8 + Math.pow(rand(), 2) * 3.2;
    const v = 92 + Math.floor(rand() * 130);
    wrapped(h, 512, x, y, 6, (xx, yy) => {
      h.fillStyle = `rgb(${v},${v},${v})`;
      h.beginPath();
      h.ellipse(xx, yy, rad, rad * 0.75, rand() * 3, 0, Math.PI * 2);
      h.fill();
    });
  }
  const asphaltNormal = tex(normalFromHeight(hC, 2.8), false);

  // ── Concrete pavement and structures
  const [cC, cc] = canvas(512, 512);
  cc.fillStyle = '#999ca1';
  cc.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 120; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const rad = 24 + rand() * 110;
    wrapped(cc, 512, x, y, rad, (xx, yy) =>
      blotch(cc, xx, yy, rad, rand() > 0.5 ? '112,112,116' : '178,176,170', 0.16)
    );
  }
  for (let i = 0; i < 18000; i++) {
    const v = 112 + Math.floor(rand() * 82);
    cc.fillStyle = `rgba(${v},${v},${v + 3},0.36)`;
    cc.fillRect(rand() * 512, rand() * 512, 2, 1.4);
  }
  cc.fillStyle = 'rgba(45,45,49,0.78)';
  cc.fillRect(0, 0, 512, 4);
  cc.fillRect(0, 256, 512, 3);
  cc.fillRect(0, 0, 3, 512);
  for (let i = 0; i < 46; i++) {
    const x = rand() * 512;
    cc.fillStyle = `rgba(70,68,62,${0.08 + rand() * 0.18})`;
    cc.fillRect(x, rand() * 180, 2 + rand() * 7, 90 + rand() * 300);
  }
  const concreteAlbedo = tex(cC, true);
  const [chC, chh] = canvas(256, 256, true);
  chh.fillStyle = '#808080';
  chh.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const v = 92 + Math.floor(rand() * 72);
    chh.fillStyle = `rgb(${v},${v},${v})`;
    chh.fillRect(rand() * 256, rand() * 256, 2, 2);
  }
  const concreteNormal = tex(normalFromHeight(chC, 1.4), false);

  // Black/white painted Jersey barrier, chipped and stained by spray.
  const [barC, bar] = canvas(512, 256);
  bar.fillStyle = '#d5d2ca';
  bar.fillRect(0, 0, 256, 256);
  bar.fillStyle = '#1d1e20';
  bar.fillRect(256, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const v = 70 + Math.floor(rand() * 150);
    bar.fillStyle = `rgba(${v},${v},${v},0.2)`;
    bar.fillRect(rand() * 512, rand() * 256, 2, 2);
  }
  for (let i = 0; i < 90; i++) {
    const x = rand() * 512;
    bar.fillStyle = `rgba(54,48,40,${0.1 + rand() * 0.28})`;
    bar.fillRect(x, rand() * 90, 1 + rand() * 5, 70 + rand() * 180);
  }
  const dirt = bar.createLinearGradient(0, 150, 0, 256);
  dirt.addColorStop(0, 'rgba(62,52,40,0)');
  dirt.addColorStop(1, 'rgba(62,52,40,0.72)');
  bar.fillStyle = dirt;
  bar.fillRect(0, 150, 512, 106);
  bar.fillStyle = 'rgba(20,20,22,0.65)';
  bar.fillRect(253, 0, 5, 256);
  const barrierAlbedo = tex(barC, true);

  // Galvanised guardrail steel with spangle, scratches and rust weep.
  const [mC, m] = canvas(512, 256);
  m.fillStyle = '#969da5';
  m.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 650; i++) {
    const x = rand() * 512;
    const y = rand() * 256;
    const rad = 5 + rand() * 22;
    m.fillStyle = `rgba(${150 + rand() * 70},${158 + rand() * 65},${165 + rand() * 60},0.28)`;
    m.beginPath();
    for (let k = 0; k < 6; k++) {
      const ang = (k / 6) * Math.PI * 2 + rand() * 0.4;
      const px = x + Math.cos(ang) * rad;
      const py = y + Math.sin(ang) * rad;
      if (k === 0) m.moveTo(px, py);
      else m.lineTo(px, py);
    }
    m.closePath();
    m.fill();
  }
  for (let i = 0; i < 70; i++) {
    m.strokeStyle = `rgba(225,230,235,${0.15 + rand() * 0.35})`;
    m.lineWidth = 1;
    m.beginPath();
    const y = rand() * 256;
    m.moveTo(rand() * 350, y);
    m.lineTo(180 + rand() * 332, y + (rand() - 0.5) * 14);
    m.stroke();
  }
  for (let i = 0; i < 38; i++) {
    blotch(m, rand() * 512, 170 + rand() * 86, 8 + rand() * 34, '116,70,42', 0.24);
  }
  const metalAlbedo = tex(mC, true);

  // Worn thermoplastic paint: glass beads, tyre scuffs and eroded edges.
  const makePaint = (base: string, light: string) => {
    const [pC, p] = canvas(128, 512);
    p.fillStyle = base;
    p.fillRect(0, 0, 128, 512);
    for (let i = 0; i < 2600; i++) {
      p.fillStyle = rand() > 0.55 ? light : 'rgba(70,68,62,0.28)';
      p.fillRect(rand() * 128, rand() * 512, 1.6, 1.6);
    }
    for (let i = 0; i < 46; i++) {
      blotch(p, rand() * 128, rand() * 512, 6 + rand() * 30, '38,36,34', 0.16 + rand() * 0.2);
    }
    p.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 900; i++) {
      const edge = rand() > 0.5;
      const x = edge ? Math.pow(rand(), 2) * 18 : 128 - Math.pow(rand(), 2) * 18;
      p.beginPath();
      p.arc(x, rand() * 512, 1 + rand() * 5, 0, Math.PI * 2);
      p.fill();
    }
    for (let i = 0; i < 180; i++) {
      p.beginPath();
      p.arc(rand() * 128, rand() * 512, 0.7 + rand() * 3, 0, Math.PI * 2);
      p.fill();
    }
    p.globalCompositeOperation = 'source-over';
    return pC;
  };
  const paintWhiteCanvas = makePaint('#e9e9e4', 'rgba(255,255,250,0.75)');
  const paintWhite = tex(paintWhiteCanvas, true);
  const paintWhiteDash = tex(paintWhiteCanvas, true);
  const paintYellow = tex(makePaint('#d99a1f', 'rgba(255,214,110,0.7)'), true);

  // Lane wear decal: polished wheel paths and a darker oil line.
  const [lwC, lw] = canvas(256, 512);
  [0.27, 0.73].forEach((f) => {
    const x = f * 256;
    const g = lw.createLinearGradient(x - 42, 0, x + 42, 0);
    g.addColorStop(0, 'rgba(10,10,13,0)');
    g.addColorStop(0.5, 'rgba(10,10,13,0.46)');
    g.addColorStop(1, 'rgba(10,10,13,0)');
    lw.fillStyle = g;
    lw.fillRect(x - 42, 0, 84, 512);
  });
  const oil = lw.createLinearGradient(104, 0, 152, 0);
  oil.addColorStop(0, 'rgba(5,5,8,0)');
  oil.addColorStop(0.5, 'rgba(5,5,8,0.3)');
  oil.addColorStop(1, 'rgba(5,5,8,0)');
  lw.fillStyle = oil;
  lw.fillRect(104, 0, 48, 512);
  for (let i = 0; i < 260; i++) {
    blotch(lw, rand() * 256, rand() * 512, 5 + rand() * 34, '8,8,11', 0.1 + rand() * 0.18);
  }
  const laneWear = tex(lwC, true);

  // ── Ground: paved shoulder, dry verge and large agricultural fields
  const [shC, sh] = canvas(512, 512);
  sh.fillStyle = '#4a4742';
  sh.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 180; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const rad = 18 + rand() * 80;
    wrapped(sh, 512, x, y, rad, (xx, yy) =>
      blotch(sh, xx, yy, rad, rand() > 0.5 ? '42,40,38' : '126,108,82', 0.16)
    );
  }
  for (let i = 0; i < 22000; i++) {
    const v = 58 + Math.floor(rand() * 105);
    sh.fillStyle = `rgba(${v + 12},${v + 4},${v - 8},${0.3 + rand() * 0.45})`;
    sh.fillRect(rand() * 512, rand() * 512, 2, 2);
  }
  const shoulderAlbedo = tex(shC, true);

  const [vC, v] = canvas(512, 512);
  v.fillStyle = '#62563d';
  v.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 160; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const rad = 20 + rand() * 90;
    wrapped(v, 512, x, y, rad, (xx, yy) =>
      blotch(v, xx, yy, rad, rand() > 0.48 ? '74,88,48' : '132,108,70', 0.2)
    );
  }
  v.lineWidth = 1.2;
  for (let i = 0; i < 15000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const len = 3 + rand() * 9;
    const ang = rand() * Math.PI;
    v.strokeStyle = rand() > 0.45 ? `rgba(92,108,58,${0.35 + rand() * 0.4})` : `rgba(170,142,92,${0.3 + rand() * 0.4})`;
    v.beginPath();
    v.moveTo(x, y);
    v.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    v.stroke();
  }
  const vergeAlbedo = tex(vC, true);

  const [fC, f] = canvas(1024, 1024);
  const xs = [0, 190, 450, 700, 1024];
  const ys = [0, 235, 545, 805, 1024];
  const crops = ['#5d7d3c', '#6f8c41', '#c2a23e', '#8a6d3f', '#4d6b35', '#7b9148', '#a39052', '#425e2e', '#9a7a48', '#687a3c'];
  for (let ix = 0; ix < xs.length - 1; ix++) {
    for (let iy = 0; iy < ys.length - 1; iy++) {
      const x = xs[ix];
      const y = ys[iy];
      const w = xs[ix + 1] - x;
      const hgt = ys[iy + 1] - y;
      f.fillStyle = crops[Math.floor(rand() * crops.length)];
      f.fillRect(x, y, w, hgt);
      for (let i = 0; i < 26; i++) {
        blotch(f, x + rand() * w, y + rand() * hgt, 18 + rand() * 70, rand() > 0.5 ? '42,58,28' : '178,154,92', 0.13);
      }
      const vertical = rand() > 0.5;
      f.strokeStyle = 'rgba(30,42,20,0.24)';
      f.lineWidth = 2;
      for (let k = 4; k < (vertical ? w : hgt); k += 7) {
        f.beginPath();
        if (vertical) {
          f.moveTo(x + k, y);
          f.lineTo(x + k, y + hgt);
        } else {
          f.moveTo(x, y + k);
          f.lineTo(x + w, y + k);
        }
        f.stroke();
      }
      f.strokeStyle = 'rgba(82,66,40,0.9)';
      f.lineWidth = 5;
      f.strokeRect(x + 2, y + 2, w - 4, hgt - 4);
    }
  }
  const fieldAlbedo = tex(fC, true);

  // ── Vegetation cards
  const [folC, fol] = canvas(512, 512);
  fol.lineCap = 'round';
  for (let i = 0; i < 54; i++) {
    const ang = -Math.PI / 2 + (rand() - 0.5) * 2.2;
    const len = 90 + rand() * 170;
    fol.strokeStyle = `rgba(54,42,31,${0.55 + rand() * 0.4})`;
    fol.lineWidth = 1 + rand() * 3;
    fol.beginPath();
    fol.moveTo(256, 512);
    fol.quadraticCurveTo(
      256 + Math.cos(ang) * len * 0.45 + (rand() - 0.5) * 50,
      512 + Math.sin(ang) * len * 0.55,
      256 + Math.cos(ang) * len,
      512 + Math.sin(ang) * len
    );
    fol.stroke();
  }
  for (let i = 0; i < 11500; i++) {
    const ang = rand() * Math.PI * 2;
    const rr = Math.pow(rand(), 0.58);
    const x = 256 + Math.cos(ang) * rr * 246;
    const y = 252 + Math.sin(ang) * rr * 228;
    if (rr > 0.82 && rand() > 0.48) continue;
    const light = Math.max(0, 1 - rr) * 0.25 + (1 - y / 512) * 0.45 + rand() * 0.35;
    const rCol = Math.round(34 + light * 58 + rand() * 24);
    const gCol = Math.round(58 + light * 76 + rand() * 30);
    const bCol = Math.round(28 + light * 34 + rand() * 16);
    fol.fillStyle = `rgba(${rCol},${gCol},${bCol},${0.72 + rand() * 0.28})`;
    fol.beginPath();
    fol.ellipse(x, y, 3 + rand() * 8, 1.6 + rand() * 4, rand() * Math.PI, 0, Math.PI * 2);
    fol.fill();
  }
  const foliage = tex(folC, true, false);

  const [gC, g] = canvas(256, 256);
  g.lineCap = 'round';
  for (let i = 0; i < 520; i++) {
    const x = 18 + rand() * 220;
    const hgt = 70 + Math.pow(rand(), 1.6) * 175;
    const lean = (rand() - 0.5) * 54;
    g.strokeStyle = rand() > 0.42
      ? `rgba(${76 + rand() * 45},${98 + rand() * 48},${52 + rand() * 24},0.92)`
      : `rgba(${158 + rand() * 48},${130 + rand() * 38},${78 + rand() * 24},0.9)`;
    g.lineWidth = 1.2 + rand() * 1.8;
    g.beginPath();
    g.moveTo(x, 256);
    g.quadraticCurveTo(x + lean * 0.25, 256 - hgt * 0.62, x + lean, 256 - hgt);
    g.stroke();
    if (rand() > 0.78) {
      g.fillStyle = 'rgba(190,160,102,0.9)';
      g.beginPath();
      g.ellipse(x + lean, 256 - hgt, 3, 8, lean / 90, 0, Math.PI * 2);
      g.fill();
    }
  }
  const grass = tex(gC, true, false);

  const [bC, b] = canvas(256, 512);
  b.fillStyle = '#57463a';
  b.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 420; i++) {
    const x = rand() * 256;
    b.strokeStyle = rand() > 0.5 ? 'rgba(35,27,21,0.72)' : 'rgba(128,108,88,0.5)';
    b.lineWidth = 1 + rand() * 4;
    b.beginPath();
    b.moveTo(x, -10);
    b.bezierCurveTo(x + (rand() - 0.5) * 24, 150, x + (rand() - 0.5) * 30, 350, x + (rand() - 0.5) * 18, 522);
    b.stroke();
  }
  const bark = tex(bC, true);

  const [clC, cl] = canvas(128, 128);
  cl.strokeStyle = 'rgba(190,198,205,0.9)';
  cl.lineWidth = 2;
  for (let i = -128; i < 256; i += 16) {
    cl.beginPath();
    cl.moveTo(i, 0);
    cl.lineTo(i + 128, 128);
    cl.stroke();
    cl.beginPath();
    cl.moveTo(i + 128, 0);
    cl.lineTo(i, 128);
    cl.stroke();
  }
  const chainlink = tex(clC, true);

  // ── Roadside buildings and advertising
  const [buC, bu] = canvas(512, 256);
  bu.fillStyle = '#c7bba8';
  bu.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 100; i++) blotch(bu, rand() * 512, rand() * 256, 16 + rand() * 70, '112,96,78', 0.14);
  bu.fillStyle = '#8d7d68';
  bu.fillRect(0, 0, 512, 18);
  bu.fillStyle = '#6d5d4c';
  bu.fillRect(0, 226, 512, 30);
  for (let i = 0; i < 6; i++) {
    const x = 34 + i * 80;
    bu.fillStyle = '#27313a';
    bu.fillRect(x, 58, 48, 66);
    bu.fillStyle = 'rgba(180,205,220,0.5)';
    bu.fillRect(x + 5, 63, 17, 56);
    bu.strokeStyle = '#e2d9ca';
    bu.lineWidth = 4;
    bu.strokeRect(x, 58, 48, 66);
  }
  bu.fillStyle = '#31566b';
  bu.fillRect(218, 158, 76, 98);
  bu.fillStyle = '#e8e0d0';
  bu.font = 'bold 24px sans-serif';
  bu.textAlign = 'center';
  bu.fillText('HOTEL', 256, 44);
  const building = tex(buC, true, false);

  const [bbC, bb] = canvas(1024, 384);
  bb.fillStyle = '#e8e1d2';
  bb.fillRect(0, 0, 1024, 384);
  bb.fillStyle = '#14586b';
  bb.fillRect(0, 0, 1024, 250);
  bb.fillStyle = '#e6a23c';
  bb.fillRect(0, 250, 1024, 18);
  bb.fillStyle = '#ffffff';
  bb.textAlign = 'left';
  bb.font = 'bold 82px sans-serif';
  bb.fillText('YAMUNA', 54, 104);
  bb.font = 'bold 58px sans-serif';
  bb.fillText('EXPRESSWAY SERVICES', 54, 184);
  bb.fillStyle = '#26313a';
  bb.font = 'bold 54px sans-serif';
  bb.fillText('FOOD  •  FUEL  •  REST', 54, 326);
  bb.textAlign = 'right';
  bb.font = 'bold 96px sans-serif';
  bb.fillText('2 KM', 970, 330);
  for (let i = 0; i < 70; i++) blotch(bb, rand() * 1024, rand() * 384, 12 + rand() * 70, '90,76,58', 0.08);
  const billboard = tex(bbC, true, false);

  // ── Truck panels
  const corrugated = (ctx: DrawingContext, w: number, hgt: number, base: string) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, hgt);
    for (let x = 0; x < w; x += 28) {
      const g2 = ctx.createLinearGradient(x, 0, x + 28, 0);
      g2.addColorStop(0, 'rgba(20,22,25,0.42)');
      g2.addColorStop(0.45, 'rgba(255,255,255,0.13)');
      g2.addColorStop(1, 'rgba(20,22,25,0.36)');
      ctx.fillStyle = g2;
      ctx.fillRect(x, 0, 28, hgt);
    }
    for (let i = 0; i < 130; i++) {
      blotch(ctx, rand() * w, rand() * hgt, 12 + rand() * 80, rand() > 0.5 ? '48,44,40' : '150,146,138', 0.12);
    }
    const dirt2 = ctx.createLinearGradient(0, hgt * 0.55, 0, hgt);
    dirt2.addColorStop(0, 'rgba(66,54,42,0)');
    dirt2.addColorStop(1, 'rgba(66,54,42,0.68)');
    ctx.fillStyle = dirt2;
    ctx.fillRect(0, hgt * 0.55, w, hgt * 0.45);
  };
  const [trC, tr] = canvas(512, 512);
  corrugated(tr, 512, 512, '#777d84');
  tr.fillStyle = 'rgba(24,26,30,0.85)';
  tr.fillRect(252, 0, 8, 512);
  [150, 354].forEach((x) => {
    tr.fillStyle = '#3c4046';
    tr.fillRect(x - 7, 18, 14, 476);
    [70, 210, 350, 470].forEach((y) => {
      tr.fillStyle = '#22252a';
      tr.fillRect(x - 24, y - 12, 48, 24);
    });
  });
  tr.fillStyle = 'rgba(225,228,230,0.52)';
  tr.font = 'bold 54px sans-serif';
  tr.textAlign = 'center';
  tr.fillText('LOGISTICS', 256, 112);
  tr.font = 'bold 28px sans-serif';
  tr.fillText('KEEP DISTANCE', 256, 430);
  const truckRear = tex(trC, true, false);

  const [tsC, ts] = canvas(1024, 384);
  corrugated(ts, 1024, 384, '#7d838a');
  ts.fillStyle = 'rgba(28,76,102,0.82)';
  ts.fillRect(0, 252, 1024, 42);
  ts.fillStyle = 'rgba(232,235,238,0.72)';
  ts.font = 'bold 92px sans-serif';
  ts.textAlign = 'left';
  ts.fillText('DYAUS FREIGHT', 58, 150);
  ts.font = 'bold 34px sans-serif';
  ts.fillText('DELHI  •  AGRA  •  LUCKNOW', 62, 218);
  const truckSide = tex(tsC, true, false);

  // ── Tyres, alloy faces, contact shadow and wet-road light streaks
  const [tiC, ti] = canvas(256, 128);
  ti.fillStyle = '#111214';
  ti.fillRect(0, 0, 256, 128);
  for (let x = 0; x < 256; x += 16) {
    ti.fillStyle = '#24262a';
    ti.beginPath();
    ti.moveTo(x + 2, 8);
    ti.lineTo(x + 13, 18);
    ti.lineTo(x + 10, 58);
    ti.lineTo(x, 48);
    ti.closePath();
    ti.fill();
    ti.beginPath();
    ti.moveTo(x, 80);
    ti.lineTo(x + 10, 70);
    ti.lineTo(x + 13, 110);
    ti.lineTo(x + 2, 120);
    ti.closePath();
    ti.fill();
  }
  ti.fillStyle = '#070809';
  ti.fillRect(0, 60, 256, 8);
  const tire = tex(tiC, true);

  const [wC, wf] = canvas(256, 256);
  wf.fillStyle = '#17191c';
  wf.beginPath();
  wf.arc(128, 128, 126, 0, Math.PI * 2);
  wf.fill();
  wf.fillStyle = '#4b4f55';
  wf.beginPath();
  wf.arc(128, 128, 82, 0, Math.PI * 2);
  wf.fill();
  wf.fillStyle = '#22252a';
  wf.beginPath();
  wf.arc(128, 128, 58, 0, Math.PI * 2);
  wf.fill();
  for (let i = 0; i < 5; i++) {
    wf.save();
    wf.translate(128, 128);
    wf.rotate((i / 5) * Math.PI * 2);
    const g2 = wf.createLinearGradient(-15, 0, 15, 0);
    g2.addColorStop(0, '#777d86');
    g2.addColorStop(0.5, '#d2d6db');
    g2.addColorStop(1, '#686e77');
    wf.fillStyle = g2;
    wf.beginPath();
    wf.moveTo(-13, -18);
    wf.lineTo(13, -18);
    wf.lineTo(20, -118);
    wf.lineTo(-20, -118);
    wf.closePath();
    wf.fill();
    wf.restore();
  }
  wf.fillStyle = '#aeb4bc';
  wf.beginPath();
  wf.arc(128, 128, 34, 0, Math.PI * 2);
  wf.fill();
  wf.fillStyle = '#2b2e34';
  wf.beginPath();
  wf.arc(128, 128, 15, 0, Math.PI * 2);
  wf.fill();
  const wheelFace = tex(wC, true, false);

  const [csC, cs] = canvas(256, 256);
  const csG = cs.createRadialGradient(128, 128, 8, 128, 128, 128);
  csG.addColorStop(0, 'rgba(0,0,0,0.82)');
  csG.addColorStop(0.58, 'rgba(0,0,0,0.52)');
  csG.addColorStop(1, 'rgba(0,0,0,0)');
  cs.fillStyle = csG;
  cs.fillRect(0, 0, 256, 256);
  const contactShadow = tex(csC, true, false);

  const [rfC, rf] = canvas(128, 512);
  for (let i = 0; i < 900; i++) {
    const y = Math.pow(rand(), 0.72) * 512;
    const spread = 8 + (y / 512) * 48;
    const x = 64 + (rand() - 0.5) * spread * 2;
    const alpha = (1 - y / 512) * (0.12 + rand() * 0.55);
    rf.fillStyle = `rgba(255,255,255,${alpha})`;
    rf.fillRect(x, y, 1 + rand() * 4, 2 + rand() * 18);
  }
  const reflectionStreak = tex(rfC, true, false);

  const [leC, le] = canvas(256, 256);
  le.fillStyle = '#1b1c1f';
  le.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 7000; i++) {
    const v = 22 + Math.floor(rand() * 34);
    le.fillStyle = `rgba(${v},${v},${v + 3},0.7)`;
    le.beginPath();
    le.ellipse(rand() * 256, rand() * 256, 2.2, 1.4, rand() * 3, 0, Math.PI * 2);
    le.fill();
  }
  const leather = tex(leC, true);

  // ── Light halos and pools
  const halo = (inner: string, mid: string, outer: string) => {
    const [hc, g2] = canvas(128, 128);
    const gr = g2.createRadialGradient(64, 64, 1, 64, 64, 64);
    gr.addColorStop(0, inner);
    gr.addColorStop(0.18, mid);
    gr.addColorStop(0.55, outer.replace(/0\)$/, '0.12)'));
    gr.addColorStop(1, outer);
    g2.fillStyle = gr;
    g2.fillRect(0, 0, 128, 128);
    g2.strokeStyle = inner;
    g2.globalAlpha = 0.32;
    g2.lineWidth = 1.4;
    g2.beginPath();
    g2.moveTo(4, 64);
    g2.lineTo(124, 64);
    g2.stroke();
    return tex(hc, true, false);
  };
  const haloRed = halo('rgba(255,150,140,1)', 'rgba(255,36,36,0.62)', 'rgba(255,0,0,0)');
  const haloAmber = halo('rgba(255,232,180,0.98)', 'rgba(245,166,35,0.46)', 'rgba(245,166,35,0)');
  const haloWhite = halo('rgba(255,252,242,1)', 'rgba(225,235,255,0.48)', 'rgba(200,215,245,0)');
  const soft = halo('rgba(255,255,255,1)', 'rgba(255,255,255,0.35)', 'rgba(255,255,255,0)');

  const [lpC, lp] = canvas(256, 256);
  const lpG = lp.createRadialGradient(128, 128, 4, 128, 128, 128);
  lpG.addColorStop(0, 'rgba(255,238,198,0.92)');
  lpG.addColorStop(0.35, 'rgba(255,222,166,0.4)');
  lpG.addColorStop(0.72, 'rgba(255,202,134,0.1)');
  lpG.addColorStop(1, 'rgba(255,202,134,0)');
  lp.fillStyle = lpG;
  lp.fillRect(0, 0, 256, 256);
  const lightPool = tex(lpC, true, false);

  const [smC, sm] = canvas(160, 160);
  for (let i = 0; i < 30; i++) {
    const x = 38 + rand() * 84;
    const y = 38 + rand() * 84;
    const rad = 16 + rand() * 38;
    blotch(sm, x, y, rad, '255,255,255', 0.16 + rand() * 0.22);
  }
  const smoke = tex(smC, true, false);

  // ── Signs and plates
  const [chvC, chv] = canvas(96, 96);
  chv.fillStyle = '#141416';
  chv.fillRect(0, 0, 96, 96);
  chv.strokeStyle = '#f5a623';
  chv.lineWidth = 15;
  chv.lineJoin = 'round';
  chv.beginPath();
  chv.moveTo(20, 18);
  chv.lineTo(66, 48);
  chv.lineTo(20, 78);
  chv.stroke();
  const chevronMap = tex(chvC, true, false);

  const plate = (bg: string, text: string) => {
    const [pC, p] = canvas(512, 120);
    p.fillStyle = bg;
    p.fillRect(0, 0, 512, 120);
    p.strokeStyle = '#1b1b1b';
    p.lineWidth = 6;
    p.strokeRect(4, 4, 504, 112);
    p.fillStyle = '#141414';
    p.font = 'bold 72px "IBM Plex Mono", monospace';
    p.textAlign = 'center';
    p.textBaseline = 'middle';
    p.fillText(text, 272, 66);
    p.fillStyle = '#1e3f9e';
    p.fillRect(8, 8, 48, 104);
    p.fillStyle = '#fff';
    p.font = 'bold 20px sans-serif';
    p.fillText('IND', 32, 76);
    p.fillStyle = '#f39a2e';
    p.fillRect(16, 20, 32, 8);
    p.fillStyle = '#2e7d46';
    p.fillRect(16, 36, 32, 8);
    return tex(pC, true, false);
  };
  const plateWhite = plate('#f4f4ef', 'DL 3C AB 1234');
  const plateYellow = plate('#f5c518', 'UP 16 CT 4821');

  const signPanel = (bg: string, lines: [string, string, string]) => {
    const [sgC, sg] = canvas(1024, 512);
    sg.fillStyle = bg;
    sg.fillRect(0, 0, 1024, 512);
    for (let i = 0; i < 90; i++) blotch(sg, rand() * 1024, rand() * 512, 14 + rand() * 80, '20,28,24', 0.08);
    sg.strokeStyle = '#fff';
    sg.lineWidth = 14;
    sg.strokeRect(22, 22, 980, 468);
    sg.fillStyle = '#fff';
    sg.textBaseline = 'middle';
    sg.textAlign = 'left';
    sg.font = 'bold 62px sans-serif';
    sg.fillText(lines[0], 62, 92);
    sg.font = 'bold 112px sans-serif';
    sg.fillText(lines[1], 58, 228);
    sg.font = 'bold 66px "IBM Plex Mono", monospace';
    sg.fillText(lines[2], 62, 382);
    sg.beginPath();
    sg.moveTo(780, 360);
    sg.lineTo(880, 360);
    sg.lineTo(880, 318);
    sg.lineTo(946, 392);
    sg.lineTo(880, 466);
    sg.lineTo(880, 424);
    sg.lineTo(780, 424);
    sg.closePath();
    sg.fill();
    return tex(sgC, true, false);
  };
  const signGreen = signPanel('#17633a', ['ईंधन स्टेशन', 'FUEL', '500 m']);
  const signBlue = signPanel('#174f78', ['सेवा क्षेत्र', 'SERVICES', '2 km']);

  const [spC, sp] = canvas(256, 256);
  sp.fillStyle = '#f2f2ee';
  sp.beginPath();
  sp.arc(128, 128, 124, 0, Math.PI * 2);
  sp.fill();
  sp.strokeStyle = '#c62f2f';
  sp.lineWidth = 28;
  sp.beginPath();
  sp.arc(128, 128, 104, 0, Math.PI * 2);
  sp.stroke();
  sp.fillStyle = '#17181a';
  sp.font = 'bold 104px sans-serif';
  sp.textAlign = 'center';
  sp.textBaseline = 'middle';
  sp.fillText('100', 128, 134);
  const speedSign = tex(spC, true, false);

  const [kmC, km] = canvas(160, 256);
  km.fillStyle = '#e8e5dc';
  km.fillRect(0, 0, 160, 256);
  km.fillStyle = '#e0a11f';
  km.fillRect(0, 0, 160, 82);
  km.fillStyle = '#17181a';
  km.textAlign = 'center';
  km.font = 'bold 34px sans-serif';
  km.fillText('YEW', 80, 52);
  km.font = 'bold 72px "IBM Plex Mono", monospace';
  km.fillText('30', 80, 158);
  km.font = 'bold 26px sans-serif';
  km.fillText('AGRA', 80, 222);
  for (let i = 0; i < 50; i++) blotch(km, rand() * 160, rand() * 256, 8 + rand() * 36, '82,68,50', 0.14);
  const kmStone = tex(kmC, true, false);

  const [brC, br] = canvas(512, 512);
  br.fillStyle = '#b8a894';
  br.fillRect(0, 0, 512, 512);
  for (let row = 0; row < 16; row++) {
    const off = row % 2 === 0 ? 0 : 42;
    for (let col = -1; col < 7; col++) {
      const v = 112 + Math.floor(rand() * 54);
      br.fillStyle = `rgb(${v + 42},${Math.floor(v * 0.55)},${Math.floor(v * 0.36)})`;
      br.fillRect(col * 84 + off + 2, row * 32 + 2, 80, 28);
      br.fillStyle = 'rgba(255,220,190,0.12)';
      br.fillRect(col * 84 + off + 4, row * 32 + 4, 76, 4);
    }
  }
  for (let i = 0; i < 160; i++) blotch(br, rand() * 512, rand() * 512, 12 + rand() * 70, '52,40,34', 0.13);
  const brick = tex(brC, true);

  const all = [
    albedo, roughness, asphaltNormal, concreteAlbedo, concreteNormal, fieldAlbedo, shoulderAlbedo,
    vergeAlbedo, barrierAlbedo, metalAlbedo, paintWhite, paintWhiteDash, paintYellow, laneWear,
    foliage, grass, bark, chainlink, building, billboard, truckRear, truckSide, tire, wheelFace,
    contactShadow, reflectionStreak, leather, haloRed, haloAmber, haloWhite, lightPool, smoke, soft,
    chevronMap, plateWhite, plateYellow, signGreen, signBlue, speedSign, kmStone, brick,
  ];

  return {
    albedo, roughness, asphaltNormal, concreteAlbedo, concreteNormal, fieldAlbedo, shoulderAlbedo,
    vergeAlbedo, barrierAlbedo, metalAlbedo, paintWhite, paintWhiteDash, paintYellow, laneWear,
    foliage, grass, bark, chainlink, building, billboard, truckRear, truckSide, tire, wheelFace,
    contactShadow, reflectionStreak, leather, haloRed, haloAmber, haloWhite, lightPool, smoke, soft,
    chevronMap, plateWhite, plateYellow, signGreen, signBlue, speedSign, kmStone, brick,
    dispose: () => all.forEach((t) => t.dispose()),
  };
}
