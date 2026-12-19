import { BlendFunction, Effect, EffectAttribute } from "postprocessing";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import * as THREE from "three";
import type { sceneState } from "@/components/three/sceneState";
import { lightState, MAX_POINT_LIGHTS } from "@/components/three/volumetrics/lightingState";

const MAX_STEPS = 24;
/**
 * Volumetric exposure. Lamp intensities are real candela values (thousands of lux at 1–2 m); the
 * in-scatter radiance they produce is far above display range, so the pass applies a single global
 * exposure (like a camera's) — relative photometry between high / low / fog beams and lamps is preserved.
 */
const VOL_EXPOSURE = 1 / 70;

const VOLUME = /* glsl */ `
  uniform mat4 uProjInv;
  uniform mat4 uCamWorld;
  uniform vec3 uCamPos;
  uniform vec3 uBetaSmog;
  uniform vec3 uBetaFog;
  uniform float uFogHeight;
  uniform float uNoiseAmp;
  uniform float uScroll;
  uniform vec3 uAmbient;
  uniform vec3 uSunDir;
  uniform vec3 uSunCol;
  uniform float uG;
  uniform float uAlbedo;
  uniform int uSteps;
  uniform float uMaxDist;
  uniform vec4 uLampPos[${MAX_POINT_LIGHTS}];
  uniform vec4 uLampCol[${MAX_POINT_LIGHTS}];
  uniform int uLampCount;
  uniform float uDensityScale;
  uniform vec3 uClearPos;
  uniform float uClearRadius;
  uniform float uClearAmount;
  uniform vec2 uClearScreen;
  uniform vec2 uClearScreenRadius;
  uniform vec3 uSpotPos;
  uniform vec3 uSpotDir;
  uniform vec4 uSpotParams;
  uniform vec4 uSpotCol;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float a = hash12(i), b = hash12(i + vec2(1.0, 0.0)), c = hash12(i + vec2(0.0, 1.0)), d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
  float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
  float hg(float cosTheta, float g) {
    float g2 = g * g;
    return (1.0 - g2) / (12.5663706 * pow(1.0 + g2 - 2.0 * g * cosTheta, 1.5));
  }
  // Two-lobe phase: forward Mie lobe + a weaker retro-reflection lobe (droplet backscatter peak).
  // The back lobe is what makes headlamps veil fog (light returns toward the driver), so it matters
  // for the high-beam-vs-low-beam physics far more than a single Henyey–Greenstein lobe allows.
  float phaseFn(float cosTheta, float g) {
    return 0.82 * hg(cosTheta, g) + 0.18 * hg(-cosTheta, 0.55);
  }

  void integrateFog(vec2 uv, float depth, out vec3 T, out vec3 L) {
    vec4 ndc = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec4 viewPos = uProjInv * ndc;
    viewPos.xyz /= viewPos.w;
    float surfaceDist = length(viewPos.xyz);
    vec3 dirW = normalize((uCamWorld * vec4(viewPos.xyz, 0.0)).xyz);

    float totalBetaY = max(0.0005, (uBetaSmog.y + uBetaFog.y) * uDensityScale);
    float activeRange = clamp(5.5 / totalBetaY, 75.0, uMaxDist);
    float marchDist = min(surfaceDist, activeRange);
    float restDist = max(0.0, surfaceDist - marchDist);

    float phaseSun = phaseFn(dot(dirW, uSunDir), uG);
    float jitter = bayer4(gl_FragCoord.xy);
    float inv = 1.0 / float(uSteps);

    // Screen-space part of the parting: guarantees a visible window exactly under the cursor even
    // where the world-space sphere would be occluded by geometry or project off-frame.
    vec2 screenD = (uv - uClearScreen) / uClearScreenRadius;
    float screenClear = 1.0 - uClearAmount * 0.72 * (1.0 - smoothstep(0.2, 1.0, length(screenD)));

    T = vec3(1.0);
    L = vec3(0.0);
    float tPrev = 0.0;
    float betaScale = 1.0;

    for (int i = 0; i < ${MAX_STEPS}; i++) {
      if (i >= uSteps) break;
      float t = marchDist * pow((float(i) + 1.0) * inv, 1.5);
      float tm = mix(tPrev, t, 0.25 + 0.5 * jitter);
      float segLen = max(0.001, t - tPrev);
      vec3 p = uCamPos + dirW * tm;

      float h = max(p.y, 0.0);
      float n = vnoise(p.xz * 0.018 + vec2(0.0, uScroll * 0.5));
      float dens = 1.0 + uNoiseAmp * (n - 0.5) * 2.0;
      // Cursor "parting" volume: a moving sphere of cleared air punches a window through the smog
      float clearD = distance(p, uClearPos);
      float clear = 1.0 - uClearAmount * 0.82 * (1.0 - smoothstep(uClearRadius * 0.15, uClearRadius, clearD));
      dens *= max(0.03, clear);
      vec3 beta = (uBetaSmog + uBetaFog * exp(-h / uFogHeight)) * dens * uDensityScale;
      betaScale = dens;
      vec3 Tr = exp(-beta * segLen);
      vec3 S = T * (1.0 - Tr);

      vec3 acc = vec3(0.0);
      for (int j = 0; j < ${MAX_POINT_LIGHTS}; j++) {
        if (j >= uLampCount) break;
        vec3 toP = p - uLampPos[j].xyz;
        float r2 = dot(toP, toP) + uLampPos[j].w * uLampPos[j].w;
        vec3 fromLamp = toP * inversesqrt(r2);
        float cosT = dot(fromLamp, -dirW);
        acc += uLampCol[j].rgb * uLampCol[j].w * phaseFn(cosT, uG) / r2;
      }

      if (uSpotCol.w > 0.0) {
        vec3 toP = p - uSpotPos;
        float r2 = dot(toP, toP) + uSpotParams.w * uSpotParams.w;
        vec3 fromLamp = toP * inversesqrt(max(dot(toP, toP), 0.0001));
        float c = dot(fromLamp, uSpotDir);
        float cone = smoothstep(uSpotParams.y, uSpotParams.x, c);
        float elev = asin(clamp(fromLamp.y, -1.0, 1.0));
        float cut = 1.0 - smoothstep(uSpotParams.z - 0.02, uSpotParams.z + 0.01, elev);
        float cosT = dot(fromLamp, -dirW);
        acc += uSpotCol.rgb * uSpotCol.w * cone * cut * phaseFn(cosT, uG) / r2;
      }

      L += S * (uAmbient + uAlbedo * (phaseSun * uSunCol + acc));
      T *= Tr;
      tPrev = t;
      if (max(T.r, max(T.g, T.b)) < 0.015) {
        T = vec3(0.0);
        break;
      }
    }

    if (restDist > 0.0 && (T.r + T.g + T.b) > 0.0) {
      vec3 betaR = (uBetaSmog + uBetaFog * exp(-max(uCamPos.y, 0.0) / uFogHeight)) * betaScale * uDensityScale;
      vec3 TrR = exp(-betaR * restDist);
      vec3 S = T * (1.0 - TrR);
      L += S * (uAmbient + uAlbedo * phaseSun * uSunCol);
      T *= TrR;
    }

    // Apply the screen-space window to the in-scattered light (air cleared in front of the driver)
    L *= screenClear;
    T = mix(T, vec3(1.0), (1.0 - screenClear) * 0.7);
  }
`;

