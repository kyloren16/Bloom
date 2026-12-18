import { Box, Eye, Route, TriangleAlert, Wind } from "lucide-react";
import type { DangerZone } from "@/types";
import { severityBadge } from "@/utils/physics";
import { titleCase } from "@/utils/telemetry";

interface Props {
  zones: DangerZone[];
  onPreview3D: (waypointIndex: number) => void;
}

/** Top 3 highest-risk non-adjacent waypoints along the route with direct 3D Cockpit preview jumps. */
export function DangerZoneCards({ zones, onPreview3D }: Props) {
  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <div>
          <div className="overline">Top 3 danger zones along route</div>
          <h2 className="mt-1 text-base font-semibold text-ink">Highest-risk non-adjacent highway pockets</h2>
        </div>
        <span className="text-xs text-ink-2">≥ 15 km spacing</span>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {zones.map((z) => {
          const badge = severityBadge(z.severity);
          const roadTitle = z.road.ref
            ? `${z.road.ref}${z.road.name && z.road.name !== z.road.ref ? ` · ${z.road.name}` : ""}`
            : z.road.name || titleCase(z.road.highwayType);

          return (
            <article
              key={z.waypointIndex}
              className="flex flex-col justify-between rounded-md border border-line bg-surface p-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono tnum text-xs font-semibold text-ink">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full border border-line bg-surface-2 text-[11px] text-ink-2">
                      {z.rank}
                    </span>
                    km {z.distanceKm.toFixed(1)}
                  </span>
                  <span
                    className="rounded-md border px-2 py-0.5 text-[11px] font-medium"
                    style={{ color: badge.fg, background: badge.bg, borderColor: badge.border }}
                  >
                    <span className="font-mono tnum">{z.dangerScore}</span> · {badge.label}
                  </span>
                </div>

                <div className="mt-2.5 truncate text-sm font-medium text-ink" title={roadTitle}>
                  {roadTitle}
                </div>
                <div className="font-mono tnum text-[11px] text-ink-2">
                  {z.lat.toFixed(3)}°N, {z.lng.toFixed(3)}°E · Est. ceiling {Math.floor(z.safeSpeed)} km/h
                </div>

                <dl className="mt-3 space-y-2 rounded-sm border border-line bg-surface-2 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="inline-flex items-center gap-1.5 text-ink-2">
                      <Eye size={13} /> Visibility
                    </dt>
                    <dd className="font-mono tnum font-medium text-ink">
                      {z.visibility >= 1000 ? `${(z.visibility / 1000).toFixed(1)} km` : `${Math.round(z.visibility)} m`}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="inline-flex items-center gap-1.5 text-ink-2">
                      <Wind size={13} /> PM2.5
                    </dt>
                    <dd className="font-mono tnum font-medium text-ink">{z.pm2_5.toFixed(1)} µg/m³</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="inline-flex items-center gap-1.5 text-ink-2">
                      <Route size={13} /> Road
                    </dt>
                    <dd className="truncate font-mono tnum text-ink">
                      {z.road.totalLanes}L · {z.road.width.toFixed(1)}m · {titleCase(z.road.surface)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="inline-flex items-center gap-1.5 text-ink-2">
                      <TriangleAlert size={13} /> Blackspot
                    </dt>
                    <dd className="truncate text-right text-ink-2">
                      {z.blackspot ? (
                        <span className="text-blackspot">
                          <span className="font-mono tnum">{z.blackspot.distanceKm.toFixed(1)} km</span> · {z.blackspot.spot.name}
                        </span>
                      ) : (
                        "None ≤ 10 km"
                      )}
                    </dd>
                  </div>
                </dl>
              </div>

              <button
                type="button"
                onClick={() => onPreview3D(z.waypointIndex)}
                className="mt-3.5 flex h-9 w-full items-center justify-center gap-1.5 rounded-sm border border-line bg-surface-2 text-xs font-medium text-accent transition-colors hover:bg-surface-3"
              >
                <Box size={13} />
                Preview in 3D
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
