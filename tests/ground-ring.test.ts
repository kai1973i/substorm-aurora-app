import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  analyzeRing,
  fetchGroundRing,
  RING_MIN_STATIONS,
  RING_STATIONS,
  ringState,
} from "../src/lib/ground-ring.ts";
import { buildMiniSeedRecord } from "./fixtures/miniseed.ts";

const MINUTE = 60_000;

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

test("ground ring uses five BGS stations and NRCan SNK, FCC and YKC02", () => {
  assert.equal(RING_STATIONS.length, 8);
  assert.equal(RING_MIN_STATIONS, 3);
  assert.equal(RING_STATIONS.some((station) => station.code === "YKC"), false);
  assert.equal(RING_STATIONS.filter((station) => station.source === "bgs").length, 5);
  assert.equal(RING_STATIONS.filter((station) => station.source === "nrcan").length, 3);
  assert.deepEqual(
    RING_STATIONS.filter((station) => station.source === "bgs").map((station) => station.code),
    ["CMO", "NAQ", "ABK", "LYC", "SOD"],
  );
  assert.deepEqual(
    RING_STATIONS.filter((station) => station.source === "nrcan").map((station) => station.code),
    ["YKC02", "FCC", "SNK"],
  );

  const ykc = RING_STATIONS.find((station) => station.code === "YKC02");
  assert.ok(ykc);
  assert.equal(ykc.source, "nrcan");
  assert.equal(ykc.latitude, 62.48);
  assert.equal(ykc.longitude, -114.48);
  assert.equal(ykc.geomagLatitude, 68.5);

  const fcc = RING_STATIONS.find((station) => station.code === "FCC");
  assert.ok(fcc);
  assert.equal(fcc.source, "nrcan");
  assert.equal(fcc.latitude, 58.759);
  assert.equal(fcc.longitude, -94.088);
  assert.equal(fcc.geomagLatitude, 67.1);

  const snk = RING_STATIONS.find((station) => station.code === "SNK");
  assert.ok(snk);
  assert.equal(snk.source, "nrcan");
  assert.equal(snk.latitude, 56.5);
  assert.equal(snk.longitude, -79.2);
  assert.equal(snk.geomagLatitude, 65.6);
});

test("fetchGroundRing reads SNK, FCC and YKC02 as miniSEED from NRCan FDSN and keeps BGS stations", async () => {
  const originalFetch = globalThis.fetch;
  const requested: string[] = [];
  const now = Date.parse("2026-12-29T19:00:00Z");
  const nrcanData: Record<string, Buffer> = {
    SNK: makeMiniSeed("SNK", now, 360, 12_000),
    FCC: makeMiniSeed("FCC", now, 360, 10_000),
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
      const lines = ["Date Time,Field_Vector_0001"];
      for (let t = min; t <= max; t += MINUTE) {
        lines.push(`${new Date(t).toISOString().slice(0, 19)}Z,10000`);
      }
      return new Response(lines.join("\n"), { status: 200 });
    }
    throw new Error(`unerwartete URL: ${url}`);
  };

  try {
    const ring = await fetchGroundRing(now);
    assert.deepEqual(ring.failed, []);
    assert.deepEqual(
      ring.series.map((series) => series.code),
      ["CMO", "YKC02", "FCC", "SNK", "NAQ", "ABK", "LYC", "SOD"],
    );
    const snk = ring.series.find((series) => series.code === "SNK");
    const fcc = ring.series.find((series) => series.code === "FCC");
    const ykc = ring.series.find((series) => series.code === "YKC02");
    assert.ok(snk && fcc && ykc);
    for (const series of [snk, fcc, ykc]) {
      assert.equal(series.times.length, 360);
      assert.equal(series.times[series.times.length - 1], now);
    }
    assert.ok(Math.abs(snk.x[snk.x.length - 1] - 12_179.5) < 0.01);
    assert.ok(Math.abs(fcc.x[fcc.x.length - 1] - 10_179.5) < 0.01);
    assert.ok(Math.abs(ykc.x[ykc.x.length - 1] - 8_179.5) < 0.01);

    const nrcanRequests = requested.filter((url) => url.includes("earthquakescanada.nrcan.gc.ca"));
    assert.equal(nrcanRequests.length, 1);
    const parsed = new URL(nrcanRequests[0]);
    assert.equal(parsed.hostname, "www.earthquakescanada.nrcan.gc.ca");
    assert.equal(parsed.pathname, "/fdsnws/dataselect/1/query");
    assert.equal(parsed.searchParams.get("network"), "C2");
    assert.deepEqual(
      (parsed.searchParams.get("station") ?? "").split(",").sort(),
      ["FCC", "SNK", "YKC02"],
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
    assert.deepEqual(analysis.usedStations, ["CMO", "YKC02", "FCC", "SNK", "NAQ", "ABK", "LYC", "SOD"]);
    assert.equal(state.indexTime, now);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fetchGroundRing retries NRCan after 503 and network/CORS failure", async () => {
  const originalFetch = globalThis.fetch;
  const now = Date.parse("2026-12-29T19:00:00Z");
  const nrcanData: Record<string, Buffer> = {
    SNK: makeMiniSeed("SNK", now, 30, 12_100),
    FCC: makeMiniSeed("FCC", now, 30, 10_100),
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
      const lines = ["Date Time,Field_Vector_0001"];
      for (let t = min; t <= max; t += MINUTE) {
        lines.push(`${new Date(t).toISOString().slice(0, 19)}Z,10000`);
      }
      return new Response(lines.join("\n"), { status: 200 });
    }
    throw new Error(`unerwartete URL: ${url}`);
  };

  try {
    const ring = await fetchGroundRing(now);
    assert.equal(nrcanAttempts, 3);
    assert.deepEqual(ring.failed, []);
    for (const code of ["SNK", "FCC", "YKC02"]) {
      const series = ring.series.find((item) => item.code === code);
      assert.ok(series);
      assert.equal(series.times.length, 30);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("ring index requires at least three stations", () => {
  assert.equal(RING_MIN_STATIONS, 3);
  const now = Date.parse("2026-12-29T19:00:00Z");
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

test("live ring adapter and miniSEED parser are PWA-owned, not data-repo core", () => {
  const snapshot = JSON.parse(
    readFileSync(new URL("../data-snapshot.json", import.meta.url), "utf8"),
  ) as { core: { pwaPath: string }[] };
  const corePaths = snapshot.core.map((entry) => entry.pwaPath);
  assert.ok(corePaths.includes("src/lib/ground-substorm.ts"));
  assert.equal(corePaths.includes("src/lib/ground-ring.ts"), false);
  assert.equal(corePaths.includes("src/lib/miniseed.ts"), false);
  const coreSource = readFileSync(new URL("../src/lib/ground-substorm.ts", import.meta.url), "utf8");
  assert.doesNotMatch(coreSource, /parseMiniSeed|earthquakescanada/);
});
