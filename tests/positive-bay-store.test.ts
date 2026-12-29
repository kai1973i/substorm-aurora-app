import test from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_POSITIVE_BAY_STORED,
  mergePositiveBayHistory,
  needsPositiveBayHistoryBackfill,
  parsePositiveBayStored,
  serializePositiveBayStored,
  trimPositiveBayHistory,
  type PositiveBayHistoryEvent,
  type PositiveBaySnapshot,
} from "../src/lib/positive-bay-store.ts";

const MIN = 60_000;
const DAY = 86_400_000;

function event(time: number, peakNt = 18): PositiveBayHistoryEvent {
  return { time, peakNt, strongStations: 2, nightStations: 3 };
}

test("stored history keeps 7 days, drops duplicates and sorts oldest first", () => {
  const now = Date.parse("2026-06-10T12:00:00Z");
  const events = [
    event(now - 8 * DAY, 99),
    event(now - 7 * DAY + MIN, 17),
    event(now - 2 * DAY, 20),
    event(now - 2 * DAY, 25),
    event(now - 10 * MIN, 21),
  ];
  const merged = mergePositiveBayHistory([], events, now);
  assert.deepEqual(
    merged.map((e) => [e.time, e.peakNt]),
    [
      [now - 7 * DAY + MIN, 17],
      [now - 2 * DAY, 25],
      [now - 10 * MIN, 21],
    ],
  );
  // Existing events stay and new ones merge.
  const later = mergePositiveBayHistory(merged, [event(now - 5 * MIN, 19)], now);
  assert.equal(later.length, 4);
  assert.equal(later[later.length - 1].time, now - 5 * MIN);
});

test("trim rejects future events and non-finite times", () => {
  const now = Date.parse("2026-06-10T12:00:00Z");
  const trimmed = trimPositiveBayHistory(
    [event(now + 5 * MIN), event(Number.NaN), event(now - MIN)],
    now,
  );
  assert.deepEqual(trimmed.map((e) => e.time), [now - MIN]);
});

test("parse and serialize keep events and the cached 24 h snapshot", () => {
  const now = Date.parse("2026-06-10T12:00:00Z");
  const snapshot: PositiveBaySnapshot = {
    savedAt: now,
    fetchedAt: new Date(now).toISOString(),
    indexNow: 13.5,
    indexTime: now - MIN,
    peakStation: "NGK",
    stationCountNow: 2,
    strongStationCountNow: 0,
    elevated: false,
    active: false,
    lastEvent: now - 30 * MIN,
    eventAgeMinutes: 29,
    chartTimes: [now - 2 * MIN, now - MIN],
    chartIndex: [10, 13.5],
    analysisStartMs: now - 26 * 60 * MIN,
    analysisEndMs: now - MIN,
  };
  const stored = {
    version: 1 as const,
    events: [event(now - 30 * MIN)],
    snapshot,
    historyFrom: now - 7 * DAY - 3 * 60 * MIN,
    historyTo: now - MIN,
  };
  const round = parsePositiveBayStored(serializePositiveBayStored(stored));
  assert.deepEqual(round.events, stored.events);
  assert.deepEqual(round.snapshot, snapshot);
  assert.equal(round.historyFrom, stored.historyFrom);
  assert.equal(round.historyTo, stored.historyTo);

  assert.deepEqual(parsePositiveBayStored(null), EMPTY_POSITIVE_BAY_STORED);
  assert.deepEqual(parsePositiveBayStored("{broken"), EMPTY_POSITIVE_BAY_STORED);
  assert.deepEqual(parsePositiveBayStored(JSON.stringify({ version: 2 })), EMPTY_POSITIVE_BAY_STORED);
  const badSnapshot = parsePositiveBayStored(
    JSON.stringify({
      version: 1,
      events: "nope",
      snapshot: { savedAt: now, chartTimes: [1, 2], chartIndex: [1] },
    }),
  );
  assert.deepEqual(badSnapshot.events, []);
  assert.equal(badSnapshot.snapshot, null);
  const partialEvent = parsePositiveBayStored(
    JSON.stringify({ version: 1, events: [{ time: 123, peakNt: 20 }, { time: "x" }], snapshot: null }),
  );
  assert.deepEqual(partialEvent.events, [
    { time: 123, peakNt: 20, strongStations: 0, nightStations: 0 },
  ]);
  assert.equal(partialEvent.historyFrom, null);
  assert.equal(partialEvent.historyTo, null);
});

test("history backfill is needed without coverage, for a short range or after a gap", () => {
  const now = Date.parse("2026-06-10T12:00:00Z");
  const recentCoverMs = 26 * 60 * MIN;
  const fullFrom = now - 7 * DAY - 3 * 60 * MIN;
  // New browser or stored data from before coverage was tracked.
  assert.equal(needsPositiveBayHistoryBackfill({ historyFrom: null, historyTo: null }, now, recentCoverMs), true);
  assert.equal(needsPositiveBayHistoryBackfill({}, now, recentCoverMs), true);
  // Full coverage, recent end updated by a normal load.
  assert.equal(
    needsPositiveBayHistoryBackfill({ historyFrom: fullFrom, historyTo: now - 2 * MIN }, now, recentCoverMs),
    false,
  );
  // Stored history starts inside the rolling 7-day window.
  assert.equal(
    needsPositiveBayHistoryBackfill({ historyFrom: now - 6 * DAY, historyTo: now }, now, recentCoverMs),
    true,
  );
  // App was closed longer than the recent window covers.
  assert.equal(
    needsPositiveBayHistoryBackfill(
      { historyFrom: fullFrom, historyTo: now - 27 * 60 * MIN },
      now,
      recentCoverMs,
    ),
    true,
  );
  // Corrupt range.
  assert.equal(
    needsPositiveBayHistoryBackfill({ historyFrom: now, historyTo: now - DAY }, now, recentCoverMs),
    true,
  );
});
