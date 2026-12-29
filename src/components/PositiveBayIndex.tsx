"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import LineChart from "@/components/LineChart";
import MaterialIcon from "@/components/MaterialIcon";
import {
  analyzePositiveBay,
  checkPositiveBayEvents,
  fetchPositiveBay,
  isNightSector,
  localMinutesOfDay,
  nextNightSectorStartMs,
  nightSectorStations,
  POSITIVE_BAY_ACTIVE_MINUTES,
  POSITIVE_BAY_CHART_MINUTES,
  POSITIVE_BAY_EVENT_MIN_STATIONS,
  POSITIVE_BAY_HINT_FINALIZE_MINUTES,
  POSITIVE_BAY_HINT_LOOKBACK_MINUTES,
  POSITIVE_BAY_LONG_WINDOW_MINUTES,
  POSITIVE_BAY_NIGHT_END_HOUR,
  POSITIVE_BAY_NIGHT_START_HOUR,
  POSITIVE_BAY_STATIONS,
  POSITIVE_BAY_THRESHOLD_NT,
  POSITIVE_BAY_VALIDATION,
  POSITIVE_BAY_WINDOW_MINUTES,
  positiveBayHintsInWindow,
  positiveBayState,
  summarizePositiveBayDay,
  utcDayKey,
  utcDayStartMs,
  type PositiveBayAnalysis,
  type PositiveBayData,
  type PositiveBayEventDetail,
  type PositiveBayHint,
  type PositiveBayState,
} from "@/lib/positive-bay";
import {
  loadGroundHints,
  loadOnsetForecastHints,
  positiveBayDayWindowMinutes,
} from "@/lib/positive-bay-hints";
import {
  mergePositiveBayHistory,
  needsPositiveBayHistoryBackfill,
  POSITIVE_BAY_HISTORY_DAYS,
  readPositiveBayStored,
  writePositiveBayStored,
  type PositiveBayHistoryEvent,
  type PositiveBaySnapshot,
  type PositiveBayStored,
} from "@/lib/positive-bay-store";
import { ONSET_ARCHIVE_SERIES } from "@/lib/substorm-onset-archive";
import { ONSET_HOLDOUT, type OnsetHoldoutHorizon } from "@/lib/substorm-onset-holdout";

interface Result {
  data: PositiveBayData;
  analysis: PositiveBayAnalysis;
  state: PositiveBayState;
  now: number;
}

const REFRESH_MS = 120_000;
const STALE_MINUTES = 90;
const MINUTE_MS = 60_000;
/** 7 days plus 3 h lead for the baseline and event boundary, including this minute. */
const HISTORY_FETCH_MINUTES = POSITIVE_BAY_HISTORY_DAYS * 24 * 60 + 180 + 1;
const VALIDATION = POSITIVE_BAY_VALIDATION.mayOct2026;
/** 5 % alarm-budget threshold per archive series (same values as the Onset card). */
const ONSET_THRESHOLDS = ONSET_ARCHIVE_SERIES.map(
  ({ model, horizon }) =>
    ONSET_HOLDOUT.models[model][String(horizon) as OnsetHoldoutHorizon].thresholds.alarm_budget_5pct,
);

interface HintsState {
  onsetOk: boolean;
  onsetError: string | null;
  onsetHints: PositiveBayHint[];
  groundOk: boolean;
  groundError: string | null;
  groundHints: PositiveBayHint[];
  groundCoverEndMs: number | null;
}

const EMPTY_HINTS: HintsState = {
  onsetOk: false,
  onsetError: null,
  onsetHints: [],
  groundOk: false,
  groundError: null,
  groundHints: [],
  groundCoverEndMs: null,
};

function fmtClock(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "–";
  return (
    new Date(ms).toLocaleTimeString("de-DE", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }) + " UTC"
  );
}

function fmtDayClock(ms: number): string {
  return (
    new Date(ms).toLocaleString("de-DE", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }) + " UTC"
  );
}

function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "–";
  return (
    d.toLocaleString("de-DE", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }) + " UTC"
  );
}

