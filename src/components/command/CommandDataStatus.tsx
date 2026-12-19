import { Activity, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { fetchNhGridStatus, type NhCommandPipeline, type NhGridStatus } from "@/services/commandApi";

const time = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
});

export function CommandDataStatus({ pipeline, refreshing, onRefresh }: {
  pipeline?: NhCommandPipeline;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<NhGridStatus | null>(null);
  const [statusUnavailable, setStatusUnavailable] = useState(false);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const poll = async () => {
      try {
        const next = await fetchNhGridStatus(controller.signal);
        if (!controller.signal.aborted) {
          setStatus(next);
          setStatusUnavailable(false);
        }
      } catch {
        if (!controller.signal.aborted) setStatusUnavailable(true);
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 15_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [open]);

  const shownAt = pipeline?.cacheBackend !== "offline-baseline" ? pipeline?.syncedAt : null;
  const shownTime = shownAt ? Date.parse(shownAt) : NaN;
  const newerGrid = status?.syncedAt && (!shownAt || Date.parse(status.syncedAt) > shownTime || pipeline?.coverage !== status.coverage);
  const phase = statusUnavailable ? "Refresh status unavailable"
    : status?.phase === "refreshing" ? "Building the next grid"
      : status?.phase === "refresh_failed" ? "Last refresh failed"
        : status?.phase === "waiting" ? "Waiting for the first grid"
          : status?.phase === "ready" ? "Complete grid available" : "Checking refresh status…";

  return (
    <details className="relative shrink-0" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="flex h-7 cursor-pointer list-none items-center gap-1.5 rounded-sm border border-[#242428] bg-[#0C0C0D] px-2 text-[11px] text-[#EDEDED] hover:bg-[#1A1A1E] focus-visible:outline focus-visible:outline-accent">
        <Activity size={12} aria-hidden="true" /> Data status
      </summary>
      {open && (
        <div className="absolute bottom-full right-0 mb-3 w-72 max-w-[calc(100vw-2rem)] rounded-sm border border-[#242428] bg-[#131315] p-3 text-[11px] shadow-lg">
          <p role="status" className="font-medium text-[#EDEDED]">{phase}</p>
          {status?.phase === "refreshing" && status.progress && !statusUnavailable && (
            <p className="mt-1 text-[#9D9DA5]">{status.progress.completedCells} of {status.progress.totalCells} cells fetched</p>
          )}
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[#9D9DA5]">
            <dt>Map coverage</dt>
            <dd className="text-right text-[#EDEDED]">{pipeline?.coverage === "imported" ? "Imported NH network" : pipeline ? "Sample corridors" : "Loading"}</dd>
            <dt>Telemetry on map</dt>
            <dd className="text-right text-[#EDEDED]">{Number.isFinite(shownTime) ? `${pipeline?.cellCount ?? 0} cells` : "Unavailable"}</dd>
            <dt>Last update on map</dt>
            <dd className="text-right text-[#EDEDED]">{Number.isFinite(shownTime) ? `${time.format(shownTime)} IST` : "—"}</dd>
            {status?.nextRefreshAt && !statusUnavailable && (
              <><dt>Next refresh</dt><dd className="text-right text-[#EDEDED]">{time.format(new Date(status.nextRefreshAt))} IST</dd></>
            )}
          </dl>
          {newerGrid ? <p className="mt-2 text-accent">A newer complete grid is ready.</p>
            : (status?.stale || pipeline?.stale) && <p className="mt-2 text-[#F5A623]">Showing the last complete grid.</p>}
          <button type="button" disabled={refreshing} onClick={onRefresh} className="mt-3 flex items-center gap-1.5 rounded-sm border border-[#3E3E46] px-2.5 py-1.5 text-[#EDEDED] hover:bg-[#1A1A1E] disabled:opacity-50">
            <RefreshCw size={12} aria-hidden="true" className={refreshing ? "animate-spin" : ""} />
            {newerGrid ? "Load newest grid" : "Refresh map view"}
          </button>
        </div>
      )}
    </details>
  );
}
