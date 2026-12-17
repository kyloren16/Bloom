import type { StyleSpecification } from "maplibre-gl";

/** Night-mode palette shared by both map engines. */
export const NIGHT = {
  land: "#1D2024",
  highway: "#32373E",
  arterial: "#282C32",
  water: "#131619",
  label: "#9AA0A6",
  labelMuted: "#7C8289",
  border: "#3C4043",
  canvas: "#17191C",
} as const;

/**
 * Google Maps Night Mode style JSON.
 * Keeps muted city names, highway shields, and major junctions clearly legible.
 */
export const GOOGLE_NIGHT_STYLE: google.maps.MapTypeStyle[] = [
  { elementType: "geometry", stylers: [{ color: NIGHT.land }] },
  { elementType: "labels.text.fill", stylers: [{ color: NIGHT.label }] },
  { elementType: "labels.text.stroke", stylers: [{ color: NIGHT.land }] },
  { featureType: "poi", stylers: [{ visibility: "off" }] },
  { featureType: "transit", elementType: "labels", stylers: [{ visibility: "off" }] },
  { featureType: "administrative", elementType: "geometry.stroke", stylers: [{ color: NIGHT.border }] },
  { featureType: "administrative.land_parcel", stylers: [{ visibility: "off" }] },
  { featureType: "administrative.locality", elementType: "labels.text.fill", stylers: [{ color: "#B8BEC4" }] },
  { featureType: "administrative.province", elementType: "labels.text.fill", stylers: [{ color: NIGHT.labelMuted }] },
  { featureType: "landscape.natural", elementType: "geometry", stylers: [{ color: "#1B1E22" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#25282D" }] },
  { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: NIGHT.land }] },
  { featureType: "road", elementType: "labels.text.fill", stylers: [{ color: NIGHT.label }] },
  { featureType: "road", elementType: "labels.text.stroke", stylers: [{ color: NIGHT.land }] },
  { featureType: "road.highway", elementType: "geometry", stylers: [{ color: NIGHT.highway }] },
  { featureType: "road.highway", elementType: "geometry.stroke", stylers: [{ color: NIGHT.canvas }] },
  { featureType: "road.highway", elementType: "labels.icon", stylers: [{ visibility: "on" }, { saturation: -65 }, { lightness: -25 }] },
  { featureType: "road.highway", elementType: "labels.text.fill", stylers: [{ color: "#B8BEC4" }] },
  { featureType: "road.arterial", elementType: "geometry", stylers: [{ color: NIGHT.arterial }] },
  { featureType: "road.local", elementType: "geometry", stylers: [{ color: "#23262B" }] },
  { featureType: "transit", elementType: "geometry", stylers: [{ color: NIGHT.highway }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: NIGHT.water }] },
  { featureType: "water", elementType: "labels.text.fill", stylers: [{ color: NIGHT.labelMuted }] },
];

/**
 * Fallback dark basemap (used when VITE_GOOGLE_MAPS_API_KEY is missing):
 * OpenFreeMap vector tiles (OpenMapTiles schema, no key, no watermark, zero CARTO URLs)
 * styled with the Google Night Mode palette, muted city labels, and highway route refs.
 */
