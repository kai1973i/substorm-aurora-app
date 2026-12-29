import test from "node:test";
import assert from "node:assert/strict";
import { parseMiniSeed } from "../src/lib/miniseed.ts";
import { buildMiniSeedRecord } from "./fixtures/miniseed.ts";

test("miniSEED parses NRCan float32 records with blockette 1000", () => {
  const start = Date.UTC(2026, 11, 29, 18, 55, 0);
  const sampleValues = [11914.76953125, 11898.1298828125, 11871.400390625];
  const records = sampleValues.map((value, index) =>
    buildMiniSeedRecord({
      startMs: start + index * 60_000,
      values: [value],
      encoding: 4,
      sequence: String(index + 1).padStart(6, "0"),
    }),
  );
  const traces = parseMiniSeed(Buffer.concat(records));
  assert.equal(traces.length, 1);
  const trace = traces[0];
  assert.deepEqual(
    [trace.network, trace.station, trace.location, trace.channel],
    ["C2", "SNK", "R0", "UFX"],
  );
  assert.equal(trace.times.length, 3);
  assert.deepEqual(trace.times, [start, start + 60_000, start + 120_000]);
  assert.ok(Math.abs(trace.values[0] - sampleValues[0]) < 0.01);
  assert.ok(Math.abs(trace.values[1] - sampleValues[1]) < 0.01);
  assert.ok(Math.abs(trace.values[2] - sampleValues[2]) < 0.01);
});

test("miniSEED handles multiple samples per record and little-endian int32", () => {
  const start = Date.UTC(2026, 0, 2, 3, 4, 0);
  const record = buildMiniSeedRecord({
    startMs: start,
    values: [10, -20, 30],
    encoding: 3,
    bigEndian: false,
  });
  const traces = parseMiniSeed(record);
  assert.equal(traces.length, 1);
  assert.deepEqual(traces[0].values, [10, -20, 30]);
  assert.deepEqual(traces[0].times, [start, start + 60_000, start + 120_000]);
});

test("miniSEED supports int16, int24 and float64 encodings", () => {
  const start = Date.UTC(2026, 4, 10, 12, 0, 0);
  for (const encoding of [1, 2, 5] as const) {
    const values = encoding === 5 ? [1234.5, -0.25] : [120, -45];
    const record = buildMiniSeedRecord({ startMs: start, values, encoding });
    const valuesOut = parseMiniSeed(record)[0]?.values ?? [];
    assert.equal(valuesOut.length, values.length);
    values.forEach((value, i) => assert.ok(Math.abs(valuesOut[i] - value) < 1e-6));
  }
});

test("miniSEED rejects truncated records and unsupported encodings", () => {
  const record = buildMiniSeedRecord({ startMs: Date.UTC(2026, 0, 1), values: [1] });
  assert.throws(() => parseMiniSeed(record.subarray(0, 60)), /unvollständig/);
  const unsupported = Buffer.from(record);
  unsupported[52] = 11;
  assert.throws(() => parseMiniSeed(unsupported), /Kodierung 11/);
});
