"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import LineChart from "@/components/LineChart";
import MaterialIcon from "@/components/MaterialIcon";
import {
  analyzePositiveBay,
  checkPositiveBayEvents,
  fetchPositiveBay,
  isNightSector,
  POSITIVE_BAY_ACTIVE_MINUTES,
  POSITIVE_BAY_DISPLAY_MINUTES,
  POSITIVE_BAY_HINT_FINALIZE_MINUTES,
  POSITIVE_BAY_HINT_LOOKBACK_MINUTES,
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
  type PositiveBayHint,
  type PositiveBayState,
} from "@/lib/positive-bay";
import {
  loadGroundHints,
  loadOnsetForecastHints,
  positiveBayDayWindowMinutes,
} from "@/lib/positive-bay-hints";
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

export default function PositiveBayIndex() {
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dayEvents, setDayEvents] = useState<number[]>([]);
  const [hints, setHints] = useState<HintsState>(EMPTY_HINTS);
  const dayKeyRef = useRef<string | null>(null);
  const dayEventsRef = useRef<number[]>([]);
  const dayLoadedRef = useRef(false);
  const hintsRef = useRef<HintsState>(EMPTY_HINTS);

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
        dayEventsRef.current = [];
        dayLoadedRef.current = false;
        hintsRef.current = { ...EMPTY_HINTS };
        setDayEvents([]);
        setHints(hintsRef.current);
      }

      const loadDay = fullDay || dayChanged || !dayLoadedRef.current;
      const dayMinutes = positiveBayDayWindowMinutes(now);
      const data = await fetchPositiveBay(
        now,
        loadDay ? dayMinutes : POSITIVE_BAY_WINDOW_MINUTES,
      );
      if (data.series.length === 0) {
        throw new Error("Keine Station liefert Daten.");
      }
      const analysis = analyzePositiveBay(data.series, now, POSITIVE_BAY_WINDOW_MINUTES);
      setResult({ data, analysis, state: positiveBayState(analysis, now), now });

      const merge = (events: number[]) => {
        const known = new Set(dayEventsRef.current);
        let changed = false;
        for (const t of events) {
          if (t >= todayStart && !known.has(t)) {
            known.add(t);
            changed = true;
          }
        }
        if (changed) {
          const merged = [...known].sort((a, b) => a - b);
          dayEventsRef.current = merged;
          setDayEvents(merged);
        }
      };
      merge(analysis.events);
      if (loadDay) {
        const dayAnalysis = analyzePositiveBay(data.series, now, dayMinutes);
        merge(dayAnalysis.events);
        dayLoadedRef.current = true;
      }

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
    void load(true);
    const timer = window.setInterval(() => {
      void load(false);
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  const shown = useMemo(() => {
    if (!result) return null;
    const a = result.analysis;
    const from = Math.max(0, a.times.length - POSITIVE_BAY_DISPLAY_MINUTES);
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
      return {
        meta,
        value: idx >= 0 && d ? d[idx] : null,
        time,
        ageMin: time !== null ? (now - time) / 60_000 : null,
        nightNow: isNightSector(meta.longitude, analysis.endMs),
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

  if (error && !result) {
    return (
      <div className="card" style={{ marginTop: 14 }}>
        <h3>Positivbucht-Index: unabhängige Gegenprobe</h3>
        <div className="alert error">
          Positivbucht-Daten konnten nicht geladen werden: {error}
        </div>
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
    state.indexTime !== null && lastEvent !== null
      ? Math.max(0, Math.round((state.indexTime - lastEvent) / 60_000))
      : null;
  const failed = data.failed;

  return (
    <div className="card" style={{ marginTop: 14 }}>
      <div className="section-head" style={{ marginBottom: 4 }}>
        <div>
          <h3>Positivbucht-Index: unabhängige Gegenprobe</h3>
          <p className="muted" style={{ margin: 0 }}>
            Sechs INTERMAGNET-Stationen in mittleren Breiten. Ein positiver Magnetfeld-Ausschlag
            nahe lokaler Mitternacht (21–03 Uhr Ortszeit) zeigt einen Substurm am Boden an –
            etwa 10–20 Minuten nach einem AL-Onset. Der Index nutzt keinen Sonnenwind und kein
            Modell.
          </p>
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

      {stale ? (
        <div className="alert warn">
          <strong>Keine aktuellen Positivbucht-Daten.</strong>{" "}
          {state.indexTime !== null
            ? `Der letzte gültige Index liegt bei ${fmtSigned(state.indexNow)} nT (${fmtClock(
                state.indexTime,
              )}, ${Math.round(state.ageMinutes ?? 0)} min alt)${
                state.peakStation ? `, stärkste Station ${state.peakStation}` : ""
              }.`
            : "Im Analysefenster gibt es keinen gültigen Index."}{" "}
          In dieser Zeit liegt keine Station im Nachtsektor oder die Stationen melden verspätet.
        </div>
      ) : state.elevated ? (
        <div className="alert warn">
          <strong>Positivbucht aktiv.</strong> Der Index liegt bei {fmtSigned(state.indexNow)} nT
          {state.peakStation ? ` (stärkste Station ${state.peakStation})` : ""} und damit über
          der Schwelle von {POSITIVE_BAY_THRESHOLD_NT} nT. Das ist eine nachträgliche
          Bestätigung eines Substurms, keine Vorhersage.
        </div>
      ) : state.active ? (
        <div className="alert warn">
          <strong>
            Positivbucht vor {Math.max(0, Math.round(state.eventAgeMinutes ?? 0))} min erkannt.
          </strong>{" "}
          Der Index ist auf {fmtSigned(state.indexNow)} nT zurückgegangen. Ein Ereignis gilt{" "}
          {POSITIVE_BAY_ACTIVE_MINUTES} min nach dem Überschreiten als aktiv.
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
            <dd>
              {state.stationCountNow} (im Nachtsektor)
            </dd>
            <dt>Ereignisse im Analysefenster (6 h)</dt>
            <dd>{analysis.events.length}</dd>
            <dt>Letztes Ereignis</dt>
            <dd>
              {lastEvent !== null ? fmtClock(lastEvent) : "–"}
              {lastEventAge !== null ? ` (vor ${lastEventAge} min)` : ""}
            </dd>
            <dt>Schwelle</dt>
            <dd>{POSITIVE_BAY_THRESHOLD_NT} nT, 30 min Sperrzeit</dd>
          </dl>
        </div>
        <div>
          <div className="card-label">Gegenprobe: Vorhersagen und Boden-Hinweise</div>
          {daySummary ? (
            <p style={{ marginTop: 4, marginBottom: 6 }} data-pbi-day-summary>
              <strong>Heute (UTC): {daySummary.total} Ereignisse</strong>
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
            <ul className="tight" style={{ marginTop: 4 }} data-pbi-event-checks>
              {[...checks].reverse().map((c) => (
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
                  {c.hints.length > 0 ? (
                    <div className="muted">{c.hints.map(fmtHint).join(" · ")}</div>
                  ) : null}
                </li>
              ))}
            </ul>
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
          <p className="muted" style={{ marginTop: 8 }}>
            Trefferfenster fest: [Ereignis − {POSITIVE_BAY_HINT_LOOKBACK_MINUTES} min, Ereignis]
            in UTC. Onset-Prognose = archivierte Ausgabe (LightGBM/XGBoost, 15/30/60 min) ab
            ihrer 5-%-Alarmschwelle, gezählt mit dem Zeitpunkt der Ausgabe. Boden-Hinweis =
            Ring-Onset, gezählt mit dem Zeitpunkt des Onsets. Ein Ergebnis ist endgültig,
            sobald beide Quellen vorliegen und das Ereignis mindestens{" "}
            {POSITIVE_BAY_HINT_FINALIZE_MINUTES} min alt ist. Die Tageszählung gilt für den
            laufenden UTC-Tag und wird nicht gespeichert.
          </p>
        </div>
      </div>

      <div style={{ marginTop: 10 }}>
        <LineChart
          times={shown.times}
          timeMode="hm"
          unit="nT"
          height={230}
          ariaLabel="Positivbucht-Index der letzten drei Stunden"
          series={[
            {
              name: `Positivbucht-Index (nT), größtes ΔX im Nachtsektor; Schwelle ${POSITIVE_BAY_THRESHOLD_NT} nT`,
              color: "var(--warn)",
              values: shown.index,
            },
          ]}
        />
      </div>

      <div className="table-scroll" style={{ marginTop: 10 }}>
        <table>
          <thead>
            <tr>
              <th>Station</th>
              <th className="num">ΔX zuletzt</th>
              <th className="num">Nachtsektor (21–03)</th>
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
                <td className="num">{r.nightNow ? "ja" : "nein"}</td>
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

      <p className="muted" style={{ marginTop: 8 }}>
        ΔX = X (Nordkomponente) minus Median der 2 Stunden [−120, −60] min vor dem jeweiligen
        Zeitpunkt (mindestens 30 gültige Werte). Index = größtes ΔX der Stationen im
        Nachtsektor (lokale Zeit 21–03 Uhr, Näherung aus der Länge; mindestens eine Station
        nötig). Ereignis = neuer Anstieg über {POSITIVE_BAY_THRESHOLD_NT} nT mit 30 min
        Sperrzeit; aktiv bis {POSITIVE_BAY_ACTIVE_MINUTES} min nach dem Ereignis oder bei
        mindestens {POSITIVE_BAY_THRESHOLD_NT} nT. Daten: INTERMAGNET „best-avail“ 1-min-Werte
        (xyzf) über BGS GIN/HAPI, vorläufig, Quellenangabe erforderlich. Offline-Prüfung{" "}
        {VALIDATION.period} (vor dem Testfenster, {VALIDATION.alOnsets} AL-Onsets): Bei{" "}
        {VALIDATION.thresholdNt} nT bestätigt der Index {fmtPct(VALIDATION.confirmedShare)} der
        Onsets; {fmtPct(VALIDATION.controlMinuteShare)} der Kontrollminuten liegen darüber.
        Median-Peak {fmtNumber(VALIDATION.medianPeakNt, 1)} nT, Median-Zeitversatz{" "}
        {VALIDATION.medianLagMinutes} min. Ereignisse: {fmtNumber(VALIDATION.eventsPerDay, 2)}
        /Tag, davon {fmtPct(VALIDATION.eventMatchShare)} mit AL-Onset-Bezug (
        {fmtNumber(VALIDATION.unmatchedEventsPerDay, 2)}/Tag ohne). Der Index fließt in kein
        Modell ein. Für den Live-Abgleich lädt die Kachel bei Tagesereignissen zusätzlich das
        Onset-Archiv (Branch onset-log) und den Boden-Ring (sieben Stationen).
        Fenster: {fmtDateTime(new Date(analysis.startMs).toISOString())} bis{" "}
        {fmtDateTime(new Date(analysis.endMs).toISOString())} · geladen um{" "}
        {fmtDateTime(data.fetchedAt)}.
        {failed.length > 0
          ? ` Nicht geladen: ${failed.map((f) => `${f.code} (${f.message})`).join("; ")}.`
          : ""}
      </p>
    </div>
  );
}
