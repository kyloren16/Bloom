import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { lightState, resetLights, tickLighting } from "@/components/three/volumetrics/lightingState";

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform vec3 uSunDir;
  uniform vec3 uSunCol;
  uniform float uSunDisc;
  uniform float uStars;
  varying vec3 vDir;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec3 d = normalize(vDir);
    float y = d.y;
    float band = pow(clamp(1.0 - abs(y), 0.0, 1.0), 6.0);
    vec3 col = y >= 0.0 ? mix(uZenith, uHorizon, band) : mix(uGround, uHorizon, band * 0.6);

    float c = dot(d, uSunDir);
    float disc = smoothstep(0.99985, 0.99995, c);
    float glow = pow(max(c, 0.0), 300.0) * 0.6;
    col += uSunCol * (disc * 40.0 + glow) * uSunDisc * step(-0.03, uSunDir.y);

    if (uStars > 0.001 && y > 0.0) {
      vec2 sp = d.xz / (d.y + 0.35) * 160.0;
      vec2 ip = floor(sp);
      float h = hash12(ip);
      vec2 fp = fract(sp) - 0.5;
      float star = smoothstep(0.985, 1.0, h) * smoothstep(0.32, 0.0, length(fp));
      col += vec3(0.85, 0.9, 1.0) * star * uStars * (0.35 + 0.65 * hash12(ip + 7.0)) * smoothstep(0.0, 0.2, y);
    }
    gl_FragColor = vec4(col, 1.0);
  }
`;

/** Gradient sky dome with sun disc and faint stars; gets physically attenuated by the volumetric pass. */
export function SkyDome({ radius = 1800 }: { radius?: number }) {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uZenith: { value: new THREE.Vector3() },
          uHorizon: { value: new THREE.Vector3() },
          uGround: { value: new THREE.Vector3() },
          uSunDir: { value: new THREE.Vector3(0, 1, 0) },
          uSunCol: { value: new THREE.Vector3() },
          uSunDisc: { value: 0 },
          uStars: { value: 0 },
        },
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
        fog: false,
      }),
    [],
  );
  useEffect(() => () => mat.dispose(), [mat]);
  useFrame(() => {
    const c = lightState.c;
    mat.uniforms.uZenith.value.copy(c.zenith);
    mat.uniforms.uHorizon.value.copy(c.horizon);
    mat.uniforms.uGround.value.copy(c.ground);
    mat.uniforms.uSunDir.value.copy(c.sunDir);
    mat.uniforms.uSunCol.value.copy(c.sunCol).normalize().multiplyScalar(0.4);
    mat.uniforms.uSunDisc.value = c.sunDisc;
    mat.uniforms.uStars.value = c.stars;
  });
  return (
    <mesh material={mat} frustumCulled={false} renderOrder={-100}>
      <sphereGeometry args={[radius, 36, 18]} />
    </mesh>
  );
}

/**
 * Per-frame lighting driver + sun/sky lights for standard materials.
 * Runs before other frame callbacks (priority −10): ticks smoothing and clears the dynamic light list.
 */
export function AtmosphereRig() {
  const sunRef = useRef<THREE.DirectionalLight>(null);
  const hemiRef = useRef<THREE.HemisphereLight>(null);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    tickLighting(dt);
    resetLights();
    const c = lightState.c;
    if (sunRef.current) {
      sunRef.current.position.copy(c.sunDir).multiplyScalar(200);
      sunRef.current.target.position.set(0, 0, 0);
      const maxC = Math.max(c.sunCol.x, c.sunCol.y, c.sunCol.z);
      sunRef.current.intensity = maxC * 1.4;
      if (maxC > 1e-4) sunRef.current.color.setRGB(c.sunCol.x / maxC, c.sunCol.y / maxC, c.sunCol.z / maxC);
    }
    if (hemiRef.current) {
      hemiRef.current.color.setRGB(c.hemiSky.x, c.hemiSky.y, c.hemiSky.z);
      hemiRef.current.groundColor.setRGB(c.hemiGround.x, c.hemiGround.y, c.hemiGround.z);
      hemiRef.current.intensity = c.hemiI;
    }
  }, -10);

  return (
    <>
      <directionalLight ref={sunRef} intensity={0} position={[0, 200, 0]} />
      <hemisphereLight ref={hemiRef} args={["#ffffff", "#222222", 0]} />
      <SkyDome />
    </>
  );
}
