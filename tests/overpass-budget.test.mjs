import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText).toString("base64")}`;
const geoSource = await readFile(new URL("../src/utils/geo.ts", import.meta.url), "utf8");
const overpassSource = await readFile(new URL("../src/services/overpass.ts", import.meta.url), "utf8");
const { fetchRoadMetaBatch } = await import(moduleUrl(overpassSource.replace('from "@/utils/geo"', `from "${moduleUrl(geoSource)}"`)));

const hint = [{ startKm: 0, endKm: 150, name: "NH 44", ref: "NH 44", speedKmh: 70 }];
const points = Array.from({ length: 25 }, (_, i) => ({ lat: 28.6, lng: 77.2, distanceKm: i * 5 }));

test("fast Overpass geometry is used across multiple chunks", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async () => {
      calls++;
      return {
        ok: true,
        json: async () => ({ elements: [{ type: "way", id: 123, tags: { highway: "trunk" }, geometry: [{ lat: 28.6, lon: 77.2 }] }] }),
      };
    };
    const roads = await fetchRoadMetaBatch(points, hint, undefined, undefined, 500);
    assert.equal(calls, 2);
    assert.equal(roads.length, 25);
    assert.ok(roads.every((road) => road.source === "osm" && road.osmWayId === 123));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a stalled Overpass request stops at the batch budget and infers road metadata", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    const started = performance.now();
    const roads = await fetchRoadMetaBatch(points, hint, undefined, undefined, 40);
    assert.ok(performance.now() - started < 1000);
    assert.equal(roads.length, 25);
    assert.ok(roads.every((road) => road.source === "inferred"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("user cancellation still aborts road enrichment", async () => {
  const originalFetch = globalThis.fetch;
  const ctrl = new AbortController();
  try {
    globalThis.fetch = (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    const pending = fetchRoadMetaBatch(points, hint, undefined, ctrl.signal, 500);
    ctrl.abort();
    await assert.rejects(pending);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
