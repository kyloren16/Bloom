/** Daylight 5% contrast threshold (approximately ln(20)). */
export const KOSCHMIEDER_K = 3.0;
export const MEE_PM25_M2_PER_UG = 8.5e-6;
export const HYGRO_GAMMA = 0.45;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** Continuous hygroscopic growth used by the frontend optical model. */
export function growthFactor(rh) {
  const waterActivity = clamp((Number.isFinite(rh) ? rh : 65) / 100, 0, 0.97);
  return clamp((1 - waterActivity) ** -HYGRO_GAMMA, 1, 4.5);
}

/** PM10 includes PM2.5, so only its coarse remainder adds separate extinction. */
export function smogVisibility(pm25, pm10, rh) {
  const fine = Math.max(0, Number.isFinite(pm25) ? pm25 : 0);
  const coarse = Math.max(0, (Number.isFinite(pm10) ? pm10 : 0) - fine);
  const betaAerosol = MEE_PM25_M2_PER_UG * fine * growthFactor(rh) + coarse * 1.6e-6;
  return clamp(KOSCHMIEDER_K / Math.max(1e-5, betaAerosol), 45, 10000);
}

/** Practical obstacle-recognition range with the existing 8 m safety floor. */
export function drivingSightRange(morM) {
  return Math.max(8, 0.35 * Math.max(0, morM) - 10);
}

/** Fuse weather MOR, PM extinction, and an optional fresh METAR reading. */
export function fuseVisibility(sample, air, metar = null) {
  const rawModelVisibilityM = Math.max(0, sample.visibility ?? 10000);
  const sensorOrModelVisM = metar?.visibilityM != null
    ? Math.min(rawModelVisibilityM, metar.visibilityM)
    : rawModelVisibilityM;
  const fine = Math.max(0, Number.isFinite(air.pm2_5) ? air.pm2_5 : 0);
  const coarse = Math.max(0, (Number.isFinite(air.pm10) ? air.pm10 : 0) - fine);
  const hasAerosolCap = fine + coarse * 0.25 > 25;
  const smogVisibilityM = smogVisibility(fine, air.pm10, sample.humidity);
  const effectiveVisibilityM = hasAerosolCap
    ? Math.min(sensorOrModelVisM, smogVisibilityM)
    : sensorOrModelVisM;
  const limitingSource = hasAerosolCap && smogVisibilityM < sensorOrModelVisM
    ? 'smog_model'
    : metar && metar.visibilityM <= rawModelVisibilityM ? 'metar_sensor' : 'weather_model';
  return {
    ...sample,
    ...air,
    visibility: effectiveVisibilityM,
    rawModelVisibilityM,
    smogVisibilityM,
    effectiveVisibilityM,
    drivingSightRangeM: drivingSightRange(effectiveVisibilityM),
    hygroscopicGrowth: growthFactor(sample.humidity),
    visSource: metar ? 'metar_sensor' : limitingSource,
    limitingSource,
  };
}
