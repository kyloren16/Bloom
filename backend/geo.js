import { latLngToCell } from 'h3-js';
import { config } from './config.js';
export const cell = p => latLngToCell(p.lat, p.lng, config.h3Resolution);
export const validPoint = p => p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
export function distanceKm(a,b) { const r=Math.PI/180, dLat=(b.lat-a.lat)*r, dLng=(b.lng-a.lng)*r, x=Math.sin(dLat/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dLng/2)**2; return 12742*Math.asin(Math.sqrt(x)); }
export function decodePolyline(encoded) { let i=0,lat=0,lng=0; const out=[]; while(i<encoded.length){for(const axis of ['lat','lng']){let shift=0,n=0,b;do{if(i>=encoded.length) throw new Error('Invalid polyline');b=encoded.charCodeAt(i++)-63;n|=(b&31)<<shift;shift+=5;}while(b>=32);if(axis==='lat')lat+=(n&1)?~(n>>1):n>>1;else lng+=(n&1)?~(n>>1):n>>1;}out.push({lat:lat/1e5,lng:lng/1e5});}return out; }
export function sampleRoute(polyline,stepKm=5){if(!polyline.length)return[];const out=[{...polyline[0],distanceKm:0}];let total=0,next=stepKm;for(let i=1;i<polyline.length;i++){const a=polyline[i-1],b=polyline[i],seg=distanceKm(a,b);while(seg>0&&next<=total+seg){const t=(next-total)/seg;out.push({lat:a.lat+(b.lat-a.lat)*t,lng:a.lng+(b.lng-a.lng)*t,distanceKm:next});next+=stepKm;}total+=seg;}if(total>out.at(-1).distanceKm+0.1)out.push({...polyline.at(-1),distanceKm:total});return out;}
export function bounds(points,pad=.2){return {south:Math.max(-90,Math.min(...points.map(p=>p.lat))-pad),west:Math.max(-180,Math.min(...points.map(p=>p.lng))-pad),north:Math.min(90,Math.max(...points.map(p=>p.lat))+pad),east:Math.min(180,Math.max(...points.map(p=>p.lng))+pad)};}
export async function fetchJson(url, options = {}) {
  const { timeout = 10000, ...rest } = options;
  const signal = AbortSignal.any([AbortSignal.timeout(timeout), ...(rest.signal ? [rest.signal] : [])]);
  const response = await fetch(url, { ...rest, signal });
  if (!response.ok) {
    const error = new Error(`${new URL(url).host} HTTP ${response.status}`);
    error.upstreamStatus = response.status;
    error.upstreamRetryAfter = response.headers?.get('retry-after');
    throw error;
  }
  return response.json();
}

export function upstreamRetryDelayMs(header) {
  if (!header) return 0;
  const seconds = Number(header);
  const milliseconds = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now();
  return Math.max(0, milliseconds || 0);
}
