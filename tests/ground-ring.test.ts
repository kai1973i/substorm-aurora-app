import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  analyzeRing,
  fetchGroundRing,
  RING_STATIONS,
  ringState,
} from "../src/lib/ground-ring.ts";
import { buildMiniSeedRecord } from "./fixtures/miniseed.ts";

test("ground ring uses SNK from NRCan instead of FCC", () => {
  assert.equal(RING_STATIONS.length, 7);
  assert.equal(RING_STATIONS.some((station) => station.code === "FCC"), false);
  assert.equal(RING_STATIONS.filter((station) => station.source === "bgs").length, 6);
  const snk = RING_STATIONS.find((station) => station.code === "SNK");
  assert.ok(snk);
  assert.equal(snk.source, "nrcan");
  assert.equal(snk.latitude, 56.5);
  assert.equal(snk.longitude, -79.2);
  assert.equal(snk.geomagLatitude, 65.6);
});

test("fetchGroundRing reads SNK as miniSEED from NRCan FDSN and keeps BGS stations", async () => {
  const originalFetch = globalThis.fetch;
  const requested: string[] = [];
  const now = Date.parse("2026-12-29T19:00:00Z");
  const minute = 60_000;
  const records = Array.from({ length: 360 }, (_, i) =>
    buildMiniSeedRecord({
      startMs: now - (359 - i) * minute,
      values: [12_000 + i * 0.5],
      sequence: String(i + 1).padStart(6, "0"),
    }),
  );
  const snkMiniSeed = Buffer.concat(records);

  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    requested.push(url);
    if (url.startsWith("https://www.earthquakescanada.nrcan.gc.ca/")) {
      return new Response(snkMiniSeed, {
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
      for (let t = min; t <= max; t += minute) {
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
      ["CMO", "YKC", "SNK", "NAQ", "ABK", "LYC", "SOD"],
    );
    const snk = ring.series.find((series) => series.code === "SNK");
    assert.ok(snk);
    assert.equal(snk.times.length, 360);
    assert.equal(snk.times[snk.times.length - 1], now);
    assert.ok(Math.abs(snk.x[snk.x.length - 1] - 12_179.5) < 0.01);

    const nrcanUrl = requested.find((url) => url.includes("earthquakescanada.nrcan.gc.ca"));
    assert.ok(nrcanUrl);
    const parsed = new URL(nrcanUrl);
    assert.equal(parsed.hostname, "www.earthquakescanada.nrcan.gc.ca");
    assert.equal(parsed.pathname, "/fdsnws/dataselect/1/query");
    assert.equal(parsed.searchParams.get("network"), "C2");
    assert.equal(parsed.searchParams.get("station"), "SNK");
    assert.equal(parsed.searchParams.get("location"), "R0");
    assert.equal(parsed.searchParams.get("channel"), "UFX");
    assert.equal(parsed.searchParams.get("starttime"), "2026-12-29T13:01:00Z");
    assert.equal(parsed.searchParams.get("endtime"), "2026-12-29T19:01:00Z");

    const analysis = analyzeRing(ring.series, now);
    const state = ringState(analysis, now);
    assert.deepEqual(analysis.usedStations, ["CMO", "YKC", "SNK", "NAQ", "ABK", "LYC", "SOD"]);
    assert.equal(state.indexTime, now);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fetchGroundRing retries NRCan after 503 and network/CORS failure", async () => {
  const originalFetch = globalThis.fetch;
  const now = Date.parse("2026-12-29T19:00:00Z");
  const minute = 60_000;
  const records = Array.from({ length: 30 }, (_, i) =>
    buildMiniSeedRecord({
      startMs: now - (29 - i) * minute,
      values: [12_100 + i * 0.25],
      sequence: String(i + 1).padStart(6, "0"),
    }),
  );
  const snkMiniSeed = Buffer.concat(records);
  let nrcanAttempts = 0;

  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith("https://www.earthquakescanada.nrcan.gc.ca/")) {
      nrcanAttempts++;
      if (nrcanAttempts === 1) return new Response("unavailable", { status: 503 });
      if (nrcanAttempts === 2) throw new TypeError("Failed to fetch");
      return new Response(snkMiniSeed, {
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
      for (let t = min; t <= max; t += minute) {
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
    const snk = ring.series.find((series) => series.code === "SNK");
    assert.ok(snk);
    assert.equal(snk.times.length, 30);
  } finally {
    globalThis.fetch = originalFetch;
  }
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