// Store the two optical terms independently. The original HDR scene is never downsampled.
const PREPASS = /* glsl */ `
  ${VOLUME}
  uniform sampler2D sceneDepth;
  in vec2 vUv;
  layout(location=0) out vec4 transmission;
  layout(location=1) out vec4 scatter;
  void main() {
    float depth = texture(sceneDepth, vUv).r;
    vec3 T, L;
    integrateFog(vUv, depth, T, L);
    transmission = vec4(T, 1.0 - depth);
    scatter = vec4(L, 1.0);
  }
`;

const FRAG = /* glsl */ `
  ${VOLUME}
  uniform bool uUseFogBuffer;
  uniform sampler2D uTransmission;
  uniform sampler2D uScatter;
  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    float depth = readDepth(uv);
    if (uUseFogBuffer) {
      vec4 sampleT = texture2D(uTransmission, uv);
      // Re-evaluate at the exact pixel along vehicle, foliage and road silhouettes.
      if (abs(sampleT.a - (1.0 - depth)) <= max(0.000002, 0.015 * (1.0 - depth))) {
        outputColor = vec4(inputColor.rgb * sampleT.rgb + texture2D(uScatter, uv).rgb, inputColor.a);
        return;
      }
    }
    vec3 T, L;
    integrateFog(uv, depth, T, L);
    outputColor = vec4(inputColor.rgb * T + L, inputColor.a);
  }
`;

