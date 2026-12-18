/* ------------------------------------------------------------------ */
/* Physically-lit procedural highway.                                  */
/* Lighting = sky ambient + sun (directional) + headlight spot on the  */
/* ground + adjacent sodium street lamps + up to 12 dynamic point      */
/* lights (vehicle lamps) with wet-asphalt specular streaks.           */
/* Distance fog is NOT applied here — the ray-marched volumetric pass  */
/* handles extinction & in-scatter for every pixel.                    */
/* ------------------------------------------------------------------ */
import { WORLD_GLSL } from "@/components/three/env/shaders";

export const ROAD_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const ROAD_FRAG = /* glsl */ `
  #define MAX_POINT_LIGHTS 12
  uniform float uScroll;
  uniform float uRoadWidth;
  uniform float uLaneWidth;
  uniform float uDivided;
  uniform float uMedian;
  uniform float uCenterX;
  uniform float uWet;
  uniform vec3 uBeamColor;
  uniform float uBeamGain;
  uniform float uBeamSpread;
  uniform float uBeamRange;
  uniform float uEdgeBoost;
  uniform vec3 uSunDir;
  uniform vec3 uSunCol;
  uniform vec3 uAmbient;
  uniform float uLampOn;
  uniform vec3 uLampCol;
  uniform float uLampSpacing;
  uniform float uLampX;
  uniform float uLampH;
  uniform vec2 uViewerXZ;
  uniform vec4 uPointPos[MAX_POINT_LIGHTS];
  uniform vec4 uPointCol[MAX_POINT_LIGHTS];
  uniform int uPointCount;
  varying vec3 vWorldPos;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float distToSegment(vec2 p, vec2 a, vec2 b) {
    vec2 ab = b - a;
    float s = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-3), 0.0, 1.0);
    return length(p - (a + ab * s));
  }

  void main() {
    float x = vWorldPos.x - uCenterX;
    float zg = vWorldPos.z + uScroll;           // ground-fixed longitudinal coordinate
    float halfW = uRoadWidth * 0.5;
    float grain = noise(vec2(x * 3.0, zg * 3.0)) * 0.6 + noise(vec2(x * 0.4, zg * 0.4)) * 0.4;
    vec3 albedo;
    float marking = 0.0;

    if (abs(x) > halfW) {
      float d = abs(x) - halfW;
      vec3 gravel = mix(vec3(0.11, 0.105, 0.095), vec3(0.16, 0.15, 0.13), grain);
      vec3 verge = mix(vec3(0.07, 0.09, 0.055), vec3(0.1, 0.13, 0.07), grain);
      albedo = mix(gravel, verge, smoothstep(1.2, 2.6, d));
    } else {
      vec3 asphalt = mix(vec3(0.075, 0.08, 0.09), vec3(0.13, 0.135, 0.145), grain);
      albedo = asphalt;

      float xc = abs(x) - uMedian * uDivided;
      float cw = halfW - uMedian * uDivided;
      float inLane = fract(max(xc, 0.0) / uLaneWidth) * uLaneWidth;
      float distToLine = min(inLane, uLaneWidth - inLane);
      float dashMask = 1.0 - step(0.34, fract(zg / 9.0));
      float interior = step(uLaneWidth * 0.5, xc) * step(xc, cw - uLaneWidth * 0.5);
      float laneLine = (1.0 - smoothstep(0.06, 0.13, distToLine)) * dashMask * interior;

      float edgeLine = 1.0 - smoothstep(0.07, 0.14, abs(abs(x) - (halfW - 0.35)));
      float centerLine = (1.0 - smoothstep(0.07, 0.14, abs(x))) * (1.0 - uDivided);
      float innerEdge = (1.0 - smoothstep(0.07, 0.14, abs(xc - 0.3))) * uDivided * step(0.0, xc);
      float medianMask = step(abs(x), uMedian) * uDivided;

      albedo = mix(albedo, vec3(0.78, 0.79, 0.76), laneLine);
      albedo = mix(albedo, vec3(0.84, 0.84, 0.81), edgeLine);
      albedo = mix(albedo, vec3(0.86, 0.86, 0.82), innerEdge * 0.8);
      albedo = mix(albedo, vec3(0.88, 0.7, 0.2), centerLine);
      albedo = mix(albedo, vec3(0.3, 0.3, 0.29), medianMask);
      marking = max(max(laneLine, edgeLine), max(centerLine, innerEdge));
    }

    // ---- sky ambient + direct sun ----
    float ndl = max(uSunDir.y, 0.0);
    vec3 irr = uAmbient + uSunCol * ndl;

    // ---- headlights (analytic ground spot) ----
    float dist = max(0.0, -vWorldPos.z);
    float spread = 1.6 + dist * uBeamSpread;
    float beamL = 1.0 - smoothstep(0.0, 1.0, abs(vWorldPos.x + 0.72) / spread);
    float beamR = 1.0 - smoothstep(0.0, 1.0, abs(vWorldPos.x - 0.72) / spread);
    float beam = max(beamL, beamR) * exp(-dist / uBeamRange);
    irr += uBeamColor * beam * uBeamGain;
    // retro-reflective markings pop under yellow fog lamps and low beams
    irr += uBeamColor * marking * exp(-dist / (uBeamRange * 1.15)) * uEdgeBoost * 0.55;

    // ---- adjacent sodium street lamps ----
    float wetGlint = 0.0;
    vec3 lampCol = uLampCol;
    if (uLampOn > 0.001) {
      float j0 = floor(zg / uLampSpacing);
      for (int k = 0; k < 2; k++) {
        float zl = (j0 + float(k)) * uLampSpacing;
        vec3 d = vec3(vWorldPos.x - uLampX, -uLampH, zg - zl);
        float r2 = dot(d, d);
        float mu = uLampH * inversesqrt(r2);
        float e = pow(mu, 2.5) / (r2 + 2.0);
        lampCol = uLampCol;
        irr += lampCol * (uLampOn * e);
        // wet reflection streak along the line from the viewer to the lamp
        float zLampWorld = zl - uScroll;
        vec2 viewer = vec2(uViewerXZ.x, uViewerXZ.y);
        float sd = distToSegment(vec2(vWorldPos.x, vWorldPos.z), viewer, vec2(uLampX, zLampWorld));
        wetGlint += exp(-sd * 2.4) * uLampOn / (1.0 + abs(vWorldPos.z - zLampWorld) * 0.015);
      }
    }
    vec3 wetGlintCol = lampCol * wetGlint;

    vec3 col = albedo * irr;

    // ---- dynamic point lights (vehicle tail lamps, distant lamps) ----
    float headStreak = pow(max(0.0, 1.0 - abs(vWorldPos.x) / 2.2), 2.0) * exp(-dist / 30.0);
    vec3 wetCol = uBeamColor * headStreak * (0.22 + 0.18 * grain);
    for (int j = 0; j < MAX_POINT_LIGHTS; j++) {
      if (j >= uPointCount) break;
      vec3 d = vWorldPos - uPointPos[j].xyz;
      float r2 = dot(d, d) + uPointPos[j].w * uPointPos[j].w;
      float mu = clamp(-d.y * inversesqrt(r2), 0.0, 1.0);
      irr += uPointCol[j].rgb * uPointCol[j].w * mu / r2;
      float sd = distToSegment(vec2(vWorldPos.x, vWorldPos.z), vec2(uViewerXZ.x, uViewerXZ.y), vec2(uPointPos[j].x, uPointPos[j].z));
      wetCol += uPointCol[j].rgb * uPointCol[j].w * exp(-sd * 3.0) * 0.03 / (1.0 + r2 * 0.01);
    }
    col = albedo * irr;
    col += uWet * (wetCol + wetGlintCol * 0.9) * 0.06;

    gl_FragColor = vec4(col, 1.0);
  }
`;

