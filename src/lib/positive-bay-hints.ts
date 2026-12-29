/**
 * Live hints for the positive-bay card (app-only, not part of the shared core).
 *
 * Two independent sources count as an app hint in the fixed hit window
 * [event - 30 min, event] (UTC, inclusive; see positive-bay.ts):
 * 1. Onset forecast: an archived issued forecast (branch onset-log, about 15-minute
 *    grid) with status "ok" in which at least one of the six probabilities
 *    (LightGBM/XGBoost, 15/30/60 min) reaches its 5 % alarm-budget threshold.
 *    The hint time is the forecast issue time.
 * 2. Ground-substorm hint: an onset of the ground latitude ring (IL after Newell &
 *    Gjerloev) with its onset time inside the window. It counts with the onset time,
 *    also when the ring confirms it only about 30 minutes later.
 *
 * The card loads the UTC day window once (180 minutes margin for the baseline) and
 * then a 26-hour window for the 24-hour chart. Event history and the last valid
 * display state are kept locally by the card (see positive-bay-store.ts).
 */
import {
  analyzeRing,
  fetchGroundRing,
  RING_MIN_STATIONS,
} from "./ground-substorm.ts";
import type { PositiveBayHint } from "./positive-bay.ts";
import {
  ONSET_ARCHIVE_DEFAULT_URL,
  ONSET_ARCHIVE_SERIES,
  fetchOnsetArchive,
  type OnsetArchiveFetchResult,
  type OnsetArchiveRecord,
} from "./substorm-onset-archive.ts";

/** Extra minutes before the UTC day start for the 2-hour baseline and early hints. */
export const POSITIVE_BAY_DAY_FETCH_MARGIN_MINUTES = 180;

const MINUTE_MS = 60_000;
const ARCHIVE_OK_TTL_MS = 5 * MINUTE_MS;
const ARCHIVE_ERROR_TTL_MS = MINUTE_MS;

/** Minutes from (UTC day start - margin) to now, inclusive of the current minute. */
export function positiveBayDayWindowMinutes(nowMs: number): number {
  const dayStart = Math.floor(nowMs / 86_400_000) * 86_400_000;
  const gridEnd = Math.floor(nowMs / MINUTE_MS) * MINUTE_MS;
  return Math.round((gridEnd - (dayStart - POSITIVE_BAY_DAY_FETCH_MARGIN_MINUTES * MINUTE_MS)) / MINUTE_MS) + 1;
}

/**
 * Onset-forecast hints from archived records. thresholds[i] belongs to
 * ONSET_ARCHIVE_SERIES[i]; a record counts when any probability reaches its threshold.
 */
export function buildOnsetForecastHints(
  records: OnsetArchiveRecord[],
  thresholds: number[],
): PositiveBayHint[] {
  const hints: PositiveBayHint[] = [];
  for (const record of records) {
    if (record.s !== "ok" || !record.p) continue;
    const time = Date.parse(record.t);
    if (!Number.isFinite(time)) continue;
    let bestIndex = -1;
    let bestMargin = -Infinity;
    let bestProbability = 0;
    for (let i = 0; i < ONSET_ARCHIVE_SERIES.length && i < record.p.length; i++) {
      const probability = record.p[i];
      const threshold = thresholds[i];
      if (
        probability === null ||
        !Number.isFinite(probability) ||
        !Number.isFinite(threshold) ||
        probability < threshold
      ) {
        continue;
      }
      const margin = probability - threshold;
      if (margin > bestMargin) {
        bestMargin = margin;
        bestIndex = i;
        bestProbability = probability;
      }
    }
    if (bestIndex >= 0) {
      const { model, horizon } = ONSET_ARCHIVE_SERIES[bestIndex];
      hints.push({
        time,
        kind: "onset",
        detail: `${model === "lightgbm" ? "LightGBM" : "XGBoost"} ${horizon} min ${Math.round(bestProbability * 100)} %`,
      });
    }
  }
  return hints.sort((a, b) => a.time - b.time);
}

/** Ground hints from ring onset times; the onset time is the hint time. */
export function buildGroundHints(onsets: number[]): PositiveBayHint[] {
  return [...new Set(onsets)]
    .filter((time) => Number.isFinite(time))
    .sort((a, b) => a - b)
    .map((time) => ({ time, kind: "ground" as const }));
}

export interface OnsetHintsResult {
  ok: boolean;
  hints: PositiveBayHint[];
  error: string | null;
}

let archiveCache: { at: number; url: string; result: OnsetArchiveFetchResult } | null = null;

/** Fetch the issued onset forecast archive (cached for 5 min on success, 1 min on error). */
export async function loadOnsetForecastHints(
  thresholds: number[],
  nowMs: number,
): Promise<OnsetHintsResult> {
  const url = process.env.NEXT_PUBLIC_ONSET_ARCHIVE_URL ?? ONSET_ARCHIVE_DEFAULT_URL;
  const cached = archiveCache;
  const ttl = cached?.result.archive ? ARCHIVE_OK_TTL_MS : ARCHIVE_ERROR_TTL_MS;
  let result: OnsetArchiveFetchResult;
  if (cached && cached.url === url && nowMs - cached.at < ttl) {
    result = cached.result;
  } else {
    result = await fetchOnsetArchive(url);
    archiveCache = { at: nowMs, url, result };
  }
  if (!result.archive) {
    return {
      ok: false,
      hints: [],
      error: result.error ?? (result.unavailable ? "Archiv nicht verfügbar." : "Archiv nicht erreichbar."),
    };
  }
  return { ok: true, hints: buildOnsetForecastHints(result.archive.records, thresholds), error: null };
}

export interface GroundHintsResult {
  ok: boolean;
  hints: PositiveBayHint[];
  startMs: number | null;
  endMs: number | null;
  error: string | null;
}

/** Fetch the ground ring for windowMinutes and return its onsets as hints. */
export async function loadGroundHints(
  nowMs: number,
  windowMinutes: number,
): Promise<GroundHintsResult> {
  const fail = (error: string): GroundHintsResult => ({
    ok: false,
    hints: [],
    startMs: null,
    endMs: null,
    error,
  });
  try {
    const ring = await fetchGroundRing(nowMs, windowMinutes);
    if (ring.series.length === 0) return fail("Keine Ring-Station liefert Daten.");
    const analysis = analyzeRing(ring.series, nowMs, windowMinutes);
    if (analysis.usedStations.length < RING_MIN_STATIONS) {
      return fail("Zu wenige Ring-Stationen mit gültigen Werten.");
    }
    return {
      ok: true,
      hints: buildGroundHints(analysis.onsets),
      startMs: analysis.startMs,
      endMs: analysis.endMs,
      error: null,
    };
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Unbekannter Fehler");
  }
}
