import { createHash } from 'node:crypto';
import { config } from '../config.js';
import { get, set } from '../cache.js';
import { bounds, distanceKm, fetchJson } from '../geo.js';

const airports = {
  VIDP: { lat: 28.5562, lng: 77.1 }, // Delhi
  VABB: { lat: 19.0896, lng: 72.8656 }, // Mumbai
  VOBL: { lat: 13.1986, lng: 77.7066 }, // Bengaluru
  VOMM: { lat: 12.9941, lng: 80.1709 }, // Chennai
  VECC: { lat: 22.652, lng: 88.4463 }, // Kolkata
  VOHS: { lat: 17.2403, lng: 78.4294 }, // Hyderabad
  VEGT: { lat: 26.1061, lng: 91.5859 }, // Guwahati
  VAAH: { lat: 23.0772, lng: 72.6347 }, // Ahmedabad
  VOCI: { lat: 10.152, lng: 76.4019 }, // Kochi
  VICG: { lat: 30.6735, lng: 76.7885 }, // Chandigarh
  VILK: { lat: 26.7606, lng: 80.8893 }, // Lucknow
  VIJP: { lat: 26.8242, lng: 75.8122 }, // Jaipur
};

const METAR_IDS = Object.keys(airports).join(',');

export async function groundStations(points) {
  if (!config.waqiToken || !points.length) return [];
  const b = bounds(points);
  const hash = createHash('sha256')
    .update(JSON.stringify(Object.values(b).map((x) => x.toFixed(2))))
    .digest('hex')
    .slice(0, 20);
  const key = `bloom:sensors:bbox:${hash}`;
  const cached = await get(key);
  if (cached) return cached;

  try {
    const j = await fetchJson(
      `https://api.waqi.info/v2/map/bounds?latlng=${b.south},${b.west},${b.north},${b.east}&token=${encodeURIComponent(config.waqiToken)}`
    );
    if (j.status !== 'ok') throw new Error('WAQI status error');

    const stations = (j.data || [])
      .filter(
        (s) =>
          /CPCB|DPCC|PPCB|HSPCB|pollution control/i.test(
            `${s.station?.name || ''} ${s.station?.agency || ''}`
          ) &&
          Number.isFinite(s.lat) &&
          Number.isFinite(s.lon)
      )
      .map((s) => ({
        lat: s.lat,
        lng: s.lon,
        name: s.station.name,
        aqi: Number(s.aqi),
        observedAt: s.station?.time || null,
      }));
    await set(key, stations, config.ttl.sensors);
    return stations;
  } catch (e) {
    console.warn('WAQI unavailable:', e.message);
    return [];
  }
}

export function nearestStation(point, stations) {
  const found = stations
    .map((s) => ({ ...s, distanceKm: distanceKm(point, s) }))
    .filter((s) => s.distanceKm <= 20 && Number.isFinite(s.aqi))
    .sort((a, b) => a.distanceKm - b.distanceKm);
  if (!found.length) return null;

  const nearest = found[0];
  const weights = found.reduce(
    (sum, s) => sum + 1 / Math.max(0.5, s.distanceKm) ** 2,
    0
  );
  const aqi =
    found.reduce(
      (sum, s) => sum + s.aqi / Math.max(0.5, s.distanceKm) ** 2,
      0
    ) / weights;
  return { ...nearest, aqi };
}

// US AQI PM2.5 breakpoints; WAQI bounds exposes AQI rather than particle mass.
export function aqiToPm25(aqi) {
  const bands = [
    [0, 50, 0, 12],
    [51, 100, 12.1, 35.4],
    [101, 150, 35.5, 55.4],
    [151, 200, 55.5, 150.4],
    [201, 300, 150.5, 250.4],
    [301, 500, 250.5, 500.4],
  ];
  const v = Math.max(0, Math.min(500, aqi));
  const b = bands.find((x) => v <= x[1]) || bands.at(-1);
  return b[2] + ((v - b[0]) * (b[3] - b[2])) / (b[1] - b[0]);
}

export async function metarReports() {
  const key = 'bloom:metar:india';
  const cached = await get(key);
  if (cached) return cached;

  try {
    const j = await fetchJson(
      `https://aviationweather.gov/api/data/metar?ids=${METAR_IDS}&format=json`,
      { headers: { 'User-Agent': 'Bloom-Highway-Telemetry/1.0' } }
    );
    const reports = (Array.isArray(j) ? j : [])
      .map((m) => {
        const id = m.icaoId || m.stationId;
        const airport = airports[id];
        const time = m.obsTime || m.reportTime || m.reportedAt;
        const observed = typeof time === 'number' ? time * 1000 : Date.parse(time);
        let visibilityM = Number(m.visib);
        if (typeof m.visib === 'string' && /SM/i.test(m.visib)) {
          visibilityM = parseFloat(m.visib) * 1609.344;
        } else if (Number.isFinite(visibilityM) && visibilityM <= 10) {
          visibilityM *= 1609.344;
        }
        return airport &&
          observed <= Date.now() &&
          Date.now() - observed < 7200000 &&
          Number.isFinite(visibilityM)
          ? {
              ...airport,
              id,
              visibilityM,
              observedAt: new Date(observed).toISOString(),
            }
          : null;
      })
      .filter(Boolean);
    await set(key, reports, config.ttl.sensors);
    return reports;
  } catch (e) {
    console.warn('METAR unavailable:', e.message);
    return [];
  }
}

export function nearestMetar(point, reports) {
  return (
    reports
      .map((r) => ({ ...r, distanceKm: distanceKm(point, r) }))
      .filter((r) => r.distanceKm <= 30)
      .sort((a, b) => a.distanceKm - b.distanceKm)[0] || null
  );
}
