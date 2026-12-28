import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACTIVITY_HISTORY_MAX_GAP_MS,
  activityChartViewFromArchive,
  activityGapReasonText,
  activityHistoryAnchorMs,
  activitySeriesHighlight,
  dailyActivitySummary,
  latestActivityValues,
  showActivityStageLines,
  visibleActivitySeries,
  type ActivityHistorySeries,
} from "../src/lib/activity-history-series.ts";
import {
  ACTIVITY_ARCHIVE_SCHEMA,
  emptyActivityArchive,
  type ActivityArchive,
  type ActivityArchiveRecord,
} from "../src/lib/substorm-activity-archive.ts";
import {
  sourceBackupLabel,
  sourceBackupSummary,
} from "../src/lib/archive-source-label.ts";

const NOW = Date.parse("2026-12-27T06:30:00Z");

function iso(minutesFromNow: number): string {
  return new Date(NOW + minutesFromNow * 60_000).toISOString();
}

function okRecord(
  minutesAgo: number,
  values: [number, number, number, number],
  source = "SOLAR1",
  backup?: { imap?: boolean; ace?: boolean },
): ActivityArchiveRecord {
  return {
    t: iso(-minutesAgo),
    s: "ok",
    src: source,
    ...(backup?.imap ? { imap: true } : {}),
    ...(backup?.ace ? { ace: true } : {}),
    age: 4,
    q: [0.82, 1, 1, 0],
    v: values,
  };
}

function gapRecord(
  minutesAgo: number,
  status: "stale" | "incomplete" | "data_error" | "model_error",
): ActivityArchiveRecord {
  return {
    t: iso(-minutesAgo),
    s: status,
    src: status === "data_error" ? null : "SOLAR1",
    age: status === "stale" ? 25 : null,
    q: status === "incomplete" ? [0.4, 1, 1, 3] : [null, null, null, null],
    v: null,
  };
}

function makeArchive(records: ActivityArchiveRecord[]): ActivityArchive {
  return {
    schema: ACTIVITY_ARCHIVE_SCHEMA,
    updatedAt: records.length > 0 ? records[records.length - 1].t : null,
    retainedDays: 32,
    records: [...records].sort((a, b) => Date.parse(a.t) - Date.parse(b.t)),
  };
}

test("archive chart view keeps 24 h, 7 and 30 day windows and leaves gaps as gaps", () => {
  const archive = makeArchive([
    okRecord(30 * 24 * 60, [10, 11, 12, 13]), // outside 24 h and 7 d, inside 30 d
    okRecord(2 * 24 * 60, [20, 21, 22, 23]), // inside 7 d
    okRecord(120, [30, 31, 32, 33]),
    gapRecord(90, "stale"),
    okRecord(60, [35, 36, 37, 38], "ACE"),
  ]);
  const anchor = activityHistoryAnchorMs(archive, NOW);
  assert.equal(anchor, NOW);

  const day = activityChartViewFromArchive(archive, { days: 1, endMs: anchor });
  assert.equal(day.points.length, 3);
  assert.equal(day.validPoints, 2);
  assert.equal(day.totalPoints, 3);
  assert.equal(day.maxGapMs, ACTIVITY_HISTORY_MAX_GAP_MS);
  assert.deepEqual(
    day.points.map((p) => p.state),
    ["ok", "stale", "ok"],
  );
  // Stale record never carries values.
  assert.deepEqual(day.points[1].values, [null, null, null, null]);

  const week = activityChartViewFromArchive(archive, { days: 7, endMs: anchor });
  assert.equal(week.points.length, 4);
  assert.equal(week.validPoints, 3);

  const month = activityChartViewFromArchive(archive, { days: 30, endMs: anchor });
  assert.equal(month.points.length, 5);
  assert.equal(month.validPoints, 4);
});

test("source segments split when the SWPC source changes and skip missing sources", () => {
  const archive = makeArchive([
    okRecord(90, [10, 11, 12, 13], "SOLAR1"),
    okRecord(75, [10, 11, 12, 13], "SOLAR1"),
    okRecord(60, [14, 15, 16, 17], "ACE"),
    gapRecord(45, "data_error"),
    okRecord(30, [18, 19, 20, 21], "ACE"),
  ]);
  const view = activityChartViewFromArchive(archive, { days: 1, endMs: NOW });
  assert.deepEqual(
    view.sourceSegments.map((s) => s.source),
    ["SOLAR1", "ACE", "ACE"],
  );
  assert.equal(view.sourceSegments[0].fromMs, Date.parse(iso(-90)));
  assert.equal(view.sourceSegments[0].toMs, Date.parse(iso(-75)));
});