export interface SmogVolumeEffectOptions {
  optics?: Pick<typeof sceneState, "fogDensity" | "fogColor" | "smogRatio" | "glare">;
  /** Longest distance ray-marched for point lights (beyond this only sun/sky are integrated analytically). */
  maxDist?: number;
  steps?: number;
  /** Artistic multiplier on the physically-derived extinction (landing establishing shot). */
  densityScale?: number;
  /** Multiplier on the ground-fog layer thickness (fills the frame vertically). */
  fogHeightScale?: number;
}

/**
 * Ray-marched single-scattering volumetric pass (Hillaire-style energy-conserving integration):
 *  - wavelength-dependent extinction for aerosol (brown) vs droplets (neutral) from live data
 *  - exponential ground-fog layer + uniform boundary-layer haze, with slow drifting patchiness
 *  - Henyey–Greenstein phase; per-pixel analytic segment integration; Bayer-dithered sampling
 *  - up to ${MAX_POINT_LIGHTS} point lights (street lamps, vehicle lamps) + one spot (headlights)
 *  - sun/sky in-scatter integrated analytically for the remainder of each ray (sky, far surfaces)
 */
export class SmogVolumeEffect extends Effect {
  private cam: THREE.Camera;
  private u: Map<string, THREE.Uniform>;
  private lampPos: THREE.Vector4[];
  private lampCol: THREE.Vector4[];
  private readonly fogBuffer = new THREE.WebGLRenderTarget(1, 1, {
    count: 2, type: THREE.HalfFloatType, depthBuffer: false,
  });
  private readonly depth = new THREE.Uniform<THREE.Texture | null>(null);
  private readonly useBuffer = new THREE.Uniform(false);
  private readonly quad: FullScreenQuad;
  private elapsed = 0;
  private frames = 0;
  private slow = 0;
  private stable = 0;
  private steps: number;
  private maxDist: number;
  private readonly optics: SmogVolumeEffectOptions["optics"];
  densityScale: number;
  fogHeightScale: number;
  clearAmount = 0;
  private clearPos = new THREE.Vector3(0, 0.8, -16);
  private smoothClearPos = new THREE.Vector3(0, 0.8, -16);
  clearRadius = 7.5;
  clearScreen = new THREE.Vector2(0.5, 0.5);
  clearScreenRadius = new THREE.Vector2(0.2, 0.3);

