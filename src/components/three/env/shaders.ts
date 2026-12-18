import * as THREE from 'three';

/** Shared extinction coefficient σ (1/m), so custom shaders match the scene fog. */
export const sharedFog = { uSigma: { value: 0.05 } };

/** Shared corridor/atmosphere uniforms used by every patched world material. */
export const sharedWorld = {
  uWorldScroll: { value: 0 },
  uFogSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uFogSunColor: { value: new THREE.Color('#fff1d8') },
  uFogSunStrength: { value: 0 },
  uFogHeight: { value: 30 },
};

export const WORLD_GLSL = /* glsl */ `
  uniform float uWorldScroll;
  vec2 drishtiRoadOffset(float z) {
    float scroll = uWorldScroll;
    float s = scroll - z;
    float d = s - scroll;
    float cxS = 58.0 * sin(s / 680.0) + 19.0 * sin(s / 285.0 + 1.35) + 5.0 * sin(s / 132.0 + 4.1);
    float cx0 = 58.0 * sin(scroll / 680.0) + 19.0 * sin(scroll / 285.0 + 1.35) + 5.0 * sin(scroll / 132.0 + 4.1);
    float dx0 = (58.0 / 680.0) * cos(scroll / 680.0)
              + (19.0 / 285.0) * cos(scroll / 285.0 + 1.35)
              + (5.0 / 132.0) * cos(scroll / 132.0 + 4.1);
    float pyS = 4.2 * sin(s / 430.0 + 0.6) + 1.1 * sin(s / 165.0 + 2.2);
    float py0 = 4.2 * sin(scroll / 430.0 + 0.6) + 1.1 * sin(scroll / 165.0 + 2.2);
    float dy0 = (4.2 / 430.0) * cos(scroll / 430.0 + 0.6)
              + (1.1 / 165.0) * cos(scroll / 165.0 + 2.2);
    return vec2(cxS - cx0 - dx0 * d, pyS - py0 - dy0 * d);
  }
`;

// ─────────────────────────────────────────────────────────────────────────────
// SKY DOME — aerosol horizon, domain-warped cloud deck, sun, stars, moon
// ─────────────────────────────────────────────────────────────────────────────

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform vec3 uMoonDir;
  uniform float uSunIntensity;
  uniform float uNight;
  uniform float uStar;
  uniform float uHaze;
  uniform float uCloud;
  uniform float uTime;
  varying vec3 vDir;

  float hash12(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float hash13(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float vnoise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
               mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0; float a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * vnoise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    float sd = max(dot(d, normalize(uSunDir)), 0.0);

    vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.3, h));
    col = mix(col, uZenith, smoothstep(0.28, 0.92, h));
    col = mix(uHorizon * 0.92, col, smoothstep(-0.05, 0.015, h));

    // Aerosol layer: thickest at the horizon, brighter toward the sun because
    // winter smog droplets scatter strongly in the forward direction.
    float band = exp(-max(h, 0.0) * (12.0 - 7.0 * uHaze));
    vec3 hazeCol = uHorizon * (1.02 + 0.34 * pow(sd, 3.0) * uSunIntensity);
    col = mix(col, hazeCol, band * (0.3 + 0.58 * uHaze));

    // Sun: broad Mie glow, inner aureole and a small HDR disc for bloom.
    float glow = pow(sd, 4.0) * 0.34 + pow(sd, 28.0) * 0.72 + pow(sd, 260.0) * 1.5 + pow(sd, 1800.0) * 7.0;
    col += uSunColor * glow * uSunIntensity * (1.0 - 0.45 * uHaze);

    // Two cloud scales with domain warp. Edges facing the sun pick up a warm
    // silver lining; the deck dissolves into the aerosol band at the horizon.
    if (h > 0.008) {
      vec2 p = d.xz / (h + 0.14);
      vec2 warp = vec2(
        fbm(p * 0.72 + vec2(uTime * 0.004, 0.0)),
        fbm(p * 0.72 + vec2(7.3 - uTime * 0.003, 2.1))
      );
      float c = fbm(p * 1.32 + warp * 0.9 + vec2(uTime * 0.008, 0.0));
      float detail = fbm(p * 3.4 - vec2(uTime * 0.013, 0.0) + 3.7);
      float cover = smoothstep(0.5 - 0.2 * uCloud, 0.88, c * 0.78 + detail * 0.22);
      float shade = smoothstep(0.32, 0.95, c + detail * 0.18);
      vec3 cloudCol = mix(col * 0.72, col * 1.16 + vec3(0.035), shade);
      float silver = pow(sd, 7.0) * cover * (1.0 - cover) * 4.0;
      cloudCol += uSunColor * silver * uSunIntensity * 0.32;
      float cloudAlpha = cover * 0.62 * smoothstep(0.008, 0.2, h) * (1.0 - uHaze * 0.35);
      col = mix(col, cloudCol, cloudAlpha);
    }

    if (uStar > 0.0 && h > 0.0) {
      vec3 g = floor(d * 260.0);
      float s = hash13(g);
      float twinkle = 0.82 + 0.18 * sin(uTime * 2.0 + s * 80.0);
      float st = smoothstep(0.9972, 1.0, s) * (0.45 + 0.55 * hash13(g + 7.0)) * twinkle;
      col += vec3(0.82, 0.88, 1.0) * st * uStar * smoothstep(0.02, 0.25, h);
    }

    float md = max(dot(d, normalize(uMoonDir)), 0.0);
    col += vec3(0.8, 0.85, 0.95) * (pow(md, 900.0) * 2.2 + pow(md, 12.0) * 0.05) * uNight;

    // Dither the long sky gradients so they do not band on laptop panels.
    col += (hash12(gl_FragCoord.xy) - 0.5) / 220.0;
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createSkyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenith: { value: new THREE.Color('#2f6db5') },
      uMid: { value: new THREE.Color('#86b6e4') },
      uHorizon: { value: new THREE.Color('#dce8f1') },
      uSunColor: { value: new THREE.Color('#fff1d8') },
      uSunDir: { value: new THREE.Vector3(0.3, 0.5, -0.8).normalize() },
      uMoonDir: { value: new THREE.Vector3(0.35, 0.55, -0.75).normalize() },
      uSunIntensity: { value: 1.0 },
      uNight: { value: 0.0 },
      uStar: { value: 0.0 },
      uHaze: { value: 0.0 },
      uCloud: { value: 0.4 },
      uTime: { value: 0.0 },
    },
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// WORLD DEFORMATION + HEIGHT-AWARE EXPONENTIAL FOG
//
// Three.js FogExp2 is Gaussian, whereas Koschmieder contrast follows true
// Beer-Lambert extinction. The patched fragment also thins the aerosol with
// height and adds Henyey-Greenstein forward scattering toward the sun. The
// vertex patch bends every world mesh, instanced mesh and shadow-depth mesh
// through the same corridor curve, so shadows stay attached to their casters.
// ─────────────────────────────────────────────────────────────────────────────

