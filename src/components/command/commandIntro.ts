import * as THREE from "three";
import {
  buildCharminar,
  buildGatewayOfIndia,
  buildHighwayCorridor,
  buildIndiaGate,
  buildSanchiStupa,
  buildTajMahal,
  createLandmarkMaterials,
} from "@/components/command/landmarkWireframes";

const PASS_DURATION_SEC = 6.0;
const Z_START = 18;
const Z_END = -442; // Just past Landmark #5 (Charminar at -400)

/** Generate a tiny soft radial glowing disc texture for ambient highway bokeh orbs. */
function makeGlowOrbTexture() {
  const c = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(64, 64) : document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255, 232, 194, 0.95)");
  grad.addColorStop(0.28, "rgba(232, 195, 136, 0.45)");
  grad.addColorStop(0.65, "rgba(212, 163, 106, 0.10)");
  grad.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function gaussian(z: number, centerZ: number, sigma: number): number {
  const d = (z - centerZ) / sigma;
  return Math.exp(-0.5 * d * d);
}

export interface IntroSize {
  width: number;
  height: number;
  dpr: number;
}

export type IntroAction =
  | { type: "resize"; size: IntroSize }
  | { type: "pointer"; x: number; y: number }
  | { type: "exit" };

export function startIntro(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  size: IntroSize,
  reportProgress: (progress: number) => void,
) {
  // Scene, camera & renderer
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x070709);
  scene.fog = new THREE.FogExp2(0x070709, 0.0138);

  const { width, height } = size;
  const camera = new THREE.PerspectiveCamera(56, width / Math.max(1, height), 0.5, 280);
  camera.position.set(0, 3.2, Z_START);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance",
    alpha: false,
  });
  function resize({ width, height, dpr }: IntroSize) {
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    // Bound multisampled pixel cost while the dashboard also uses the GPU.
    renderer.setPixelRatio(Math.min(dpr, 1.5, Math.sqrt(2_400_000 / (width * height))));
    renderer.setSize(width, height, false);
  }
  resize(size);

  // Shared materials (zero per-frame allocations)
  const mats = createLandmarkMaterials();

  // Continuous highway corridor
  const corridor = buildHighwayCorridor(mats, 34, -520);
  scene.add(corridor);

  // 5 Iconic Indian Monuments along the highway
  const indiaGate = buildIndiaGate(mats);
  indiaGate.position.set(0, 0, -56);
  scene.add(indiaGate);

  const tajMahal = buildTajMahal(mats);
  tajMahal.position.set(-21.5, 0, -142);
  tajMahal.rotation.y = 0.28;
  scene.add(tajMahal);

  const sanchiStupa = buildSanchiStupa(mats);
  sanchiStupa.position.set(20.5, 0, -228);
  sanchiStupa.rotation.y = -0.32;
  scene.add(sanchiStupa);

  const gateway = buildGatewayOfIndia(mats);
  gateway.position.set(-20.0, 0, -314);
  gateway.rotation.y = 0.26;
  scene.add(gateway);

  const charminar = buildCharminar(mats);
  charminar.position.set(19.5, 0, -400);
  charminar.rotation.y = -0.3;
  scene.add(charminar);

  // Floating warm golden bokeh orbs (mirroring reference video velocity orbs)
  const orbCount = 124;
  const orbPositions = new Float32Array(orbCount * 3);
  for (let i = 0; i < orbCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    orbPositions[i * 3] = side * (6 + ((i * 19.7) % 24));
    orbPositions[i * 3 + 1] = 0.8 + ((i * 7.3) % 11);
    orbPositions[i * 3 + 2] = Z_START - (i / orbCount) * 660;
  }
  const orbGeo = new THREE.BufferGeometry();
  orbGeo.setAttribute("position", new THREE.BufferAttribute(orbPositions, 3));
  const orbTex = makeGlowOrbTexture();
  const orbMat = new THREE.PointsMaterial({
    map: orbTex,
    size: 2.3,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const orbs = new THREE.Points(orbGeo, orbMat);
  scene.add(orbs);

  // Subtle speed-streak lines along camera flanks
  const streakCount = 78;
  const streakCoords = new Float32Array(streakCount * 6);
  for (let i = 0; i < streakCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const sx = side * (7.5 + ((i * 13.1) % 14));
    const sy = 0.6 + ((i * 3.7) % 9.5);
    const sz = Z_START - (i / streakCount) * 780;
    const len = 3.5 + (i % 4) * 1.4;
    streakCoords[i * 6] = sx;
    streakCoords[i * 6 + 1] = sy;
    streakCoords[i * 6 + 2] = sz;
    streakCoords[i * 6 + 3] = sx;
    streakCoords[i * 6 + 4] = sy;
    streakCoords[i * 6 + 5] = sz - len;
  }
  const streakGeo = new THREE.BufferGeometry();
  streakGeo.setAttribute("position", new THREE.BufferAttribute(streakCoords, 3));
  const streakMat = new THREE.LineBasicMaterial({
    color: 0xd4a36a,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const streaks = new THREE.LineSegments(streakGeo, streakMat);
  scene.add(streaks);

  const lookTarget = new THREE.Vector3();
  const pointer = new THREE.Vector2();
  const aim = new THREE.Vector2();
  let elapsed = 0;
  let lastFrame = 0;
  let lastReport = -1;
  let exitTime: number | undefined;
  let frame = 0;

  function animate(now: number) {
    // Cap movement after a late frame or a background tab resume.
    const dt = lastFrame ? Math.min((now - lastFrame) / 1000, 1 / 30) : 0;
    lastFrame = now;
    elapsed += dt;
    aim.lerp(pointer, 1 - Math.exp(-dt * 7));
    const travel = Math.min(elapsed / PASS_DURATION_SEC, 1);
    const dive = exitTime === undefined ? 0 : Math.min(1, (elapsed - exitTime) / 0.5);
    // Let the camera coast past the final monument while the map finishes.
    const coast = Math.max(0, elapsed - PASS_DURATION_SEC);
    const z = THREE.MathUtils.lerp(Z_START, Z_END, travel)
      - 28 * (1 - Math.exp(-coast * 2.74)) - 28 * dive ** 3;

    // Smooth lateral camera drift + subtle lookAt sweep per landmark (zero jumps)
    const wGate = gaussian(z, -24, 18);
    const wTaj = gaussian(z, -112, 22);
    const wSanchi = gaussian(z, -198, 22);
    const wGateway = gaussian(z, -284, 22);
    const wCharminar = gaussian(z, -372, 22);

    const camX = wTaj * 3.4 - wSanchi * 3.4 + wGateway * 3.4 - wCharminar * 3.2;
    const camY = 3.1 + wGate * 0.4 + (wTaj + wGateway + wCharminar) * 0.55;

    const lookX = -wTaj * 7.5 + wSanchi * 7.2 - wGateway * 7.0 + wCharminar * 6.8;
    const lookY = 3.8 + wGate * 2.2 + wTaj * 2.4 + wSanchi * 1.4 + wGateway * 2.5 + wCharminar * 2.8;

    camera.position.set(camX + aim.x * 1.1, camY + aim.y * 0.45, z);
    lookTarget.set(lookX + aim.x * 4.5, lookY + aim.y * 2.5, z - 38);
    camera.lookAt(lookTarget);

    // Extend the particle field beyond the route so it never snaps back mid-pass.
    orbs.position.z = (travel * PASS_DURATION_SEC + coast * 0.2) * 6.5;
    streaks.position.z = (travel * PASS_DURATION_SEC + coast * 0.2) * 26;
    renderer.render(scene, camera);
    if (lastReport < 1 && (travel === 1 || travel - lastReport >= 0.005)) {
      lastReport = travel;
      reportProgress(travel);
    }
    frame = requestAnimationFrame(animate);
  }
  frame = requestAnimationFrame(animate);

  return {
    update(action: IntroAction) {
      if (action.type === "resize") resize(action.size);
      if (action.type === "pointer") pointer.set(action.x, action.y);
      if (action.type === "exit") exitTime = elapsed;
    },
    dispose() {
      cancelAnimationFrame(frame);
      scene.traverse((obj) => {
        if ("geometry" in obj && obj.geometry instanceof THREE.BufferGeometry) {
          obj.geometry.dispose();
        }
        if ("material" in obj && obj.material) {
          const mat = obj.material;
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else (mat as THREE.Material).dispose();
        }
      });
      orbTex.dispose();
      renderer.dispose();
    },
  };
}
