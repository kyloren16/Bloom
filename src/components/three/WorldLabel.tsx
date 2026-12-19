import type { RefObject } from "react";
import type { LabelFrame } from "./ARBrakingOverlay";

export function updateLabels(host: HTMLDivElement, labels: LabelFrame) {
  labels.forEach((label, i) => {
    const el = host.children[i] as HTMLElement;
    el.hidden = !label;
    if (!label) return;
    el.style.transform = `translate3d(${label.x}px,${label.y}px,0) translate(-50%,-50%)`;
    const span = el.querySelector("span");
    if (span && span.textContent !== label.text) span.textContent = label.text;
  });
}

export function WorldLabels({ host }: { host: RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={host} className="pointer-events-none absolute inset-0 overflow-hidden">
      <div hidden className="absolute left-0 top-0 will-change-transform">
        <div className="whitespace-nowrap rounded-md border border-line bg-surface px-2.5 py-1.5 text-center">
          <div className="text-[10px] font-medium text-ink-2">Safe headway</div>
          <div className="font-mono tnum text-sm font-semibold text-accent">
            <span>— m</span>
          </div>
        </div>
      </div>

      <div hidden className="absolute left-0 top-0 will-change-transform">
        <div className="alert-pulse whitespace-nowrap rounded-md border border-danger bg-[#2B1416] px-3 py-1.5 text-center">
          <div className="text-xs font-semibold text-blackspot">Impact at 100 km/h</div>
          <div className="font-mono tnum text-xs text-ink">
            <span>—</span>
          </div>
        </div>
      </div>

      <div hidden className="absolute left-0 top-0 will-change-transform">
        <div className="whitespace-nowrap rounded-md border border-line bg-surface px-2.5 py-1 text-center">
          <div className="text-[10px] font-medium text-ink-2">Visibility limit</div>
          <div className="font-mono tnum text-sm font-semibold text-warn">
            <span>—</span>
          </div>
        </div>
      </div>
    </div>
  );
}