const PROJECT_VERTEX = /* glsl */ `
  vec4 mvPosition = vec4( transformed, 1.0 );
  #ifdef USE_BATCHING
    mvPosition = batchingMatrix * mvPosition;
  #endif
  #ifdef USE_INSTANCING
    mvPosition = instanceMatrix * mvPosition;
  #endif
  mvPosition = modelMatrix * mvPosition;
  vec2 drishtiOffset = drishtiRoadOffset(mvPosition.z);
  mvPosition.x += drishtiOffset.x;
  mvPosition.y += drishtiOffset.y;
  vec3 drishtiWorldPos = mvPosition.xyz;
  vDrishtiWorldPos = drishtiWorldPos;
  mvPosition = viewMatrix * mvPosition;
  gl_Position = projectionMatrix * mvPosition;
`;

const WORLDPOS_VERTEX = /* glsl */ `
  #if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
    vec4 worldPosition = vec4( drishtiWorldPos, 1.0 );
  #endif
`;

const EXP_FOG_CHUNK = /* glsl */ `
#ifdef USE_FOG
  vec3 fogRay = vDrishtiWorldPos - cameraPosition;
  float fogDist = length(fogRay);
  vec3 fogDir = fogRay / max(fogDist, 0.001);
  float heightFactor = exp(-max(vDrishtiWorldPos.y - 1.5, 0.0) / uFogHeight);
  float fogFactorE = 1.0 - exp(-fogDensity * fogDist * mix(1.0, heightFactor, 0.72));
  float fogMu = clamp(dot(fogDir, normalize(uFogSunDir)), -1.0, 1.0);
  float fogG = 0.68;
  float fogPhase = (1.0 - fogG * fogG) / pow(max(0.02, 1.0 + fogG * fogG - 2.0 * fogG * fogMu), 1.5);
  float fogInscatter = uFogSunStrength * clamp((fogPhase - 0.35) * 0.16, 0.0, 0.85);
  vec3 fogCol = fogColor + uFogSunColor * fogInscatter;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogCol, fogFactorE);
#endif
`;

