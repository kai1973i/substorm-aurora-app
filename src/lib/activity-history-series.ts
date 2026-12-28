/**
 * Pure series logic for the archive-only activity history in "Daten & Modelle".
 *
 * Converts `activity_history.json` records into a chart view for 24 h, 7 and 30 days.
 * Lücken bleiben Lücken: only records with status ok carry values; no interpolation and
 * no recalculation. H=60 mean is the stage value (with hinge tail map); stage lines
 * (200/300/500 nT) apply only to that series, never to H=30 or the upper quartile.
 */
import { ONSET_MAX_DATA_AGE_MINUTES } from "./substorm-onset.ts";
import {
  ACTIVITY_ARCHIVE_SERIES,
  ACTIVITY_ARCHIVE_STEP_MINUTES,
  type ActivityArchive,
  type ActivityArchiveQualityTuple,
  type ActivityArchiveRecord,
  type ActivityArchiveStatusKind,
  type ActivityArchiveValueTuple,
} from "./substorm-activity-archive.ts";

export const ACTIVITY_HISTORY_WINDOWS = [1, 7, 30] as const;
export type ActivityHistoryDays = (typeof ACTIVITY_HISTORY_WINDOWS)[number];
export const ACTIVITY_HISTORY_MAX_GAP_MS = 45 * 60_000;
export const ACTIVITY_HISTORY_STEP_MINUTES = ACTIVITY_ARCHIVE_STEP_MINUTES;

export type ActivityHistoryHorizon = 30 | 60;
export type ActivitySeriesVariant = "both" | "tweedie15" | "quantile75_full";
export type ActivityHistorySeries = (typeof ACTIVITY_ARCHIVE_SERIES)[number];
export type ActivitySeriesKey = ActivityHistorySeries["key"];

export const ACTIVITY_HISTORY_HORIZON_COLORS: Record<ActivityHistoryHorizon, string> = {
  30: "var(--accent)",
  60: "var(--violet)",
};

export const ACTIVITY_HISTORY_STAGE_LINES = [
  { nt: 200, stage: "yellow" as const },
  { nt: 300, stage: "orange" as const },
  { nt: 500, stage: "red" as const },
];

export interface ActivitySeriesPointQuality {
  rawCoverage120: number | null;
  imfValidFrac120: number | null;
  plasmaValidFrac120: number | null;
  tailGapMinutes: number | null;
}

export interface ActivitySeriesPoint {
  t: number;
  state: ActivityArchiveStatusKind;
  values: ActivityArchiveValueTuple;
  quality: ActivitySeriesPointQuality | null;
  source: string | null;
  /** True when IMAP supplied input values at this issue time (backup). */
  imapBackup: boolean;
  /** True when ACE supplied input values at this issue time (last backup). */
  aceBackup: boolean;
  dataAgeMinutes: number | null;
}

export interface ActivitySourceSegment {
  fromMs: number;
  toMs: number;
  source: string;
  imapBackup: boolean;
  aceBackup: boolean;
}

export interface ActivityChartView {
  mode: "archive";
  fromMs: number;
  toMs: number;
  points: ActivitySeriesPoint[];
  validPoints: number;
  totalPoints: number;
  maxGapMs: number;
  stepMinutes: number;
  sourceSegments: ActivitySourceSegment[];
}

const NULL_VALUES: ActivityArchiveValueTuple = [null, null, null, null];

function qualityFromTuple(q: ActivityArchiveQualityTuple): ActivitySeriesPointQuality | null {
  if (q.every((value) => value === null)) return null;
  return {
    rawCoverage120: q[0],
    imfValidFrac120: q[1],
    plasmaValidFrac120: q[2],
    tailGapMinutes: q[3],
  };
}

export function pointFromActivityArchiveRecord(record: ActivityArchiveRecord): ActivitySeriesPoint {
  const values: ActivityArchiveValueTuple =
    record.s === "ok" && record.v !== null ? [...record.v] as ActivityArchiveValueTuple : [...NULL_VALUES] as ActivityArchiveValueTuple;
  return {
    t: Date.parse(record.t),
    state: record.s,
    values,
    quality: qualityFromTuple(record.q),
    source: record.src,
    imapBackup: record.imap === true,
    aceBackup: record.ace === true,
    dataAgeMinutes: record.age,
  };
}

/** Archive window anchored at `endMs` (rounded down to the minute). */
export function activityHistoryAnchorMs(archive: ActivityArchive, nowMs: number): number {
  const last = archive.records[archive.records.length - 1];
  const lastMs = last ? Date.parse(last.t) : Number.NaN;
  const base = Number.isFinite(lastMs) && Number.isFinite(nowMs) ? Math.max(lastMs, nowMs) : Number.isFinite(nowMs) ? nowMs : lastMs;
  return Number.isFinite(base) ? Math.floor(base / 60_000) * 60_000 : Date.now();
}

