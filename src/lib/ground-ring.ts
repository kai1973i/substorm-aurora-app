/**
 * Live ground ring with SNK from NRCan FDSN (PWA-owned, not part of the shared core).
 *
 * `src/lib/ground-substorm.ts` is a core file copied from the data repository and
 * keeps the historical 2016 ring with FCC. This adapter uses its analysis and types
 * unchanged but fetches the live ring with six INTERMAGNET stations via BGS GIN/HAPI
 * and SNK (Sanikiluaq, Canada) via NRCan FDSN as miniSEED. Both `ground-ring.ts`
 * and `miniseed.ts` are PWA-owned and not in `data-snapshot.json`, so a data sync
 * cannot overwrite the SNK integration.
 *
 * Data are provisional. The detection is independent of the solar-wind forecast
 * probability and is not an official warning.
 */

import {
  analyzeRing,
  ONSET_RECENT_MINUTES,
  RING_DISPLAY_MINUTES,
  RING_MIN_STATIONS,
  RING_WINDOW_MINUTES,
  ringState,
  type GroundRingData,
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
  RING_WINDOW_MINUTES,
  ringState,
};
export type { GroundRingData, RingAnalysis, RingState, RingStationSeries };

export type RingStationSource = "bgs" | "nrcan";

export interface RingStation extends CoreRingStation {
  source: RingStationSource;
}

export const RING_STATIONS: RingStation[] = [
  { code: "CMO", name: "College, Alaska", latitude: 64.874, longitude: -147.86, geomagLatitude: 65.7, source: "bgs" },
  { code: "YKC", name: "Yellowknife, Kanada", latitude: 62.48, longitude: -114.48, geomagLatitude: 68.5, source: "bgs" },
  { code: "SNK", name: "Sanikiluaq, Kanada", latitude: 56.5, longitude: -79.2, geomagLatitude: 65.6, source: "nrcan" },
  { code: "NAQ", name: "Narsarsuaq, Grönland", latitude: 61.17, longitude: -45.43, geomagLatitude: 68.9, source: "bgs" },
  { code: "ABK", name: "Abisko, Schweden", latitude: 68.358, longitude: 18.823, geomagLatitude: 66.4, source: "bgs" },
  { code: "LYC", name: "Lycksele, Schweden", latitude: 64.612, longitude: 18.748, geomagLatitude: 62.9, source: "bgs" },
  { code: "SOD", name: "Sodankylä, Finnland", latitude: 67.37, longitude: 26.63, geomagLatitude: 64.3, source: "bgs" },
];

const MINUTE_MS = 60_000;
const HAPI = "https://imag-data.bgs.ac.uk/GIN_V1/hapi";
const NRCan_FDSN = "https://www.earthquakescanada.nrcan.gc.ca/fdsnws/dataselect/1/query";

function isoMinute(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19) + "Z";
}

async function fetchBgsRingStation(
  meta: RingStation,
  nowMs: number,
  windowMinutes: number,
): Promise<RingStationSeries> {
  const id = `${meta.code.toLowerCase()}/best-avail/PT1M/xyzf`;
  const infoRes = await fetch(`${HAPI}/info?id=${id}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!infoRes.ok) throw new Error(`HTTP ${infoRes.status} (Info)`);
  const info = (await infoRes.json()) as { stopDate?: string };
  const stopMs = info.stopDate ? Date.parse(info.stopDate) : NaN;
  if (!Number.isFinite(stopMs)) throw new Error("Kein Datenende gemeldet");
  const endMs = Math.min(Math.floor(nowMs / MINUTE_MS) * MINUTE_MS, Math.floor(stopMs / MINUTE_MS) * MINUTE_MS);
  const startMs = endMs - (windowMinutes - 1) * MINUTE_MS;
  const url =
    `${HAPI}/data?id=${id}` +
    `&time.min=${isoMinute(startMs)}&time.max=${isoMinute(endMs)}`;
  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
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
  if (times.length < 30) throw new Error("Zu wenige gültige Werte");
  return { code: meta.code, times, x };
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Fetch the NRCan FDSN miniSEED response. The service occasionally answers
 * with HTTP 503 under load (without a CORS header in the browser), so
 * transient server errors and network failures get up to two short retries.
 */
async function fetchNrcanData(url: string): Promise<ArrayBuffer> {
  let lastError: Error | null = null;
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
        throw new Error("Zeitüberschreitung");
      }
      lastError =
        error instanceof TypeError
          ? new Error("Netzwerk- oder CORS-Fehler")
          : error instanceof Error
            ? error
            : new Error("Netzwerkfehler");
      continue;
    }
    if (res.status === 204) throw new Error("Keine Daten (HTTP 204)");
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      if (res.status === 429 || res.status >= 500) {
        lastError = err;
        continue;
      }
      throw err;
    }
    return res.arrayBuffer();
  }
  throw lastError ?? new Error("Unbekannter Fehler");
}

async function fetchNrcanRingStation(
  meta: RingStation,
  nowMs: number,
  windowMinutes: number,
): Promise<RingStationSeries> {
  const gridEnd = Math.floor(nowMs / MINUTE_MS) * MINUTE_MS;
  const startMs = gridEnd - (windowMinutes - 1) * MINUTE_MS;
  const endMs = gridEnd + MINUTE_MS;
  const url = new URL(NRCan_FDSN);
  url.searchParams.set("network", "C2");
  url.searchParams.set("station", meta.code);
  url.searchParams.set("location", "R0");
  url.searchParams.set("channel", "UFX");
  url.searchParams.set("starttime", isoMinute(startMs));
  url.searchParams.set("endtime", isoMinute(endMs));
  const buffer = await fetchNrcanData(url.toString());
  if (buffer.byteLength === 0) throw new Error("Keine Daten (leere Antwort)");
  const traces = parseMiniSeed(buffer);
  const trace = traces.find(
    (t) =>
      t.network === "C2" &&
      t.station === meta.code &&
      t.location === "R0" &&
      t.channel === "UFX",
  );
  if (!trace) throw new Error("miniSEED: UFX-Datensatz fehlt");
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
  if (times.length < 30) throw new Error("Zu wenige gültige Werte");
  return { code: meta.code, times, x };
}

async function fetchRingStation(
  meta: RingStation,
  nowMs: number,
  windowMinutes: number,
): Promise<RingStationSeries> {
  if (meta.source === "nrcan") return fetchNrcanRingStation(meta, nowMs, windowMinutes);
  return fetchBgsRingStation(meta, nowMs, windowMinutes);
}

/**
 * Fetch the last windowMinutes (default RING_WINDOW_MINUTES) of 1-min X for all
 * live ring stations. A longer window serves the UTC day match of the positive-bay card.
 */
export async function fetchGroundRing(
  nowMs = Date.now(),
  windowMinutes = RING_WINDOW_MINUTES,
): Promise<GroundRingData> {
  const results = await Promise.allSettled(
    RING_STATIONS.map((s) => fetchRingStation(s, nowMs, windowMinutes)),
  );
  const series: RingStationSeries[] = [];
  const failed: { code: string; message: string }[] = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") {
      series.push(r.value);
    } else {
      failed.push({
        code: RING_STATIONS[i].code,
        message: r.reason instanceof Error ? r.reason.message : "Fehler",
      });
    }
  });
  return { fetchedAt: new Date().toISOString(), series, failed };
}
