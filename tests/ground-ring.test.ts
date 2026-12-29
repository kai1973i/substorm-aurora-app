import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  analyzeRing,
  fetchGroundRing,
  resetRingFetchCache,
  RING_FAILURE_LABELS,
  RING_MIN_STATIONS,
  RING_ONSET_CONFIRM_STATIONS,
  RING_STATIONS,
  ringGapRuns,
  ringState,
  ringStationsAt,
} from "../src/lib/ground-ring.ts";
import { buildMiniSeedRecord } from "./fixtures/miniseed.ts";

const MINUTE = 60_000;
const NOW = Date.parse("2026-12-29T19:00:00Z");

function makeMiniSeed(station: string, now: number, count: number, base: number): Buffer {
  return Buffer.concat(
    Array.from({ length: count }, (_, i) =>
      buildMiniSeedRecord({
        station,
        startMs: now - (count - 1 - i) * MINUTE,
        values: [base + i * 0.5],
        sequence: String(i + 1).padStart(6, "0"),
      }),
    ),
  );
}

function bgsCsv(min: number, max: number): string {
  const lines = ["Date Time,Field_Vector_0001"];
  for (let t = min; t <= max; t += MINUTE) {
    lines.push(`${new Date(t).toISOString().slice(0, 19)}Z,10000`);
  }
  return lines.join("\n");
}

test("station catalog is data: seven historical, nine live, FCC02 reserve", () => {
  const catalog = JSON.parse(
    readFileSync(new URL("../public/data/ground-ring-stations.json", import.meta.url), "utf8"),
  ) as {
    schema: string;
    historical2016: { code: string }[];
    live: { code: string; source: string; role: string }[];
  };
  assert.equal(catalog.schema, "ground-ring-stations/1");
  assert.deepEqual(
    catalog.historical2016.map((station) => station.code),
    ["CMO", "YKC", "FCC", "NAQ", "ABK", "LYC", "SOD"],
  );
  assert.equal(RING_STATIONS.length, 9);
  assert.equal(RING_MIN_STATIONS, 3);
  assert.equal(RING_ONSET_CONFIRM_STATIONS, 2);
  assert.equal(RING_STATIONS.some((station) => station.code === "YKC"), false);
  assert.equal(RING_STATIONS.filter((station) => station.source === "bgs").length, 5);
  assert.equal(RING_STATIONS.filter((station) => station.source === "nrcan").length, 4);
  assert.deepEqual(
    RING_STATIONS.filter((station) => station.source === "bgs").map((station) => station.code),
    ["CMO", "NAQ", "ABK", "LYC", "SOD"],
  );
  assert.deepEqual(
    RING_STATIONS.filter((station) => station.source === "nrcan").map((station) => station.code),
    ["YKC02", "FCC", "FCC02", "SNK"],
  );
  assert.deepEqual(
    RING_STATIONS.filter((station) => station.role === "reserve").map((station) => station.code),
    ["FCC02"],
  );
  assert.ok(RING_STATIONS.every((station) => station.geomagLatitude >= 62.9 && station.geomagLatitude <= 68.9));

  const ykc = RING_STATIONS.find((station) => station.code === "YKC02");
  assert.ok(ykc);
  assert.equal(ykc.source, "nrcan");
  assert.equal(ykc.latitude, 62.48);
  assert.equal(ykc.longitude, -114.48);
  assert.equal(ykc.geomagLatitude, 68.5);

  const fcc = RING_STATIONS.find((station) => station.code === "FCC");
  const fcc02 = RING_STATIONS.find((station) => station.code === "FCC02");
  assert.ok(fcc && fcc02);
  assert.equal(fcc.source, "nrcan");
  assert.equal(fcc02.source, "nrcan");
  assert.equal(fcc.role, "ring");
  assert.equal(fcc02.role, "reserve");
  assert.equal(fcc02.latitude, fcc.latitude);
  assert.equal(fcc02.longitude, fcc.longitude);
  assert.equal(fcc02.geomagLatitude, 67.1);

  const snk = RING_STATIONS.find((station) => station.code === "SNK");
  assert.ok(snk);
  assert.equal(snk.source, "nrcan");
  assert.equal(snk.latitude, 56.5);
  assert.equal(snk.longitude, -79.2);
  assert.equal(snk.geomagLatitude, 65.6);
});