  constructor(camera: THREE.Camera, options: SmogVolumeEffectOptions = {}) {
    const lampPos = Array.from({ length: MAX_POINT_LIGHTS }, () => new THREE.Vector4());
    const lampCol = Array.from({ length: MAX_POINT_LIGHTS }, () => new THREE.Vector4());
    const u = new Map<string, THREE.Uniform>([
      ["uProjInv", new THREE.Uniform(new THREE.Matrix4())],
      ["uCamWorld", new THREE.Uniform(new THREE.Matrix4())],
      ["uCamPos", new THREE.Uniform(new THREE.Vector3())],
      ["uBetaSmog", new THREE.Uniform(new THREE.Vector3())],
      ["uBetaFog", new THREE.Uniform(new THREE.Vector3())],
      ["uFogHeight", new THREE.Uniform(20)],
      ["uNoiseAmp", new THREE.Uniform(0.2)],
      ["uScroll", new THREE.Uniform(0)],
      ["uAmbient", new THREE.Uniform(new THREE.Vector3())],
      ["uSunDir", new THREE.Uniform(new THREE.Vector3(0, 1, 0))],
      ["uSunCol", new THREE.Uniform(new THREE.Vector3())],
      ["uG", new THREE.Uniform(0.6)],
      ["uAlbedo", new THREE.Uniform(0.9)],
      ["uSteps", new THREE.Uniform(options.steps ?? 16)],
      ["uMaxDist", new THREE.Uniform(options.maxDist ?? 500)],
      ["uLampPos", new THREE.Uniform(lampPos)],
      ["uLampCol", new THREE.Uniform(lampCol)],
      ["uLampCount", new THREE.Uniform(0)],
      ["uDensityScale", new THREE.Uniform(1)],
      ["uClearPos", new THREE.Uniform(new THREE.Vector3(0, 0.8, -16))],
      ["uClearRadius", new THREE.Uniform(7.5)],
      ["uClearAmount", new THREE.Uniform(0)],
      ["uClearScreen", new THREE.Uniform(new THREE.Vector2(0.5, 0.5))],
      ["uClearScreenRadius", new THREE.Uniform(new THREE.Vector2(0.2, 0.3))],
      ["uSpotPos", new THREE.Uniform(new THREE.Vector3())],
      ["uSpotDir", new THREE.Uniform(new THREE.Vector3(0, 0, -1))],
      ["uSpotParams", new THREE.Uniform(new THREE.Vector4(0.9, 0.8, 1.6, 1))],
      ["uSpotCol", new THREE.Uniform(new THREE.Vector4())],
    ]);
    super("SmogVolumeEffect", FRAG, {
      attributes: EffectAttribute.DEPTH,
      blendFunction: BlendFunction.SRC,
      uniforms: u,
    });
    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { ...Object.fromEntries(u), sceneDepth: this.depth },
      vertexShader: "out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: PREPASS,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(material);
    u.set("uUseFogBuffer", this.useBuffer);
    u.set("uTransmission", new THREE.Uniform(this.fogBuffer.textures[0]));
    u.set("uScatter", new THREE.Uniform(this.fogBuffer.textures[1]));
    this.cam = camera;
    this.optics = options.optics;
    this.u = u;
    this.lampPos = lampPos;
    this.lampCol = lampCol;
    this.steps = options.steps ?? 16;
    this.maxDist = options.maxDist ?? 500;
    this.densityScale = options.densityScale ?? 1;
    this.fogHeightScale = options.fogHeightScale ?? 1;
  }

  /** World-space centre of the cleared-air volume (follows the pointer ray). */
  set clearTarget(v: THREE.Vector3) {
    this.clearPos.copy(v);
  }

  /** World-space scroll of the road (m), used to advect fog patches past the camera. */
  set scroll(v: number) {
    (this.u.get("uScroll") as THREE.Uniform<number>).value = v;
  }

  override setDepthTexture(texture: THREE.Texture) {
    this.depth.value = texture;
  }

  override dispose() {
    this.fogBuffer.dispose();
    this.quad.material.dispose();
    this.quad.dispose();
    super.dispose();
  }

