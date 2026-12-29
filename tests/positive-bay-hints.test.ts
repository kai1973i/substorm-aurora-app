import test from "node:test";
import assert from "node:assert/strict";
import {
  buildGroundHints,
  buildOnsetForecastHints,
  positiveBayDayWindowMinutes,
} from "../src/lib/positive-bay-hints.ts";
import type { OnsetArchiveRecord } from "../src/lib/substorm-onset-archive.ts";

function record(
  t: string,
  s: OnsetArchiveRecord["s"],
  p: (number | null)[] | null,
): OnsetArchiveRecord {
  return { t, s, src: "SOLAR1", age: 1, q: [null, null, null, null], p };
}

test("day window starts 180 minutes before UTC midnight and ends at the current minute", () => {
  const midnight = Date.parse("2026-12-29T00:00:00Z");
  assert.equal(positiveBayDayWindowMinutes(midnight), 181);
  assert.equal(positiveBayDayWindowMinutes(midnight + 12 * 60 * 60_000), 901);
  const beforeMidnight = Date.parse("2026-12-28T23:59:30Z");
  assert.equal(positiveBayDayWindowMinutes(beforeMidnight), 1620);
});

test("onset forecast hint needs an ok archive record at or above its threshold", () => {
  const thresholds = [0.2, 0.2, 0.2, 0.2, 0.2, 0.2];
  const records: OnsetArchiveRecord[] = [
    record("2026-12-29T10:15:00Z", "ok", [0.1, 0.25, 0.1, 0.1, 0.1, 0.1]),
    record("2026-12-29T10:30:00Z", "ok", [0.1, 0.1, 0.1, 0.1, 0.1, 0.1]),
    record("2026-12-29T10:45:00Z", "stale", [0.9, 0.9, 0.9, 0.9, 0.9, 0.9]),
    record("2026-12-29T11:00:00Z", "ok", null),
    record("2026-12-29T11:15:00Z", "ok", [null, null, null, null, null, 0.65]),
  ];
  const hints = buildOnsetForecastHints(records, thresholds);
  assert.equal(hints.length, 2);
  assert.deepEqual(hints.map((h) => [h.kind, h.time]), [
    ["onset", Date.parse("2026-12-29T10:15:00Z")],
    ["onset", Date.parse("2026-12-29T11:15:00Z")],
  ]);
  assert.equal(hints[0].detail, "LightGBM 30 min 25 %");
  assert.equal(hints[1].detail, "XGBoost 60 min 65 %");
  // The threshold is inclusive.
  assert.equal(buildOnsetForecastHints([record("2026-12-29T12:00:00Z", "ok", [0.2, 0, 0, 0, 0, 0])], thresholds).length, 1);
});

test("ground hints use the onset time, deduplicate and sort", () => {
  const hints = buildGroundHints([300, 100, 300, 200]);
  assert.deepEqual(hints, [
    { time: 100, kind: "ground" },
    { time: 200, kind: "ground" },
    { time: 300, kind: "ground" },
  ]);
});
