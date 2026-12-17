import type { Place, RoutePreset } from "@/types";

export const NORTH_INDIA_CENTER = { lat: 28.6, lng: 77.2 };

/** Delhi–NCR / Yamuna Expressway anchor for live landing-page calibration. */
export const YAMUNA_ANCHOR = { lat: 28.4595, lng: 77.502 };

export const ROUTE_PRESETS: RoutePreset[] = [
  {
    id: "del-agr",
    label: "Delhi → Agra",
    highway: "Yamuna Exp",
    origin: { label: "New Delhi (India Gate)", lat: 28.6129, lng: 77.2295 },
    destination: { label: "Agra (Taj Mahal)", lat: 27.1751, lng: 78.0421 },
    via: [{ lat: 28.13, lng: 77.57 }],
  },
  {
    id: "chd-del",
    label: "Chandigarh → Delhi",
    highway: "NH-44",
    origin: { label: "Chandigarh (Sector 17)", lat: 30.741, lng: 76.782 },
    destination: { label: "New Delhi (Kashmere Gate)", lat: 28.6677, lng: 77.2273 },
    via: [{ lat: 29.69, lng: 76.99 }],
  },
  {
    id: "ggn-jai",
    label: "Gurugram → Jaipur",
    highway: "NH-48",
    origin: { label: "Gurugram (IFFCO Chowk)", lat: 28.4724, lng: 77.0722 },
    destination: { label: "Jaipur (MI Road)", lat: 26.9157, lng: 75.8148 },
    via: [{ lat: 27.888, lng: 76.285 }],
  },
  {
    id: "agr-lko",
    label: "Agra → Lucknow",
    shortLabel: "Agra → Lucknow Exp",
    highway: "Agra–Lucknow Exp",
    origin: { label: "Agra (Inner Ring Rd)", lat: 27.1525, lng: 78.0815 },
    destination: { label: "Lucknow (Hazratganj)", lat: 26.8467, lng: 80.9462 },
    via: [{ lat: 26.979, lng: 78.952 }],
  },
];

interface PhotonFeature {
  properties: { name?: string; city?: string; county?: string; state?: string; country?: string; osm_value?: string };
  geometry: { coordinates: [number, number] };
}

async function searchPhoton(query: string, signal?: AbortSignal): Promise<Place[]> {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=6&lang=en&lat=${NORTH_INDIA_CENTER.lat}&lon=${NORTH_INDIA_CENTER.lng}`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Photon HTTP ${res.status}`);
  const json = (await res.json()) as { features: PhotonFeature[] };
  return json.features
    .filter((f) => f.properties.country === "India" || f.properties.country === undefined)
    .map((f) => {
      const p = f.properties;
      const parts = [p.city ?? p.county, p.state].filter((x) => x && x !== p.name);
      return {
        label: p.name ?? query,
        sublabel: parts.join(", "),
        lat: f.geometry.coordinates[1],
        lng: f.geometry.coordinates[0],
      };
    });
}

type SuggestionResult = {
  suggestions: Array<{
    placePrediction: {
      text: { text: string };
      mainText?: { text: string };
      secondaryText?: { text: string };
      toPlace: () => {
        fetchFields: (o: { fields: string[] }) => Promise<unknown>;
        location: { lat: () => number; lng: () => number } | null;
        displayName: string | null;
        formattedAddress: string | null;
      };
    };
  }>;
};

/** Google Places API (New) autocomplete through the Maps JS SDK, when it is loaded. */
async function searchGooglePlaces(query: string): Promise<Place[] | null> {
  const g = (globalThis as { google?: { maps?: { places?: { AutocompleteSuggestion?: unknown } } } }).google;
  const AutocompleteSuggestion = g?.maps?.places?.AutocompleteSuggestion as
    | { fetchAutocompleteSuggestions: (req: unknown) => Promise<SuggestionResult> }
    | undefined;
  if (!AutocompleteSuggestion) return null;
  const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
    input: query,
    includedRegionCodes: ["in"],
    locationBias: { center: NORTH_INDIA_CENTER, radius: 400_000 },
    language: "en-IN",
  });
  const places = await Promise.all(
    suggestions.slice(0, 6).map(async (s) => {
      const place = s.placePrediction.toPlace();
      await place.fetchFields({ fields: ["location", "displayName", "formattedAddress"] });
      if (!place.location) return null;
      return {
        label: s.placePrediction.mainText?.text ?? place.displayName ?? s.placePrediction.text.text,
        sublabel: s.placePrediction.secondaryText?.text ?? place.formattedAddress ?? "",
        lat: place.location.lat(),
        lng: place.location.lng(),
      } as Place;
    }),
  );
  return places.filter((p): p is Place => p !== null);
}

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  try {
    const google = await searchGooglePlaces(q);
    if (google && google.length) return google;
  } catch {
    /* fall through to Photon */
  }
  return searchPhoton(q, signal);
}