test("fetchGroundRing reads four NRCan stations as miniSEED and keeps five BGS stations", async () => {
  resetRingFetchCache();
  const originalFetch = globalThis.fetch;
  const requested: string[] = [];
  const now = NOW;
  const nrcanData: Record<string, Buffer> = {
    SNK: makeMiniSeed("SNK", now, 360, 12_000),
    FCC: makeMiniSeed("FCC", now, 360, 10_000),
    FCC02: makeMiniSeed("FCC02", now, 360, 9_000),
    YKC02: makeMiniSeed("YKC02", now, 360, 8_000),
  };

  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    requested.push(url);
    if (url.startsWith("https://www.earthquakescanada.nrcan.gc.ca/")) {
      const stations = (new URL(url).searchParams.get("station") ?? "").split(",");
      const payloads = stations.map((station) => {
        const payload = nrcanData[station];
        if (!payload) throw new Error(`unerwartete NRCan-Station: ${station}`);
        return payload;
      });
      return new Response(new Uint8Array(Buffer.concat(payloads)), {
        status: 200,
        headers: { "content-type": "application/vnd.fdsn.mseed" },
      });
    }
    if (url.startsWith("https://imag-data.bgs.ac.uk/")) {
      const parsed = new URL(url);
      if (parsed.pathname.endsWith("/info")) {
        return new Response(JSON.stringify({ stopDate: new Date(now).toISOString() }), { status: 200 });
      }
      const min = Date.parse(parsed.searchParams.get("time.min") ?? "");
      const max = Date.parse(parsed.searchParams.get("time.max") ?? "");
      return new Response(bgsCsv(min, max), { status: 200 });
    }
    throw new Error(`unerwartete URL: ${url}`);
  };

  try {
    const ring = await fetchGroundRing(now);
    assert.deepEqual(ring.failed, []);
    assert.deepEqual(
      ring.series.map((series) => series.code),
      ["CMO", "YKC02", "FCC", "FCC02", "SNK", "NAQ", "ABK", "LYC", "SOD"],
    );
    const snk = ring.series.find((series) => series.code === "SNK");
    const fcc = ring.series.find((series) => series.code === "FCC");
    const fcc02 = ring.series.find((series) => series.code === "FCC02");
    const ykc = ring.series.find((series) => series.code === "YKC02");
    assert.ok(snk && fcc && fcc02 && ykc);
    for (const series of [snk, fcc, fcc02, ykc]) {
      assert.equal(series.times.length, 360);
      assert.equal(series.times[series.times.length - 1], now);
    }
    assert.ok(Math.abs(snk.x[snk.x.length - 1] - 12_179.5) < 0.01);
    assert.ok(Math.abs(fcc.x[fcc.x.length - 1] - 10_179.5) < 0.01);
    assert.ok(Math.abs(fcc02.x[fcc02.x.length - 1] - 9_179.5) < 0.01);
    assert.ok(Math.abs(ykc.x[ykc.x.length - 1] - 8_179.5) < 0.01);

    const nrcanRequests = requested.filter((url) => url.includes("earthquakescanada.nrcan.gc.ca"));
    assert.equal(nrcanRequests.length, 1);
    const parsed = new URL(nrcanRequests[0]);
    assert.equal(parsed.hostname, "www.earthquakescanada.nrcan.gc.ca");
    assert.equal(parsed.pathname, "/fdsnws/dataselect/1/query");
    assert.equal(parsed.searchParams.get("network"), "C2");
    assert.deepEqual(
      (parsed.searchParams.get("station") ?? "").split(",").sort(),
      ["FCC", "FCC02", "SNK", "YKC02"],
    );
    assert.equal(parsed.searchParams.get("location"), "R0");
    assert.equal(parsed.searchParams.get("channel"), "UFX");
    assert.equal(parsed.searchParams.get("starttime"), "2026-12-29T13:01:00Z");
    assert.equal(parsed.searchParams.get("endtime"), "2026-12-29T19:01:00Z");

    const bgsRequests = requested.filter((url) => url.includes("imag-data.bgs.ac.uk"));
    assert.equal(
      bgsRequests.some((url) => {
        const id = new URL(url).searchParams.get("id") ?? "";
        return id.startsWith("ykc/") || id.startsWith("fcc/");
      }),
      false,
    );

    const analysis = analyzeRing(ring.series, now);
    const state = ringState(analysis, now);
    assert.deepEqual(analysis.usedStations, [
      "CMO",
      "YKC02",
      "FCC",
      "FCC02",
      "SNK",
      "NAQ",
      "ABK",
      "LYC",
      "SOD",
    ]);
    assert.equal(state.indexTime, now);
    assert.equal(analysis.stationCount[analysis.lastValidIndex], 9);
  } finally {
    globalThis.fetch = originalFetch;
    resetRingFetchCache();
  }
});

