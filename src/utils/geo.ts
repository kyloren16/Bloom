import type { LatLng } from "@/types";

const EARTH_R_KM = 6371.0088;
const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const la1 = toRad(a.lat);
  const la2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearingDeg(a: LatLng, b: LatLng): number {
  const la1 = toRad(a.lat);
  const la2 = toRad(b.lat);
  const dLng = toRad(b.lng - a.lng);
  const y = Math.sin(dLng) * Math.cos(la2);
  const x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Google / OSRM encoded polyline decoder (precision 1e5). */
export function decodePolyline(encoded: string, precision = 5): LatLng[] {
  const factor = Math.pow(10, precision);
  const points: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;
    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;
    points.push({ lat: lat / factor, lng: lng / factor });
  }
  return points;
}

export function cumulativeDistances(points: LatLng[]): number[] {
  const out = new Array<number>(points.length);
  out[0] = 0;
  for (let i = 1; i < points.length; i++) {
    out[i] = out[i - 1] + haversineKm(points[i - 1], points[i]);
  }
  return out;
}

/** Binary search: index of last cumulative <= dist. */
function bracket(cum: number[], dist: number): number {
  let lo = 0;
  let hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid] <= dist) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export interface RoutePose extends LatLng {
  heading: number;
}

export function poseAtDistance(points: LatLng[], cum: number[], distKm: number): RoutePose {
  const total = cum[cum.length - 1];
  const d = Math.min(total, Math.max(0, distKm));
  const i = bracket(cum, d);
  const j = Math.min(points.length - 1, i + 1);
  const a = points[i];
  const b = points[j];
  const segLen = cum[j] - cum[i];
  const t = segLen > 0 ? (d - cum[i]) / segLen : 0;
  const lat = a.lat + (b.lat - a.lat) * t;
  const lng = a.lng + (b.lng - a.lng) * t;
  // heading: look ahead ~300 m for stability
  const kAhead = bracket(cum, Math.min(total, d + 0.3));
  const ahead = points[Math.min(points.length - 1, kAhead + 1)];
  const heading = haversineKm({ lat, lng }, ahead) > 0.01 ? bearingDeg({ lat, lng }, ahead) : bearingDeg(a, b);
  return { lat, lng, heading };
}

export interface SamplePoint extends LatLng {
  distanceKm: number;
  heading: number;
}

/** Sample the route every `stepKm`, always including the final point. */
export function sampleRoute(points: LatLng[], cum: number[], stepKm: number): SamplePoint[] {
  const total = cum[cum.length - 1];
  const samples: SamplePoint[] = [];
  for (let d = 0; d < total; d += stepKm) {
    const p = poseAtDistance(points, cum, d);
    samples.push({ ...p, distanceKm: d });
  }
  const last = samples[samples.length - 1];
  if (!last || total - last.distanceKm > stepKm * 0.35) {
    const p = poseAtDistance(points, cum, total);
    samples.push({ ...p, distanceKm: total });
  }
  return samples;
}

/** Slice of the polyline between two distances (inclusive endpoints, interpolated). */
export function slicePolyline(points: LatLng[], cum: number[], fromKm: number, toKm: number): LatLng[] {
  const start = poseAtDistance(points, cum, fromKm);
  const end = poseAtDistance(points, cum, toKm);
  const i0 = bracket(cum, fromKm) + 1;
  const i1 = bracket(cum, toKm);
  const out: LatLng[] = [{ lat: start.lat, lng: start.lng }];
  for (let i = i0; i <= i1; i++) out.push(points[i]);
  out.push({ lat: end.lat, lng: end.lng });
  return out;
}

/** Distance (km) from a point to a polyline using a local equirectangular projection. */
export function distanceToPolylineKm(p: LatLng, line: LatLng[]): number {
  if (line.length === 0) return Infinity;
  if (line.length === 1) return haversineKm(p, line[0]);
  const cosLat = Math.cos(toRad(p.lat));
  const px = 0;
  const py = 0;
  const proj = (q: LatLng) => ({
    x: toRad(q.lng - p.lng) * cosLat * EARTH_R_KM,
    y: toRad(q.lat - p.lat) * EARTH_R_KM,
  });
  let best = Infinity;
  let prev = proj(line[0]);
  for (let i = 1; i < line.length; i++) {
    const cur = proj(line[i]);
    const dx = cur.x - prev.x;
    const dy = cur.y - prev.y;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((px - prev.x) * dx + (py - prev.y) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const cx = prev.x + dx * t;
    const cy = prev.y + dy * t;
    const d = Math.hypot(px - cx, py - cy);
    if (d < best) best = d;
    prev = cur;
  }
  return best;
}

export function boundsOf(points: LatLng[]): { north: number; south: number; east: number; west: number } {
  let north = -90;
  let south = 90;
  let east = -180;
  let west = 180;
  for (const p of points) {
    if (p.lat > north) north = p.lat;
    if (p.lat < south) south = p.lat;
    if (p.lng > east) east = p.lng;
    if (p.lng < west) west = p.lng;
  }
  return { north, south, east, west };
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
