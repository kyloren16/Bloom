import type { HazardMode, HeadlightMode, LatLng, Place, VehicleClass, WorkspaceTab } from "@/types";

export interface SharedHighway extends LatLng {
  segmentId: string;
}

export interface SharedRoute {
  origin: Place;
  destination: Place;
  via?: LatLng[];
}

export interface SharedView {
  tab: WorkspaceTab;
  hour: number;
  progress: number;
  vehicleClass: VehicleClass;
  headlightMode: HeadlightMode;
  hazardMode: HazardMode;
  defoggerOn: boolean;
  demoFogOverride: boolean;
}

export type SharedLink =
  | { kind: "command"; point?: SharedHighway; cockpit?: SharedView }
  | { kind: "route"; route: SharedRoute; view: SharedView };

function choice<T extends string>(value: string | null, choices: readonly T[], fallback: T): T {
  return choices.find((candidate) => candidate === value) ?? fallback;
}

function boundedNumber(value: string | null, min: number, max: number) {
  const number = value?.trim() ? Number(value) : NaN;
  return Number.isFinite(number) && number >= min && number <= max ? number : undefined;
}

function readPoint(value: string | null): LatLng | undefined {
  if (!value) return;
  const [latitude, longitude, ...rest] = value.split(",");
  const lat = boundedNumber(latitude, -90, 90);
  const lng = boundedNumber(longitude, -180, 180);
  if (!rest.length && lat !== undefined && lng !== undefined) return { lat, lng };
}

function readPlace(params: URLSearchParams, key: "from" | "to"): Place | undefined {
  const point = readPoint(params.get(key));
  if (point) return { ...point, label: params.get(`${key}Name`)?.trim().slice(0, 100) || (key === "from" ? "Origin" : "Destination") };
}

function readView(params: URLSearchParams): SharedView {
  return {
    tab: choice(params.get("view"), ["map", "cockpit", "brief"], "map"),
    hour: Math.round(boundedNumber(params.get("hour"), 0, 24) ?? 0),
    progress: boundedNumber(params.get("at"), 0, 1) ?? 0,
    vehicleClass: choice(params.get("vehicle"), ["hatchback", "suv", "two_wheeler", "heavy_truck"], "hatchback"),
    headlightMode: choice(params.get("lights"), ["off", "low", "fog", "high"], "low"),
    hazardMode: choice(params.get("hazard"), ["car", "parked_truck"], "car"),
    defoggerOn: params.get("defog") === "1",
    demoFogOverride: params.get("fog") === "1",
  };
}

export function isSharedCommandHash(hash: string) {
  return hash === "#command" || hash.startsWith("#command?");
}

export function parseSharedLink(hash: string): SharedLink | null {
  if (hash.length > 4000) return null;
  const params = new URLSearchParams(hash.slice(hash.indexOf("?") + 1));
  if (isSharedCommandHash(hash)) {
    const segmentId = params.get("segment");
    const point = readPoint(params.get("point"));
    if (!point || !segmentId || !/^[\w-]{1,120}$/.test(segmentId)) return { kind: "command" };
    const view = readView(params);
    return { kind: "command", point: { ...point, segmentId }, cockpit: view.tab === "cockpit" ? view : undefined };
  }
  if (!hash.startsWith("#route?")) return null;
  const origin = readPlace(params, "from");
  const destination = readPlace(params, "to");
  const via = params.getAll("via").slice(0, 8).map(readPoint);
  if (!origin || !destination || !via.every((point): point is LatLng => point !== undefined)) return null;
  return { kind: "route", route: { origin, destination, via }, view: readView(params) };
}

function coordinate(point: LatLng) {
  return `${point.lat.toFixed(6)},${point.lng.toFixed(6)}`;
}

function writeView(params: URLSearchParams, view: SharedView) {
  params.set("view", view.tab);
  if (view.hour) params.set("hour", String(view.hour));
  if (view.progress) params.set("at", view.progress.toFixed(4));
  params.set("vehicle", view.vehicleClass);
  params.set("lights", view.headlightMode);
  if (view.hazardMode !== "car") params.set("hazard", view.hazardMode);
  if (view.defoggerOn) params.set("defog", "1");
  if (view.demoFogOverride) params.set("fog", "1");
}

export function makeShareUrl(currentUrl: string, link: SharedLink): string {
  const url = new URL(currentUrl);
  url.search = "";
  const params = new URLSearchParams();
  if (link.kind === "command") {
    if (link.point) {
      params.set("segment", link.point.segmentId);
      params.set("point", coordinate(link.point));
      if (link.cockpit) writeView(params, link.cockpit);
    }
    url.hash = params.size ? `command?${params}` : "command";
  } else {
    const { origin, destination, via } = link.route;
    params.set("from", coordinate(origin));
    params.set("fromName", origin.label.slice(0, 100));
    params.set("to", coordinate(destination));
    params.set("toName", destination.label.slice(0, 100));
    for (const point of via?.slice(0, 8) ?? []) params.append("via", coordinate(point));
    writeView(params, link.view);
    url.hash = `route?${params}`;
  }
  return url.href;
}