test("fetchGroundRing retries NRCan after 503 and network/CORS failure", async () => {
  resetRingFetchCache();
  const originalFetch = globalThis.fetch;
  const now = NOW;
  const nrcanData: Record<string, Buffer> = {
    SNK: makeMiniSeed("SNK", now, 30, 12_100),
    FCC: makeMiniSeed("FCC", now, 30, 10_100),
    FCC02: makeMiniSeed("FCC02", now, 30, 9_100),
    YKC02: makeMiniSeed("YKC02", now, 30, 8_100),
  };
  let nrcanAttempts = 0;

  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith("https://www.earthquakescanada.nrcan.gc.ca/")) {
      nrcanAttempts++;
      if (nrcanAttempts === 1) return new Response("unavailable", { status: 503 });
      if (nrcanAttempts === 2) throw new TypeError("Failed to fetch");
      const stations = (new URL(url).searchParams.get("station") ?? "").split(",");
      return new Response(new Uint8Array(Buffer.concat(stations.map((station) => nrcanData[station]))), {
        status: 200,
        headers: { "content-type": "application/vnd.fdsn.mseed" },
      });
    }
    if (url.startsWith("https://imag-data.bgs.ac.uk/")) {
      const parsed = new URL(url);
      if (parsed.pathname.endsWith("/info")) {
        return new Response(JSON.stringify({ stopDate: new Date(now).toISOString() }), { status: 200 });
      }
      const min = Date.parse(parsed.searchParams.get("time.min") ?? "");
      const max = Date.parse(parsed.searchParams.get("time.max") ?? "");
      return new Response(bgsCsv(min, max), { status: 200 });
    }
    throw new Error(`unerwartete URL: ${url}`);
  };

  try {
    const ring = await fetchGroundRing(now);
    assert.equal(nrcanAttempts, 3);
    assert.deepEqual(ring.failed, []);
    for (const code of ["SNK", "FCC", "FCC02", "YKC02"]) {
      const series = ring.series.find((item) => item.code === code);
      assert.ok(series);
      assert.equal(series.times.length, 30);
    }
  } finally {
    globalThis.fetch = originalFetch;
    resetRingFetchCache();
  }
});

