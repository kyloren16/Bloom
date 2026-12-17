import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import * as THREE from "three";

interface WorldLabelProps {
  /** World-space anchor, read every frame. */
  position: () => [number, number, number];
  /** Optional visibility predicate, read every frame. */
  visible?: () => boolean;
  children: React.ReactNode;
}

/**
 * Projects a 3D anchor to a DOM label inside the canvas container.
 * Deterministic on purpose: one host element and one React root for the lifetime of the label,
 * positioned in useFrame — so labels never depend on reconciler or event-target timing.
 */
export function WorldLabel({ position, visible, children }: WorldLabelProps) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const root = useRef<Root | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const v = useRef(new THREE.Vector3());

  useLayoutEffect(() => {
    const el = document.createElement("div");
    el.style.cssText =
      "position:absolute;top:0;left:0;z-index:20;pointer-events:none;will-change:transform;transform:translate3d(-9999px,-9999px,0) translate(-50%,-50%)";
    gl.domElement.parentNode?.appendChild(el);
    root.current = createRoot(el);
    hostRef.current = el;
    setHost(el);
    return () => {
      root.current?.unmount();
      root.current = null;
      el.remove();
    };
  }, [gl]);

  useEffect(() => {
    root.current?.render(<>{children}</>);
  }, [children, host]);

  useFrame(() => {
    const el = hostRef.current;
    if (!el) return;
    const p = position();
    v.current.set(p[0], p[1], p[2]).project(camera);
    const show = (visible ? visible() : true) && v.current.z < 1;
    el.style.visibility = show ? "visible" : "hidden";
    if (!show) return;
    const x = (v.current.x * 0.5 + 0.5) * size.width;
    const y = (-v.current.y * 0.5 + 0.5) * size.height;
    el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) translate(-50%,-50%)`;
  });

  return null;
}
