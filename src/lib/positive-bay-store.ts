/**
 * Local browser storage for the positive-bay card (app-only).
 *
 * One localStorage entry, `substorm-positive-bay-v1`:
 * - events: positive bay events of the last 7 days (UTC time, peak in nT, number of
 *   strong stations and night-sector stations). The first load fills older days
 *   from GIN data; later loads merge the recent window.
 * - historyFrom / historyTo: covered time range so older days are fetched only
 *   when the stored history does not cover the rolling 7-day window.
 * - snapshot: last valid display state (status values and the 24-hour chart) so
 *   the card shows something immediately after a reload.
 *
 * Nothing is sent to the server; storage failures (blocked or full) are ignored.
 */
export const POSITIVE_BAY_STORAGE_KEY = "substorm-positive-bay-v1";
export const POSITIVE_BAY_HISTORY_DAYS = 7;
const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

export interface PositiveBayHistoryEvent {
  /** Event time in ms (UTC). */
  time: number;
  /** Index value at the event in nT. */
  peakNt: number;
  /** Night-sector stations at or above the threshold at the event. */
  strongStations: number;
  /** Night-sector stations with a valid value at the event. */
  nightStations: number;
}

export interface PositiveBaySnapshot {
  savedAt: number;
  fetchedAt: string;
  indexNow: number | null;
  indexTime: number | null;
  peakStation: string | null;
  stationCountNow: number;
  strongStationCountNow: number;
  elevated: boolean;
  active: boolean;
  lastEvent: number | null;
  eventAgeMinutes: number | null;
  chartTimes: number[];
  chartIndex: (number | null)[];
  analysisStartMs: number;
  analysisEndMs: number;
}

export interface PositiveBayStored {
  version: 1;
  events: PositiveBayHistoryEvent[];
  snapshot: PositiveBaySnapshot | null;
  /** Earliest time (UTC ms) for which the stored history is complete, or null. */
  historyFrom?: number | null;
  /** Latest time (UTC ms) for which the stored history is complete, or null. */
  historyTo?: number | null;
}

export const EMPTY_POSITIVE_BAY_STORED: PositiveBayStored = {
  version: 1,
  events: [],
  snapshot: null,
  historyFrom: null,
  historyTo: null,
};

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseEvent(raw: unknown): PositiveBayHistoryEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  const time = finiteOrNull(v.time);
  const peakNt = finiteOrNull(v.peakNt);
  if (time === null || peakNt === null) return null;
  const strong = finiteOrNull(v.strongStations) ?? 0;
  const night = finiteOrNull(v.nightStations) ?? 0;
  return {
    time,
    peakNt,
    strongStations: Math.max(0, Math.round(strong)),
    nightStations: Math.max(0, Math.round(night)),
  };
}

function parseSnapshot(raw: unknown): PositiveBaySnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  const savedAt = finiteOrNull(v.savedAt);
  if (savedAt === null) return null;
  const chartTimes = Array.isArray(v.chartTimes)
    ? v.chartTimes.filter((t): t is number => typeof t === "number" && Number.isFinite(t))
    : [];
  const chartIndex = Array.isArray(v.chartIndex)
    ? v.chartIndex.map((x) => finiteOrNull(x))
    : [];
  if (chartTimes.length === 0 || chartTimes.length !== chartIndex.length) return null;
  return {
    savedAt,
    fetchedAt: typeof v.fetchedAt === "string" ? v.fetchedAt : new Date(savedAt).toISOString(),
    indexNow: finiteOrNull(v.indexNow),
    indexTime: finiteOrNull(v.indexTime),
    peakStation: typeof v.peakStation === "string" ? v.peakStation : null,
    stationCountNow: Math.max(0, Math.round(finiteOrNull(v.stationCountNow) ?? 0)),
    strongStationCountNow: Math.max(0, Math.round(finiteOrNull(v.strongStationCountNow) ?? 0)),
    elevated: v.elevated === true,
    active: v.active === true,
    lastEvent: finiteOrNull(v.lastEvent),
    eventAgeMinutes: finiteOrNull(v.eventAgeMinutes),
    chartTimes,
    chartIndex,
    analysisStartMs: finiteOrNull(v.analysisStartMs) ?? chartTimes[0],
    analysisEndMs: finiteOrNull(v.analysisEndMs) ?? chartTimes[chartTimes.length - 1],
  };
}

