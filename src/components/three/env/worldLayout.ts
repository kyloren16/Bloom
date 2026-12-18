/**
 * Shared world conventions.
 *
 * The camera stays near the origin and looks down −Z while the corridor scrolls
 * toward it. A point at render-space z therefore belongs to corridor chainage
 * s = scroll − z. The road itself is not a ruler-straight strip: its centreline
 * and vertical profile are long-wavelength curves, expressed relative to the
 * ego vehicle's current position and tangent so the nearby asphalt always sits
 * exactly under the camera.
 */
export const ZNEAR = 30;
export const ROAD_LEN = 1800;
export const ROAD_NEAR_Z = 80;
export const LANE_W = 3.6;
export const EGO_LANE_HALF = LANE_W / 2;

/** Wraps a base z-position by the scroll distance into [ZNEAR − span, ZNEAR). */
export function wrapZ(z0: number, scroll: number, span: number): number {
  const base = ZNEAR - span;
  let r = (z0 + scroll - base) % span;
  if (r < 0) r += span;
  return base + r;
}

const centrelineX = (s: number) =>
  58 * Math.sin(s / 680) + 19 * Math.sin(s / 285 + 1.35) + 5 * Math.sin(s / 132 + 4.1);
const centrelineSlope = (s: number) =>
  (58 / 680) * Math.cos(s / 680) +
  (19 / 285) * Math.cos(s / 285 + 1.35) +
  (5 / 132) * Math.cos(s / 132 + 4.1);
const profileY = (s: number) => 4.2 * Math.sin(s / 430 + 0.6) + 1.1 * Math.sin(s / 165 + 2.2);
const profileSlope = (s: number) =>
  (4.2 / 430) * Math.cos(s / 430 + 0.6) + (1.1 / 165) * Math.cos(s / 165 + 2.2);

/**
 * Lateral/vertical offset of the corridor at render-space z, relative to the
 * ego vehicle's tangent. The GLSL version in shaders.ts uses identical terms;
 * this CPU version is for lights, sprites and DOM projections.
 */
export function roadCurveOffset(z: number, scroll: number): { x: number; y: number } {
  const s = scroll - z;
  const d = s - scroll;
  return {
    x: centrelineX(s) - centrelineX(scroll) - centrelineSlope(scroll) * d,
    y: profileY(s) - profileY(scroll) - profileSlope(scroll) * d,
  };
}

/** Signed curvature at the ego vehicle (1/m), used to turn the steering wheel. */
export function roadCurvature(scroll: number): number {
  return (
    -(58 / (680 * 680)) * Math.sin(scroll / 680) -
    (19 / (285 * 285)) * Math.sin(scroll / 285 + 1.35) -
    (5 / (132 * 132)) * Math.sin(scroll / 132 + 4.1)
  );
}

export interface RoadLayout {
  divided: boolean;
  lanesPerDir: number;
  xL: number; // ego carriageway left edge
  xR: number; // ego carriageway right edge (undivided: far edge of both lanes)
  medianX: number;
  yellowX: number;
  oppEdgeX: number; // opposite carriageway edge nearest the median
  oppOuterX: number; // opposite carriageway outer edge
  dividerXs: number[];
  oppDividerXs: number[];
  laneCenters: number[]; // same-direction lanes, ego lane is always 0
  oppLaneCenters: number[];
}

/**
 * Lane layout with the ego lane centred on x = 0 and the median on the left,
 * as specified for this simulator. Six-lane sections put the driver in the
 * middle lane; four-lane sections put them in the cruising lane, which leaves
 * a believable amount of carriageway and shoulder in frame.
 */
export function computeRoadLayout(lanes: 2 | 4 | 6, divided: boolean): RoadLayout {
  if (!divided || lanes === 2) {
    return {
      divided: false,
      lanesPerDir: 1,
      xL: -EGO_LANE_HALF,
      xR: EGO_LANE_HALF + LANE_W,
      medianX: 0,
      yellowX: EGO_LANE_HALF,
      oppEdgeX: EGO_LANE_HALF + LANE_W,
      oppOuterX: EGO_LANE_HALF + LANE_W,
      dividerXs: [],
      oppDividerXs: [],
      laneCenters: [0],
      oppLaneCenters: [LANE_W],
    };
  }

  const n = lanes / 2;
  // Ego lane index measured from the median: middle of three, outer of two.
  const egoIndex = n === 3 ? 1 : 1;
  const xL = -EGO_LANE_HALF - egoIndex * LANE_W;
  const xR = xL + n * LANE_W;
  const medianX = xL - 0.85;
  const oppEdgeX = xL - 1.7;
  const oppOuterX = oppEdgeX - n * LANE_W;

  const dividerXs: number[] = [];
  const oppDividerXs: number[] = [];
  const laneCenters: number[] = [];
  const oppLaneCenters: number[] = [];
  for (let k = 1; k < n; k++) {
    dividerXs.push(xL + k * LANE_W);
    oppDividerXs.push(oppEdgeX - k * LANE_W);
  }
  for (let k = 0; k < n; k++) {
    laneCenters.push(xL + (k + 0.5) * LANE_W);
    oppLaneCenters.push(oppEdgeX - (k + 0.5) * LANE_W);
  }

  return {
    divided: true,
    lanesPerDir: n,
    xL,
    xR,
    medianX,
    yellowX: 0,
    oppEdgeX,
    oppOuterX,
    dividerXs,
    oppDividerXs,
    laneCenters,
    oppLaneCenters,
  };
}
