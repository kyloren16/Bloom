import assert from "node:assert/strict";
import test from "node:test";
import { makeShareUrl, parseSharedLink } from "../src/utils/shareLinks.ts";

const view = {
  tab: "cockpit", hour: 6, progress: 0.42, vehicleClass: "heavy_truck", headlightMode: "fog", hazardMode: "parked_truck", defoggerOn: true, demoFogOverride: true,
};

test("route share links restore the endpoints, via point, and cockpit settings", () => {
  const link = { kind: "route", view, route: {
    origin: { lat: 28.6129, lng: 77.2295, label: "New Delhi & India Gate" },
    destination: { lat: 27.1751, lng: 78.0421, label: "आगरा" },
    via: [{ lat: 28.13, lng: 77.57 }],
  } };
  const url = new URL(makeShareUrl("https://bloom.example/?tracking=test#command", link));
  assert.equal(url.search, "");
  assert.deepEqual(parseSharedLink(url.hash), link);
});

test("highway inspection links restore an exact segment and optional cockpit scenario", () => {
  const point = { segmentId: "3bc756ec04860c8d", lat: 13.1865, lng: 74.75566 };
  for (const cockpit of [undefined, view]) {
    const link = { kind: "command", point, cockpit };
    assert.deepEqual(parseSharedLink(new URL(makeShareUrl("https://bloom.example/", link)).hash), link);
  }
  assert.deepEqual(parseSharedLink("#command"), { kind: "command" });
});

test("invalid coordinates and view settings cannot leave the store with an invalid share", () => {
  assert.equal(parseSharedLink("#route?from=91,0&to=1,2"), null);
  assert.deepEqual(parseSharedLink("#command?segment=nh-1&point=13,"), { kind: "command" });
  assert.deepEqual(parseSharedLink("#route?from=0,0&to=1,2&hour=999&view=other").view, {
    tab: "map", hour: 0, progress: 0, vehicleClass: "hatchback", headlightMode: "low", hazardMode: "car", defoggerOn: false, demoFogOverride: false,
  });
});