/** Parse a stored entry; invalid or missing data yields an empty entry. */
export function parsePositiveBayStored(raw: string | null): PositiveBayStored {
  if (!raw) return EMPTY_POSITIVE_BAY_STORED;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return EMPTY_POSITIVE_BAY_STORED;
    const v = parsed as Record<string, unknown>;
    if (v.version !== 1) return EMPTY_POSITIVE_BAY_STORED;
    const events = Array.isArray(v.events)
      ? v.events.map(parseEvent).filter((e): e is PositiveBayHistoryEvent => e !== null)
      : [];
    return {
      version: 1,
      events,
      snapshot: parseSnapshot(v.snapshot),
      historyFrom: finiteOrNull(v.historyFrom),
      historyTo: finiteOrNull(v.historyTo),
    };
  } catch {
    return EMPTY_POSITIVE_BAY_STORED;
  }
}

/**
 * True if the stored history does not cover the rolling 7-day window.
 * historyFrom is the start of the last full backfill; historyTo is the end of the
 * latest successful load (normal loads cover recentCoverMs).
 */
export function needsPositiveBayHistoryBackfill(
  stored: Pick<PositiveBayStored, "historyFrom" | "historyTo">,
  nowMs: number,
  recentCoverMs: number,
): boolean {
  const from = nowMs - POSITIVE_BAY_HISTORY_DAYS * DAY_MS;
  const historyFrom = stored.historyFrom;
  const historyTo = stored.historyTo;
  if (historyFrom === null || historyFrom === undefined) return true;
  if (historyTo === null || historyTo === undefined) return true;
  if (historyTo < historyFrom) return true;
  if (historyFrom > from + MINUTE_MS) return true;
  if (nowMs - historyTo > recentCoverMs) return true;
  return false;
}

/** Filter history to the last 7 days relative to nowMs and drop duplicates. */
export function trimPositiveBayHistory(
  events: PositiveBayHistoryEvent[],
  nowMs: number,
): PositiveBayHistoryEvent[] {
  const from = nowMs - POSITIVE_BAY_HISTORY_DAYS * DAY_MS;
  const byTime = new Map<number, PositiveBayHistoryEvent>();
  for (const event of events) {
    if (!Number.isFinite(event.time)) continue;
    if (event.time < from || event.time > nowMs + 60_000) continue;
    const existing = byTime.get(event.time);
    if (!existing || event.peakNt > existing.peakNt) {
      byTime.set(event.time, event);
    }
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/** Merge new events into existing history, keep 7 days, newest last. */
export function mergePositiveBayHistory(
  existing: PositiveBayHistoryEvent[],
  incoming: PositiveBayHistoryEvent[],
  nowMs: number,
): PositiveBayHistoryEvent[] {
  return trimPositiveBayHistory([...existing, ...incoming], nowMs);
}

/** Serialize a stored entry for localStorage. */
export function serializePositiveBayStored(value: PositiveBayStored): string {
  return JSON.stringify(value);
}

/** Read the localStorage entry; returns empty data when storage is blocked. */
export function readPositiveBayStored(): PositiveBayStored {
  if (typeof window === "undefined") return EMPTY_POSITIVE_BAY_STORED;
  try {
    return parsePositiveBayStored(window.localStorage.getItem(POSITIVE_BAY_STORAGE_KEY));
  } catch {
    return EMPTY_POSITIVE_BAY_STORED;
  }
}

/** Write the localStorage entry; ignore quota or security errors. */
export function writePositiveBayStored(value: PositiveBayStored): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(POSITIVE_BAY_STORAGE_KEY, serializePositiveBayStored(value));
  } catch {
    // Storage can be blocked or full; the card works without it.
  }
}