export const NIGHT_VECTOR_STYLE: StyleSpecification = {
  version: 8,
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: {
    openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
  },
  layers: [
    { id: "background", type: "background", paint: { "background-color": NIGHT.land } },

    // land
    {
      id: "landcover-wood",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landcover",
      filter: ["==", "class", "wood"],
      paint: { "fill-color": "#1B2022" },
    },
    {
      id: "landcover-grass",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landcover",
      filter: ["==", "class", "grass"],
      paint: { "fill-color": "#1C2021" },
    },
    {
      id: "landuse-residential",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landuse",
      filter: ["in", "class", "residential", "suburb", "quarter", "neighbourhood"],
      paint: { "fill-color": "#202428" },
    },
    {
      id: "park",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "park",
      paint: { "fill-color": "#1B211E" },
    },
    {
      id: "building",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "building",
      minzoom: 13,
      paint: { "fill-color": "#22262B", "fill-outline-color": "#262B31" },
    },

    // water
    {
      id: "water",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "water",
      paint: { "fill-color": NIGHT.water },
    },
    {
      id: "waterway",
      type: "line",
      source: "openmaptiles",
      "source-layer": "waterway",
      minzoom: 7,
      paint: {
        "line-color": NIGHT.water,
        "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.7, 16, 3.4],
      },
    },

    // roads
    {
      id: "road-path",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 13,
      filter: ["in", "class", "path", "track", "service"],
      paint: {
        "line-color": "#22252A",
        "line-width": ["interpolate", ["exponential", 1.4], ["zoom"], 13, 0.6, 18, 3, 20, 6],
      },
    },
    {
      id: "road-minor",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 11,
      filter: ["in", "class", "minor", "tertiary"],
      paint: {
        "line-color": "#262A30",
        "line-width": ["interpolate", ["exponential", 1.4], ["zoom"], 11, 0.8, 15, 2.6, 20, 12],
      },
    },
    {
      id: "road-secondary",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 8.5,
      filter: ["==", "class", "secondary"],
      paint: {
        "line-color": NIGHT.arterial,
        "line-width": ["interpolate", ["exponential", 1.4], ["zoom"], 8.5, 0.9, 14, 3.2, 20, 14],
      },
    },
    {
      id: "road-primary-casing",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 6.5,
      filter: ["in", "class", "primary", "trunk"],
      paint: {
        "line-color": NIGHT.canvas,
        "line-width": ["interpolate", ["exponential", 1.4], ["zoom"], 6.5, 2.0, 14, 5.6, 20, 19],
      },
    },
    {
      id: "road-primary",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 6.5,
      filter: ["in", "class", "primary", "trunk"],
      paint: {
        "line-color": NIGHT.highway,
        "line-width": ["interpolate", ["exponential", 1.4], ["zoom"], 6.5, 1.1, 14, 3.8, 20, 16],
      },
    },
    {
      id: "road-motorway-casing",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 5.5,
      filter: ["==", "class", "motorway"],
      paint: {
        "line-color": NIGHT.canvas,
        "line-width": ["interpolate", ["exponential", 1.4], ["zoom"], 5.5, 2.4, 12, 5.8, 20, 22],
      },
    },
    {
      id: "road-motorway",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 5.5,
      filter: ["==", "class", "motorway"],
      paint: {
        "line-color": "#393E46",
        "line-width": ["interpolate", ["exponential", 1.4], ["zoom"], 5.5, 1.3, 12, 3.9, 20, 19],
      },
    },
    {
      id: "rail",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 9,
      filter: ["==", "class", "rail"],
      paint: { "line-color": "#2E333A", "line-width": 1, "line-dasharray": [3, 3] },
    },

    // boundaries
    {
      id: "boundary-state",
      type: "line",
      source: "openmaptiles",
      "source-layer": "boundary",
      filter: ["==", "admin_level", 4],
      paint: { "line-color": "#343940", "line-width": 1, "line-dasharray": [4, 3] },
    },
    {
      id: "boundary-country",
      type: "line",
      source: "openmaptiles",
      "source-layer": "boundary",
      filter: ["==", "admin_level", 2],
      paint: { "line-color": "#4A4F56", "line-width": 1.5 },
    },

    // Highway route shield / ref labels (NH-44, NH-48, NE-2, etc.)
    {
      id: "label-highway-shield",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "transportation_name",
      minzoom: 6,
      filter: ["all", ["in", "class", "motorway", "trunk"], ["has", "ref"]],
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 240,
        "text-field": ["get", "ref"],
        "text-font": ["Noto Sans Bold"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 6, 9, 12, 10.5],
        "text-rotation-alignment": "viewport",
        "text-padding": 10,
      },
      paint: {
        "text-color": "#C4C9CE",
        "text-halo-color": "#202124",
        "text-halo-width": 2.4,
      },
    },
    // Expressway / major highway names
    {
      id: "label-highway-name",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "transportation_name",
      minzoom: 8,
      filter: ["in", "class", "motorway", "trunk"],
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 320,
        "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]],
        "text-font": ["Noto Sans Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 8, 9.5, 14, 11.5],
        "text-padding": 6,
      },
      paint: {
        "text-color": "#9AA0A6",
        "text-halo-color": NIGHT.land,
        "text-halo-width": 1.6,
      },
    },
    {
      id: "label-road",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "transportation_name",
      minzoom: 12,
      filter: ["!in", "class", "motorway", "trunk"],
      layout: {
        "symbol-placement": "line",
        "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]],
        "text-font": ["Noto Sans Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 12, 10, 18, 12.5],
      },
      paint: { "text-color": NIGHT.labelMuted, "text-halo-color": NIGHT.land, "text-halo-width": 1.4 },
    },
    {
      id: "label-water",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "water_name",
      minzoom: 6,
      layout: {
        "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]],
        "text-font": ["Noto Sans Italic"],
        "text-size": 10.5,
      },
      paint: { "text-color": "#6F767E", "text-halo-color": NIGHT.land, "text-halo-width": 1.2 },
    },
    {
      id: "label-place",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "place",
      minzoom: 4,
      filter: ["in", "class", "city", "town", "village", "state", "country"],
      layout: {
        "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]],
        "text-font": [
          "match",
          ["get", "class"],
          ["city", "state", "country"],
          ["literal", ["Noto Sans Bold"]],
          ["literal", ["Noto Sans Regular"]],
        ],
        "text-size": [
          "match",
          ["get", "class"],
          "country",
          13,
          "state",
          11,
          "city",
          ["interpolate", ["linear"], ["coalesce", ["get", "rank"], 5], 1, 14.5, 9, 11.5],
          "town",
          10.5,
          9.5,
        ],
        "text-transform": ["match", ["get", "class"], ["state", "country"], "uppercase", "none"],
        "text-letter-spacing": ["match", ["get", "class"], ["state", "country"], 0.08, 0],
        "text-padding": 5,
      },
      paint: {
        "text-color": [
          "match",
          ["get", "class"],
          "city",
          "#C4C9CE",
          "state",
          "#6C727A",
          NIGHT.label,
        ],
        "text-halo-color": NIGHT.land,
        "text-halo-width": 1.6,
      },
    },
  ],
};

/** Highway corridor shield points shown at regional zoom for instant North India orientation. */
export const CORRIDOR_SHIELDS = [
  { id: "sh-ye", label: "Yamuna Expy", lat: 27.86, lng: 77.67 },
  { id: "sh-nh44-s", label: "NH-44", lat: 29.18, lng: 77.02 },
  { id: "sh-nh44-n", label: "NH-44", lat: 30.08, lng: 76.87 },
  { id: "sh-nh48-n", label: "NH-48", lat: 28.14, lng: 76.68 },
  { id: "sh-nh48-s", label: "NH-48", lat: 27.47, lng: 76.02 },
  { id: "sh-ale-w", label: "Agra–Lucknow Expy", lat: 27.03, lng: 78.66 },
  { id: "sh-ale-e", label: "Agra–Lucknow Expy", lat: 26.93, lng: 79.96 },
  { id: "sh-nh19", label: "NH-19", lat: 27.73, lng: 77.45 },
] as const;
