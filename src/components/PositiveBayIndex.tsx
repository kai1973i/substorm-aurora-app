"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import LineChart from "@/components/LineChart";
import MaterialIcon from "@/components/MaterialIcon";
import {
  analyzePositiveBay,
  fetchPositiveBay,
  isNightSector,
  POSITIVE_BAY_ACTIVE_MINUTES,
  POSITIVE_BAY_DISPLAY_MINUTES,
  POSITIVE_BAY_STATIONS,
  POSITIVE_BAY_THRESHOLD_NT,
  POSITIVE_BAY_VALIDATION,
  positiveBayState,
  type PositiveBayAnalysis,
  type PositiveBayData,
  type PositiveBayState,
} from "@/lib/positive-bay";

interface Result {
  data: PositiveBayData;
  analysis: PositiveBayAnalysis;
  state: PositiveBayState;
  now: number;
}

const REFRESH_MS = 120_000;
const STALE_MINUTES = 90;
const VALIDATION = POSITIVE_BAY_VALIDATION.mayOct2026;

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

export default function PositiveBayIndex() {
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const now = Date.now();
      const data = await fetchPositiveBay(now);
      if (data.series.length === 0) {
        throw new Error("Keine Station liefert Daten.");
      }
      const analysis = analyzePositiveBay(data.series, now);
      setResult({ data, analysis, state: positiveBayState(analysis, now), now });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unbekannter Fehler");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      void load();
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
          onClick={() => void load()}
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
          <div className="card-label">Ereignisse in den letzten 3 Stunden</div>
          {state.recentEvents.length === 0 ? (
            <p className="muted" style={{ marginTop: 4 }}>
              Keine Ereignisse im Anzeigefenster.
            </p>
          ) : (
            <ul className="tight" style={{ marginTop: 4 }}>
              {[...state.recentEvents].reverse().map((t) => (
                <li key={t}>
                  {fmtClock(t)}
                  {state.indexTime !== null
                    ? ` (vor ${Math.max(0, Math.round((state.indexTime - t) / 60_000))} min)`
                    : ""}
                </li>
              ))}
            </ul>
          )}
          <p className="muted" style={{ marginTop: 8 }}>
            Gegenprobe zu den Vorhersagen: Der Index nutzt nur Bodenmagnetometer. Ein Ereignis
            bestätigt einen Onset erst nachträglich und ersetzt keine amtliche Warnung.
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
        Modell ein. Fenster: {fmtDateTime(new Date(analysis.startMs).toISOString())} bis{" "}
        {fmtDateTime(new Date(analysis.endMs).toISOString())} · geladen um{" "}
        {fmtDateTime(data.fetchedAt)}.
        {failed.length > 0
          ? ` Nicht geladen: ${failed.map((f) => `${f.code} (${f.message})`).join("; ")}.`
          : ""}
      </p>
    </div>
  );
}
