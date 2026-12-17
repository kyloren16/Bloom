import gsap from "gsap";
import { useEffect, useRef } from "react";
import { cn } from "@/utils/cn";

interface CountUpProps {
  value: number;
  decimals?: number;
  duration?: number;
  className?: string;
  prefix?: string;
  suffix?: string;
}

/** GSAP-driven numeric counter: tweens a proxy and writes textContent directly (no React re-render per frame). */
export function CountUp({ value, decimals = 0, duration = 0.7, className, prefix = "", suffix = "" }: CountUpProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const proxy = useRef({ v: value });
  const initial = useRef(value);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const tween = gsap.to(proxy.current, {
      v: value,
      duration,
      ease: "power2.out",
      overwrite: true,
      onUpdate: () => {
        el.textContent = `${prefix}${proxy.current.v.toFixed(decimals)}${suffix}`;
      },
    });
    return () => {
      tween.kill();
    };
  }, [value, decimals, duration, prefix, suffix]);

  return (
    <span ref={ref} className={cn("font-mono tnum", className)}>
      {`${prefix}${initial.current.toFixed(decimals)}${suffix}`}
    </span>
  );
}
