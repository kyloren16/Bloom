import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { fetchCorridorTrend, type CorridorTrendPoint } from "@/services/commandApi";

const hour = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });

export function CorridorTrend({ corridorId }: { corridorId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="group rounded-sm border border-[#242428] bg-[#0C0C0D] p-3" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-medium text-[#EDEDED] focus-visible:outline focus-visible:outline-accent">
        Corridor trend <ChevronDown size={13} aria-hidden="true" className="text-[#9D9DA5] group-open:rotate-180" />
      </summary>
      {open && <div className="mt-3 text-[11px]"><CorridorTrendChart corridorId={corridorId} /></div>}
    </details>
  );
}

function CorridorTrendChart({ corridorId }: { corridorId: string }) {
  const [points, setPoints] = useState<CorridorTrendPoint[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [end] = useState(Date.now);

  useEffect(() => {
    const controller = new AbortController();
    void fetchCorridorTrend(corridorId, controller.signal).then((result) => {
      if (!controller.signal.aborted) {
        setPoints(result.trend);
        setFailed(result.status === "history_unavailable");
      }
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [corridorId]);

  if (failed) return <p role="status" className="text-[#9D9DA5]">Corridor history is unavailable.</p>;
  if (!points) return <p role="status" className="text-[#9D9DA5]">Loading recorded telemetry…</p>;
  const start = end - 24 * 3600_000;
  const plotted = points.filter((point) => point.meanDangerScore !== null && Number.isFinite(Date.parse(point.timestamp)));
  if (!plotted.length) return <p className="text-[#9D9DA5]">No telemetry recorded for {corridorId} in the past 24 hours.</p>;
  const active = plotted.find((point) => point.timestamp === selected) ?? plotted[plotted.length - 1];

  return (
    <div>
      <p className="mb-2 text-[#9D9DA5]">Hourly mean danger score · {corridorId} · IST</p>
      <div className="flex gap-2">
        <div aria-hidden="true" className="flex h-20 flex-col justify-between font-mono text-[9px] text-[#9D9DA5]"><span>100</span><span>50</span><span>0</span></div>
        <div className="relative h-20 flex-1 border-y border-[#3E3E46]" role="group" aria-label="Recorded danger scores across the past 24 hours">
          <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-[#242428]" />
          {plotted.map((point) => (
            <button
              key={point.timestamp}
              type="button"
              aria-pressed={active.timestamp === point.timestamp}
              aria-label={`${hour.format(new Date(point.timestamp))} IST, mean danger ${point.meanDangerScore} out of 100, ${point.count} readings`}
              onClick={() => setSelected(point.timestamp)}
              className="absolute grid h-5 w-5 -translate-x-1/2 translate-y-1/2 place-items-center rounded-full focus-visible:outline focus-visible:outline-accent"
              style={{ left: `${Math.max(0, Math.min(100, (Date.parse(point.timestamp) - start) / (end - start) * 100))}%`, bottom: `${point.meanDangerScore}%` }}
            >
              <span className={`h-2 w-2 rounded-full ${active.timestamp === point.timestamp ? "bg-accent ring-2 ring-accent/40" : "bg-[#9D9DA5]"}`} />
            </button>
          ))}
        </div>
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-[#9D9DA5]"><span>24h ago</span><span>Now</span></div>
      <div className="mt-2 border-t border-[#242428] pt-2" aria-live="polite">
        <p>{hour.format(new Date(active.timestamp))} IST · Mean danger {active.meanDangerScore}/100</p>
        <p className="mt-1 text-[#9D9DA5]">
          Min visibility {active.minVisibilityM == null ? "—" : `${Math.round(active.minVisibilityM)} m`}
          {" · "}Peak PM2.5 {active.peakPm25 == null ? "—" : `${Math.round(active.peakPm25)} µg/m³`}
        </p>
      </div>
    </div>
  );
}