function buildSourceSegments(points: readonly ActivitySeriesPoint[]): ActivitySourceSegment[] {
  const segments: ActivitySourceSegment[] = [];
  let current: ActivitySourceSegment | null = null;
  for (let i = 0; i < points.length; i++) {
    const point = points[i];
    const source = point.source;
    if (!source) {
      current = null;
      continue;
    }
    if (
      current &&
      current.source === source &&
      current.imapBackup === point.imapBackup &&
      current.aceBackup === point.aceBackup
    ) {
      current.toMs = point.t;
      continue;
    }
    const next = points[i + 1];
    const endMs = next ? next.t : point.t + ACTIVITY_HISTORY_STEP_MINUTES * 60_000;
    current = {
      fromMs: point.t,
      toMs: endMs,
      source,
      imapBackup: point.imapBackup,
      aceBackup: point.aceBackup,
    };
    segments.push(current);
  }
  return segments;
}

/** Build a chart window of the last `days` days from archived issued activity values. */
export function activityChartViewFromArchive(
  archive: ActivityArchive,
  options: { days: ActivityHistoryDays; endMs: number },
): ActivityChartView {
  const fromMs = options.endMs - options.days * 86_400_000;
  const toMs = options.endMs;
  const points: ActivitySeriesPoint[] = [];
  for (const record of archive.records) {
    const t = Date.parse(record.t);
    if (!Number.isFinite(t) || t < fromMs || t > toMs) continue;
    points.push(pointFromActivityArchiveRecord(record));
  }
  const validPoints = points.filter(
    (point) => point.state === "ok" && point.values.some((value) => value !== null && Number.isFinite(value)),
  ).length;
  return {
    mode: "archive",
    fromMs,
    toMs,
    points,
    validPoints,
    totalPoints: points.length,
    maxGapMs: ACTIVITY_HISTORY_MAX_GAP_MS,
    stepMinutes: ACTIVITY_HISTORY_STEP_MINUTES,
    sourceSegments: buildSourceSegments(points),
  };
}

/** Series visible for the chosen horizons and variant filter. */
export function visibleActivitySeries(
  horizons: readonly ActivityHistoryHorizon[],
  variant: ActivitySeriesVariant,
): ActivityHistorySeries[] {
  const active = new Set<number>(horizons);
  return ACTIVITY_ARCHIVE_SERIES.filter(
    (series) =>
      active.has(series.horizon) && (variant === "both" || series.model === variant),
  );
}

/** Stage lines apply only to the H=60 mean (tweedie15), not to H=30 or the upper quartile. */
export function showActivityStageLines(
  horizons: readonly ActivityHistoryHorizon[],
  variant: ActivitySeriesVariant,
): boolean {
  return horizons.includes(60) && (variant === "both" || variant === "tweedie15");
}

