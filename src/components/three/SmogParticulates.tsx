import { useFrame } from "@react-three/fiber";
import { useEffect } from "react";
import { Pass } from "postprocessing";
import * as THREE from "three";
import { sceneState } from "./renderState";
import { lightState } from "@/components/three/volumetrics/lightingState";
import { clamp } from "@/utils/geo";

const COUNT = 700;

const vertexShader = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  uniform float uTime, uScroll, uParticulateIntensity, uPixelRatio, uHeight;
  uniform vec2 uSpecies;
  varying vec3 vPosition;
  varying float vWeight;

  void main() {
    float coarse = step(0.065, aSize);
    float species = mix(uSpecies.x, uSpecies.y, coarse);
    if (species <= 0.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 1.0;
      return;
    }
    vec3 p = position;
    float travel = mod(p.z + 55.0 + uScroll, 53.5);
    p.z = -55.0 + travel;
    p.x += 0.22 * sin(uTime * 0.46 + aPhase + p.y) + 0.07 * cos(uTime * 0.81 + p.z * 0.11);
    p.y += 0.12 * sin(uTime * 0.57 + aPhase * 1.7) + 0.045 * cos(uTime + p.x * 0.5);
    vPosition = p;
    float boundaryFade = smoothstep(0.0, 3.0, travel) * smoothstep(0.0, 2.0, 53.5 - travel);
    vWeight = boundaryFade * species;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float diameter = aSize * 0.5 * uHeight * projectionMatrix[1][1] / max(1.0, -mv.z);
    gl_PointSize = clamp((1.5 * uPixelRatio + diameter) * mix(0.65, 1.15, uParticulateIntensity),
                         1.35 * uPixelRatio, 6.5 * uPixelRatio);
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uSceneDepth;
  uniform vec2 uInvResolution;
  uniform vec3 uBeamDirection, uBeamColor, uMistTint, uDustTint;
  uniform float uHeadlightY, uLampZ, uLampSpacing, uBeamSpread, uBeamRange, uCutoffSin;
  uniform float uSmogRatio, uParticulateIntensity, uBeamStrength, uExtinction, uDayFill;
  varying vec3 vPosition;
  varying float vWeight;

  void main() {
    float r2 = dot(gl_PointCoord * 2.0 - 1.0, gl_PointCoord * 2.0 - 1.0);
    if (r2 >= 1.0 || vWeight <= 0.0) discard;
    float sceneDepth = texture2D(uSceneDepth, gl_FragCoord.xy * uInvResolution).r;
    if (gl_FragCoord.z > sceneDepth + 0.0000002) discard;

    vec3 fromLamp = vPosition - vec3(sign(vPosition.x) * uLampSpacing, uHeadlightY, uLampZ);
    float along = dot(fromLamp, uBeamDirection);
    float width = max(0.01, 0.2 + along * uBeamSpread);
    float offAxis = length(fromLamp - uBeamDirection * along) / width;
    float cone = (1.0 - smoothstep(0.32, 1.0, offAxis)) * smoothstep(0.0, 1.5, along);
    float elevation = fromLamp.y * inversesqrt(max(0.01, dot(fromLamp, fromLamp)));
    float cut = 1.0 - smoothstep(uCutoffSin - 0.015, uCutoffSin + 0.02, elevation);
    float illumination = cone * cut * exp(-max(0.0, along) / uBeamRange) * uBeamStrength;

    vec3 grain = mix(uMistTint, uDustTint, uSmogRatio);
    vec3 radiance = grain * (vec3(0.45 + uDayFill * 0.5) + uBeamColor * illumination * 2.8);
    float softDisc = exp(-2.5 * r2) * (1.0 - smoothstep(0.55, 1.0, r2));
    float pathT = exp(-uExtinction * distance(vPosition, cameraPosition));
    float alpha = softDisc * pathT * vWeight * uParticulateIntensity * (0.14 + uDayFill * 0.12 + illumination * 0.95);
    gl_FragColor = vec4(radiance, min(alpha, 0.86));
  }
`;

function createMotes() {
  const position = new Float32Array(COUNT * 3);
  const size = new Float32Array(COUNT);
  const phase = new Float32Array(COUNT);
  let seed = 0x70c0ffee;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < COUNT; i++) {
    position[i * 3] = random() * 28 - 14;
    position[i * 3 + 1] = 0.2 + random() * 6.3;
    position[i * 3 + 2] = -55 + random() * 53.5;
    // Representative scattering aggregates, not individual micron-sized grains to scale.
    size[i] = random() < 0.72 ? 0.022 + random() * 0.038 : 0.065 + random() * 0.055;
    phase[i] = random() * Math.PI * 2;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  geometry.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
  return geometry;
}

/** Draw after the volume: a nearby mote must not inherit the extinction of the distant sky behind it. */
export class ParticulatePass extends Pass {
  private readonly uniforms = {
    uTime: { value: 0 }, uScroll: { value: 0 }, uParticulateIntensity: { value: 0 }, uSmogRatio: { value: 0 },
    uHeight: { value: 1 }, uPixelRatio: { value: 1 }, uInvResolution: { value: new THREE.Vector2(1, 1) },
    uSceneDepth: { value: null as THREE.Texture | null }, uSpecies: { value: new THREE.Vector2() },
    uMistTint: { value: new THREE.Color("#cfd8e3") }, uDustTint: { value: new THREE.Color("#d6b07c") },
    uBeamColor: { value: new THREE.Color() }, uBeamDirection: { value: new THREE.Vector3(0, 0, -1) },
    uHeadlightY: { value: 0 }, uLampZ: { value: 0 }, uLampSpacing: { value: 0.72 },
    uBeamSpread: { value: 1 }, uBeamRange: { value: 1 }, uCutoffSin: { value: 0 },
    uExtinction: { value: 0 }, uBeamStrength: { value: 0 }, uDayFill: { value: 0 },
  };
  readonly points = new THREE.Points(createMotes(), new THREE.ShaderMaterial({
    name: "Drishti airborne particulates", vertexShader, fragmentShader, uniforms: this.uniforms,
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  }));

  constructor() {
    super("Smog particulates", new THREE.Scene());
    this.needsSwap = false;
    this.needsDepthTexture = true;
    this.points.frustumCulled = false;
    this.scene.add(this.points);
  }

  override setDepthTexture(depth: THREE.Texture) { this.uniforms.uSceneDepth.value = depth; }

  override setSize(width: number, height: number) {
    this.uniforms.uHeight.value = height;
    this.uniforms.uInvResolution.value.set(1 / Math.max(1, width), 1 / Math.max(1, height));
  }

  sync(camera: THREE.Camera, time: number, pixelRatio: number) {
    this.camera = camera;
    const s = sceneState, u = this.uniforms;
    this.points.visible = s.hasRoute && s.particulateIntensity > 0.001 && (s.pm2_5 > 35 || s.pm10 > 60);
    if (!this.points.visible) return;
    u.uTime.value = time;
    u.uScroll.value = s.scroll % 53.5;
    u.uPixelRatio.value = pixelRatio;
    u.uParticulateIntensity.value = s.particulateIntensity;
    u.uSmogRatio.value = s.smogRatio;
    u.uSpecies.value.set(clamp((s.pm2_5 - 35) / 100, 0, 1), clamp((s.pm10 - 60) / 150, 0, 1));
    u.uHeadlightY.value = lightState.spot.y;
    u.uLampZ.value = lightState.spot.z;
    u.uLampSpacing.value = s.vehicleClass === "two_wheeler" ? 0 : 0.72;
    u.uBeamDirection.value.set(lightState.spot.dx, lightState.spot.dy, lightState.spot.dz);
    u.uBeamColor.value.copy(s.beamColor);
    u.uBeamSpread.value = s.beamSpread;
    u.uBeamRange.value = s.beamRange;
    u.uCutoffSin.value = Math.sin(s.beamCutoff);
    u.uBeamStrength.value = Math.sqrt(s.beamCandela / 68000);
    u.uExtinction.value = s.fogDensity;
    u.uDayFill.value = Math.min(1, lightState.c.hemiI);
  }

  override render(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget | null) {
    if (!this.points.visible || !this.uniforms.uSceneDepth.value) return;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(inputBuffer);
    try { renderer.render(this.scene, this.camera); }
    finally { renderer.autoClear = autoClear; }
  }

  override dispose() {
    this.points.geometry.dispose();
    this.points.material.dispose();
    // The depth texture belongs to EffectComposer.
  }
}

export function SmogParticulates({ pass }: { pass: ParticulatePass }) {
  useEffect(() => () => pass.dispose(), [pass]);
  useFrame(({ camera, clock, gl }) => pass.sync(camera, clock.elapsedTime, gl.getPixelRatio()));
  return null;
}
