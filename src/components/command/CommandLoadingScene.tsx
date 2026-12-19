import gsap from "gsap";
import { useEffect, useRef } from "react";
import IntroWorker from "./commandIntro.worker?worker&inline";
import { startIntro, type IntroAction } from "./commandIntro";

const INTRO_SESSION_KEY = "bloom_command_intro_done";

interface CommandLoadingSceneProps {
  dashboardReady: boolean;
  onFinish: () => void;
}

function viewport() {
  return { width: Math.max(1, window.innerWidth), height: Math.max(1, window.innerHeight), dpr: window.devicePixelRatio || 1 };
}

function mountIntro(host: HTMLDivElement, onProgress: (progress: number) => void) {
  let worker: Worker | undefined;
  let local: ReturnType<typeof startIntro> | undefined;
  let disposed = false;

  function createCanvas() {
    const canvas = document.createElement("canvas");
    canvas.className = "block h-full w-full";
    host.replaceChildren(canvas);
    return canvas;
  }

  function renderLocally() {
    if (disposed || local) return;
    worker?.terminate();
    worker = undefined;
    local = startIntro(createCanvas(), viewport(), onProgress);
  }

  if (typeof HTMLCanvasElement.prototype.transferControlToOffscreen === "function" && typeof Worker === "function") {
    try {
      worker = new IntroWorker();
      worker.onmessage = ({ data }: MessageEvent<number>) => onProgress(data);
      worker.onerror = renderLocally;
      const canvas = createCanvas().transferControlToOffscreen();
      worker.postMessage({ type: "start", canvas, size: viewport() }, [canvas]);
    } catch {
      renderLocally();
    }
  } else {
    renderLocally();
  }

  return {
    update(action: IntroAction) {
      if (worker) worker.postMessage(action);
      else local?.update(action);
    },
    dispose() {
      disposed = true;
      worker?.terminate();
      local?.dispose();
      host.replaceChildren();
    },
  };
}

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

    let repeatVisit = false;
    try {
      repeatVisit = window.sessionStorage.getItem(INTRO_SESSION_KEY) === "1";
    } catch {
      // Private browsing may block session storage.
    }

    let exiting = false;
    let progress = 0;
    const intro = mountIntro(host, (value) => {
      progress = value;
      if (progressBarRef.current) progressBarRef.current.style.transform = `scaleX(${value})`;
    });
    gsap.fromTo(container, { opacity: 0 }, { opacity: 1, duration: 0.25, ease: "power2.out" });

    const triggerExit = () => {
      if (exiting || !readyRef.current) return;
      exiting = true;
      try {
        window.sessionStorage.setItem(INTRO_SESSION_KEY, "1");
      } catch {
        // The next visit will play the full introduction.
      }
      intro.update({ type: "exit" });
      gsap.to(container, {
        opacity: 0,
        overwrite: true,
        duration: 0.5,
        ease: "power2.inOut",
        onComplete: () => onFinishRef.current(),
      });
    };

    const checkReady = () => {
      if (progress >= 1 || (repeatVisit && progress > 0)) triggerExit();
    };
    gsap.ticker.add(checkReady);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") triggerExit();
    };
    const onResize = () => intro.update({ type: "resize", size: viewport() });
    let startX = 0;
    let startY = 0;
    let dragged = false;
    const aim = (event: PointerEvent) => {
      if (!event.isPrimary) return;
      if (event.buttons && Math.hypot(event.clientX - startX, event.clientY - startY) > 7) dragged = true;
      intro.update({
        type: "pointer",
        x: 2 * event.clientX / window.innerWidth - 1,
        y: 1 - 2 * event.clientY / window.innerHeight,
      });
    };
    const onDown = (event: PointerEvent) => {
      if (!event.isPrimary) return;
      startX = event.clientX;
      startY = event.clientY;
      dragged = false;
      aim(event);
    };
    const center = () => intro.update({ type: "pointer", x: 0, y: 0 });
    const onClick = () => {
      if (!dragged) triggerExit();
    };

    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKeyDown);
    container.addEventListener("pointerdown", onDown);
    container.addEventListener("pointermove", aim);
    container.addEventListener("pointerleave", center);
    container.addEventListener("pointercancel", center);
    container.addEventListener("click", onClick);

    return () => {
      gsap.ticker.remove(checkReady);
      gsap.killTweensOf(container);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKeyDown);
      container.removeEventListener("pointerdown", onDown);
      container.removeEventListener("pointermove", aim);
      container.removeEventListener("pointerleave", center);
      container.removeEventListener("pointercancel", center);
      container.removeEventListener("click", onClick);
      intro.dispose();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-label="Loading NHAI Dashboard"
      className="fixed inset-0 z-50 touch-none overflow-hidden bg-[#070709]"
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