export function activitySeriesValue(
  point: ActivitySeriesPoint,
  series: ActivityHistorySeries,
): number | null {
  if (point.state !== "ok") return null;
  const value = point.values[series.index];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** German explanation for a record without a valid issued value. */
export function activityGapReasonText(point: ActivitySeriesPoint): string {
  if (point.state === "ok") return "";
  if (point.state === "stale") {
    return point.dataAgeMinutes !== null
      ? `SWPC-Daten veraltet: Datenalter ${point.dataAgeMinutes} min (Grenze ${ONSET_MAX_DATA_AGE_MINUTES} min).`
      : `SWPC-Daten veraltet (Grenze ${ONSET_MAX_DATA_AGE_MINUTES} min).`;
  }
  if (point.state === "data_error") return "Keine Live-Daten der aktiven SWPC-Quelle.";
  if (point.state === "model_error") return "Modell konnte nicht geladen werden.";
  const q = point.quality;
  if (!q) return "Eingaben unvollständig.";
  const parts: string[] = [];
  if (q.rawCoverage120 !== null && q.rawCoverage120 < 0.5) {
    parts.push(`Rohabdeckung ${(q.rawCoverage120 * 100).toLocaleString("de-DE", { maximumFractionDigits: 1 })} % (< 50 %)`);
  }
  if (q.imfValidFrac120 !== null && q.imfValidFrac120 < 0.5) {
    parts.push(`IMF gültig ${(q.imfValidFrac120 * 100).toLocaleString("de-DE", { maximumFractionDigits: 1 })} % (< 50 %)`);
  }
  if (q.plasmaValidFrac120 !== null && q.plasmaValidFrac120 < 0.5) {
    parts.push(`Plasma gültig ${(q.plasmaValidFrac120 * 100).toLocaleString("de-DE", { maximumFractionDigits: 1 })} % (< 50 %)`);
  }
  if (q.tailGapMinutes !== null && q.tailGapMinutes > ONSET_MAX_DATA_AGE_MINUTES) {
    parts.push(`Randlücke ${q.tailGapMinutes} min (> ${ONSET_MAX_DATA_AGE_MINUTES} min)`);
  }
  return parts.length > 0
    ? `Eingaben unvollständig: ${parts.join(" · ")}.`
    : "Eingaben unvollständig.";
}

export interface ActivityHistoryHighlight {
  validPoints: number;
  totalPoints: number;
  max: {
    value: number;
    t: number;
    key: ActivitySeriesKey;
    horizon: ActivityHistoryHorizon;
  } | null;
}

/** Highest visible value and visible valid point count for the selected series. */
export function activitySeriesHighlight(
  view: ActivityChartView,
  series: readonly ActivityHistorySeries[],
): ActivityHistoryHighlight {
  let validPoints = 0;
  let max: ActivityHistoryHighlight["max"] = null;
  for (const point of view.points) {
    let any = false;
    for (const item of series) {
      const value = activitySeriesValue(point, item);
      if (value === null) continue;
      any = true;
      if (max === null || value > max.value || (value === max.value && point.t < max.t)) {
        max = { value, t: point.t, key: item.key, horizon: item.horizon as ActivityHistoryHorizon };
      }
    }
    if (any) validPoints++;
  }
  return { validPoints, totalPoints: view.points.length, max };
}

export interface ActivityLatestValue {
  key: ActivitySeriesKey;
  label: string;
  value: number | null;
}

/** Latest valid record in the view with the visible series values. */
export function latestActivityValues(
  view: ActivityChartView,
  series: readonly ActivityHistorySeries[],
): {
  t: number;
  values: ActivityLatestValue[];
  source: string | null;
  imapBackup: boolean;
  aceBackup: boolean;
} | null {
  for (let i = view.points.length - 1; i >= 0; i--) {
    const point = view.points[i];
    if (point.state !== "ok") continue;
    const values = series.map((item) => ({
      key: item.key,
      label: item.label,
      value: activitySeriesValue(point, item),
    }));
    if (values.some((entry) => entry.value !== null)) {
      return {
        t: point.t,
        values,
        source: point.source,
        imapBackup: point.imapBackup,
        aceBackup: point.aceBackup,
      };
    }
  }
  return null;
}

export interface ActivityDailySummaryRow {
  dateKey: string;
  label: string;
  records: number;
  valid: number;
  gaps: number;
  means: Partial<Record<ActivitySeriesKey, number | null>>;
}

/** Per-UTC-day summary of the archive view for the accessible multi-day table. */
export function dailyActivitySummary(
  view: ActivityChartView,
  series: readonly ActivityHistorySeries[],
): ActivityDailySummaryRow[] {
  const rows = new Map<string, ActivityDailySummaryRow>();
  const sums = new Map<string, Map<ActivitySeriesKey, { sum: number; count: number }>>();
  for (const point of view.points) {
    const date = new Date(point.t);
    const dateKey = date.toISOString().slice(0, 10);
    const label = `${String(date.getUTCDate()).padStart(2, "0")}.${String(
      date.getUTCMonth() + 1,
    ).padStart(2, "0")}.${date.getUTCFullYear()}`;
    let row = rows.get(dateKey);
    if (!row) {
      row = { dateKey, label, records: 0, valid: 0, gaps: 0, means: {} };
      rows.set(dateKey, row);
      sums.set(dateKey, new Map());
    }
    row.records++;
    if (point.state !== "ok") {
      row.gaps++;
      continue;
    }
    let any = false;
    for (const item of series) {
      const value = activitySeriesValue(point, item);
      if (value === null) continue;
      any = true;
      const bucket = sums.get(dateKey)!.get(item.key) ?? { sum: 0, count: 0 };
      bucket.sum += value;
      bucket.count += 1;
      sums.get(dateKey)!.set(item.key, bucket);
    }
    if (any) row.valid++;
  }
  for (const [dateKey, row] of rows) {
    for (const item of series) {
      const bucket = sums.get(dateKey)?.get(item.key);
      row.means[item.key] = bucket && bucket.count > 0 ? bucket.sum / bucket.count : null;
    }
  }
  return Array.from(rows.values()).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}
