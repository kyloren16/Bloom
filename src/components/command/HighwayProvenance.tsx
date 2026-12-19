import { ChevronDown } from "lucide-react";
import type { NhSegmentProperties } from "@/data/national_highways";
import type { NhPointDetails } from "@/services/commandApi";

const visibilitySources: Record<string, string> = {
  weather_model: "Open-Meteo weather model",
  metar_sensor: "METAR airport observation",
  smog_model: "Smog-adjusted model estimate",
};

const airSources: Record<string, string> = {
  cpcb_ground: "PM2.5 inferred from nearby station AQI",
  cams_model: "Open-Meteo CAMS model",
  open_meteo_direct: "Open-Meteo CAMS model",
  alert_feed: "Recorded alert; some values are estimated",
  hydrating: "Bundled sample estimates",
};

export function HighwayProvenance({ segment, details, loading }: {
  segment: NhSegmentProperties;
  details: NhPointDetails | null;
  loading: boolean;
}) {
  const road = details?.road;
  const geometry = road?.source === "osm" ? "OpenStreetMap via Overpass; missing tags may be inferred"
    : road?.source === "interpolated" ? "Interpolated from nearby OpenStreetMap roads"
      : segment.roadAttributesSource === "source" && !road ? "Imported highway lane count; other attributes may be estimated"
        : "Estimated from the highway or road class";
  const spot = details?.nearestBlackspot;
  const blackspot = spot?.locationAccuracy === "approximate_centroid" ? "Bundled MoRTH approximate centroid"
    : spot?.locationAccuracy === "source_coordinate" ? "Coordinate from the imported blackspot dataset"
      : spot ? "Location precision unavailable" : loading ? "Checking nearby locations…" : details ? "No nearby match returned" : "Lookup unavailable";
  const observedAt = segment.observedAt ? Date.parse(segment.observedAt) : NaN;
  const visibility = segment.visibilitySource ? visibilitySources[segment.visibilitySource] ?? "Fused visibility estimate"
    : segment.airSource === "open_meteo_direct" ? "Open-Meteo visibility adjusted for smog"
      : segment.airSource === "hydrating" ? "Bundled sample estimates" : "Fused grid estimate; source not recorded";

  return (
    <details className="group rounded-sm border border-[#242428] bg-[#0C0C0D] p-3">
      <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-medium text-[#EDEDED] focus-visible:outline focus-visible:outline-accent">
        Data provenance <ChevronDown size={13} aria-hidden="true" className="text-[#9D9DA5] group-open:rotate-180" />
      </summary>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[11px] text-[#9D9DA5]">
        <dt>Map visibility</dt><dd className="text-[#EDEDED]">{visibility}</dd>
        <dt>Map air quality</dt><dd className="text-[#EDEDED]">{airSources[segment.airSource] ?? "Source not recorded"}</dd>
        {Number.isFinite(observedAt) && <><dt>Model time</dt><dd className="text-[#EDEDED]">{new Date(observedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" })} IST</dd></>}
        <dt>Road attributes</dt><dd className="text-[#EDEDED]">{geometry}</dd>
        <dt>Blackspot</dt><dd className="text-[#EDEDED]">{blackspot}</dd>
        {details?.atmosphere?.limitingSource && <><dt>Point visibility</dt><dd className="text-[#EDEDED]">{visibilitySources[details.atmosphere.limitingSource] ?? "Fused point estimate"}</dd></>}
        {details?.nearestStation && <><dt>Nearby AQI</dt><dd className="text-[#EDEDED]">{details.nearestStation.name} · {details.nearestStation.distanceKm.toFixed(1)} km</dd></>}
        {details?.nearestMetar && <><dt>Nearby METAR</dt><dd className="text-[#EDEDED]">{details.nearestMetar.id} · {details.nearestMetar.distanceKm.toFixed(0)} km</dd></>}
      </dl>
    </details>
  );
}