/* ------------------------------------------------------------------ */
/* AR ground ribbon — chevrons flowing toward the lead vehicle         */
/* ------------------------------------------------------------------ */
export const RIBBON_VERT = /* glsl */ `
  ${WORLD_GLSL}
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vec2 off = drishtiRoadOffset(wp.z);
    wp.x += off.x;
    wp.y += off.y;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const RIBBON_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uLength;
  uniform float uAlpha;
  uniform float uPulse;
  varying vec2 vUv;
  void main() {
    float along = vUv.y;
    float m = fract(along * uLength / 5.0 - uTime * 1.4);
    float arrow = fract(m + abs(vUv.x - 0.5) * 0.45);
    float band = smoothstep(0.0, 0.08, arrow) * (1.0 - smoothstep(0.3, 0.42, arrow));
    float rails = 1.0 - smoothstep(0.015, 0.05, min(vUv.x, 1.0 - vUv.x));
    float endCap = 1.0 - smoothstep(0.96, 1.0, along);
    float startFade = smoothstep(0.0, 0.05, along);
    float pulse = 1.0 + uPulse * 0.5 * sin(uTime * 9.0);
    float a = (band * 0.5 + rails * 0.95 + 0.06) * startFade * endCap * uAlpha * pulse;
    gl_FragColor = vec4(uColor * (0.7 + 0.5 * band), a);
  }
`;