test("BGS info is cached for 10 min and a failed info request is retried", async () => {
  resetRingFetchCache();
  const originalFetch = globalThis.fetch;
  const now = NOW;
  const infoCalls = new Map<string, number>();
  let cmoInfoFailed = false;

  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith("https://www.earthquakescanada.nrcan.gc.ca/")) {
      const stations = (new URL(url).searchParams.get("station") ?? "").split(",");
      const payloads = stations.map((station) =>
        makeMiniSeed(station, now, 360, 10_000),
      );
      return new Response(new Uint8Array(Buffer.concat(payloads)), {
        status: 200,
        headers: { "content-type": "application/vnd.fdsn.mseed" },
      });
    }
    const parsed = new URL(url);
    const id = parsed.searchParams.get("id") ?? "";
    const code = id.split("/")[0].toUpperCase();
    if (parsed.pathname.endsWith("/info")) {
      infoCalls.set(code, (infoCalls.get(code) ?? 0) + 1);
      if (code === "CMO" && !cmoInfoFailed) {
        cmoInfoFailed = true;
        return new Response("busy", { status: 429 });
      }
      return new Response(JSON.stringify({ stopDate: new Date(now).toISOString() }), { status: 200 });
    }
    const min = Date.parse(parsed.searchParams.get("time.min") ?? "");
    const max = Date.parse(parsed.searchParams.get("time.max") ?? "");
    return new Response(bgsCsv(min, max), { status: 200 });
  };

  try {
    const first = await fetchGroundRing(now);
    assert.equal(first.series.length, 9);
    assert.equal(infoCalls.get("CMO"), 2);
    for (const code of ["NAQ", "ABK", "LYC", "SOD"]) assert.equal(infoCalls.get(code), 1);

    const second = await fetchGroundRing(now + 5 * MINUTE);
    assert.equal(second.series.length, 9);
    assert.equal(infoCalls.get("CMO"), 2);
    for (const code of ["NAQ", "ABK", "LYC", "SOD"]) assert.equal(infoCalls.get(code), 1);
  } finally {
    globalThis.fetch = originalFetch;
    resetRingFetchCache();
  }
});

test("BGS station with old stopDate is reported as ended without a data request", async () => {
  resetRingFetchCache();
  const originalFetch = globalThis.fetch;
  const now = NOW;
  const dataRequests: string[] = [];

  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith("https://www.earthquakescanada.nrcan.gc.ca/")) {
      const payloads = ["SNK", "FCC", "FCC02", "YKC02"].map((station) =>
        makeMiniSeed(station, now, 360, 10_000),
      );
      return new Response(new Uint8Array(Buffer.concat(payloads)), {
        status: 200,
        headers: { "content-type": "application/vnd.fdsn.mseed" },
      });
    }
    const parsed = new URL(url);
    const id = parsed.searchParams.get("id") ?? "";
    const code = id.split("/")[0].toUpperCase();
    if (parsed.pathname.endsWith("/info")) {
      const stop = code === "CMO" ? now - 120 * MINUTE : now;
      return new Response(JSON.stringify({ stopDate: new Date(stop).toISOString() }), { status: 200 });
    }
    dataRequests.push(code);
    const min = Date.parse(parsed.searchParams.get("time.min") ?? "");
    const max = Date.parse(parsed.searchParams.get("time.max") ?? "");
    return new Response(bgsCsv(min, max), { status: 200 });
  };

  try {
    const ring = await fetchGroundRing(now);
    assert.equal(ring.series.some((series) => series.code === "CMO"), false);
    assert.equal(dataRequests.includes("CMO"), false);
    const failure = ring.failed.find((item) => item.code === "CMO");
    assert.ok(failure);
    assert.equal(failure.kind, "ended");
    assert.equal(failure.message, "Datenende 2026-12-29 17:00 UTC");
    assert.equal(RING_FAILURE_LABELS.ended, "Datenende");
    assert.equal(ring.series.length, 8);
  } finally {
    globalThis.fetch = originalFetch;
    resetRingFetchCache();
  }
});