test("activity archive keeps IMAP backup markers in points, segments and latest values", () => {
  const archive = makeArchive([
    okRecord(60, [10, 11, 12, 13], "SOLAR1", { imap: true }),
    okRecord(45, [11, 12, 13, 14], "SOLAR1", { imap: true }),
    okRecord(30, [12, 13, 14, 15], "SOLAR1"),
    okRecord(15, [13, 14, 15, 16], "SOLAR1", { imap: true }),
  ]);
  const view = activityChartViewFromArchive(archive, { days: 1, endMs: NOW });
  assert.deepEqual(view.points.map((point) => point.imapBackup), [true, true, false, true]);
  assert.deepEqual(
    view.sourceSegments.map((segment) => [segment.source, segment.imapBackup]),
    [["SOLAR1", true], ["SOLAR1", false], ["SOLAR1", true]],
  );
  const both = visibleActivitySeries([30, 60], "both");
  const latest = latestActivityValues(view, both);
  assert.equal(latest?.imapBackup, true);
  assert.equal(sourceBackupLabel(latest?.source, latest?.imapBackup, latest?.aceBackup), "SOLAR-1 + IMAP-Backup");
  assert.equal(sourceBackupLabel("IMAP", true, false), "IMAP");
  assert.equal(sourceBackupLabel("SOLAR1", true, true), "SOLAR-1 + IMAP-Backup + ACE-Backup");
  assert.equal(sourceBackupLabel("SOLAR1"), "SOLAR-1");
  assert.equal(sourceBackupLabel("ACE"), "ACE");
  assert.equal(
    sourceBackupSummary(view.points),
    "SOLAR-1 + IMAP-Backup (3 Ausgaben) · SOLAR-1",
  );
});

test("series filter respects horizons and variant", () => {
  const keys = (horizons: Array<30 | 60>, variant: "both" | "tweedie15" | "quantile75_full") =>
    visibleActivitySeries(horizons, variant).map((s) => s.key);
  assert.deepEqual(keys([30, 60], "both"), [
    "h30_tweedie15",
    "h30_quantile75_full",
    "h60_tweedie15",
    "h60_quantile75_full",
  ]);
  assert.deepEqual(keys([30, 60], "tweedie15"), ["h30_tweedie15", "h60_tweedie15"]);
  assert.deepEqual(keys([60], "quantile75_full"), ["h60_quantile75_full"]);
  assert.deepEqual(keys([30], "both"), ["h30_tweedie15", "h30_quantile75_full"]);
});

test("ampel stage lines apply only to the H=60 mean", () => {
  assert.equal(showActivityStageLines([30, 60], "both"), true);
  assert.equal(showActivityStageLines([60], "tweedie15"), true);
  assert.equal(showActivityStageLines([30, 60], "quantile75_full"), false);
  assert.equal(showActivityStageLines([30], "both"), false);
  assert.equal(showActivityStageLines([30], "tweedie15"), false);
});

test("highlight, latest values and daily summary use only the visible series", () => {
  const archive = makeArchive([
    okRecord(26 * 60, [10, 20, 30, 40]),
    okRecord(2 * 60, [15, 25, 45, 60]),
    okRecord(60, [20, 30, 55, 70]),
  ]);
  const dayView = activityChartViewFromArchive(archive, { days: 1, endMs: NOW });
  const both = visibleActivitySeries([30, 60], "both");
  const highlight = activitySeriesHighlight(dayView, both);
  assert.equal(highlight.validPoints, 2);
  assert.equal(highlight.totalPoints, 2);
  assert.equal(highlight.max?.value, 70);
  assert.equal(highlight.max?.key, "h60_quantile75_full");

  const meanOnly = visibleActivitySeries([60], "tweedie15");
  const meanHighlight = activitySeriesHighlight(dayView, meanOnly);
  assert.equal(meanHighlight.max?.value, 55);
  assert.equal(meanHighlight.max?.key, "h60_tweedie15");

  const latest = latestActivityValues(dayView, both);
  assert.equal(latest?.t, Date.parse(iso(-60)));
  assert.deepEqual(
    latest?.values.map((v) => [v.key, v.value]),
    [
      ["h30_tweedie15", 20],
      ["h30_quantile75_full", 30],
      ["h60_tweedie15", 55],
      ["h60_quantile75_full", 70],
    ],
  );

  const weekView = activityChartViewFromArchive(archive, { days: 7, endMs: NOW });
  const rows = dailyActivitySummary(weekView, meanOnly as ActivityHistorySeries[]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].records, 1);
  assert.equal(rows[0].means.h60_tweedie15, 30);
  assert.equal(rows[1].records, 2);
  assert.equal(rows[1].means.h60_tweedie15, 50);
  assert.equal(rows[1].means.h30_tweedie15, undefined);
});

test("empty archive, missing records and gap reasons stay explicit", () => {
  const emptyView = activityChartViewFromArchive(emptyActivityArchive(), { days: 1, endMs: NOW });
  assert.equal(emptyView.points.length, 0);
  assert.equal(emptyView.validPoints, 0);
  assert.equal(latestActivityValues(emptyView, visibleActivitySeries([30, 60], "both")), null);

  const archive = makeArchive([
    gapRecord(60, "stale"),
    gapRecord(45, "incomplete"),
    gapRecord(30, "data_error"),
    gapRecord(15, "model_error"),
  ]);
  const view = activityChartViewFromArchive(archive, { days: 1, endMs: NOW });
  assert.equal(view.totalPoints, 4);
  assert.equal(view.validPoints, 0);
  assert.match(activityGapReasonText(view.points[0]), /Datenalter 25 min/);
  assert.match(activityGapReasonText(view.points[1]), /Rohabdeckung 40 %/);
  assert.match(activityGapReasonText(view.points[2]), /Keine Live-Daten/);
  assert.match(activityGapReasonText(view.points[3]), /Modell konnte nicht geladen/);

  // Future records beyond the anchor are outside the window.
  const future = activityChartViewFromArchive(makeArchive([okRecord(-10, [1, 2, 3, 4])]), {
    days: 1,
    endMs: NOW,
  });
  assert.equal(future.totalPoints, 0);
});