  update(renderer: THREE.WebGLRenderer, input: THREE.WebGLRenderTarget, deltaTime: number) {
    const cam = this.cam;
    cam.updateMatrixWorld();
    (this.u.get("uProjInv") as THREE.Uniform<THREE.Matrix4>).value.copy(cam.projectionMatrixInverse);
    (this.u.get("uCamWorld") as THREE.Uniform<THREE.Matrix4>).value.copy(cam.matrixWorld);
    const pos = (this.u.get("uCamPos") as THREE.Uniform<THREE.Vector3>).value;
    cam.getWorldPosition(pos);

    const c = lightState.c;
    (this.u.get("uBetaSmog") as THREE.Uniform<THREE.Vector3>).value.copy(c.betaSmog);
    (this.u.get("uBetaFog") as THREE.Uniform<THREE.Vector3>).value.copy(c.betaFog);
    (this.u.get("uFogHeight") as THREE.Uniform<number>).value = c.fogHeight * this.fogHeightScale;
    const optics = this.optics;
    // Preserve the aerosol/droplet split, but normalize green-channel extinction to the tweened range.
    const betaScale = optics ? optics.fogDensity / Math.max(1e-8, c.betaSmog.y + c.betaFog.y) : 1;
    (this.u.get("uDensityScale") as THREE.Uniform<number>).value = this.densityScale * betaScale;

    // Smooth the clearing volume so the window glides with the cursor instead of snapping
    this.smoothClearPos.lerp(this.clearPos, 1 - Math.exp(-Math.min(0.05, deltaTime) * 14));
    (this.u.get("uClearPos") as THREE.Uniform<THREE.Vector3>).value.copy(this.smoothClearPos);
    (this.u.get("uClearRadius") as THREE.Uniform<number>).value = this.clearRadius;
    (this.u.get("uClearAmount") as THREE.Uniform<number>).value = this.clearAmount;
    (this.u.get("uClearScreen") as THREE.Uniform<THREE.Vector2>).value.copy(this.clearScreen);
    (this.u.get("uClearScreenRadius") as THREE.Uniform<THREE.Vector2>).value.copy(this.clearScreenRadius);
    (this.u.get("uNoiseAmp") as THREE.Uniform<number>).value = c.patchiness;
    const ambient = (this.u.get("uAmbient") as THREE.Uniform<THREE.Vector3>).value.copy(c.ambient);
    if (optics) {
      const denseFog = Math.min(1, Math.max(0, (optics.fogDensity - 0.003) / 0.035));
      const illumination =
        Math.max(ambient.x, ambient.y, ambient.z) * 3.2 + 0.11 * optics.smogRatio + 0.075 * denseFog;
      ambient.set(optics.fogColor.r, optics.fogColor.g, optics.fogColor.b).multiplyScalar(illumination);
    }
    (this.u.get("uSunDir") as THREE.Uniform<THREE.Vector3>).value.copy(c.sunDir);
    (this.u.get("uSunCol") as THREE.Uniform<THREE.Vector3>).value.copy(c.sunCol);
    (this.u.get("uG") as THREE.Uniform<number>).value = c.g;
    (this.u.get("uAlbedo") as THREE.Uniform<number>).value = c.albedo;

    const n = lightState.pointCount;
    for (let i = 0; i < n; i++) {
      const e = lightState.pointLights[i];
      this.lampPos[i].set(e.x, e.y, e.z, e.radius);
      this.lampCol[i].set(e.r, e.g, e.b, e.intensity * VOL_EXPOSURE);
    }
    (this.u.get("uLampCount") as THREE.Uniform<number>).value = n;

    const s = lightState.spot;
    (this.u.get("uSpotPos") as THREE.Uniform<THREE.Vector3>).value.set(s.x, s.y, s.z);
    (this.u.get("uSpotDir") as THREE.Uniform<THREE.Vector3>).value.set(s.dx, s.dy, s.dz);
    (this.u.get("uSpotParams") as THREE.Uniform<THREE.Vector4>).value.set(s.cosInner, s.cosOuter, s.cutoff, s.radius);
    const warmth = optics?.smogRatio ?? 0;
    (this.u.get("uSpotCol") as THREE.Uniform<THREE.Vector4>).value.set(
      s.r * (1 + warmth * 0.2), s.g * (1 - warmth * 0.11), s.b * (1 - warmth * 0.5),
      s.intensity * VOL_EXPOSURE * (1 + (optics?.glare ?? 0) * 3),
    );

    // Keep all 16 samples. Only spend the supersampling budget on fog when frames allow.
    const dpr = renderer.getPixelRatio();
    if (dpr < 1.15 || input.width <= 320 || !this.depth.value || !renderer.extensions.has("EXT_color_buffer_float")) {
      this.useBuffer.value = false;
      this.elapsed = this.frames = this.slow = this.stable = 0;
      return;
    }
    if (deltaTime > 0 && deltaTime < 0.15) {
      this.elapsed += deltaTime;
      this.frames++;
      if (deltaTime > 0.021) this.slow++;
      if (this.elapsed >= 1) {
        const fraction = this.slow / this.frames;
        if (fraction > 0.25) this.useBuffer.value = true;
        this.stable = fraction < 0.04 ? this.stable + 1 : 0;
        if (this.stable >= 5) this.useBuffer.value = false;
        this.elapsed = this.frames = this.slow = 0;
      }
    }
    if (!this.useBuffer.value) return;
    this.fogBuffer.setSize(Math.ceil(input.width / dpr), Math.ceil(input.height / dpr));
    const previous = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(this.fogBuffer);
      this.quad.render(renderer);
    } finally {
      renderer.setRenderTarget(previous);
    }
  }

  get currentSteps() {
    return this.steps;
  }

  get marchDistance() {
    return this.maxDist;
  }
}