test("BGS and NRCan failure kinds are classified and the info failure falls back to data", async () => {
  resetRingFetchCache();
  const originalFetch = globalThis.fetch;
  const now = NOW;

  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith("https://www.earthquakescanada.nrcan.gc.ca/")) {
      // FCC02 is missing in the payload; SNK and FCC are complete, YKC02 has only 5 values.
      const payloads = [
        makeMiniSeed("SNK", now, 360, 10_000),
        makeMiniSeed("FCC", now, 360, 9_000),
        makeMiniSeed("YKC02", now, 5, 8_000),
      ];
      return new Response(new Uint8Array(Buffer.concat(payloads)), {
        status: 200,
        headers: { "content-type": "application/vnd.fdsn.mseed" },
      });
    }
    const parsed = new URL(url);
    const id = parsed.searchParams.get("id") ?? "";
    const code = id.split("/")[0].toUpperCase();
    const isInfo = parsed.pathname.endsWith("/info");
    if (code === "NAQ") return new Response(null, { status: 204 });
    if (code === "LYC") return new Response("forbidden", { status: 403 });
    if (code === "ABK") {
      return new Response("Date Time,Field_Vector_0001\n2016-01-01 00:00:00Z,10000\n", {
        status: 200,
      });
    }
    if (code === "SOD") {
      return new Response("Date Time,Field_Vector_0001\n", { status: isInfo ? 404 : 200 });
    }
    if (isInfo) {
      return new Response(JSON.stringify({ stopDate: new Date(now).toISOString() }), { status: 200 });
    }
    const min = Date.parse(parsed.searchParams.get("time.min") ?? "");
    const max = Date.parse(parsed.searchParams.get("time.max") ?? "");
    return new Response(bgsCsv(min, max), { status: 200 });
  };

  try {
    const ring = await fetchGroundRing(now);
    const kindOf = (code: string) => ring.failed.find((item) => item.code === code)?.kind;
    assert.equal(kindOf("NAQ"), "no-data");
    assert.equal(kindOf("LYC"), "temporary");
    assert.equal(kindOf("ABK"), "insufficient");
    assert.equal(kindOf("SOD"), "no-data");
    assert.equal(kindOf("FCC02"), "missing");
    assert.equal(kindOf("YKC02"), "insufficient");
    assert.equal(ring.series.map((series) => series.code).sort().join(","), "CMO,FCC,SNK");
    assert.equal(ring.failed.length, 6);
  } finally {
    globalThis.fetch = originalFetch;
    resetRingFetchCache();
  }
});

test("ring index requires at least three stations", () => {
  assert.equal(RING_MIN_STATIONS, 3);
  const now = NOW;
  const count = 360;
  const makeSeries = (code: string) => ({
    code,
    times: Array.from({ length: count }, (_, i) => now - (count - 1 - i) * MINUTE),
    x: Array.from({ length: count }, () => 10_000),
  });

  const two = analyzeRing([makeSeries("CMO"), makeSeries("FCC")], now);
  assert.equal(two.usedStations.length, 2);
  assert.ok(two.il.every((value) => value === null));
  assert.equal(two.lastValidIndex, -1);

  const three = analyzeRing([makeSeries("CMO"), makeSeries("FCC"), makeSeries("SNK")], now);
  assert.equal(three.usedStations.length, 3);
  assert.ok(three.il.some((value) => value !== null));
  assert.ok(three.lastValidIndex >= 0);
});

test("onset confirmation rejects a single-station outlier but accepts two dropping stations", () => {
  const end = Date.parse("2016-01-01T06:00:00Z");
  const minutes = 360;
  const start = end - (minutes - 1) * MINUTE;
  const dropAt = Math.round((Date.parse("2016-01-01T05:00:00Z") - start) / MINUTE);
  const codes = ["CMO", "YKC02", "FCC", "FCC02", "SNK", "NAQ", "ABK", "LYC", "SOD"];

  const makeSeries = (code: string, dropping: boolean) => ({
    code,
    times: Array.from({ length: minutes }, (_, i) => start + i * MINUTE),
    x: Array.from({ length: minutes }, (_, i) => {
      if (!dropping || i < dropAt) return 10_000;
      const ramp = Math.min(1, (i - dropAt + 1) / 3);
      return 10_000 - 180 * ramp;
    }),
  });

  const single = analyzeRing(
    codes.map((code) => makeSeries(code, code === "CMO")),
    end,
  );
  assert.deepEqual(single.onsets, []);

  const pair = analyzeRing(
    codes.map((code) => makeSeries(code, code === "FCC" || code === "FCC02")),
    end,
  );
  assert.deepEqual(pair.onsets, [Date.parse("2016-01-01T04:59:00Z")]);
});

