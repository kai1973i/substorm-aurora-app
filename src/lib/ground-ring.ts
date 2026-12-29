/**
 * Live ground ring adapter (PWA-owned, not part of the shared core).
 *
 * Station metadata (historical 2016 ring and live ring with sources and
 * reserve) is data and comes from `public/data/ground-ring-stations.json` in
 * the data repository. `src/lib/ground-substorm.ts` is the shared core with
 * the analysis method. This adapter only fetches and parses live data: five
 * INTERMAGNET stations via BGS GIN/HAPI and four NRCan stations (SNK, FCC,
 * FCC02 reserve, YKC02) via NRCan FDSN as miniSEED.
 *
 * Both `ground-ring.ts` and `miniseed.ts` are PWA-owned and not in
 * `data-snapshot.json`, so a data sync cannot overwrite this integration.
 *
 * Data are provisional. The detection is independent of the solar-wind
 * forecast probability and is not an official warning.
 */

import stationCatalogRaw from "../../public/data/ground-ring-stations.json" with { type: "json" };
import {
  analyzeRing,
  ONSET_RECENT_MINUTES,
  RING_DISPLAY_MINUTES,
  RING_MIN_STATIONS,
  RING_ONSET_CONFIRM_DROP_NT,
  RING_ONSET_CONFIRM_STATIONS,
  RING_WINDOW_MINUTES,
  ringState,
  type RingAnalysis,
  type RingState,
  type RingStation as CoreRingStation,
  type RingStationSeries,
} from "./ground-substorm.ts";
import { parseMiniSeed } from "./miniseed.ts";

export {
  analyzeRing,
  ONSET_RECENT_MINUTES,
  RING_DISPLAY_MINUTES,
  RING_MIN_STATIONS,
  RING_ONSET_CONFIRM_DROP_NT,
  RING_ONSET_CONFIRM_STATIONS,
  RING_WINDOW_MINUTES,
  ringState,
};
export type { RingAnalysis, RingState, RingStationSeries };

export type RingStationSource = "bgs" | "nrcan";
export type RingStationRole = "ring" | "reserve";

export interface RingStation extends CoreRingStation {
  source: RingStationSource;
  role: RingStationRole;
}

interface RingStationCatalog {
  schema: string;
  updatedAt: string;
  historical2016: CoreRingStation[];
  live: RingStation[];
}

const STATION_CATALOG = stationCatalogRaw as unknown as RingStationCatalog;
if (STATION_CATALOG.schema !== "ground-ring-stations/1") {
  throw new Error("ground-ring-stations.json: unbekanntes Schema");
}
export const RING_STATIONS: RingStation[] = STATION_CATALOG.live;

export type RingFailureKind =
  | "ended"
  | "temporary"
  | "no-data"
  | "missing"
  | "insufficient"
  | "format";

export const RING_FAILURE_LABELS: Record<RingFailureKind, string> = {
  ended: "Datenende",
  temporary: "temporär nicht erreichbar",
  "no-data": "keine Daten",
  missing: "Datensatz fehlt",
  insufficient: "zu wenige Werte",
  format: "Datenformat fehlerhaft",
};

export interface RingFailure {
  code: string;
  message: string;
  kind: RingFailureKind;
}

export interface GroundRingData {
  fetchedAt: string;
  series: RingStationSeries[];
  failed: RingFailure[];
}

export interface RingGapRun {
  /** Index of the first missing minute in the passed arrays. */
  startIndex: number;
  /** Index of the last missing minute in the passed arrays. */
  endIndex: number;
  startMs: number;
  endMs: number;
  minutes: number;
}

const MINUTE_MS = 60_000;
const HAPI = "https://imag-data.bgs.ac.uk/GIN_V1/hapi";
const NRCan_FDSN = "https://www.earthquakescanada.nrcan.gc.ca/fdsnws/dataselect/1/query";
const BGS_INFO_TTL_MS = 10 * MINUTE_MS;
const BGS_ENDED_AFTER_MINUTES = 60;

class RingFetchError extends Error {
  readonly kind: RingFailureKind;

  constructor(kind: RingFailureKind, message: string) {
    super(message);
    this.name = "RingFetchError";
    this.kind = kind;
  }
}

function isoMinute(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19) + "Z";
}

