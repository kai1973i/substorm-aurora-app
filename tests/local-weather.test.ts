import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LOCAL_CLOUD_BLOCK_PCT,
  WEATHER_REFRESH_MS,
  WEATHER_STALE_MINUTES,
  WEATHER_TREND_HOURS,
  cloudBlockingPct,
  formatCloudLayers,
  formatWeatherAge,
  isWeatherStale,
  nextCloudTrend,
  parseOpenMeteoWeather,
  weatherAgeMinutes,
} from "../src/lib/local-weather.ts";

const NOW = Date.parse("2026-12-29T22:30:00Z");

function samplePayload() {
  return {
    current: {
      time: "2026-12-29T22:00",
      cloud_cover: 90,
      cloud_cover_low: 10,
      cloud_cover_mid: 20,
      cloud_cover_high: 85,
      apparent_temperature: -7.5,
      wind_speed_10m: 12,
      precipitation: 0.2,
    },
    hourly: {
      time: [
        "2026-12-29T22:00",
        "2026-12-29T23:00",
        "2026-12-30T00:00",
        "2026-12-30T01:00",
        "2026-12-30T02:00",
        "2026-12-30T03:00",
        "2026-12-30T04:00",
      ],
      cloud_cover: [90, 80, 60, 40, 20, 10, 5],
      cloud_cover_low: [10, 15, 20, 10, 5, 0, 0],
      cloud_cover_mid: [20, 30, 20, 10, 5, 0, 0],
      cloud_cover_high: [85, 70, 50, 30, 10, 5, 5],
      precipitation: [0.2, 0, 0, 0, 0, 0, 0],
      precipitation_probability: [80, 50, 20, 10, 0, 0, 0],
      apparent_temperature: [-8, -9, -9, -10, -10, -10, -11],
      wind_speed_10m: [12, 10, 8, 6, 5, 4, 4],
    },
  };
}

test("Open-Meteo parser reads current values, cloud layers and hourly trend data", () => {
  const parsed = parseOpenMeteoWeather(samplePayload());
  assert.ok(parsed);
  assert.equal(parsed!.cloud, 90);
  assert.equal(parsed!.cloudLowPct, 10);
  assert.equal(parsed!.cloudMidPct, 20);
  assert.equal(parsed!.cloudHighPct, 85);
  assert.equal(parsed!.apparentTempC, -7.5);
  assert.equal(parsed!.windKmh, 12);
  assert.equal(parsed!.precipMm, 0.2);
  assert.equal(parsed!.observedAtMs, Date.parse("2026-12-29T22:00:00Z"));
  assert.equal(parsed!.hourly.length, 7);
  assert.equal(parsed!.hourly[0].timeMs, Date.parse("2026-12-29T22:00:00Z"));
  assert.equal(parsed!.hourly[0].cloudPct, 90);
  assert.equal(parsed!.hourly[0].cloudLowPct, 10);
  assert.equal(parsed!.hourly[0].cloudMidPct, 20);
  assert.equal(parsed!.hourly[0].cloudHighPct, 85);

  // Missing layers stay null and do not prevent parsing.
  const minimal = parseOpenMeteoWeather({
    current: { time: "2026-12-29T22:00", cloud_cover: 150 },
    hourly: { time: ["2026-12-29T22:00"], cloud_cover: [-5] },
  });
  assert.ok(minimal);
  assert.equal(minimal!.cloud, 100);
  assert.equal(minimal!.cloudLowPct, null);
  assert.equal(minimal!.cloudMidPct, null);
  assert.equal(minimal!.cloudHighPct, null);
  assert.equal(minimal!.hourly[0].cloudPct, 0);
  assert.equal(minimal!.apparentTempC, null);

  assert.equal(parseOpenMeteoWeather(null), null);
  assert.equal(parseOpenMeteoWeather({}), null);
  assert.equal(parseOpenMeteoWeather({ current: { cloud_cover: "90" } }), null);
  assert.equal(parseOpenMeteoWeather({ current: { cloud_cover: 20 } })!.observedAtMs, null);
});

test("weather age, staleness and formatting use observation time before fetch time", () => {
  assert.equal(weatherAgeMinutes(NOW, Date.parse("2026-12-29T22:20:00Z"), null), 10);
  assert.equal(
    weatherAgeMinutes(NOW, Date.parse("2026-12-29T22:20:00Z"), Date.parse("2026-12-29T22:24:00Z")),
    6,
  );
  assert.equal(weatherAgeMinutes(NOW, null, null), null);
  assert.equal(weatherAgeMinutes(Number.NaN, Date.parse("2026-12-29T22:20:00Z"), null), null);
  // A clock slightly behind the timestamp never produces a negative age.
  assert.equal(weatherAgeMinutes(Date.parse("2026-12-29T22:00:00Z"), Date.parse("2026-12-29T22:05:00Z"), null), 0);

  assert.equal(WEATHER_REFRESH_MS, 10 * 60_000);
  assert.equal(WEATHER_STALE_MINUTES, 60);
  assert.equal(isWeatherStale(60), false);
  assert.equal(isWeatherStale(61), true);
  assert.equal(isWeatherStale(null), false);
  assert.equal(formatWeatherAge(0), "gerade eben");
  assert.equal(formatWeatherAge(1), "vor 1 min");
  assert.equal(formatWeatherAge(61), "vor 61 min");
  assert.equal(formatWeatherAge(null), "Alter unbekannt");
});

test("cloud layers, blocking rule and short hourly trend", () => {
  assert.equal(LOCAL_CLOUD_BLOCK_PCT, 80);
  assert.equal(WEATHER_TREND_HOURS, 6);
  assert.equal(
    formatCloudLayers({ cloudLowPct: 10, cloudMidPct: 20, cloudHighPct: 85 }),
    "tief 10 %, mittel 20 %, hoch 85 %",
  );
  assert.equal(formatCloudLayers({ cloudLowPct: 10, cloudMidPct: null, cloudHighPct: null }), "tief 10 %");
  assert.equal(formatCloudLayers({ cloudLowPct: null, cloudMidPct: null, cloudHighPct: null }), null);

  // Low cloud decides blocking when present; total cloud is the fallback.
  assert.equal(cloudBlockingPct(10, 90), 10);
  assert.equal(cloudBlockingPct(null, 90), 90);
  assert.equal(cloudBlockingPct(undefined, null), null);

  const parsed = parseOpenMeteoWeather(samplePayload())!;
  const trend = nextCloudTrend(parsed.hourly, NOW);
  assert.equal(trend.length, 6);
  assert.equal(trend[0].timeMs, Date.parse("2026-12-29T22:00:00Z"));
  assert.equal(trend[5].timeMs, Date.parse("2026-12-30T03:00:00Z"));
  assert.deepEqual(nextCloudTrend(parsed.hourly, Number.NaN), []);
  // A point with neither total nor low cloud is skipped; a missing total with low cloud stays.
  const sparse = [
    { ...parsed.hourly[0], timeMs: Date.parse("2026-12-29T22:00:00Z"), cloudPct: null, cloudLowPct: 25 },
    { ...parsed.hourly[1], timeMs: Date.parse("2026-12-29T23:00:00Z"), cloudPct: null, cloudLowPct: null },
  ];
  const sparseTrend = nextCloudTrend(sparse, NOW);
  assert.equal(sparseTrend.length, 1);
  assert.equal(sparseTrend[0].timeMs, Date.parse("2026-12-29T22:00:00Z"));
});
