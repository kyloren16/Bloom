import * as THREE from "three";
import { pushSeg } from "./landmarkWireframes";

export function buildLandscape(glow: THREE.Texture) {
  const group = new THREE.Group();

  // The horizon turns with the lens but stays at infinity as the camera travels.
  const sky = new THREE.Mesh(new THREE.SphereGeometry(220, 56, 72), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 skyColor;
      void main() {
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        // The horizon is a smooth gradient. Shade vertices once and let the
        // rasterizer interpolate it instead of running exp/pow per pixel.
        vec3 ray = normalize(position);
        float horizon = exp(-abs(ray.y - .025) * 7.);
        float dawn = max(0., dot(ray, normalize(vec3(.28,.08,-1.))));
        vec3 sky = vec3(.025,.029,.047) + horizon * vec3(.106,.099,.102);
        sky += vec3(.38,.177,.068) * pow(dawn, 10.) * horizon;
        sky += vec3(.053,.061,.087) * exp(-abs(ray.y-.21)*5.);
        skyColor = sky;
      }`,
    fragmentShader: `
      varying vec3 skyColor;
      void main() {
        gl_FragColor = vec4(skyColor, 1.);
      }`,
  }));
  sky.frustumCulled = false;
  sky.renderOrder = 10;
  group.add(sky);

  // Receding contour lines beyond the roadside cuttings.
  const contours: number[] = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 26; i++) {
      const x = side * (32 + i * 2.8);
      const height = (z: number) => i * (.46 + .24 * Math.sin(z * .072 + side + i * .07)
        + .18 * Math.cos(z * .135 - i * .12) + .04 * Math.sin(z * .42 + i));
      for (let z = 48; z > -556; z -= 4) {
        pushSeg(contours, x, height(z), z, x, height(z - 4), z - 4);
      }
    }
  }
  const terrain = new THREE.BufferGeometry();
  terrain.setAttribute("position", new THREE.Float32BufferAttribute(contours, 3));
  group.add(new THREE.LineSegments(terrain, new THREE.LineBasicMaterial({
    color: 0xb6926a, opacity: .34, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  })));

  const bulbs: number[] = [];
  const reflectors: number[] = [];
  for (let z = 24; z >= -528; z -= 8) {
    for (const side of [-1, 1]) {
      if (z % 24 === 0) bulbs.push(side * 5.4, 5.9, z);
      reflectors.push(side * 5.9, .72, z, side * 5.18, .06, z);
    }
  }
  function lights(coords: number[], size: number, opacity: number) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(coords, 3));
    group.add(new THREE.Points(geometry, new THREE.PointsMaterial({
      map: glow, size, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    })));
  }
  lights(bulbs, 5, .58);
  lights(bulbs, .9, 1);
  lights(reflectors, .61, .92);

  // Two directions of traffic, drawn as long exposures, batched in one pass.
  const positions: number[] = [];
  const colors: number[] = [];
  for (let i = 0; i < 68; i++) {
    const side = i % 2 ? 1 : -1;
    const lane = side * (i % 4 < 2 ? 3.32 : 1.48);
    const z = 40 - (i * 47.31) % 610;
    const length = 5 + i % 13;
    for (const offset of [-.47, .47]) {
      for (const y of [.32, .36, .39]) {
        pushSeg(positions, lane + offset, y, z, lane + offset, y, z + side * length);
        colors.push(...(side > 0 ? [1, .77, .43] : [1, .16, .035]), 0, 0, 0);
      }
    }
  }
  const trails = new THREE.BufferGeometry();
  trails.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  trails.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  group.add(new THREE.LineSegments(trails, new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: .88, depthWrite: false, blending: THREE.AdditiveBlending,
  })));
  return group;
}