function utcMinuteLabel(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

function failureFromError(code: string, error: unknown): RingFailure {
  if (error instanceof RingFetchError) {
    return { code, message: error.message, kind: error.kind };
  }
  return {
    code,
    message: error instanceof Error ? error.message : "Fehler",
    kind: "temporary",
  };
}

const bgsInfoCache = new Map<string, { stopMs: number; fetchedAt: number }>();

/** Clear the BGS info cache (used by tests; production reuses info for 10 min). */
export function resetRingFetchCache(): void {
  bgsInfoCache.clear();
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchBgsResponse(url: string, timeoutMs: number): Promise<Response> {
  let lastError: RingFetchError | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await wait(800 * attempt);
    let res: Response;
    try {
      res = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      lastError = new RingFetchError(
        "temporary",
        error instanceof Error && error.name === "TimeoutError"
          ? "Zeitüberschreitung"
          : error instanceof TypeError
            ? "Netzwerk- oder CORS-Fehler"
            : "Netzwerkfehler",
      );
      continue;
    }
    if (res.ok) return res;
    if (res.status === 204) throw new RingFetchError("no-data", "Keine Daten (HTTP 204)");
    const err = new RingFetchError("temporary", `HTTP ${res.status}`);
    if (res.status === 429 || res.status >= 500) {
      lastError = err;
      continue;
    }
    throw err;
  }
  throw lastError ?? new RingFetchError("temporary", "Unbekannter Fehler");
}

async function loadBgsStopMs(meta: RingStation, nowMs: number): Promise<number | null> {
  const cached = bgsInfoCache.get(meta.code);
  if (cached && nowMs - cached.fetchedAt >= 0 && nowMs - cached.fetchedAt < BGS_INFO_TTL_MS) {
    return cached.stopMs;
  }
  const id = `${meta.code.toLowerCase()}/best-avail/PT1M/xyzf`;
  try {
    const res = await fetchBgsResponse(
      `${HAPI}/info?id=${id}`,
      15_000,
    );
    const info = (await res.json()) as { stopDate?: string };
    const stopMs = info.stopDate ? Date.parse(info.stopDate) : NaN;
    if (!Number.isFinite(stopMs)) return null;
    bgsInfoCache.set(meta.code, { stopMs, fetchedAt: nowMs });
    return stopMs;
  } catch {
    // Fall back to a direct data request without the info stop date.
    return null;
  }
}

async function fetchBgsRingStation(
  meta: RingStation,
  nowMs: number,
  windowMinutes: number,
): Promise<RingStationSeries> {
  const id = `${meta.code.toLowerCase()}/best-avail/PT1M/xyzf`;
  const stopMs = await loadBgsStopMs(meta, nowMs);
  const nowAligned = Math.floor(nowMs / MINUTE_MS) * MINUTE_MS;
  if (stopMs !== null) {
    if (nowMs - stopMs > BGS_ENDED_AFTER_MINUTES * MINUTE_MS) {
      throw new RingFetchError("ended", `Datenende ${utcMinuteLabel(stopMs)}`);
    }
  }
  const endMs =
    stopMs !== null ? Math.min(nowAligned, Math.floor(stopMs / MINUTE_MS) * MINUTE_MS) : nowAligned;
  const startMs = endMs - (windowMinutes - 1) * MINUTE_MS;
  const url =
    `${HAPI}/data?id=${id}` +
    `&time.min=${isoMinute(startMs)}&time.max=${isoMinute(endMs)}`;
  const res = await fetchBgsResponse(url, 20_000);
  const text = await res.text();
  const times: number[] = [];
  const x: number[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!/^\d{4}-/.test(line)) continue;
    const p = line.split(",");
    const t = Date.parse(p[0]);
    const v = Number(p[1]);
    if (Number.isFinite(t) && Number.isFinite(v) && Math.abs(v) < 90_000) {
      times.push(t);
      x.push(v);
    }
  }
  if (times.length === 0) throw new RingFetchError("no-data", "Keine Daten im Abfragefenster");
  if (times.length < 30) throw new RingFetchError("insufficient", "Zu wenige gültige Werte");
  return { code: meta.code, times, x };
}

/**
 * Fetch the NRCan FDSN miniSEED response. The service occasionally answers
 * with HTTP 503 under load (without a CORS header in the browser), so
 * transient server errors and network failures get up to two short retries.
 */
async function fetchNrcanData(url: string): Promise<ArrayBuffer> {
  let lastError: RingFetchError | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await wait(800 * attempt);
    let res: Response;
    try {
      res = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      });
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") {
        throw new RingFetchError("temporary", "Zeitüberschreitung");
      }
      lastError = new RingFetchError(
        "temporary",
        error instanceof TypeError ? "Netzwerk- oder CORS-Fehler" : "Netzwerkfehler",
      );
      continue;
    }
    if (res.status === 204) throw new RingFetchError("no-data", "Keine Daten (HTTP 204)");
    if (!res.ok) {
      const err = new RingFetchError("temporary", `HTTP ${res.status}`);
      if (res.status === 429 || res.status >= 500) {
        lastError = err;
        continue;
      }
      throw err;
    }
    return res.arrayBuffer();
  }
  throw lastError ?? new RingFetchError("temporary", "Unbekannter Fehler");
}