function patchWorldMaterial(material: THREE.Material, fog: boolean) {
  const m = material as THREE.Material & { userData: Record<string, unknown> };
  if (m.userData.drishtiWorldPatched || m.userData.noWorldShader) return;
  m.userData.drishtiWorldPatched = true;
  const previous = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    previous?.(shader, renderer);
    shader.uniforms.uWorldScroll = sharedWorld.uWorldScroll;
    shader.uniforms.uFogSunDir = sharedWorld.uFogSunDir;
    shader.uniforms.uFogSunColor = sharedWorld.uFogSunColor;
    shader.uniforms.uFogSunStrength = sharedWorld.uFogSunStrength;
    shader.uniforms.uFogHeight = sharedWorld.uFogHeight;
    shader.vertexShader = `${WORLD_GLSL}\nvarying vec3 vDrishtiWorldPos;\n${shader.vertexShader}`
      .replace('#include <project_vertex>', PROJECT_VERTEX)
      .replace('#include <worldpos_vertex>', WORLDPOS_VERTEX);
    shader.fragmentShader = `
      varying vec3 vDrishtiWorldPos;
      uniform vec3 uFogSunDir;
      uniform vec3 uFogSunColor;
      uniform float uFogSunStrength;
      uniform float uFogHeight;
      ${shader.fragmentShader}`;
    if (fog) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', EXP_FOG_CHUNK);
    }
  };
  m.customProgramCacheKey = () => `drishti-world-v3-${fog ? 'fog' : 'plain'}`;
  m.needsUpdate = true;
}

export function applyExpFog(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (!mat) return;
    const list = Array.isArray(mat) ? mat : [mat];
    list.forEach((m) => {
      if (m.type === 'ShaderMaterial' || m.type === 'SpriteMaterial') return;
      const anyM = m as THREE.Material & { fog?: boolean };
      patchWorldMaterial(m, Boolean(anyM.fog));
    });
    if (mesh.customDepthMaterial) patchWorldMaterial(mesh.customDepthMaterial, false);
  });
}

/** Shadow-depth material that follows the road curve and optional alpha cards. */
export function createWorldDepthMaterial(map?: THREE.Texture, alphaTest = 0): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    ...(map ? { map } : {}),
    alphaTest,
  });
  patchWorldMaterial(material, false);
  return material;
}

// ─────────────────────────────────────────────────────────────────────────────
// HEADLIGHT BACKSCATTER, HIGH-BEAM VEIL, SMOG VEIL
// ─────────────────────────────────────────────────────────────────────────────

export function createBackscatterMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uColor: { value: new THREE.Color('#eef3ff') },
      uIntensity: { value: 0.08 },
      uTime: { value: 0.0 },
      uNoiseStrength: { value: 0.18 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uTime;
      uniform float uNoiseStrength;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      void main() {
        float distFade = smoothstep(0.0, 0.62, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float edge = abs(dot(normalize(vNormal), normalize(vViewPos)));
        float edgeFade = pow(clamp(edge, 0.0, 1.0), 1.35);
        float n = noise(vec2(vUv.x * 7.0, vUv.y * 5.0 - uTime * 1.5))
                * 0.65 + noise(vec2(vUv.x * 17.0, vUv.y * 11.0 - uTime * 2.6)) * 0.35;
        float mist = 1.0 - uNoiseStrength + uNoiseStrength * n * 1.6;
        float alpha = distFade * edgeFade * mist * uIntensity;
        gl_FragColor = vec4(uColor * alpha, alpha);
      }
    `,
  });
}

export function createHighBeamWallMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: {
      uColor: { value: new THREE.Color('#eef2f8') },
      uOpacity: { value: 0.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(41.2, 289.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      void main() {
        vec2 c = (vUv - vec2(0.5, 0.42)) * vec2(1.3, 1.8);
        float glow = exp(-dot(c, c) * 2.2);
        float leftLobe = exp(-length((vUv - vec2(0.32, 0.41)) * vec2(3.1, 3.6)) * 2.4);
        float rightLobe = exp(-length((vUv - vec2(0.68, 0.41)) * vec2(3.1, 3.6)) * 2.4);
        float n = 0.82 + 0.18 * noise(vUv * 7.0 + vec2(0.0, -uTime * 0.55));
        float alpha = (glow * 0.72 + (leftLobe + rightLobe) * 0.42) * uOpacity * n;
        gl_FragColor = vec4(uColor * alpha, alpha);
      }
    `,
  });
}

