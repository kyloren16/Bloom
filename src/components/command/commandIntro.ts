import * as THREE from "three";
import { buildLandscape } from "./commandLandscape";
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
const Z_START = 4;
const Z_END = -375;
const landmarkZ = { indiaGate: -56, taj: -142, sanchi: -228, gateway: -314, charminar: -400 };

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
  | { type: "hold"; active: boolean }
  | { type: "exit" };

export function startIntro(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  size: IntroSize,
  reportProgress: (progress: number) => void,
) {
  // Scene, camera & renderer
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x070709);
  scene.fog = new THREE.FogExp2(0x070709, 0.0115);

  const { width, height } = size;
  const camera = new THREE.PerspectiveCamera(56, width / Math.max(1, height), 0.5, 280);
  camera.position.set(0, 3.2, Z_START);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance",
    alpha: false,
  });
  let viewport = size;
  let resolution = 1;
  let sampleTime = 0;
  let sampleFrames = 0;
  let slowFrames = 0;

  function resize(next: IntroSize) {
    viewport = next;
    const { width, height, dpr } = next;
    camera.aspect = width / height;
    const ratio = Math.min(dpr, 1.5, Math.sqrt(1_650_000 / (width * height)));
    renderer.setDrawingBufferSize(width, height, ratio * resolution);
  }
  resize(size);

  // The map shares the GPU during this short pass. Step down only on
  // sustained misses and avoid bouncing between sizes during the flight.
  function sampleFrame(dt: number) {
    if (resolution <= .75 || dt <= 0 || dt > .2) return;
    sampleTime += dt;
    sampleFrames++;
    if (dt > .022) slowFrames++;
    if (sampleTime < .55) return;
    if (slowFrames > sampleFrames * .35) {
      resolution = sampleTime / sampleFrames > .03 ? .75 : Math.max(.75, resolution - .125);
      resize(viewport);
    }
    sampleTime = sampleFrames = slowFrames = 0;
  }

  // Shared materials (zero per-frame allocations)
  const mats = createLandmarkMaterials();

  // Continuous highway corridor
  const corridor = buildHighwayCorridor(mats, 40, -540);
  scene.add(corridor);

  // 5 Iconic Indian Monuments along the highway
  const indiaGate = buildIndiaGate(mats);
  indiaGate.position.set(0, 0, landmarkZ.indiaGate);
  scene.add(indiaGate);

  const tajMahal = buildTajMahal(mats);
  tajMahal.position.set(-21.5, 0, landmarkZ.taj);
  tajMahal.rotation.y = 0.28;
  scene.add(tajMahal);

  const sanchiStupa = buildSanchiStupa(mats);
  sanchiStupa.position.set(20.5, 0, landmarkZ.sanchi);
  sanchiStupa.rotation.y = -0.32;
  scene.add(sanchiStupa);

  const gateway = buildGatewayOfIndia(mats);
  gateway.position.set(-20.0, 0, landmarkZ.gateway);
  gateway.rotation.y = 0.26;
  scene.add(gateway);

  const charminar = buildCharminar(mats);
  charminar.position.set(19.5, 0, landmarkZ.charminar);
  charminar.rotation.y = -0.3;
  scene.add(charminar);

  // Keep the distant silhouettes, but skip the dense ornament until it
  // clears the fog. Only the nearest one or two landmarks need those lines.
  const monuments = [indiaGate, tajMahal, sanchiStupa, gateway, charminar];
  const ornament = monuments.map(group => ({
    z: group.position.z,
    lines: group.children.find(child => child instanceof THREE.LineSegments && child.material === mats.heroAccentLine),
  }));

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
  scene.add(buildLandscape(orbTex));
  const orbMat = new THREE.PointsMaterial({
    map: orbTex,
    size: 1.15,
    transparent: true,
    opacity: 0.54,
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
  let holding = false;
  let speed = 1;
  let clock = 0;
  let lastFrame = 0;
  let lastReport = -1;
  let exitTime: number | undefined;
  let frame = 0;

  function animate(now: number) {
    const interval = lastFrame ? (now - lastFrame) / 1000 : 0;
    if (exitTime === undefined && !holding) sampleFrame(interval);
    // A delayed frame should not teleport the camera past an arch.
    const dt = Math.min(interval, 1 / 24);
    lastFrame = now;
    clock += dt;
    speed = THREE.MathUtils.damp(speed, holding ? .12 : 1, 9, dt);
    elapsed += dt * speed;
    aim.lerp(pointer, 1 - Math.exp(-dt * 6));
    // Ease away from the opening frame while the dashboard initializes.
    // After the first second the flight continues at a constant velocity.
    const ramp = Math.min(1, elapsed);
    const travel = Math.min((elapsed - .5 * ramp * (2 - ramp)) / (PASS_DURATION_SEC - .5), 1);
    const dive = exitTime === undefined ? 0 : THREE.MathUtils.smoothstep(clock - exitTime, 0, .7);
    // Ease into the first arch and decelerate into a live view of Charminar.
    const coast = Math.max(0, elapsed - PASS_DURATION_SEC);
    const z = THREE.MathUtils.lerp(Z_START, Z_END, travel) - 6 * (1 - Math.exp(-coast * 9));
    const opening = THREE.MathUtils.smoothstep(z, -47, Z_START);
    const taj = gaussian(z, landmarkZ.taj + 31, 24);
    const sanchi = gaussian(z, landmarkZ.sanchi + 31, 24);
    const gateway = gaussian(z, landmarkZ.gateway + 31, 24);
    const charminar = gaussian(z, landmarkZ.charminar + 21, 27);
    const sweep = taj - sanchi + gateway - charminar;
    const height = 2.1 + opening * 10 + taj * 6.8 + sanchi * 3.9 + gateway * 6 + charminar * 6.5;
    const focus = THREE.MathUtils.smoothstep(z, -60, -19);
    const portrait = THREE.MathUtils.clamp(1 - camera.aspect, 0, .65);
    const turn = 1 + portrait * .64;

    // Translate the lens and rotate its sightline independently. Nearby lights
    // move across the landmark even when the pointer holds the subject steady.
    const x = -opening * 6.8 + sweep * 4.3 + aim.x * 3.1;
    const y = height + aim.y * 1.42 + Math.sin(clock * 1.8) * .16;
    camera.position.set(x * (1 - dive), y + dive * 32, z - dive * 11);
    lookTarget.set(
      ((-12 * sweep + 4.5 * charminar) * turn + aim.x * 9) * (1 - dive),
      3.1 + focus * 6.4 + taj * 6.2 + sanchi * 3.5 + gateway * 5.9 + charminar * 8 + aim.y * 5,
      z - 37 + dive * 19,
    );
    camera.fov = 63 + portrait * 30 - 11 * opening - 6 * charminar + 12 * dive - 6 * (1 - speed);
    camera.updateProjectionMatrix();
    camera.lookAt(lookTarget);
    camera.rotateZ((.061 * sweep - .048 * aim.x - .07 * opening) * (1 - dive));

    // Extend the particle field beyond the route so it never snaps back mid-pass.
    orbs.position.z = (travel * PASS_DURATION_SEC + coast * 0.2) * 6.5;
    streaks.position.z = (travel * PASS_DURATION_SEC + coast * 0.2) * 26;
    for (const detail of ornament) {
      if (detail.lines) detail.lines.visible = camera.position.z - detail.z < 145;
    }
    renderer.render(scene, camera);
    if (lastReport < 1 && (travel === 1 || travel - lastReport >= 0.005)) {
      lastReport = travel;
      reportProgress(travel);
    }
    frame = requestAnimationFrame(animate);
  }
  // Upload the initial buffers and shaders before starting the camera clock.
  // The first RAF starts with zero delta even on a cold graphics context.
  animate(0);

  return {
    update(action: IntroAction) {
      if (action.type === "resize") resize(action.size);
      if (action.type === "pointer") pointer.set(action.x, action.y);
      if (action.type === "exit") exitTime = clock;
      if (action.type === "hold") holding = action.active;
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