async function fetchNrcanRingStations(
  stations: RingStation[],
  nowMs: number,
  windowMinutes: number,
): Promise<Pick<GroundRingData, "series" | "failed">> {
  if (stations.length === 0) return { series: [], failed: [] };
  const gridEnd = Math.floor(nowMs / MINUTE_MS) * MINUTE_MS;
  const startMs = gridEnd - (windowMinutes - 1) * MINUTE_MS;
  const endMs = gridEnd + MINUTE_MS;
  const url = new URL(NRCan_FDSN);
  url.searchParams.set("network", "C2");
  url.searchParams.set("station", stations.map((station) => station.code).join(","));
  url.searchParams.set("location", "R0");
  url.searchParams.set("channel", "UFX");
  url.searchParams.set("starttime", isoMinute(startMs));
  url.searchParams.set("endtime", isoMinute(endMs));

  const allFailed = (
    message: string,
    kind: RingFailureKind,
  ): Pick<GroundRingData, "series" | "failed"> => ({
    series: [],
    failed: stations.map((station) => ({ code: station.code, message, kind })),
  });

  let buffer: ArrayBuffer;
  try {
    buffer = await fetchNrcanData(url.toString());
  } catch (error) {
    const failure = failureFromError("", error);
    return allFailed(failure.message, failure.kind);
  }
  if (buffer.byteLength === 0) return allFailed("Keine Daten (leere Antwort)", "no-data");

  let traces: ReturnType<typeof parseMiniSeed>;
  try {
    traces = parseMiniSeed(buffer);
  } catch (error) {
    return allFailed(error instanceof Error ? error.message : "Fehler", "format");
  }

  const series: RingStationSeries[] = [];
  const failed: RingFailure[] = [];
  for (const meta of stations) {
    const trace = traces.find(
      (t) =>
        t.network === "C2" &&
        t.station === meta.code &&
        t.location === "R0" &&
        t.channel === "UFX",
    );
    if (!trace) {
      failed.push({ code: meta.code, message: "UFX-Datensatz fehlt", kind: "missing" });
      continue;
    }
    const times: number[] = [];
    const x: number[] = [];
    for (let i = 0; i < trace.times.length; i++) {
      const t = trace.times[i];
      const v = trace.values[i];
      if (Number.isFinite(t) && Number.isFinite(v) && Math.abs(v) < 90_000) {
        times.push(t);
        x.push(v);
      }
    }
    if (times.length < 30) {
      failed.push({ code: meta.code, message: "Zu wenige gültige Werte", kind: "insufficient" });
      continue;
    }
    series.push({ code: meta.code, times, x });
  }
  return { series, failed };
}

/**
 * Fetch the last windowMinutes (default RING_WINDOW_MINUTES) of 1-min X for all
 * live ring stations. A longer window serves the UTC day match of the positive-bay card.
 */
export async function fetchGroundRing(
  nowMs = Date.now(),
  windowMinutes = RING_WINDOW_MINUTES,
): Promise<GroundRingData> {
  const bgsStations = RING_STATIONS.filter((station) => station.source === "bgs");
  const nrcanStations = RING_STATIONS.filter((station) => station.source === "nrcan");
  const [bgsResults, nrcanResult] = await Promise.all([
    Promise.allSettled(bgsStations.map((station) => fetchBgsRingStation(station, nowMs, windowMinutes))),
    fetchNrcanRingStations(nrcanStations, nowMs, windowMinutes),
  ]);

  const byCode = new Map<string, RingStationSeries>();
  const failures = new Map<string, RingFailure>();
  bgsResults.forEach((result, index) => {
    const code = bgsStations[index].code;
    if (result.status === "fulfilled") {
      byCode.set(code, result.value);
    } else {
      failures.set(code, failureFromError(code, result.reason));
    }
  });
  for (const series of nrcanResult.series) byCode.set(series.code, series);
  for (const failure of nrcanResult.failed) failures.set(failure.code, failure);

  const series: RingStationSeries[] = [];
  const failed: RingFailure[] = [];
  for (const meta of RING_STATIONS) {
    const value = byCode.get(meta.code);
    if (value) {
      series.push(value);
    } else {
      failed.push(failures.get(meta.code) ?? { code: meta.code, message: "Fehler", kind: "temporary" });
    }
  }
  return { fetchedAt: new Date().toISOString(), series, failed };
}

/** Find contiguous minutes without a valid IL value (for chart shading and gap text). */
export function ringGapRuns(times: number[], values: (number | null)[]): RingGapRun[] {
  const runs: RingGapRun[] = [];
  const n = Math.min(times.length, values.length);
  let start = -1;
  for (let i = 0; i <= n; i++) {
    const missing = i < n && (values[i] === null || !Number.isFinite(values[i]));
    if (missing && start < 0) start = i;
    if (!missing && start >= 0) {
      const end = i - 1;
      runs.push({
        startIndex: start,
        endIndex: end,
        startMs: times[start],
        endMs: times[end],
        minutes: end - start + 1,
      });
      start = -1;
    }
  }
  return runs;
}

/** Stations with a valid deltaX at the given grid index (default: latest index). */
export function ringStationsAt(
  analysis: RingAnalysis,
  codes: readonly string[],
  index = analysis.lastValidIndex,
): string[] {
  if (index < 0) return [];
  return codes.filter((code) => {
    const value = analysis.delta[code]?.[index];
    return typeof value === "number" && Number.isFinite(value);
  });
}
