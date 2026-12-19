import type { ChecklistItem, DangerZone, RouteAnalysis, VehicleClass } from "@/types";
import type { DepartureAnalysis, RouteSnapshot } from "@/utils/forecastOptimizer";
import { formatHourClock } from "@/utils/forecastOptimizer";
import { BRIEF_SOURCE_LABELS, type RegionalBriefResponse } from "@/services/briefApi";
import { VEHICLE_SPECS } from "@/utils/physics";
import { formatDuration, titleCase } from "@/utils/telemetry";
import { escapeHtml, formatBriefHtml } from "@/utils/briefFormatting";

export interface TripBriefPdfInput {
  analysis: RouteAnalysis;
  snapshot: RouteSnapshot;
  curve: DepartureAnalysis;
  zones: DangerZone[];
  checklist: ChecklistItem[];
  vehicleClass: VehicleClass;
  regionalBrief: RegionalBriefResponse | null;
  selectedLanguageLabel: string;
}

/**
 * Render a clean, Unicode-safe Trip Brief report in a hidden print frame so
 * browser Print-to-PDF preserves all 11 Pan-India scripts cleanly without clipping.
 */
export function exportTripBriefPdf(input: TripBriefPdfInput): void {
  const { analysis, snapshot, curve, zones, checklist, vehicleClass, regionalBrief, selectedLanguageLabel } = input;
  const activeHour = curve.hours[snapshot.offset] ?? curve.now;
  const worstWp = snapshot.waypoints[snapshot.worstIndex];

  const html = `<!doctype html>
<html lang="${escapeHtml(regionalBrief?.language ?? "en")}">
<head>
  <meta charset="UTF-8" />
  <title>Bloom Trip Brief — ${escapeHtml(analysis.originLabel)} to ${escapeHtml(analysis.destinationLabel)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      color: #181613;
      background: #ffffff;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Nirmala UI", "Noto Sans", sans-serif;
      font-size: 12px;
      line-height: 1.5;
    }
    .header {
      border-bottom: 2px solid #181613;
      padding-bottom: 10px;
      margin-bottom: 14px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 12px;
    }
    .overline {
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #6b6458;
      font-weight: 600;
    }
    h1 { margin: 2px 0 0; font-size: 18px; line-height: 1.25; }
    h2 { margin: 0 0 8px; font-size: 14px; border-bottom: 1px solid #dfd9ce; padding-bottom: 4px; }
    .meta { text-align: right; font-size: 11px; color: #544e44; }
    .grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
    .grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 14px; }
    .grid-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-bottom: 14px; }
    .card {
      border: 1px solid #d7d0c3;
      border-radius: 6px;
      padding: 10px;
      background: #faf8f4;
      break-inside: avoid;
    }
    .stat-val { font-size: 15px; font-weight: 700; margin-top: 2px; }
    .stat-sub { font-size: 10px; color: #6b6458; }
    .brief-box {
      border: 1px solid #b9ae9b;
      border-left: 4px solid #181613;
      border-radius: 6px;
      padding: 12px;
      background: #f7f4ee;
      margin-bottom: 14px;
    }
    .brief-content { line-height: 1.75; overflow-wrap: anywhere; }
    .brief-content h3 { margin: 12px 0 4px; font-size: 13px; break-after: avoid; }
    .brief-content p, .brief-content ul, .brief-content ol { margin: 6px 0; }
    .brief-content ul, .brief-content ol { padding-inline-start: 22px; }
    .brief-content li + li { margin-top: 3px; }
    .badge {
      display: inline-block;
      border: 1px solid #c9c0b0;
      border-radius: 4px;
      padding: 1px 6px;
      font-size: 10px;
      font-weight: 600;
    }
    dl { margin: 6px 0 0; }
    .row { display: flex; justify-content: space-between; gap: 8px; padding: 2px 0; border-bottom: 1px dashed #e7e1d6; font-size: 11px; }
    .row:last-child { border-bottom: none; }
    .footer { margin-top: 14px; border-top: 1px solid #dfd9ce; padding-top: 8px; font-size: 10px; color: #6b6458; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="overline">Bloom Pre-Drive Safety Brief</div>
      <h1>${escapeHtml(analysis.originLabel)} &rarr; ${escapeHtml(analysis.destinationLabel)}</h1>
    </div>
    <div class="meta">
      <div><strong>${analysis.distanceKm.toFixed(1)} km</strong> &middot; ${escapeHtml(VEHICLE_SPECS[vehicleClass].label)}</div>
      <div>Departure: ${escapeHtml(formatHourClock(snapshot.timestampMs))} (${snapshot.offset === 0 ? "Now" : `+${snapshot.offset}h`})</div>
      <div>Generated: ${escapeHtml(new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }))} IST</div>
    </div>
  </div>

  <div class="grid-4">
    <div class="card">
      <div class="overline">Peak Danger</div>
      <div class="stat-val">${activeHour.worstDanger} / 100</div>
      <div class="stat-sub">Route mean ${activeHour.meanDanger} / 100</div>
    </div>
    <div class="card">
      <div class="overline">Min Visibility</div>
      <div class="stat-val">${activeHour.minVisibility >= 1000 ? `${(activeHour.minVisibility / 1000).toFixed(1)} km` : `${Math.round(activeHour.minVisibility)} m`}</div>
      <div class="stat-sub">Max RH ${Math.round(activeHour.maxHumidity)}%</div>
    </div>
    <div class="card">
      <div class="overline">Mean PM2.5</div>
      <div class="stat-val">${activeHour.meanPm25.toFixed(0)} &mu;g/m&sup3;</div>
      <div class="stat-sub">Optimal window: ${escapeHtml(curve.optimal.clockLabel)} (+${curve.optimal.offset}h)</div>
    </div>
    <div class="card">
      <div class="overline">Fog-Safe ETA</div>
      <div class="stat-val">${escapeHtml(formatDuration(activeHour.safeDurationSec))}</div>
      <div class="stat-sub">+${activeHour.bufferMin}m vs baseline ${escapeHtml(formatDuration(analysis.baselineDurationSec))}</div>
    </div>
  </div>

  ${
    regionalBrief
      ? `
  <h2>Regional AI Advisory (${escapeHtml(selectedLanguageLabel)})</h2>
  <div class="brief-box">
    <div style="margin-bottom:6px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
      <span class="badge">${BRIEF_SOURCE_LABELS[regionalBrief.source]}${regionalBrief.modelId ? ` &middot; ${escapeHtml(regionalBrief.modelId)}` : ""}</span>
      <span class="stat-sub">${escapeHtml(new Date(regionalBrief.generatedAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" }))} IST</span>
    </div>
    <div class="brief-content" lang="${escapeHtml(regionalBrief.language)}">${formatBriefHtml(regionalBrief.brief)}</div>
  </div>
  `
      : ""
  }

  <h2>Top 3 Danger Zones Along Route</h2>
  <div class="grid-3">
    ${zones
      .map((z) => {
        const roadTitle = z.road.ref
          ? `${z.road.ref}${z.road.name && z.road.name !== z.road.ref ? ` · ${z.road.name}` : ""}`
          : z.road.name || titleCase(z.road.highwayType);
        return `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
          <strong>#${z.rank} &middot; km ${z.distanceKm.toFixed(1)}</strong>
          <span class="badge">${z.dangerScore} &middot; ${escapeHtml(z.severity)}</span>
        </div>
        <div style="font-weight:600;margin-bottom:2px;">${escapeHtml(roadTitle)}</div>
        <div class="stat-sub">Estimated speed ceiling ${Math.floor(z.safeSpeed)} km/h</div>
        <dl>
          <div class="row"><span>Visibility</span><strong>${z.visibility >= 1000 ? `${(z.visibility / 1000).toFixed(1)} km` : `${Math.round(z.visibility)} m`}</strong></div>
          <div class="row"><span>PM2.5</span><strong>${z.pm2_5.toFixed(1)} &mu;g/m&sup3;</strong></div>
          <div class="row"><span>Road</span><strong>${z.road.totalLanes}L &middot; ${z.road.width.toFixed(1)}m</strong></div>
          <div class="row"><span>Blackspot</span><strong>${z.blackspot ? `${z.blackspot.distanceKm.toFixed(1)} km (${escapeHtml(z.blackspot.spot.name)})` : "None <= 10 km"}</strong></div>
        </dl>
      </div>`;
      })
      .join("")}
  </div>

  <h2>Driver Setup Checklist (Worst Segment: km ${worstWp ? worstWp.waypoint.distanceKm.toFixed(0) : "0"})</h2>
  <div class="grid-2">
    ${checklist
      .map(
        (item) => `
      <div class="card">
        <div class="overline">${escapeHtml(item.title)} &middot; ${escapeHtml(item.level.toUpperCase())}</div>
        <div style="font-weight:700;margin:2px 0 4px;">${escapeHtml(item.recommendation)}</div>
        <div style="font-size:11px;color:#4a443b;">${escapeHtml(item.detail)}</div>
      </div>`,
      )
      .join("")}
  </div>

  <div class="footer">
    Bloom Pan-India Highway Visibility &amp; Road-Safety Telemetry &middot; Data from Open-Meteo, Overpass OSM and MoRTH.
  </div>
</body>
</html>`;

  const frame = document.createElement("iframe");
  frame.style.position = "fixed";
  frame.style.right = "0";
  frame.style.bottom = "0";
  frame.style.width = "0";
  frame.style.height = "0";
  frame.style.border = "0";
  frame.setAttribute("aria-hidden", "true");
  document.body.appendChild(frame);

  const cleanup = () => {
    window.setTimeout(() => {
      frame.remove();
    }, 1000);
  };

  const doc = frame.contentDocument;
  if (!doc || !frame.contentWindow) {
    frame.remove();
    window.print();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  frame.contentWindow.focus();
  window.setTimeout(() => {
    try {
      frame.contentWindow?.print();
    } finally {
      cleanup();
    }
  }, 150);
}
