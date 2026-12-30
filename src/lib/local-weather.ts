/**
 * Local weather parsing and helpers for Open-Meteo current/hourly data.
 * Pure functions only: no React, no fetch.
 */
import type { HourlyWeatherPoint } from "./night-windows.ts";

/** Cloud cover at or above this value blocks the view in the quick status and local assessment. */
export const LOCAL_CLOUD_BLOCK_PCT = 80;
/** Weather refresh interval for an open, visible tab. */
export const WEATHER_REFRESH_MS = 10 * 60_000;
/** Weather older than this is shown as stale and no longer counts as usable cloud cover. */
export const WEATHER_STALE_MINUTES = 60;
/** Number of hourly points in the short local cloud trend. */
export const WEATHER_TREND_HOURS = 6;

const HOUR_MS = 3_600_000;

export interface LocalHourlyWeatherPoint extends HourlyWeatherPoint {
  cloudLowPct: number | null;
  cloudMidPct: number | null;
  cloudHighPct: number | null;
}

export interface ParsedLocalWeather {
  cloud: number | null;
  cloudLowPct: number | null;
  cloudMidPct: number | null;
  cloudHighPct: number | null;
  apparentTempC: number | null;
  windKmh: number | null;
  precipMm: number | null;
  hourly: LocalHourlyWeatherPoint[];
  observedAtMs: number | null;
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function cleanCloud(value: unknown): number | null {
  const n = finiteOrNull(value);
  return n === null ? null : Math.max(0, Math.min(100, n));
}

function arrayNumber(raw: unknown, index: number): number | null {
  if (!Array.isArray(raw)) return null;
  return finiteOrNull(raw[index]);
}

function parseMeteoTime(raw: string): number {
  // With timezone=UTC Open-Meteo returns ISO strings without a suffix.
  return Date.parse(raw.endsWith("Z") ? raw : `${raw}Z`);
}

/** Parse the Open-Meteo current + hourly response used by the local visibility card. */
export function parseOpenMeteoWeather(payload: unknown): ParsedLocalWeather | null {
  if (typeof payload !== "object" || payload === null) return null;
  const data = payload as {
    current?: Record<string, unknown>;
    hourly?: Record<string, unknown>;
  };
  const current = data.current;
  if (!current) return null;
  const cloud = cleanCloud(current.cloud_cover);
  if (cloud === null) return null;

  const observedRaw = typeof current.time === "string" ? parseMeteoTime(current.time) : Number.NaN;
  const observedAtMs = Number.isFinite(observedRaw) ? observedRaw : null;

  const hourlyRaw = data.hourly;
  const hourly: LocalHourlyWeatherPoint[] = [];
  if (hourlyRaw && Array.isArray(hourlyRaw.time)) {
    const times = hourlyRaw.time;
    for (let i = 0; i < times.length; i++) {
      const rawTime = times[i];
      if (typeof rawTime !== "string") continue;
      const timeMs = parseMeteoTime(rawTime);
      if (!Number.isFinite(timeMs)) continue;
      hourly.push({
        timeMs,
        cloudPct: cleanCloud(arrayNumber(hourlyRaw.cloud_cover, i)),
        cloudLowPct: cleanCloud(arrayNumber(hourlyRaw.cloud_cover_low, i)),
        cloudMidPct: cleanCloud(arrayNumber(hourlyRaw.cloud_cover_mid, i)),
        cloudHighPct: cleanCloud(arrayNumber(hourlyRaw.cloud_cover_high, i)),
        precipMm: arrayNumber(hourlyRaw.precipitation, i),
        precipProbPct: arrayNumber(hourlyRaw.precipitation_probability, i),
        apparentTempC: arrayNumber(hourlyRaw.apparent_temperature, i),
        windKmh: arrayNumber(hourlyRaw.wind_speed_10m, i),
      });
    }
  }

  return {
    cloud,
    cloudLowPct: cleanCloud(current.cloud_cover_low),
    cloudMidPct: cleanCloud(current.cloud_cover_mid),
    cloudHighPct: cleanCloud(current.cloud_cover_high),
    apparentTempC: finiteOrNull(current.apparent_temperature),
    windKmh: finiteOrNull(current.wind_speed_10m),
    precipMm: finiteOrNull(current.precipitation),
    hourly,
    observedAtMs,
  };
}

/** Age of the displayed weather in whole minutes (observation time if available). */
export function weatherAgeMinutes(
  nowMs: number,
  fetchedAtMs: number | null,
  observedAtMs: number | null,
): number | null {
  const basis = observedAtMs ?? fetchedAtMs;
  if (!Number.isFinite(nowMs) || basis === null || !Number.isFinite(basis)) return null;
  return Math.max(0, Math.floor((nowMs - basis) / 60_000));
}

export function isWeatherStale(ageMinutes: number | null): boolean {
  return ageMinutes !== null && ageMinutes > WEATHER_STALE_MINUTES;
}

export function formatWeatherAge(ageMinutes: number | null): string {
  if (ageMinutes === null) return "Alter unbekannt";
  if (ageMinutes <= 0) return "gerade eben";
  if (ageMinutes === 1) return "vor 1 min";
  return `vor ${ageMinutes} min`;
}

/** Compact layer text such as "tief 10 %, mittel 20 %, hoch 80 %". */
export function formatCloudLayers(layers: {
  cloudLowPct?: number | null;
  cloudMidPct?: number | null;
  cloudHighPct?: number | null;
}): string | null {
  const part = (label: string, value: unknown): string | null => {
    const pct = cleanCloud(value);
    return pct === null ? null : `${label} ${Math.round(pct)} %`;
  };
  const parts = [
    part("tief", layers.cloudLowPct),
    part("mittel", layers.cloudMidPct),
    part("hoch", layers.cloudHighPct),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : null;
}

/**
 * Cloud cover that determines blocking: low clouds if available, otherwise total cloud.
 * High thin clouds can veil the sky without blocking as strongly as low overcast.
 */
export function cloudBlockingPct(
  cloudLowPct: number | null | undefined,
  cloudTotalPct: number | null | undefined,
): number | null {
  const low = cleanCloud(cloudLowPct);
  if (low !== null) return low;
  return cleanCloud(cloudTotalPct);
}

/** Hourly cloud points from the current hour through the next 5 hours. */
export function nextCloudTrend(
  hourly: LocalHourlyWeatherPoint[],
  nowMs: number,
): LocalHourlyWeatherPoint[] {
  if (!Number.isFinite(nowMs)) return [];
  const startMs = Math.floor(nowMs / HOUR_MS) * HOUR_MS;
  const endMs = startMs + WEATHER_TREND_HOURS * HOUR_MS;
  return hourly
    .filter(
      (point) =>
        point.timeMs >= startMs &&
        point.timeMs < endMs &&
        (point.cloudPct !== null || point.cloudLowPct !== null),
    )
    .slice(0, WEATHER_TREND_HOURS);
}
