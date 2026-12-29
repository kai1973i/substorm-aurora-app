"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import LineChart from "@/components/LineChart";
import MaterialIcon from "@/components/MaterialIcon";
import groundValRaw from "../../public/data/validation-ground-substorm.json";
import {
  analyzeRing,
  fetchGroundRing,
  ONSET_RECENT_MINUTES,
  RING_DISPLAY_MINUTES,
  RING_FAILURE_LABELS,
  RING_MIN_STATIONS,
  RING_ONSET_CONFIRM_DROP_NT,
  RING_ONSET_CONFIRM_STATIONS,
  RING_STATIONS,
  ringGapRuns,
  ringState,
  ringStationsAt,
  type GroundRingData,
  type RingAnalysis,
  type RingFailure,
  type RingState,
} from "@/lib/ground-ring";

interface GroundValidation {
  year: number;
  alOnsetsEvaluable: number;
  matchedAlOnsets: number;
  hitRate: number | null;
  matchedGroundOnsets: number;
  precision: number | null;
  correlationIlAl: number | null;
  offsetMedianMin: number | null;
  method: { matchWindowMin: number };
}

const groundVal = groundValRaw as unknown as GroundValidation;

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

function fmtPct(x: number | null): string {
  if (x === null || !Number.isFinite(x)) return "–";
  return `${(x * 100).toLocaleString("de-DE", { maximumFractionDigits: 1 })} %`;
}

function failureText(failure: RingFailure): string {
  return `${RING_FAILURE_LABELS[failure.kind]} (${failure.message})`;
}

interface Result {
  ring: GroundRingData;
  analysis: RingAnalysis;
  state: RingState;
  now: number;
}

const STALE_MINUTES = 90;
const INDEX_AGE_WARN_MINUTES = 10;

