import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

test("the bundled nationwide map remains visible when the live grid is unavailable", async (t) => {
  const vite = await createServer({
    configFile: false,
    envFile: false,
    resolve: { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) } },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: "custom",
    logLevel: "error",
  });
  t.after(() => vite.close());

  const { fetchNhCommandGrid } = await vite.ssrLoadModule("/src/services/commandApi.ts");
  const geometry = { type: "FeatureCollection", features: [{
    type: "Feature",
    properties: { id: "nh-1", h3Res4: "84601e9ffffffff" },
    geometry: { type: "LineString", coordinates: [[74.7, 13.4], [74.8, 13.5]] },
  }] };
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    requests.push(url);
    if (url === "/nh-national-simplified.geojson") return Response.json(geometry);
    if (url === "/api/command/nh-grid") return new Response(null, { status: 503 });
    assert.fail(`Unexpected fetch: ${url}`);
  });

  const result = await fetchNhCommandGrid();
  assert.deepEqual(requests, ["/api/command/nh-grid", "/nh-national-simplified.geojson"]);
  assert.deepEqual(result.geojson, geometry);
  assert.equal(result.pipeline.coverage, "imported");
  assert.equal(result.pipeline.cacheBackend, "unavailable");
});
