import test from "node:test";
import assert from "node:assert/strict";
import {
  ACTIVITY_ARCHIVE_SCHEMA,
  appendActivityArchive,
  buildActivityArchiveRecord,
  emptyActivityArchive,
  mergeActivityArchives,
  parseActivityArchive,
  serializeActivityArchive,
  type ActivityArchiveRecord,
} from "../src/lib/substorm-activity-archive.ts";
import {
  ACTIVITY_TEST_START_MS,
  ACTIVITY_VERIFICATION_SCHEMA,
  emptyActivityVerification,
  evaluateActivityArchive,
  evaluableActivityRecords,
  parseActivityVerification,
} from "../src/lib/substorm-activity-verification.ts";
import type { ActivityForecastStatus } from "../src/lib/substorm-activity.ts";
import {
  activityVerificationWatch,
  buildActivityWatch,
} from "../src/lib/substorm-activity-watch.ts";

function record(iso: string, values: [number, number, number, number]): ActivityArchiveRecord {
  return { t: iso, s: "ok", src: "SOLAR1", age: 5, q: [1, 1, 1, 0], v: values };
}

test("activity archive builds, round-trips, deduplicates and prunes records", () => {
  const status = {
    status: "ok",
    issueMs: Date.parse("2026-10-31T20:55:00Z"),
    source: "SOLAR1",
    dataAgeMinutes: 4,
    quality: {
      rawCoverage120: 0.9125,
      imfValidFrac120: 0.995,
      plasmaValidFrac120: 0.995,
      tailGapMinutes: 1,
    },
    predictions: {
      30: {
        tweedie15: { raw: 1, valueNt: 12.345 },
        quantile75_full: { raw: 15.678, valueNt: 15.678 },
      },
      60: {
        tweedie15: { raw: 2, valueNt: 20.111 },
        quantile75_full: { raw: 24.222, valueNt: 24.222 },
      },
    },
  } as unknown as ActivityForecastStatus;
  const built = buildActivityArchiveRecord(status, Date.parse("2026-10-31T20:56:00Z"));
  assert.equal(built.t, "2026-10-31T20:55:00.000Z");
  assert.deepEqual(built.v, [12.35, 15.68, 20.11, 24.22]);
  assert.equal(built.s, "ok");

  const backupBuilt = buildActivityArchiveRecord(
    { ...status, imapBackupUsed: true },
    Date.parse("2026-10-31T20:56:00Z"),
  );
  assert.equal(backupBuilt.imap, true);
  assert.equal(backupBuilt.ace, undefined);
  const backupRoundTrip = parseActivityArchive(
    serializeActivityArchive({
      schema: ACTIVITY_ARCHIVE_SCHEMA,
      updatedAt: backupBuilt.t,
      retainedDays: 32,
      records: [backupBuilt],
    }),
  );
  assert.deepEqual(backupRoundTrip.records[0], backupBuilt);
  assert.throws(
    () =>
      parseActivityArchive({
        schema: ACTIVITY_ARCHIVE_SCHEMA,
        records: [{ ...backupBuilt, imap: "ja" }],
      }),
    /IMAP-Backup-Kennzeichen/,
  );

  const now = Date.parse("2026-10-31T21:00:00Z");
  let archive = emptyActivityArchive();
  const first = appendActivityArchive(archive, built, { nowMs: now, retainDays: 32 });
  assert.equal(first.changed, true);
  assert.equal(first.added, true);
  archive = first.archive;
  const duplicate = appendActivityArchive(archive, built, { nowMs: now, retainDays: 32 });
  assert.equal(duplicate.changed, false);
  assert.equal(parseActivityArchive(serializeActivityArchive(archive)).records.length, 1);

  const old = record("2025-01-01T00:00:00.000Z", [1, 2, 3, 4]);
  const withOld = appendActivityArchive(archive, old, { nowMs: now, retainDays: 32 });
  assert.equal(withOld.archive.records.length, 1, "old record outside retention is pruned");
  assert.equal(withOld.archive.schema, ACTIVITY_ARCHIVE_SCHEMA);
  assert.throws(() => parseActivityArchive('{"schema":"wrong","records":[]}'), /schema/);
});

test("activity archive merge keeps newer remote records and never drops the local issued record", () => {
  const now = Date.parse("2026-10-31T21:15:00Z");
  const local = {
    schema: ACTIVITY_ARCHIVE_SCHEMA,
    updatedAt: new Date(now).toISOString(),
    retainedDays: 32,
    records: [
      record("2026-10-31T20:55:00.000Z", [10, 11, 12, 13]),
      record("2026-10-31T21:10:00.000Z", [20, 21, 22, 23]),
    ],
  };
  const remote = {
    schema: ACTIVITY_ARCHIVE_SCHEMA,
    updatedAt: new Date(now).toISOString(),
    retainedDays: 32,
    records: [
      { ...record("2026-10-31T20:55:00.000Z", [0, 0, 0, 0]), s: "stale" as const, v: null },
      record("2026-10-31T21:10:00.000Z", [20, 21, 22, 23]),
      record("2026-10-31T21:25:00.000Z", [30, 31, 32, 33]),
    ],
  };
  const merged = mergeActivityArchives(local, remote, { nowMs: now, retainDays: 32 });
  assert.equal(merged.changed, true);
  assert.equal(merged.added, true);
  assert.deepEqual(
    merged.archive.records.map((r) => r.t),
    ["2026-10-31T20:55:00.000Z", "2026-10-31T21:10:00.000Z", "2026-10-31T21:25:00.000Z"],
  );
  assert.equal(merged.archive.records[0].s, "ok", "local ok record replaces remote non-ok record");
  assert.deepEqual(merged.archive.records[2].v, [30, 31, 32, 33], "remote record added during push conflict is kept");
  const again = mergeActivityArchives(merged.archive, remote, { nowMs: now, retainDays: 32 });
  assert.equal(again.changed, false);
});

