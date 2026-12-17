import raw from "@/data/morth_blackspots.json";
import type { Blackspot, BlackspotHit, LatLng } from "@/types";
import { haversineKm } from "@/utils/geo";

interface Feature {
  properties: { id: string; name: string; nh: string; state: string; fatalities: number; note: string };
  geometry: { coordinates: number[] };
}

/** Simple 0.25° grid spatial index over the static MoRTH blackspot GeoJSON. */
class BlackspotIndex {
  private cell = 0.25;
  private grid = new Map<string, Blackspot[]>();
  readonly all: Blackspot[];

  constructor(features: Feature[]) {
    this.all = features.map((f) => ({
      id: f.properties.id,
      name: f.properties.name,
      nh: f.properties.nh,
      state: f.properties.state,
      lat: f.geometry.coordinates[1],
      lng: f.geometry.coordinates[0],
      fatalities: f.properties.fatalities,
      note: f.properties.note,
    }));
    for (const b of this.all) {
      const key = this.key(b.lat, b.lng);
      const bucket = this.grid.get(key);
      if (bucket) bucket.push(b);
      else this.grid.set(key, [b]);
    }
  }

  private key(lat: number, lng: number) {
    return `${Math.floor(lat / this.cell)}:${Math.floor(lng / this.cell)}`;
  }

  /** Nearest blackspot within `maxKm` (searches the 3×3 neighbourhood of grid cells, ~27 km radius). */
  nearest(p: LatLng, maxKm = 10): BlackspotHit | null {
    const cx = Math.floor(p.lat / this.cell);
    const cy = Math.floor(p.lng / this.cell);
    let best: BlackspotHit | null = null;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = this.grid.get(`${cx + dx}:${cy + dy}`);
        if (!bucket) continue;
        for (const spot of bucket) {
          const d = haversineKm(p, spot);
          if (d <= maxKm && (!best || d < best.distanceKm)) best = { spot, distanceKm: d };
        }
      }
    }
    return best;
  }
}

const index = new BlackspotIndex((raw as { features: Feature[] }).features);

export const nearestBlackspot = (p: LatLng, maxKm = 10) => index.nearest(p, maxKm);
export const allBlackspots = () => index.all;
