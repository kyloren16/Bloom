import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import type * as THREE from "three";
import { sceneState } from "@/components/three/sceneState";
import { lightState } from "@/components/three/volumetrics/lightingState";

export function HeadlightRig() {
  const lamp = useRef<THREE.SpotLight>(null);

  useFrame(({ camera }) => {
    const s = sceneState;
    const beam = lightState.spot;
    beam.x = 0;
    beam.y = camera.position.y - s.eyeHeight + s.headlightY;
    beam.z = camera.position.z - 0.6;
    beam.dx = 0;
    beam.dy = Math.sin(s.beamPitch);
    beam.dz = -Math.cos(s.beamPitch);
    beam.cosInner = s.beamInnerCos;
    beam.cosOuter = s.beamOuterCos;
    beam.cutoff = s.beamCutoff;
    beam.radius = 4.6;
    beam.r = s.beamColor.r;
    beam.g = s.beamColor.g;
    beam.b = s.beamColor.b;
    const { ambient, sunCol } = lightState.c;
    const daylight = Math.max(ambient.x, ambient.y, ambient.z) + 0.5 * Math.max(sunCol.x, sunCol.y, sunCol.z);
    const isOff = s.headlightMode === "off" || s.beamPower <= 0.01;
    beam.intensity = isOff ? 0 : s.beamCandela / (1 + daylight * 1.5);

    if (!lamp.current) return;
    lamp.current.color.copy(s.beamColor);
    lamp.current.position.set(beam.x, beam.y, beam.z);
    lamp.current.angle = Math.acos(s.beamOuterCos);
    lamp.current.intensity = isOff ? 0 : s.beamPower;
    lamp.current.distance = s.beamRange;
    lamp.current.target.position.set(beam.x, beam.y + beam.dy * s.beamRange, beam.z + beam.dz * s.beamRange);
    lamp.current.target.updateMatrixWorld();
  });

  return <spotLight ref={lamp} penumbra={0.7} decay={1.55} />;
}