test("activity verification excludes the locked test window before using AL", () => {
  const inTest = record("2026-11-01T00:00:00.000Z", [100, 100, 100, 100]);
  assert.deepEqual(evaluableActivityRecords([inTest], 30), []);
  const beforeTest = record("2026-10-31T20:55:00.000Z", [100, 100, 100, 100]);
  assert.equal(evaluableActivityRecords([beforeTest], 60).length, 1);
  assert.ok(ACTIVITY_TEST_START_MS > Date.parse(beforeTest.t));

  const verification = evaluateActivityArchive({
    records: [inTest],
    alByMinute: new Map(),
    generatedAt: "2026-12-27T00:00:00Z",
  });
  assert.equal(verification.status, "test_locked");
  assert.equal(verification.metrics, null);
  assert.equal(verification.schema, ACTIVITY_VERIFICATION_SCHEMA);
  assert.equal(parseActivityVerification(JSON.stringify(verification)).status, "test_locked");
});

test("activity verification computes |AL| target metrics and AE context outside the test window", () => {
  const t = Date.parse("2025-06-01T12:00:00Z");
  const records = [record(new Date(t).toISOString(), [100, 90, 140, 120])];
  const al = new Map<number, number>();
  const ae = new Map<number, number>();
  for (let i = 0; i < 5; i++) {
    al.set(t + 60 * 60_000 + i * 60_000, -200);
    ae.set(t + 60 * 60_000 + i * 60_000, 400);
  }
  const verification = evaluateActivityArchive({
    records,
    alByMinute: al,
    aeByMinute: ae,
    generatedAt: "2025-06-02T00:00:00Z",
  });
  assert.equal(verification.status, "ok");
  assert.equal(verification.aeMeanNt, 400);
  const h60 = verification.metrics?.["60"]?.h60_tweedie15;
  assert.ok(h60?.all);
  assert.equal(h60.all.n, 1);
  assert.equal(h60.all.obs_mean_nt, 200);
  assert.equal(h60.all.bias_nt, -60);
  assert.equal(h60.all.bias_fraction, -0.3);
  assert.equal(h60.all.mae_nt, 60);
  const h30 = verification.metrics?.["30"]?.h30_tweedie15;
  assert.equal(h30?.all, null, "30-minute target has no AL rows at its window");
  assert.equal(emptyActivityVerification({
    generatedAt: "2026-12-27T00:00:00Z",
    status: "omni_unavailable",
    description: "x",
    error: "y",
  }).status, "omni_unavailable");
});

test("activity watch flags gate reserve, backup source and archive drift without changing values", () => {
  const calm = buildActivityWatch({
    source: "SOLAR1",
    fallbackUsed: false,
    quality: {
      issueMs: 0, lastEarthMinuteMs: 0, tailGapMinutes: 0, rawRowsIn120minWindow: 110,
      rawCoverage120: 0.92, imfValidFrac120: 0.99, plasmaValidFrac120: 0.99,
      imfFilledFrac120: 0.01, plasmaFilledFrac120: 0.01, newellCov120: 0.99, vbsCov120: 0.99,
    },
  });
  assert.equal(calm.level, "ok");
  const nearGate = buildActivityWatch({
    source: "ACE",
    fallbackUsed: true,
    quality: {
      issueMs: 0, lastEarthMinuteMs: 0, tailGapMinutes: 3, rawRowsIn120minWindow: 66,
      rawCoverage120: 0.55, imfValidFrac120: 0.7, plasmaValidFrac120: 0.9,
      imfFilledFrac120: 0.2, plasmaFilledFrac120: 0.02, newellCov120: 0.7, vbsCov120: 0.9,
    },
  });
  assert.equal(nearGate.level, "watch");
  assert.ok(nearGate.flags.some((f) => f.includes("Rohabdeckung")));
  assert.ok(nearGate.flags.some((f) => f.includes("Backup-Quelle ACE")));
  assert.ok(nearGate.flags.some((f) => f.includes("Randlücke 3 min")));
  const drift = activityVerificationWatch({
    schema: "activity-verification/1",
    generatedAt: "2026-12-27T00:00:00Z",
    status: "ok",
    description: "x",
    error: null,
    archive: null,
    testWindow: { start: "", end: "", locked: true },
    evaluatedPeriodUtc: null,
    aeMeanNt: null,
    metrics: {
      "60": {
        h60_tweedie15: {
          all: {
            n: 100, obs_mean_nt: 150, pred_mean_nt: 160, bias_nt: 10, bias_fraction: 0.07,
            mae_nt: 70, rmse_nt: 110, pearson_r: 0.7, top_decile_n: 10,
            top_decile_bias_nt: 0, top_decile_bias_fraction: 0,
          },
          last7d: {
            n: 20, obs_mean_nt: 150, pred_mean_nt: 200, bias_nt: 50, bias_fraction: 0.33,
            mae_nt: 80, rmse_nt: 150, pearson_r: 0.6, top_decile_n: 2,
            top_decile_bias_nt: 0, top_decile_bias_fraction: 0,
          },
        },
      },
    },
  });
  assert.equal(drift.level, "watch");
  assert.ok(drift.flags.some((f) => f.includes("Archiv-Bias letzte 7 Tage (H=60 Mittel): +33 %")));
  assert.ok(drift.flags.some((f) => f.includes("Archiv-RMSE letzte 7 Tage (H=60 Mittel)")));
  assert.ok(drift.flags.every((f) => !f.includes("h60_")));
});
