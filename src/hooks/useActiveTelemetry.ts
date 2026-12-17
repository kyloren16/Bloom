import { useEffect, useState } from "react";
import type { ActiveTelemetry } from "@/types";
import { useDrishtiStore } from "@/store/useDrishtiStore";
import { telemetryAt } from "@/utils/telemetry";

/**
 * Throttled derived telemetry for React HUD panels.
 * Reacts to progress, route analysis, departure hour offset, and vehicle class changes.
 */
export function useActiveTelemetry(fps = 20): ActiveTelemetry | null {
  const [telemetry, setTelemetry] = useState<ActiveTelemetry | null>(() => {
    const s = useDrishtiStore.getState();
    return s.analysis ? telemetryAt(s.analysis, s.progress, s.departureHourOffset, s.vehicleClass, s.demoFogOverride) : null;
  });

  useEffect(() => {
    let last = 0;
    let raf = 0;
    const minDelta = 1000 / fps;
    const compute = () => {
      const s = useDrishtiStore.getState();
      setTelemetry(
        s.analysis ? telemetryAt(s.analysis, s.progress, s.departureHourOffset, s.vehicleClass, s.demoFogOverride) : null,
      );
      last = performance.now();
    };
    const schedule = () => {
      const now = performance.now();
      if (now - last >= minDelta) {
        cancelAnimationFrame(raf);
        compute();
      } else if (!raf) {
        raf = requestAnimationFrame(() => {
          raf = 0;
          compute();
        });
      }
    };
    compute();
    const unsubs = [
      useDrishtiStore.subscribe((s) => s.progress, schedule),
      useDrishtiStore.subscribe((s) => s.analysis, compute),
      useDrishtiStore.subscribe((s) => s.departureHourOffset, compute),
      useDrishtiStore.subscribe((s) => s.vehicleClass, compute),
      useDrishtiStore.subscribe((s) => s.demoFogOverride, compute),
    ];
    return () => {
      unsubs.forEach((u) => u());
      cancelAnimationFrame(raf);
    };
  }, [fps]);

  return telemetry;
}