export function createSmogVeilMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: {
      uColor: { value: new THREE.Color('#a8977e') },
      uOpacity: { value: 0.14 },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        vUv = uv;
        vSeed = modelMatrix[3].z;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      varying float vSeed;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      float fbm(vec2 p) {
        return noise(p) * 0.55 + noise(p * 2.3 + 4.7) * 0.3 + noise(p * 5.1 + 9.2) * 0.15;
      }
      void main() {
        float verticalFade = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.1, vUv.y);
        float horizFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
        float drift = fbm(vec2(vUv.x * 4.2 + uTime * 0.055 + vSeed * 0.13, vUv.y * 2.6));
        float banks = smoothstep(0.28, 0.86, drift);
        float alpha = verticalFade * horizFade * (0.32 + 0.68 * banks) * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// RAIN — drops occupy world space, so the car genuinely drives through them
// ─────────────────────────────────────────────────────────────────────────────

export function createRainMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uScroll: { value: 0 },
      uEgoSpeed: { value: 0 },
      uIntensity: { value: 0 },
      uSigma: sharedFog.uSigma,
      uColor: { value: new THREE.Color('#dfe7f0') },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      attribute float aEnd;
      uniform float uTime;
      uniform float uScroll;
      uniform float uEgoSpeed;
      uniform float uSigma;
      varying float vA;
      void main() {
        float s1 = fract(aSeed * 17.13);
        float s2 = fract(aSeed * 31.7);
        float s3 = fract(aSeed * 7.77);
        float x = (s1 - 0.5) * 64.0;
        float z = -88.0 + mod(s2 * 96.0 + uScroll, 96.0);
        float fallSpeed = 8.0 + fract(aSeed * 3.1) * 3.5;
        float y = 15.0 - mod(s3 * 15.0 + uTime * fallSpeed, 15.0);
        // Motion blur along the drop's velocity relative to the moving car.
        vec3 streak = vec3(-0.035, fallSpeed * 0.026, -uEgoSpeed * 0.026);
        vec3 p = vec3(x, y, z) + streak * aEnd;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = -mv.z;
        vA = (1.0 - aEnd * 0.82) * exp(-uSigma * dist) * smoothstep(0.4, 2.5, dist);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying float vA;
      void main() {
        gl_FragColor = vec4(uColor, vA * 0.42 * uIntensity);
      }
    `,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// KILN SMOKE — wrapped and bent with the corridor in the vertex shader
// ─────────────────────────────────────────────────────────────────────────────

export function createSmokeMaterial(map: THREE.Texture) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uMap: { value: map },
      uTime: { value: 0 },
      uScroll: { value: 0 },
      uWorldScroll: sharedWorld.uWorldScroll,
      uSpan: { value: 1200 },
      uNear: { value: 30 },
      uSigma: sharedFog.uSigma,
      uSize: { value: 22 },
      uColor: { value: new THREE.Color('#b8b0a2') },
    },
    vertexShader: /* glsl */ `
      ${WORLD_GLSL}
      attribute float aSeed;
      attribute vec3 aBase;
      uniform float uTime;
      uniform float uScroll;
      uniform float uSpan;
      uniform float uNear;
      uniform float uSize;
      uniform float uSigma;
      varying float vA;
      varying float vShade;
      void main() {
        float life = fract(aSeed + uTime * 0.038);
        float base = uNear - uSpan;
        float z = base + mod(aBase.z + uScroll - base, uSpan);
        vec3 p = vec3(aBase.x + life * 13.0 + sin(uTime * 0.35 + aSeed * 9.0 + life * 5.0) * 1.8,
                      aBase.y + life * 38.0,
                      z - life * 10.0);
        vec2 off = drishtiRoadOffset(p.z);
        p.x += off.x;
        p.y += off.y;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = -mv.z;
        gl_PointSize = uSize * (0.4 + life * 2.1) * (340.0 / max(dist, 1.0));
        vA = smoothstep(0.0, 0.14, life) * (1.0 - smoothstep(0.5, 1.0, life)) * 0.72 * exp(-uSigma * dist);
        vShade = 0.72 + life * 0.38;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uColor;
      varying float vA;
      varying float vShade;
      void main() {
        vec4 t = texture2D(uMap, gl_PointCoord);
        gl_FragColor = vec4(uColor * vShade, t.a * vA);
      }
    `,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// CONDUCTORS — segmented catenaries, wrapped and bent with the corridor
// ─────────────────────────────────────────────────────────────────────────────

export function createWireMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uScroll: { value: 0 },
      uWorldScroll: sharedWorld.uWorldScroll,
      uSpan: { value: 1000 },
      uNear: { value: 30 },
      uSigma: sharedFog.uSigma,
      uColor: { value: new THREE.Color('#0d0d0f') },
    },
    vertexShader: /* glsl */ `
      ${WORLD_GLSL}
      attribute vec3 aBase;
      attribute float aAlong;
      attribute float aLen;
      uniform float uScroll;
      uniform float uSpan;
      uniform float uNear;
      uniform float uSigma;
      varying float vA;
      void main() {
        float base = uNear - uSpan;
        float z0 = base + mod(aBase.z + uScroll - base, uSpan);
        float sag = 0.62 * sin(aAlong * 3.14159265);
        vec3 p = vec3(aBase.x, aBase.y - sag, z0 + aAlong * aLen);
        vec2 off = drishtiRoadOffset(p.z);
        p.x += off.x;
        p.y += off.y;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vA = exp(-uSigma * (-mv.z)) * 0.92;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vA;
      void main() {
        gl_FragColor = vec4(uColor, vA);
      }
    `,
  });
}
