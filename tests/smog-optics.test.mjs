import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: "custom",
  logLevel: "error",
});
const { effectiveVisibilityFor, fogDensityFor, modelAtmosphere, nightDarkeningFor, particulateIntensityFor, smogRatioFor } =
  await vite.ssrLoadModule("/src/utils/atmosphere.ts");
await vite.close();

test("dry smog attenuates contrast without changing weather visibility", () => {
  const weather = 6000;
  const range = effectiveVisibilityFor(weather, 180, 210);
  assert.ok(Math.abs(range - 808.988764) < 0.000001);
  assert.equal(nightDarkeningFor(range, smogRatioFor(180)), 0);
  assert.ok(smogRatioFor(180) > 0.65);
  assert.ok(particulateIntensityFor(180, 210) > 0.8);
  const model = modelAtmosphere({ visibilityM: range, weatherVisibilityM: weather, pm2_5: 180, pm10: 210, humidityPct: 32 });
  assert.ok(model.betaAerosol >= model.betaTotal - fogDensityFor(weather));
  assert.ok(Math.abs(model.betaTotal - model.betaAerosol - model.betaDroplet) < 1e-12);
  assert.ok(Math.exp(-100 * model.betaTotal) < 0.62);
  assert.ok(Math.exp(-100 * fogDensityFor(weather)) > 0.93);
});

test("the cap cannot clear natural fog, exceed 6 km, or fall below 140 m by itself", () => {
  assert.equal(effectiveVisibilityFor(80, 500, 650), 80);
  assert.equal(effectiveVisibilityFor(9000, 36, 0), 6000);
  assert.equal(effectiveVisibilityFor(9000, 1800, 2200), 140);
});

test("clean air is particle-free; coarse PM10 can independently limit visibility", () => {
  assert.equal(effectiveVisibilityFor(12000, 25, 40), 12000);
  assert.equal(particulateIntensityFor(34.9, 59.9), 0);
  assert.equal(effectiveVisibilityFor(6000, 10, 800), 900);
  assert.ok(particulateIntensityFor(10, 800) > 0);
  assert.equal(smogRatioFor(45), 0);
  assert.equal(smogRatioFor(250), 1);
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