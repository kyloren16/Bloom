import type { VehicleClass } from "@/types";

// Model measurements in millimetres. X points forward, Y up, and Z across the axles.
export type Point = [number, number, number];
export interface Blueprint {
  code: string;
  length: number;
  height: number;
  width: number;
  axles: number[];
  lamp: Point;
  fogLamp: Point;
  features: string[];
  // Display length in scene units, fitted to the shared dimension frame.
  span: number;
}

export const BLUEPRINTS: Record<VehicleClass, Blueprint> = {
  hatchback: {
    code: "C-01", length: 3750, height: 1480, width: 1580, axles: [-1225, 1225],
    lamp: [1840, 568, 515], fogLamp: [1875, 360, 525], span: 6.3,
    features: ["4-seat cabin", "Compact suspension", "15-inch wheels", "Underfloor pack"],
  },
  suv: {
    code: "C-02", length: 4720, height: 1880, width: 1940, axles: [-1420, 1420],
    lamp: [2345, 925, 695], fogLamp: [2350, 530, 725], span: 6.7,
    features: ["Raised chassis", "Roof rails", "Flared arches", "Side steps"],
  },
  two_wheeler: {
    code: "M-01", length: 2100, height: 1220, width: 800, axles: [-730, 730],
    lamp: [690, 900, 0], fogLamp: [660, 745, 0], span: 5.1,
    features: ["Twin forks", "Disc brakes", "Stepped saddle", "Single headlamp"],
  },
  heavy_truck: {
    code: "T-01", length: 9400, height: 3860, width: 2500, axles: [-3300, -1990, 3250],
    lamp: [4690, 915, 910], fogLamp: [4690, 570, 910], span: 7.1,
    features: ["Cab over engine", "Tandem rear axles", "Box body", "Dual rear tires"],
  },
};

export const FOG_POSE = { x: -4.95, y: -0.78, scale: 0.56 };

export function lampPosition(model: Blueprint, fog: boolean): Point {
  const [x, y, z] = fog ? model.fogLamp : model.lamp;
  const scale = model.span / model.length;
  return [x * scale, y * scale, z * scale];
}