test("ring gaps and current station count are separated from the 6h analysis window", () => {
  const times = [0, 1, 2, 3, 4].map((i) => i * MINUTE);
  const gaps = ringGapRuns(times, [1, null, null, 2, null]);
  assert.deepEqual(
    gaps.map((gap) => ({
      startIndex: gap.startIndex,
      endIndex: gap.endIndex,
      minutes: gap.minutes,
      startMs: gap.startMs,
      endMs: gap.endMs,
    })),
    [
      { startIndex: 1, endIndex: 2, minutes: 2, startMs: MINUTE, endMs: 2 * MINUTE },
      { startIndex: 4, endIndex: 4, minutes: 1, startMs: 4 * MINUTE, endMs: 4 * MINUTE },
    ],
  );

  const count = 360;
  const now = NOW;
  const seriesTimes = Array.from({ length: count }, (_, i) => now - (count - 1 - i) * MINUTE);
  const cmo = { code: "CMO", times: seriesTimes, x: seriesTimes.map(() => 10_000) };
  const snk = { code: "SNK", times: seriesTimes, x: seriesTimes.map(() => 10_000) };
  const ykc = { code: "YKC02", times: seriesTimes, x: seriesTimes.map(() => 10_000) };
  const fcc = {
    code: "FCC",
    times: seriesTimes,
    x: seriesTimes.map((_, i) => (i < count - 10 ? 10_000 : Number.NaN)),
  };
  const analysis = analyzeRing([cmo, ykc, fcc, snk], now);
  assert.deepEqual(analysis.usedStations.sort(), ["CMO", "FCC", "SNK", "YKC02"]);
  assert.equal(analysis.stationCount[analysis.lastValidIndex], 3);
  assert.deepEqual(ringStationsAt(analysis, ["CMO", "YKC02", "FCC", "SNK"]), ["CMO", "YKC02", "SNK"]);
  assert.deepEqual(
    ringStationsAt(analysis, ["CMO", "YKC02", "FCC", "SNK"], count - 20),
    ["CMO", "YKC02", "FCC", "SNK"],
  );
  assert.equal(ringStationsAt(analysis, ["CMO", "FCC", "SNK"], -1).length, 0);
});

test("live ring adapter and miniSEED parser are PWA-owned, not data-repo core", () => {
  const snapshot = JSON.parse(
    readFileSync(new URL("../data-snapshot.json", import.meta.url), "utf8"),
  ) as {
    core: { pwaPath: string }[];
    pwaData: { pwaPath: string }[];
  };
  const corePaths = snapshot.core.map((entry) => entry.pwaPath);
  assert.ok(corePaths.includes("src/lib/ground-substorm.ts"));
  assert.equal(corePaths.includes("src/lib/ground-ring.ts"), false);
  assert.equal(corePaths.includes("src/lib/miniseed.ts"), false);
  assert.ok(snapshot.pwaData.some((entry) => entry.pwaPath === "public/data/ground-ring-stations.json"));
  const coreSource = readFileSync(new URL("../src/lib/ground-substorm.ts", import.meta.url), "utf8");
  assert.doesNotMatch(coreSource, /parseMiniSeed|earthquakescanada|RING_STATIONS|fetchGroundRing/);
  const adapterSource = readFileSync(new URL("../src/lib/ground-ring.ts", import.meta.url), "utf8");
  assert.doesNotMatch(adapterSource, /64\.874|58\.759|62\.48|-147\.86/);
});