function fmtNumber(x: number, digits: number): string {
  return x.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtSigned(x: number | null, digits = 1): string {
  if (x === null || !Number.isFinite(x)) return "–";
  const s = x.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${x >= 0 ? "+" : ""}${s}`;
}

function fmtPct(x: number): string {
  if (!Number.isFinite(x)) return "–";
  return `${(x * 100).toLocaleString("de-DE", { maximumFractionDigits: 1 })} %`;
}

function fmtCoords(lat: number, lon: number): string {
  return `${fmtNumber(Math.abs(lat), 2)}° ${lat >= 0 ? "N" : "S"} · ${fmtNumber(
    Math.abs(lon),
    2,
  )}° ${lon >= 0 ? "O" : "W"}`;
}

function fmtHint(hint: PositiveBayHint): string {
  if (hint.kind === "onset") {
    return `Onset-Prognose ${fmtClock(hint.time)}${hint.detail ? ` (${hint.detail})` : ""}`;
  }
  return `Boden-Onset ${fmtClock(hint.time)}`;
}

function fmtMinutes(minutes: number): string {
  const rounded = Math.max(0, Math.round(minutes));
  return `${rounded} min`;
}

function nextNightInfo(now: number) {
  const notNight = POSITIVE_BAY_STATIONS.filter((s) => !isNightSector(s.longitude, now))
    .map((s) => ({ station: s, at: nextNightSectorStartMs(s.longitude, now) }))
    .sort((a, b) => a.at - b.at);
  return notNight;
}

/** End of the current night sector (local 04:00) for a station inside it. */
function nightSectorEndMs(longitude: number, timeMs: number): number {
  const minuteStart = Math.floor(timeMs / MINUTE_MS) * MINUTE_MS;
  if (!isNightSector(longitude, minuteStart)) return minuteStart;
  const local = localMinutesOfDay(longitude, minuteStart);
  const startMin = POSITIVE_BAY_NIGHT_START_HOUR * 60;
  const endMin = POSITIVE_BAY_NIGHT_END_HOUR * 60;
  const delta = local >= startMin ? 1440 - local + endMin : endMin - local;
  return minuteStart + delta * MINUTE_MS;
}

export default function PositiveBayIndex() {
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dayEvents, setDayEvents] = useState<number[]>([]);
  const [hints, setHints] = useState<HintsState>(EMPTY_HINTS);
  const [history, setHistory] = useState<PositiveBayHistoryEvent[]>([]);
  const [cached, setCached] = useState<PositiveBaySnapshot | null>(null);
  const dayKeyRef = useRef<string | null>(null);
  const dayEventsRef = useRef<number[]>([]);
  const dayLoadedRef = useRef(false);
  const hintsRef = useRef<HintsState>(EMPTY_HINTS);
  const storedRef = useRef<PositiveBayStored>({ version: 1, events: [], snapshot: null });

  const load = useCallback(async (fullDay = false) => {
    setLoading(true);
    setError(null);
    try {
      const now = Date.now();
      const today = utcDayKey(now);
      const todayStart = utcDayStartMs(now);
      const dayChanged = dayKeyRef.current !== today;
      if (dayChanged) {
        dayKeyRef.current = today;
        dayLoadedRef.current = false;
        hintsRef.current = { ...EMPTY_HINTS };
        setHints(hintsRef.current);
      }

      const loadDay = fullDay || dayChanged || !dayLoadedRef.current;
      const dayMinutes = positiveBayDayWindowMinutes(now);
      const windowMinutes = loadDay
        ? Math.max(dayMinutes, POSITIVE_BAY_LONG_WINDOW_MINUTES)
        : POSITIVE_BAY_LONG_WINDOW_MINUTES;
      const needsBackfill = needsPositiveBayHistoryBackfill(
        storedRef.current,
        now,
        (POSITIVE_BAY_LONG_WINDOW_MINUTES - 1) * MINUTE_MS,
      );
      const fetchMinutes = needsBackfill
        ? Math.max(windowMinutes, HISTORY_FETCH_MINUTES)
        : windowMinutes;
      let data = await fetchPositiveBay(now, fetchMinutes);
      if (data.series.length === 0) {
        throw new Error("Keine Station liefert Daten");
      }
      // Retry only the failed stations once instead of reloading all stations.
      if (data.failed.length > 0 && data.failed.length < POSITIVE_BAY_STATIONS.length) {
        const failedCodes = data.failed.map((f) => f.code);
        await new Promise((resolve) => window.setTimeout(resolve, 800));
        const retry = await fetchPositiveBay(now, fetchMinutes, failedCodes);
        if (retry.series.length > 0) {
          const byCode = new Map(data.series.map((s) => [s.code, s]));
          for (const s of retry.series) byCode.set(s.code, s);
          data = {
            fetchedAt: new Date().toISOString(),
            series: [...byCode.values()],
            failed: retry.failed,
          };
        }
      }
      const analysis = analyzePositiveBay(data.series, now, windowMinutes);
      const state = positiveBayState(analysis, now);
      setResult({ data, analysis, state, now });

      // Keep a 7-day event history in localStorage and merge the current window.
      // On the first load (or after a gap) fill older days from the same GIN data.
      const previousStored = storedRef.current;
      let backfillFrom: number | null = null;
      const incoming: PositiveBayHistoryEvent[] = analysis.eventDetails.map((d) => ({
        time: d.time,
        peakNt: d.peakNt,
        strongStations: d.strongStations,
        nightStations: d.nightStations,
      }));
      if (needsBackfill) {
        const historyAnalysis = analyzePositiveBay(data.series, now, HISTORY_FETCH_MINUTES);
        backfillFrom = historyAnalysis.startMs;
        for (const d of historyAnalysis.eventDetails) {
          incoming.push({
            time: d.time,
            peakNt: d.peakNt,
            strongStations: d.strongStations,
            nightStations: d.nightStations,
          });
        }
      }
      const historyMerged = mergePositiveBayHistory(previousStored.events, incoming, now);
      const todayEvents = historyMerged
        .filter((e) => e.time >= todayStart && e.time <= now)
        .map((e) => e.time);
      dayEventsRef.current = todayEvents;
      setDayEvents(todayEvents);
      setHistory(historyMerged);

      let historyFrom = previousStored.historyFrom ?? null;
      let historyTo = previousStored.historyTo ?? null;
      if (needsBackfill) {
        // Only mark the full range as covered when every station answered.
        if (backfillFrom !== null && data.failed.length === 0) {
          historyFrom = backfillFrom;
          historyTo = now;
        }
      } else {
        historyTo = now;
      }

      const chartFrom = Math.max(0, analysis.times.length - POSITIVE_BAY_CHART_MINUTES);
      const snapshot: PositiveBaySnapshot = {
        savedAt: now,
        fetchedAt: data.fetchedAt,
        indexNow: state.indexNow,
        indexTime: state.indexTime,
        peakStation: state.peakStation,
        stationCountNow: state.stationCountNow,
        strongStationCountNow: state.strongStationCountNow,
        elevated: state.elevated,
        active: state.active,
        lastEvent: state.lastEvent,
        eventAgeMinutes: state.eventAgeMinutes,
        chartTimes: analysis.times.slice(chartFrom),
        chartIndex: analysis.index.slice(chartFrom),
        analysisStartMs: analysis.startMs,
        analysisEndMs: analysis.endMs,
      };
      storedRef.current = {
        version: 1,
        events: historyMerged,
        snapshot,
        historyFrom,
        historyTo,
      };
      writePositiveBayStored(storedRef.current);
      setCached(snapshot);
      if (loadDay) dayLoadedRef.current = true;

      // Check today's events while any result is still open. A found hint is final;
      // otherwise both sources and 30 minutes of age are required.
      const current = hintsRef.current;
      const lagMs = POSITIVE_BAY_HINT_FINALIZE_MINUTES * MINUTE_MS;
      const covered = (t: number) =>
        current.onsetOk &&
        current.groundOk &&
        current.groundCoverEndMs !== null &&
        now >= t + lagMs &&
        current.groundCoverEndMs >= t + lagMs;
      const matched = (t: number) =>
        positiveBayHintsInWindow(t, current.onsetHints).length > 0 ||
        positiveBayHintsInWindow(t, current.groundHints).length > 0;
      if (dayEventsRef.current.some((t) => !matched(t) && !covered(t))) {
        const [onsetResult, groundResult] = await Promise.all([
          loadOnsetForecastHints(ONSET_THRESHOLDS, now),
          loadGroundHints(now, current.groundOk ? POSITIVE_BAY_WINDOW_MINUTES : dayMinutes),
        ]);
        const next: HintsState = {
          ...current,
          onsetOk: onsetResult.ok,
          onsetError: onsetResult.error,
          onsetHints: onsetResult.ok ? onsetResult.hints : current.onsetHints,
        };
        if (groundResult.ok) {
          const ground = new Map<number, PositiveBayHint>();
          for (const hint of current.groundHints) ground.set(hint.time, hint);
          for (const hint of groundResult.hints) ground.set(hint.time, hint);
          next.groundOk = true;
          next.groundError = null;
          next.groundHints = [...ground.values()].sort((a, b) => a.time - b.time);
          if (groundResult.endMs !== null) {
            next.groundCoverEndMs = Math.max(
              current.groundCoverEndMs ?? groundResult.endMs,
              groundResult.endMs,
            );
          }
        } else {
          next.groundError = groundResult.error;
        }
        hintsRef.current = next;
        setHints(next);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unbekannter Fehler");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const stored = readPositiveBayStored();
    storedRef.current = stored;
    setHistory(stored.events);
    setCached(stored.snapshot);
    void load(true);
    const timer = window.setInterval(() => {
      void load(false);
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  const shown = useMemo(() => {
    if (!result) return null;
    const a = result.analysis;
    const from = Math.max(0, a.times.length - POSITIVE_BAY_CHART_MINUTES);
    return {
      times: a.times.slice(from),
      index: a.index.slice(from),
    };
  }, [result]);

  const stationRows = useMemo(() => {
    if (!result) return [];
    const { analysis, now } = result;
    return POSITIVE_BAY_STATIONS.map((meta) => {
      const d = analysis.delta[meta.code];
      let idx = -1;
      if (d) {
        for (let i = analysis.times.length - 1; i >= 0; i--) {
          if (d[i] !== null) {
            idx = i;
            break;
          }
        }
      }
      const time = idx >= 0 ? analysis.times[idx] : null;
      const nightNow = isNightSector(meta.longitude, analysis.endMs);
      const nextStart = nightNow ? null : nextNightSectorStartMs(meta.longitude, now);
      const nightEnd = nightNow ? nightSectorEndMs(meta.longitude, now) : null;
      return {
        meta,
        value: idx >= 0 && d ? d[idx] : null,
        time,
        ageMin: time !== null ? (now - time) / 60_000 : null,
        nightNow,
        nextStart,
        nightInMin: nextStart !== null ? (nextStart - now) / 60_000 : null,
        nightEnd,
        nightLeftMin: nightEnd !== null ? (nightEnd - now) / 60_000 : null,
      };
    });
  }, [result]);

  const checks = useMemo(() => {
    if (!result) return [];
    return checkPositiveBayEvents(dayEvents, [...hints.onsetHints, ...hints.groundHints], {
      nowMs: result.now,
      onsetChecked: hints.onsetOk,
      groundChecked: hints.groundOk,
      groundCoverEndMs: hints.groundCoverEndMs,
    });
  }, [dayEvents, hints, result]);

  const daySummary = useMemo(() => {
    if (!result) return null;
    return summarizePositiveBayDay(checks, result.now);
  }, [checks, result]);

  if (error && !result && !cached) {
    return (
      <div className="card" style={{ marginTop: 14 }}>
        <h3>Positivbucht-Index: unabhängige Gegenprobe</h3>
        <div className="alert error">
          Positivbucht-Daten konnten nicht geladen werden: {error}
        </div>
      </div>
    );
  }

  if (!result && cached) {
    const peakMeta =
      cached.peakStation !== null
        ? POSITIVE_BAY_STATIONS.find((s) => s.code === cached.peakStation) ?? null
        : null;
    const cachedAgeMin =
      cached.indexTime !== null ? Math.max(0, (cached.savedAt - cached.indexTime) / 60_000) : null;
    return (
      <div className="card" style={{ marginTop: 14 }} data-pbi-cached>
        <h3>Positivbucht-Index: unabhängige Gegenprobe</h3>
        {error ? (
          <div className="alert warn" style={{ marginTop: 8 }}>
            Aktualisierung fehlgeschlagen: {error}. Angezeigt wird der zuletzt gespeicherte Stand.
          </div>
        ) : (
          <div className="alert" style={{ marginTop: 8 }}>
            Zuletzt gültiger Stand aus dem Browser-Speicher ({fmtDayClock(cached.savedAt)}).
            Aktuelle Daten werden geladen …
          </div>
        )}
        <div className="grid grid-2" style={{ marginTop: 10 }}>
          <div>
            <div className="card-label">Index (gespeicherter Stand)</div>
            <div className="big">
              {fmtSigned(cached.indexNow)} <small>nT</small>
            </div>
            <dl className="kv" style={{ marginTop: 8 }}>
              <dt>Stand</dt>
              <dd>
                {fmtClock(cached.indexTime)}
                {cachedAgeMin !== null && cachedAgeMin > 5
                  ? ` (${Math.round(cachedAgeMin)} min alt beim Speichern)`
                  : ""}
              </dd>
              <dt>Stärkste Station</dt>
              <dd>
                {cached.peakStation !== null
                  ? peakMeta
                    ? `${cached.peakStation} (${peakMeta.name})`
                    : cached.peakStation
                  : "–"}
              </dd>
              <dt>Stationen im Index</dt>
              <dd>{cached.stationCountNow} (im Nachtsektor)</dd>
              <dt>Stationen ≥ Schwelle</dt>
              <dd>{cached.strongStationCountNow}</dd>
              <dt>Letztes Ereignis</dt>
              <dd>{cached.lastEvent !== null ? fmtClock(cached.lastEvent) : "–"}</dd>
            </dl>
          </div>
          <div>
            {history.length === 0 ? (
              <>
                <div className="card-label">Ereignisse der letzten 7 Tage</div>
                <p className="muted">Noch keine gespeicherten Ereignisse.</p>
              </>
            ) : (
              <details className="overview-fold">
                <summary>
                  Ereignisse der letzten 7 Tage ({history.length})
                  <MaterialIcon name="expand_more" className="disclosure-icon" />
                </summary>
                <ul className="tight" data-pbi-history>
                  {[...history].reverse().slice(0, 12).map((e) => (
                    <li key={e.time}>
                      <strong>{fmtDayClock(e.time)}</strong> — Spitze {fmtSigned(e.peakNt)} nT,{" "}
                      {e.strongStations} Stationen ≥ {POSITIVE_BAY_THRESHOLD_NT} nT
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </div>
        <div style={{ marginTop: 10 }}>
          <LineChart
            times={cached.chartTimes}
            timeMode="dm"
            xTicks={4}
            unit="nT"
            height={230}
            ariaLabel="Positivbucht-Index der letzten 24 Stunden (gespeicherter Stand)"
            tooltipMeta="Positivbucht-Index · 1-Minuten-Werte · gespeicherter Stand"
            thresholds={[
              {
                value: POSITIVE_BAY_THRESHOLD_NT,
                label: `${POSITIVE_BAY_THRESHOLD_NT} nT`,
                color: "var(--warn)",
              },
            ]}
            series={[
              {
                name: "Positivbucht-Index (nT)",
                color: "var(--warn)",
                values: cached.chartIndex,
              },
            ]}
          />
        </div>
        <p className="muted" style={{ marginTop: 8 }}>
          Gespeichert bis zum Laden der aktuellen Werte; Einträge bleiben lokal im Browser und
          werden nach 7 Tagen entfernt.
        </p>
      </div>
    );
  }

  if (!result || !shown) {
    return (
      <div className="card" style={{ marginTop: 14 }}>
        <h3>Positivbucht-Index: unabhängige Gegenprobe</h3>
        <div className="alert">Positivbucht-Daten werden geladen …</div>
      </div>
    );
  }

  const { analysis, state, data } = result;
  const stale = state.ageMinutes === null || state.ageMinutes > STALE_MINUTES;
  const nightNow = nightSectorStations(analysis.endMs);
  const nightLeaving = nightNow.map((s) => ({
    station: s,
    at: nightSectorEndMs(s.longitude, result.now),
  }));
  const upcoming = nextNightInfo(result.now);
  const nextStation = upcoming[0] ?? null;
  const peakMeta =
    state.peakStation !== null
      ? POSITIVE_BAY_STATIONS.find((s) => s.code === state.peakStation) ?? null
      : null;
  const peakLabel =
    state.peakStation !== null
      ? peakMeta
        ? `${state.peakStation} (${peakMeta.name})`
        : state.peakStation
      : "–";
  const lastEvent = state.lastEvent;
  const lastEventAge =
    lastEvent !== null ? Math.max(0, Math.round((result.now - lastEvent) / 60_000)) : null;
  const strongEnough = state.strongStationCountNow >= POSITIVE_BAY_EVENT_MIN_STATIONS;
  const recentEvent =
    lastEvent !== null &&
    state.eventAgeMinutes !== null &&
    state.eventAgeMinutes >= 0 &&
    state.eventAgeMinutes <= POSITIVE_BAY_ACTIVE_MINUTES;
  const failed = data.failed;
  const eventById = new Map<number, PositiveBayEventDetail>();
  for (const d of analysis.eventDetails) eventById.set(d.time, d);

  return (
    <div className="card" id="positivbucht" style={{ marginTop: 14 }}>
      <div className="section-head" style={{ marginBottom: 4 }}>
        <div>
          <h3>Positivbucht-Index: unabhängige Gegenprobe</h3>
          <details className="overview-fold">
            <summary>
              So funktioniert der Index
              <MaterialIcon name="expand_more" className="disclosure-icon" />
            </summary>
            <p className="muted">
              INTERMAGNET-Stationen in mittleren Breiten. Ein positiver Magnetfeld-Ausschlag nahe
              lokaler Mitternacht (20–04 Uhr Ortszeit) zeigt einen Substurm am Boden an – etwa
              10–20 Minuten nach einem AL-Onset. Der Index nutzt keinen Sonnenwind und kein Modell.
            </p>
          </details>
        </div>
        <button
          type="button"
          className="btn-with-icon"
          onClick={() => void load(true)}
          disabled={loading}
        >
          <MaterialIcon name="refresh" />
          {loading ? "Lädt …" : "Positivbucht aktualisieren"}
        </button>
      </div>

      {error ? (
        <div className="alert warn" style={{ marginTop: 8 }}>
          Letzte Aktualisierung fehlgeschlagen: {error}
        </div>
      ) : null}

      {stale && nightNow.length === 0 ? (
        <div className="alert warn">
          <strong>Keine Station im Nachtsektor.</strong> Der Nachtsektor (20–04 Uhr Ortszeit)
          umfasst gerade keine der Stationen.{" "}
          {nextStation
            ? `Nächste Station: ${nextStation.station.code} ab ${fmtClock(nextStation.at)} (in ${fmtMinutes(
                (nextStation.at - result.now) / MINUTE_MS,
              )}).`
            : ""}{" "}
          {state.indexTime !== null
            ? `Letzter gültiger Index: ${fmtSigned(state.indexNow)} nT (${fmtClock(
                state.indexTime,
              )}, ${Math.round(state.ageMinutes ?? 0)} min alt).`
            : ""}
        </div>
      ) : stale ? (
        <div className="alert warn">
          <strong>Keine aktuellen Positivbucht-Daten.</strong>{" "}
          {state.indexTime !== null
            ? `Der letzte gültige Index liegt bei ${fmtSigned(state.indexNow)} nT (${fmtClock(
                state.indexTime,
              )}, ${Math.round(state.ageMinutes ?? 0)} min alt)${
                state.peakStation ? `, stärkste Station ${state.peakStation}` : ""
              }.`
            : "Im Analysefenster gibt es keinen gültigen Index."}{" "}
          Stationen im Nachtsektor: {nightNow.map((s) => s.code).join(", ")}. Sie melden
          verspätet oder eine Station liefert gerade keine gültigen Werte.
        </div>
      ) : state.elevated && strongEnough ? (
        <div className="alert warn">
          <strong>Positivbucht aktiv.</strong> Der Index liegt bei {fmtSigned(state.indexNow)} nT
          {state.peakStation ? ` (stärkste Station ${state.peakStation})` : ""} und damit über
          der Schwelle von {POSITIVE_BAY_THRESHOLD_NT} nT ({state.strongStationCountNow}{" "}
          {state.strongStationCountNow === 1 ? "Station" : "Stationen"} über der Schwelle). Das
          ist eine nachträgliche Bestätigung eines Substurms, keine Vorhersage.
        </div>
      ) : recentEvent ? (
        <div className="alert warn">
          <strong>Positivbucht um {fmtClock(lastEvent)} erkannt.</strong> Der Index liegt bei{" "}
          {fmtSigned(state.indexNow)} nT ({state.strongStationCountNow}{" "}
          {state.strongStationCountNow === 1 ? "Station" : "Stationen"} über der Schwelle{" "}
          {POSITIVE_BAY_THRESHOLD_NT} nT, Stand {fmtClock(state.indexTime)}). Ein Ereignis gilt{" "}
          {POSITIVE_BAY_ACTIVE_MINUTES} min nach dem Überschreiten als aktiv.
        </div>
      ) : state.elevated ? (
        <div className="alert warn">
          <strong>Index über der Schwelle, aber kein Ereignis.</strong> Der Index liegt bei{" "}
          {fmtSigned(state.indexNow)} nT
          {state.peakStation ? ` (stärkste Station ${state.peakStation})` : ""}, aber nur{" "}
          {state.strongStationCountNow}{" "}
          {state.strongStationCountNow === 1 ? "Station liegt" : "Stationen liegen"} über{" "}
          {POSITIVE_BAY_THRESHOLD_NT} nT. Ein Ereignis zählt ab{" "}
          {POSITIVE_BAY_EVENT_MIN_STATIONS} Stationen. Das ist noch keine Bestätigung eines
          Substurms.
        </div>
      ) : (
        <div className="alert">
          <strong>Keine Positivbucht aktiv.</strong> Der Index liegt bei{" "}
          {fmtSigned(state.indexNow)} nT unter der Schwelle von {POSITIVE_BAY_THRESHOLD_NT} nT
          (Stand {fmtClock(state.indexTime)}). Das schließt einen Substurm nicht aus.
        </div>
      )}

      <div className="grid grid-2" style={{ marginTop: 10 }}>
        <div>
          <div className="card-label">Index (größtes ΔX im Nachtsektor)</div>
          <div className="big">
            {fmtSigned(state.indexNow)} <small>nT</small>
          </div>
          <dl className="kv" style={{ marginTop: 8 }}>
            <dt>Stand</dt>
            <dd>
              {fmtClock(state.indexTime)}
              {state.ageMinutes !== null && state.ageMinutes > 5
                ? ` (${Math.round(state.ageMinutes)} min alt)`
                : ""}
            </dd>
            <dt>Stärkste Station</dt>
            <dd>{peakLabel}</dd>
            <dt>Stationen im Index</dt>
            <dd>{state.stationCountNow} (im Nachtsektor)</dd>
            <dt>Stationen ≥ {POSITIVE_BAY_THRESHOLD_NT} nT</dt>
            <dd>
              {state.strongStationCountNow}
              {POSITIVE_BAY_EVENT_MIN_STATIONS > 1
                ? ` (Ereignis ab ${POSITIVE_BAY_EVENT_MIN_STATIONS} Stationen)`
                : ""}
            </dd>
            <dt>Nachtsektor jetzt</dt>
            <dd>
              {nightNow.length > 0
                ? nightLeaving.map((n, i) => (
                    <span key={n.station.code}>
                      {i > 0 ? ", " : ""}
                      {n.station.code} bis {fmtClock(n.at)} (noch{" "}
                      {fmtMinutes((n.at - result.now) / MINUTE_MS)})
                    </span>
                  ))
                : "keine Station"}
              {nextStation
                ? ` · nächste: ${nextStation.station.code} in ${fmtMinutes(
                    (nextStation.at - result.now) / MINUTE_MS,
                  )}`
                : ""}
            </dd>
            <dt>Ereignisse im Analysefenster (26 h)</dt>
            <dd>{analysis.events.length}</dd>
            <dt>Letztes Ereignis</dt>
            <dd>
              {lastEvent !== null ? fmtClock(lastEvent) : "–"}
              {lastEventAge !== null ? ` (vor ${lastEventAge} min)` : ""}
            </dd>
            <dt>Schwelle</dt>
            <dd>
              {POSITIVE_BAY_THRESHOLD_NT} nT, 30 min Sperrzeit
              {POSITIVE_BAY_EVENT_MIN_STATIONS > 1
                ? `, mindestens ${POSITIVE_BAY_EVENT_MIN_STATIONS} Stationen`
                : ""}
            </dd>
          </dl>
        </div>
        <div>
          <div className="card-label">Gegenprobe: Vorhersagen und Boden-Hinweise</div>
          {daySummary ? (
            <p style={{ marginTop: 4, marginBottom: 6 }} data-pbi-day-summary>
              <strong>
                Heute (UTC): {daySummary.total}{" "}
                {daySummary.total === 1 ? "Ereignis" : "Ereignisse"}
              </strong>
              {" · "}
              {daySummary.matched} bestätigt Vorhersage
              {" · "}
              {daySummary.unmatched} ohne Vorhersage
              {daySummary.pending > 0 ? ` · ${daySummary.pending} in Prüfung` : ""}
            </p>
          ) : null}
          {checks.length === 0 ? (
            <p className="muted" style={{ marginTop: 4 }}>
              Keine Positivbucht-Ereignisse heute (UTC).
            </p>
          ) : (
            <details className="overview-fold overview-fold-tight">
              <summary>
                Ereignisse heute ({checks.length})
                <MaterialIcon name="expand_more" className="disclosure-icon" />
              </summary>
              <ul className="tight" data-pbi-event-checks>
                {[...checks].reverse().map((c) => {
                  const detail = eventById.get(c.eventTime);
                  return (
                    <li key={c.eventTime}>
                      <strong>{fmtClock(c.eventTime)}</strong>{" "}
                      <span className="muted">
                        (vor {Math.max(0, Math.round((result.now - c.eventTime) / 60_000))} min)
                      </span>
                      {" — "}
                      {c.status === "matched" ? (
                        <strong>bestätigt Vorhersage</strong>
                      ) : c.status === "unmatched" ? (
                        <span>ohne Vorhersage</span>
                      ) : (
                        <span>Prüfung läuft</span>
                      )}
                      {detail ? (
                        <div className="muted">
                          Spitze {fmtSigned(detail.peakNt)} nT · {detail.strongStations}{" "}
                          {detail.strongStations === 1 ? "Station" : "Stationen"} ≥{" "}
                          {POSITIVE_BAY_THRESHOLD_NT} nT · {detail.nightStations} im Nachtsektor
                        </div>
                      ) : null}
                      {c.hints.length > 0 ? (
                        <div className="muted">{c.hints.map(fmtHint).join(" · ")}</div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
          {hints.onsetError || hints.groundError ? (
            <div className="alert warn" style={{ marginTop: 8 }}>
              Hinweisquellen nicht vollständig:{" "}
              {[
                hints.onsetError ? `Onset-Archiv: ${hints.onsetError}` : null,
                hints.groundError ? `Boden-Ring: ${hints.groundError}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
          ) : null}
          <details className="overview-fold">
            <summary>
              Trefferfenster und Prüfregeln
              <MaterialIcon name="expand_more" className="disclosure-icon" />
            </summary>
            <p className="muted">
              Trefferfenster fest: [Ereignis − {POSITIVE_BAY_HINT_LOOKBACK_MINUTES} min, Ereignis]
              in UTC. Onset-Prognose = archivierte Ausgabe (LightGBM/XGBoost, 15/30/60 min) ab
              ihrer 5-%-Alarmschwelle, gezählt mit dem Zeitpunkt der Ausgabe. Boden-Hinweis =
              Ring-Onset, gezählt mit dem Zeitpunkt des Onsets. Ein Ergebnis ist endgültig,
              sobald beide Quellen vorliegen und das Ereignis mindestens{" "}
              {POSITIVE_BAY_HINT_FINALIZE_MINUTES} min alt ist. Die Tageszählung gilt für den
              laufenden UTC-Tag.
            </p>
          </details>
          <div style={{ marginTop: 10 }}>
            {history.length === 0 ? (
              <>
                <div className="card-label">Ereignisse der letzten 7 Tage (lokal gespeichert)</div>
                <p className="muted" style={{ marginTop: 4 }}>
                  Noch keine gespeicherten Ereignisse.
                </p>
              </>
            ) : (
              <details className="overview-fold">
                <summary>
                  Ereignisse der letzten 7 Tage ({history.length}) · lokal gespeichert
                  <MaterialIcon name="expand_more" className="disclosure-icon" />
                </summary>
                <ul className="tight" data-pbi-history>
                  {[...history].reverse().map((e) => (
                    <li key={e.time}>
                      <strong>{fmtDayClock(e.time)}</strong> — Spitze {fmtSigned(e.peakNt)} nT,{" "}
                      {e.strongStations} {e.strongStations === 1 ? "Station" : "Stationen"} ≥{" "}
                      {POSITIVE_BAY_THRESHOLD_NT} nT ({e.nightStations} im Nachtsektor)
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <details className="overview-fold">
              <summary>
                Lokale Speicherung
                <MaterialIcon name="expand_more" className="disclosure-icon" />
              </summary>
              <p className="muted">
                Gespeichert nur in diesem Browser (Schlüssel substorm-positive-bay-v1), höchstens
                7 Tage. Der zuletzt gültige Stand wird ebenfalls dort gehalten, damit die Kachel
                beim Neuladen sofort etwas zeigt.
              </p>
            </details>
          </div>
        </div>
      </div>

      <div style={{ marginTop: 10 }}>
        <LineChart
          times={shown.times}
          timeMode="dm"
          xTicks={4}
          unit="nT"
          height={230}
          ariaLabel="Positivbucht-Index der letzten 24 Stunden"
          tooltipMeta="Positivbucht-Index · 1-Minuten-Werte · INTERMAGNET"
          thresholds={[
            {
              value: POSITIVE_BAY_THRESHOLD_NT,
              label: `${POSITIVE_BAY_THRESHOLD_NT} nT`,
              color: "var(--warn)",
            },
          ]}
          series={[
            {
              name: "Positivbucht-Index (nT)",
              color: "var(--warn)",
              values: shown.index,
            },
          ]}
        />
      </div>

      <details className="overview-fold">
        <summary>
          Stationstabelle ({stationRows.length}{" "}
          {stationRows.length === 1 ? "Station" : "Stationen"})
          <MaterialIcon name="expand_more" className="disclosure-icon" />
        </summary>
        <p className="muted activity-table-hint">
          Tabelle seitlich wischen, um alle Spalten zu sehen.
        </p>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Station</th>
                <th className="num">ΔX zuletzt</th>
                <th className="num">Nachtsektor (20–04)</th>
                <th className="num">Stand</th>
              </tr>
            </thead>
            <tbody>
              {stationRows.map((r) => (
                <tr key={r.meta.code}>
                  <td>
                    <strong>{r.meta.code}</strong>{" "}
                    <span className="muted">
                      {r.meta.name} · {fmtCoords(r.meta.latitude, r.meta.longitude)}
                    </span>
                  </td>
                  <td className="num">{fmtSigned(r.value)} nT</td>
                  <td className="num">
                    {r.nightNow && r.nightEnd !== null
                      ? `bis ${fmtClock(r.nightEnd)} (noch ${fmtMinutes(r.nightLeftMin ?? 0)})`
                      : r.nextStart !== null
                        ? `ab ${fmtClock(r.nextStart)} (in ${fmtMinutes(r.nightInMin ?? 0)})`
                        : "nein"}
                  </td>
                  <td className="num">
                    {r.time !== null
                      ? `${fmtClock(r.time)}${
                          r.ageMin !== null && r.ageMin > 5
                            ? ` (${Math.round(r.ageMin)} min alt)`
                            : ""
                        }`
                      : "keine Daten"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <details className="overview-fold">
        <summary>
          Berechnung, Prüfung und Datenstand
          <MaterialIcon name="expand_more" className="disclosure-icon" />
        </summary>
        <p className="muted">
          ΔX = X (Nordkomponente) minus Median der 2 Stunden [−120, −60] min vor dem jeweiligen
          Zeitpunkt (mindestens 30 gültige Werte). Index = größtes ΔX der Stationen im
          Nachtsektor (lokale Zeit 20–04 Uhr, Näherung aus der Länge; mindestens eine Station mit
          gültigem Wert nötig). Ereignis = neuer Anstieg über {POSITIVE_BAY_THRESHOLD_NT} nT mit
          30 min Sperrzeit{" "}
          {POSITIVE_BAY_EVENT_MIN_STATIONS > 1
            ? ` und mindestens ${POSITIVE_BAY_EVENT_MIN_STATIONS} Stationen über der Schwelle`
            : ""}
          ; aktiv bis {POSITIVE_BAY_ACTIVE_MINUTES} min nach dem Ereignis oder bei mindestens{" "}
          {POSITIVE_BAY_THRESHOLD_NT} nT. Daten: INTERMAGNET „best-avail“ 1-min-Werte (xyzf) über
          BGS GIN/HAPI, vorläufig, Quellenangabe erforderlich. Offline-Prüfung{" "}
          {VALIDATION.period} (vor dem Testfenster, {VALIDATION.alOnsets} AL-Onsets): Bei{" "}
          {VALIDATION.thresholdNt} nT bestätigt der Index {fmtPct(VALIDATION.confirmedShare)} der
          Onsets; {fmtPct(VALIDATION.controlMinuteShare)} der Kontrollminuten liegen darüber.
          Median-Peak {fmtNumber(VALIDATION.medianPeakNt, 1)} nT, Median-Zeitversatz{" "}
          {VALIDATION.medianLagMinutes} min. Ereignisse: {fmtNumber(VALIDATION.eventsPerDay, 2)}
          /Tag, davon {fmtPct(VALIDATION.eventMatchShare)} mit AL-Onset-Bezug (
          {fmtNumber(VALIDATION.unmatchedEventsPerDay, 2)}/Tag ohne). Der Index fließt in kein
          Modell ein. Für den Live-Abgleich lädt die Kachel bei Tagesereignissen zusätzlich das
          Onset-Archiv (Branch onset-log) und den Boden-Ring (sieben Stationen). Fehlgeschlagene
          Stationen werden einzeln erneut abgerufen. Fenster:{" "}
          {fmtDateTime(new Date(analysis.startMs).toISOString())} bis{" "}
          {fmtDateTime(new Date(analysis.endMs).toISOString())} · geladen um{" "}
          {fmtDateTime(data.fetchedAt)}.
          {failed.length > 0
            ? ` Nicht geladen: ${failed.map((f) => `${f.code} (${f.message})`).join("; ")}.`
            : ""}
        </p>
      </details>
    </div>
  );
}
