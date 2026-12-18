import gsap from "gsap";
import { useEffect, useRef } from "react";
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

const INTRO_SESSION_KEY = "bloom_command_intro_done";
const PASS_DURATION_SEC = 6.0;
const Z_START = 18;
const Z_END = -442; // Just past Landmark #5 (Charminar at -400)

interface CommandLoadingSceneProps {
  dashboardReady: boolean;
  onFinish: () => void;
}

/** Generate a tiny soft radial glowing disc texture for ambient highway bokeh orbs. */
function makeGlowOrbTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d")!;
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

/**
 * Full-screen 3D wireframe highway sequence passing 5 Indian landmarks in sequence.
 * Strict zero-text presentation, 60 FPS merged BufferGeometries, strict full-pass guarantee on first visit.
 */
export function CommandLoadingScene({ dashboardReady, onFinish }: CommandLoadingSceneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);

  const readyRef = useRef(dashboardReady);
  readyRef.current = dashboardReady;

  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  useEffect(() => {
    const container = containerRef.current;
    const host = canvasHostRef.current;
    if (!container || !host) return;

    const repeatVisit = typeof window !== "undefined" && window.sessionStorage.getItem(INTRO_SESSION_KEY) === "1";

    // Fast 250ms fade-in
    gsap.killTweensOf(container);
    const fadeInTween = gsap.fromTo(container, { opacity: 0 }, { opacity: 1, duration: 0.25, ease: "power2.out" });

    // Scene, camera & renderer
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070709);
    scene.fog = new THREE.FogExp2(0x070709, 0.0138);

    const width = window.innerWidth;
    const height = window.innerHeight;
    const camera = new THREE.PerspectiveCamera(56, width / Math.max(1, height), 0.5, 280);
    camera.position.set(0, 3.2, Z_START);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      alpha: false,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x070709, 1);
    host.appendChild(renderer.domElement);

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
    const orbCount = 96;
    const orbPositions = new Float32Array(orbCount * 3);
    for (let i = 0; i < orbCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      orbPositions[i * 3] = side * (6 + ((i * 19.7) % 24));
      orbPositions[i * 3 + 1] = 0.8 + ((i * 7.3) % 11);
      orbPositions[i * 3 + 2] = Z_START - (i / orbCount) * 510;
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
    const streakCount = 48;
    const streakCoords = new Float32Array(streakCount * 6);
    for (let i = 0; i < streakCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const sx = side * (7.5 + ((i * 13.1) % 14));
      const sy = 0.6 + ((i * 3.7) % 9.5);
      const sz = Z_START - (i / streakCount) * 480;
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
    let rafId = 0;
    let firstPassDone = repeatVisit;
    let exiting = false;
    let exitTween: gsap.core.Tween | null = null;
    const diveProxy = { boostZ: 0 };
    const startTime = performance.now();

    const triggerExit = () => {
      if (exiting) return;
      exiting = true;
      try {
        window.sessionStorage.setItem(INTRO_SESSION_KEY, "1");
      } catch {
        /* ignore sessionStorage failures */
      }
      gsap.to(diveProxy, { boostZ: 28, duration: 0.5, ease: "power2.in" });
      exitTween = gsap.to(container, {
        opacity: 0,
        duration: 0.5,
        ease: "power2.inOut",
        onComplete: () => onFinishRef.current(),
      });
    };

    // Allow Esc or click to skip ONLY once data is actually ready (never trap repeat clicks, never jump to empty UI)
    const onSkipAttempt = () => {
      if (readyRef.current) triggerExit();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && readyRef.current) triggerExit();
    };
    window.addEventListener("keydown", onKeyDown);
    container.addEventListener("click", onSkipAttempt);

    const onResize = () => {
      const w = window.innerWidth;
      const h = Math.max(1, window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", onResize);

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const elapsed = (performance.now() - startTime) / 1000;

      if (!firstPassDone && elapsed >= PASS_DURATION_SEC) {
        firstPassDone = true;
      }

      if (!exiting && readyRef.current) {
        if (!repeatVisit && firstPassDone) {
          triggerExit();
        } else if (repeatVisit && elapsed >= 0.05) {
          triggerExit();
        }
      }

      // Seamless loop phase through the 5 landmarks if backend/map still loading after t >= 6.0s
      const loopT = (elapsed % PASS_DURATION_SEC) / PASS_DURATION_SEC;
      const z = Z_START + (Z_END - Z_START) * loopT - diveProxy.boostZ;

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

      camera.position.set(camX, camY, z);
      lookTarget.set(lookX, lookY, z - 38);
      camera.lookAt(lookTarget);

      // Gentle drift of ambient bokeh orbs & speed streaks
      orbs.position.z = ((elapsed * 6.5) % 45);
      streaks.position.z = ((elapsed * 26.0) % 45);

      if (progressBarRef.current) {
        const progress = firstPassDone ? 1 : Math.min(1, elapsed / PASS_DURATION_SEC);
        progressBarRef.current.style.transform = `scaleX(${progress.toFixed(4)})`;
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      fadeInTween.kill();
      exitTween?.kill();
      gsap.killTweensOf(container);
      gsap.killTweensOf(diveProxy);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKeyDown);
      container.removeEventListener("click", onSkipAttempt);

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
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-label="Loading NHAI Command"
      className="fixed inset-0 z-50 overflow-hidden bg-[#070709]"
      style={{ opacity: 0 }}
    >
      <div ref={canvasHostRef} className="h-full w-full" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-[#1E1E22]/50">
        <div
          ref={progressBarRef}
          className="h-full w-full origin-left bg-[#E8C388]/75 will-change-transform"
          style={{ transform: "scaleX(0)" }}
        />
      </div>
    </div>
  );
}