export default function GroundSubstorm() {
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    setError(null);
    try {
      const now = Date.now();
      const ring = await fetchGroundRing(now);
      if (ring.series.length === 0) {
        throw new Error("Keine Ring-Station liefert Daten.");
      }
      const analysis = analyzeRing(ring.series, now);
      setResult({ ring, analysis, state: ringState(analysis, now), now });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unbekannter Fehler");
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const run = () => {
      if (document.visibilityState === "visible") void load();
    };
    run();
    const timer = window.setInterval(run, 120_000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [load]);

  const shown = useMemo(() => {
    if (!result) return null;
    const a = result.analysis;
    const from = Math.max(0, a.times.length - RING_DISPLAY_MINUTES);
    return {
      times: a.times.slice(from),
      il: a.il.slice(from),
      from,
    };
  }, [result]);

  const gapRuns = useMemo(
    () => (shown ? ringGapRuns(shown.times, shown.il) : []),
    [shown],
  );

  const gapBands = useMemo(() => {
    if (!shown) return [];
    return gapRuns.map((gap) => {
      const fromIndex = Math.max(0, gap.startIndex - 1);
      const toIndex = Math.min(shown.times.length - 1, gap.endIndex + 1);
      return {
        from: shown.times[fromIndex] ?? gap.startMs,
        to: shown.times[toIndex] ?? gap.endMs,
        label: `${gap.minutes} min`,
      };
    });
  }, [gapRuns, shown]);

  const stationRows = useMemo(() => {
    if (!result) return [];
    const a = result.analysis;
    const shownFrom = Math.max(0, a.times.length - RING_DISPLAY_MINUTES);
    const totalMinutes = a.times.length - shownFrom;
    return RING_STATIONS.map((meta) => {
      const d = a.delta[meta.code];
      let idx = -1;
      if (d) {
        for (let i = a.times.length - 1; i >= 0; i--) {
          if (d[i] !== null) {
            idx = i;
            break;
          }
        }
      }
      let validMinutes = 0;
      if (d) {
        for (let i = shownFrom; i < a.times.length; i++) {
          if (d[i] !== null) validMinutes++;
        }
      }
      const time = idx >= 0 ? a.times[idx] : null;
      return {
        meta,
        value: idx >= 0 && d ? d[idx] : null,
        time,
        ageMin: time !== null ? (result.now - time) / 60_000 : null,
        shownInWindow: idx >= shownFrom,
        validMinutes,
        totalMinutes,
        failure: result.ring.failed.find((failed) => failed.code === meta.code) ?? null,
      };
    });
  }, [result]);

  if (error && !result) {
    return (
      <div className="card" style={{ marginTop: 12 }}>
        <h3>Substurmerkennung vom Boden: Breitengrad-Ring</h3>
        <div className="alert error">
          Ring-Daten konnten nicht geladen werden: {error}
        </div>
      </div>
    );
  }

  if (!result || !shown) {
    return (
      <div className="card" style={{ marginTop: 12 }}>
        <h3>Substurmerkennung vom Boden: Breitengrad-Ring</h3>
        <div className="alert">Ring-Daten werden geladen …</div>
      </div>
    );
  }

  const { analysis, state, ring } = result;
  const stale = state.ageMinutes === null || state.ageMinutes > STALE_MINUTES;
  const ageMinutes = state.ageMinutes;
  const aged = !stale && ageMinutes !== null && ageMinutes > INDEX_AGE_WARN_MINUTES;
  const lastOnset = state.lastOnset;
  const lastOnsetAgeMin = lastOnset !== null ? (state.indexTime ?? result.now) - lastOnset : null;
  const used = analysis.usedStations;
  const failed = ring.failed;
  const currentIndex = analysis.lastValidIndex;
  const currentStations = ringStationsAt(
    analysis,
    RING_STATIONS.map((station) => station.code),
  );
  const currentCount = currentIndex >= 0 ? analysis.stationCount[currentIndex] : 0;
  const atMinimum = currentIndex >= 0 && currentCount === RING_MIN_STATIONS;
  const validIlMinutes = shown.il.filter((value) => value !== null).length;
  const missingIlMinutes = shown.il.length - validIlMinutes;
  const gapMinutes = gapRuns.reduce((sum, gap) => sum + gap.minutes, 0);

  return (
    <div className="card" style={{ marginTop: 12 }}>
      <div className="section-head" style={{ marginBottom: 4 }}>
        <div>
          <h3>Substurmerkennung vom Boden: Breitengrad-Ring</h3>
          <p className="muted" style={{ margin: 0 }}>
            Neun Magnetometer-Stationen an acht Standorten auf einem Breitengrad-Gürtel bei
            63–69° geomagnetischer Breite, von Alaska über Kanada und Grönland bis
            Skandinavien: fünf INTERMAGNET-Stationen über BGS GIN/HAPI und vier
            NRCan-Stationen (SNK in Sanikiluaq, FCC und FCC02 in Fort Churchill, YKC02 in
            Yellowknife; FCC02 ist die Reserve am Standort Fort Churchill). Die untere
            Einhüllende der horizontalen Störungen (IL) zeigt negative Buchten des
            Polarlicht-Elektrojets.
          </p>
        </div>
        <button
          type="button"
          className="btn-with-icon"
          onClick={() => void load()}
          disabled={loading}
        >
          <MaterialIcon name="refresh" />
          {loading ? "Lädt …" : "Ring aktualisieren"}
        </button>
      </div>

      {error ? (
        <div className="alert warn" style={{ marginTop: 8 }}>
          Letzte Aktualisierung fehlgeschlagen: {error}
        </div>
      ) : null}

      {failed.length > 0 ? (
        <div className="alert warn" style={{ marginTop: 8 }}>
          <strong>Nicht geladen:</strong>{" "}
          {failed.map((failure) => `${failure.code} – ${failureText(failure)}`).join("; ")}.
        </div>
      ) : null}

      {stale ? (
        <div className="alert warn">
          Keine aktuellen Ring-Daten: der letzte gemeinsame Wert ist
          {state.indexTime !== null ? ` von ${fmtClock(state.indexTime)}` : ""}
          {state.ageMinutes !== null
            ? ` (${Math.round(state.ageMinutes)} min alt)`
            : " nicht verfügbar"}
          . Mindestens einige Stationen melden gerade nicht oder verspätet. Der letzte Stand:
          IL = {fmtSigned(state.indexNow)} nT
          {lastOnset !== null ? `, letzter Onset ${fmtClock(lastOnset)}` : ""}.
        </div>
      ) : state.active ? (
        <div className="alert error">
          <strong>Substurm erkannt.</strong> Letzter Boden-Onset um {fmtClock(lastOnset)}
          {lastOnsetAgeMin !== null ? ` (vor ${Math.round(lastOnsetAgeMin)} min)` : ""}. Der
          Index IL liegt aktuell bei {fmtSigned(state.indexNow)} nT
          {state.lowestStation ? ` (niedrigster Wert: ${state.lowestStation})` : ""}. Ein Onset
          wird bestätigt, sobald die Bucht etwa 30 min lang angehalten hat; das ist keine
          Vorhersage.
        </div>
      ) : (
        <div className="alert">
          <strong>Kein neuer Substurm erkannt.</strong> In den letzten {ONSET_RECENT_MINUTES}{" "}
          Minuten bis {fmtClock(state.indexTime)} gibt es keinen bestätigten Boden-Onset. Der
          Index IL liegt aktuell bei {fmtSigned(state.indexNow)} nT
          {state.lowestStation ? ` (niedrigster Wert: ${state.lowestStation})` : ""}.
        </div>
      )}

      {!stale && atMinimum ? (
        <div className="alert warn" style={{ marginTop: 8 }}>
          Der aktuelle Index wird nur von der Pflichtzahl aus {RING_MIN_STATIONS} Stationen
          getragen ({currentStations.join(", ")}). Fällt eine davon aus, wird der Index älter
          oder ungültig.
        </div>
      ) : null}

      {aged ? (
        <div className="alert warn" style={{ marginTop: 8 }}>
          Der Index ist {Math.round(ageMinutes ?? 0)} min alt. Die neuesten Minuten haben
          weniger als {RING_MIN_STATIONS} Stationen oder fehlen.
        </div>
      ) : null}

      <div className="grid grid-2" style={{ marginTop: 10 }}>
        <div>
          <div className="card-label">Index IL (Minimum über den Ring)</div>
          <div className="big">
            {fmtSigned(state.indexNow)} <small>nT</small>
          </div>
          <dl className="kv" style={{ marginTop: 8 }}>
            <dt>Stand</dt>
            <dd>
              {fmtClock(state.indexTime)}
              {ageMinutes !== null && ageMinutes > INDEX_AGE_WARN_MINUTES
                ? ` (${Math.round(ageMinutes)} min alt)`
                : ""}
            </dd>
            <dt>Niedrigste Station</dt>
            <dd>{state.lowestStation ?? "–"}</dd>
            <dt>Stationen am Index</dt>
            <dd>
              {currentIndex >= 0 ? (
                <>
                  {currentCount} von {RING_STATIONS.length}
                  {currentStations.length > 0 ? ` (${currentStations.join(", ")})` : ""}
                  {atMinimum ? " · Pflichtzahl" : ""}
                </>
              ) : (
                "–"
              )}
            </dd>
            <dt>Stationen im Analysefenster (6 h)</dt>
            <dd>
              {used.length} von {RING_STATIONS.length}
              {used.length > 0 ? ` (${used.join(", ")})` : ""}
            </dd>
            <dt>Onsets im Analysefenster (6 h)</dt>
            <dd>{analysis.onsets.length}</dd>
            <dt>Letzter Onset</dt>
            <dd>{lastOnset !== null ? fmtClock(lastOnset) : "–"}</dd>
          </dl>
        </div>
        <div>
          <div className="card-label">Onsets in den letzten 3 Stunden</div>
          {state.recentOnsets.length === 0 ? (
            <p className="muted" style={{ marginTop: 4 }}>
              Keine bestätigten Onsets im Anzeigefenster.
            </p>
          ) : (
            <ul className="tight" style={{ marginTop: 4 }}>
              {[...state.recentOnsets].reverse().map((t) => (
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
            Onset-Regeln nach Newell &amp; Gjerloev (2011), wie für AL: Abfall um mehr als
            15/30/45 nT in 1/2/3 min und im Mittel mehr als 100 nT in den folgenden 26 min.
            Zusätzlich müssen mindestens {RING_ONSET_CONFIRM_STATIONS} Stationen innerhalb von
            1–3 min um mehr als {RING_ONSET_CONFIRM_DROP_NT} nT abfallen; ein Ausreißer einer
            einzelnen Station löst keinen Onset aus.
          </p>
        </div>
      </div>

      <div style={{ marginTop: 10 }}>
        <LineChart
          times={shown.times}
          timeMode="hm"
          unit="nT"
          height={230}
          ariaLabel="Boden-Index IL des Breitengrad-Rings über die letzten drei Stunden; schattierte Bereiche sind Datenlücken"
          missingBands={gapBands}
          series={[
            {
              name: "IL Ring (nT), Minimum von ΔX über die Stationen",
              color: "var(--bad)",
              values: shown.il,
            },
          ]}
        />
        <p className="muted" style={{ marginTop: 4 }}>
          IL-Abdeckung in 3 h: {validIlMinutes} von {shown.il.length} min.
          {gapRuns.length > 0
            ? ` Datenlücken: ${gapMinutes} min in ${gapRuns.length} ${gapRuns.length === 1 ? "Lücke" : "Lücken"} (${gapRuns
                .map(
                  (gap) =>
                    `${fmtClock(gap.startMs)}–${fmtClock(gap.endMs)}${
                      gap.minutes > 1 ? `, ${gap.minutes} min` : ""
                    }`,
                )
                .join("; ")}).`
            : " Keine Datenlücken."}
          {missingIlMinutes > 0
            ? ` Ohne IL-Wert sind ${missingIlMinutes} min, weil weniger als ${RING_MIN_STATIONS} Stationen gültige Werte haben.`
            : ""}
        </p>
      </div>

      <div className="table-scroll" style={{ marginTop: 10 }}>
        <table>
          <thead>
            <tr>
              <th>Station</th>
              <th className="num">Geomag. Breite</th>
              <th className="num">Länge</th>
              <th className="num">ΔX zuletzt</th>
              <th className="num">Stand</th>
              <th className="num">Werte 3 h</th>
            </tr>
          </thead>
          <tbody>
            {stationRows.map((r) => (
              <tr key={r.meta.code}>
                <td>
                  <strong>{r.meta.code}</strong>{" "}
                  <span className="muted">
                    {r.meta.name}
                    {r.meta.source === "nrcan" ? " · NRCan" : ""}
                    {r.meta.role === "reserve" ? " · Reserve" : ""} ·{" "}
                    {fmtNumber(r.meta.latitude, 2)}°N{" "}
                    {fmtNumber(Math.abs(r.meta.longitude), 2)}°
                    {r.meta.longitude >= 0 ? "E" : "W"}
                  </span>
                </td>
                <td className="num">{fmtNumber(r.meta.geomagLatitude, 1)}°</td>
                <td className="num">
                  {fmtNumber(Math.abs(r.meta.longitude), 1)}°
                  {r.meta.longitude >= 0 ? "E" : "W"}
                </td>
                <td className="num">{fmtSigned(r.value)} nT</td>
                <td className="num">
                  {r.time !== null
                    ? r.shownInWindow
                      ? fmtClock(r.time)
                      : `${fmtClock(r.time)} (alt)`
                    : "keine Daten"}
                  {r.failure ? (
                    <div className="muted" style={{ marginTop: 2 }}>
                      {failureText(r.failure)}
                    </div>
                  ) : null}
                </td>
                <td className="num">
                  {r.validMinutes}/{r.totalMinutes} min
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted" style={{ marginTop: 8 }}>
        ΔX = X (Nordkomponente) minus Median der 2 Stunden [−120, −60] min vor dem jeweiligen
        Zeitpunkt. IL = Minimum über alle Stationen mit gültigem ΔX (mindestens{" "}
        {RING_MIN_STATIONS} Stationen). Onsets werden nur bestätigt, wenn mindestens{" "}
        {RING_ONSET_CONFIRM_STATIONS} Stationen innerhalb von 1–3 min um mehr als{" "}
        {RING_ONSET_CONFIRM_DROP_NT} nT abfallen. Daten: fünf INTERMAGNET-Stationen,
        „best-avail“ 1-min-Werte (xyzf) über den BGS-Dienst GIN/HAPI, Quellenangabe der
        Observatorien erforderlich; SNK (Sanikiluaq), FCC und FCC02 (Fort Churchill; FCC02 ist
        die Reserve am selben Standort) sowie YKC02 (Yellowknife) über Natural Resources Canada
        (NRCan-FDSN, C2 R0 UFX, 1-min-X, miniSEED), Quellenangabe erforderlich, vorläufig.
        Stationsdaten und Prüfwerte kommen aus dem Daten-Repo; der Live-Abruf liegt in der PWA.
        Im Vergleichsjahr {groundVal.year} wurden {fmtPct(groundVal.hitRate)} der AL-Onsets
        innerhalb von ±{groundVal.method.matchWindowMin} min erkannt
        ({groundVal.matchedAlOnsets}/{groundVal.alOnsetsEvaluable}), die Korrelation von IL und
        AL ist {groundVal.correlationIlAl !== null ? fmtNumber(groundVal.correlationIlAl, 2) : "–"}.
        Die Boden-Erkennung ist unabhängig von der Wahrscheinlichkeit aus dem Sonnenwind und
        ersetzt keine amtliche Warnung. Fenster: {fmtDateTime(new Date(analysis.startMs).toISOString())}{" "}
        bis {fmtDateTime(new Date(analysis.endMs).toISOString())} · geladen um{" "}
        {fmtDateTime(ring.fetchedAt)}.
        {failed.length > 0
          ? ` Nicht geladen: ${failed.map((failure) => `${failure.code} (${failureText(failure)})`).join("; ")}.`
          : ""}
      </p>
    </div>
  );
}
