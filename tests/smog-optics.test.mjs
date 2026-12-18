import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { fuseVisibility, growthFactor, KOSCHMIEDER_K as BACKEND_K } from "../backend/services/visibilityPhysics.js";

const vite = await createServer({
  configFile: false,
  resolve: { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) } },
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: "custom",
  logLevel: "error",
});
const { effectiveVisibilityFor, fogDensityFor, modelAtmosphere, nightDarkeningFor, particulateIntensityFor, smogRatioFor, KOSCHMIEDER_K } =
  await vite.ssrLoadModule("/src/utils/atmosphere.ts");
const { computePhysics, safeSpeedKmh, sightDistanceM, stoppingDistanceM, CRUISE_BRAKE_UTILIZATION } =
  await vite.ssrLoadModule("/src/utils/physics.ts");
await vite.close();

test("browser speed ceilings respect the stopping envelope and low posted limits", () => {
  const weather = { visibility: 30, humidity: 95, precipitation: 1 };
  const air = { pm2_5: 30, pm10: 45 };
  const road = { maxspeed: 80, surface: "gravel", smoothness: "bad", width: 7, lanes: 2, divided: false };
  const physics = computePhysics(road, weather, air, { distanceKm: 0 }, "heavy_truck");
  assert.ok(physics.safeSpeed < 10);
  assert.ok(stoppingDistanceM(Math.floor(physics.safeSpeed), physics.mu * CRUISE_BRAKE_UTILIZATION)
    <= sightDistanceM(weather.visibility));
  assert.equal(safeSpeedKmh(0.45, 30, 5), 5);
  assert.equal(computePhysics({ ...road, maxspeed: 5 }, weather, air, null).safeSpeed, 5);
});

test("dry smog attenuates contrast without changing weather visibility", () => {
  const weather = 6000;
  const range = effectiveVisibilityFor(weather, 180, 210);
  assert.ok(range > 500 && range < 2000);
  assert.equal(nightDarkeningFor(range, smogRatioFor(180)), 0);
  assert.ok(smogRatioFor(180) > 0.65);
  assert.ok(particulateIntensityFor(180, 210) > 0.8);
  const model = modelAtmosphere({ visibilityM: range, weatherVisibilityM: weather, pm2_5: 180, pm10: 210, humidityPct: 32 });
  assert.ok(model.betaAerosol >= model.betaTotal - fogDensityFor(weather));
  assert.ok(Math.abs(model.betaTotal - model.betaAerosol - model.betaDroplet) < 1e-12);
  assert.ok(Math.exp(-100 * model.betaTotal) < Math.exp(-100 * fogDensityFor(weather)));
  assert.ok(Math.exp(-100 * fogDensityFor(weather)) > 0.93);
});

test("the aerosol cap cannot clear natural fog or fall below 45 m by itself", () => {
  assert.equal(effectiveVisibilityFor(80, 500, 650), 80);
  assert.ok(effectiveVisibilityFor(9000, 36, 0) < 9000);
  assert.equal(effectiveVisibilityFor(9000, 5000, 6000), 45);
});

test("clean air is particle-free; coarse PM10 can independently limit visibility", () => {
  assert.equal(effectiveVisibilityFor(12000, 20, 40), 12000);
  assert.equal(particulateIntensityFor(34.9, 59.9), 0);
  assert.ok(effectiveVisibilityFor(6000, 10, 800) < 3000);
  assert.ok(particulateIntensityFor(10, 800) > 0);
  assert.equal(smogRatioFor(35), 0);
  assert.equal(smogRatioFor(250), 1);
});

test("backend and frontend use the same 5% contrast and continuous humidity curve", () => {
  assert.equal(KOSCHMIEDER_K, BACKEND_K);
  for (const rh of [0, 32, 65, 80, 95, 100]) {
    for (const [pm25, pm10] of [[20, 40], [80, 120], [180, 210], [350, 500]]) {
      const backend = fuseVisibility({ visibility: 12000, humidity: rh }, { pm2_5: pm25, pm10 });
      const frontend = effectiveVisibilityFor(12000, pm25, pm10, rh);
      assert.ok(Math.abs(backend.effectiveVisibilityM - frontend) < 1e-8);
      assert.ok(Math.abs(backend.hygroscopicGrowth - growthFactor(rh)) < 1e-12);
    }
  }
});

test("increasing either PM concentration never increases optical range", () => {
  for (const pm25 of [0, 35, 45, 160, 180, 300, 500]) {
    let previous = 6000;
    for (const pm10 of [0, 35, 60, 120, 210, 500, 1000]) {
      const range = effectiveVisibilityFor(6000, pm25, pm10);
      assert.ok(range <= previous && range <= 6000);
      assert.ok(effectiveVisibilityFor(6000, pm25 + 1, pm10) <= range);
      previous = range;
    }
  }
  assert.equal(nightDarkeningFor(6000, 0), 0.72);
  assert.ok(Math.abs(nightDarkeningFor(6000, 1) - 0.252) < 1e-12);
});
