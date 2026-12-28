"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import LineChart, { type ChartMarker } from "@/components/LineChart";
import MaterialIcon from "@/components/MaterialIcon";
import {
  STORM_DEMOS,
  deriveStormDemo,
  type StormDemoConfig,
  type StormDemoFacts,
  type StormDemoSource,
} from "@/lib/storm-demo";

export interface StormLiveTarget {
  sub: "uebersicht" | "daten" | "einstellungen";
  hash?: string;
}

interface StormDemosProps {
  onOpenLive: (target?: StormLiveTarget) => void;
}

export const DEMO_NARROW_QUERY = "(max-width: 520px)";

/** Tracks the same 520px breakpoint that enlarges the demo chart CSS labels. */
function useNarrowScreen(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(DEMO_NARROW_QUERY);
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return narrow;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** "08.10. 07:20 UTC" */
function fmtDayTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "–";
  const d = new Date(ms);
  return `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}. ${pad2(d.getUTCHours())}:${pad2(
    d.getUTCMinutes(),
  )} UTC`;
}

/** "07:20 UTC" */
function fmtClock(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "–";
  const d = new Date(ms);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} UTC`;
}

function fmtWindow(startMs: number, endMs: number): string {
  const f = (ms: number) => {
    const d = new Date(ms);
    return `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${pad2(
      d.getUTCHours(),
    )}:${pad2(d.getUTCMinutes())}`;
  };
  return `${f(startMs)} – ${f(endMs)} UTC`;
}

function fmtNum(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "–";
  return value.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtSigned(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "–";
  const sign = value < 0 ? "−" : value > 0 ? "+" : "";
  return `${sign}${fmtNum(Math.abs(value), digits)}`;
}

function fmtPct(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "–";
  return `${fmtNum(value * 100, digits)} %`;
}

function DemoCard({
  config,
  facts,
  source,
  narrow,
}: {
  config: StormDemoConfig;
  facts: StormDemoFacts;
  source: StormDemoSource;
  narrow: boolean;
}) {
  const compact = Boolean(config.compact);
  const focus = facts.focusOnset;
  const { al, prob, solarWind } = facts;
  const isG4 = facts.grade === "G4";
  const thresholdPct = +(prob.threshold * 100).toFixed(1);

  const onsetMarker: ChartMarker[] = focus
    ? [{ time: focus.timeMs, label: `Onset ${fmtClock(focus.timeMs)}`, color: "var(--text)" }]
    : [];

  const modelMin = al.minModel?.value ?? null;
  const obsMin = al.minObs?.value ?? null;
  const modelMinAbs = modelMin !== null ? Math.abs(modelMin) : null;
  const obsMinAbs = obsMin !== null ? Math.abs(obsMin) : null;
  const windmiSentence =
    modelMinAbs === null || obsMinAbs === null
      ? null
      : modelMinAbs > obsMinAbs
        ? "WINDMI überschätzt die Stärke des Sturms."
        : modelMinAbs < obsMinAbs
          ? "WINDMI unterschätzt die Stärke des Sturms."
          : "WINDMI trifft die Stärke des Sturms.";
  const liftPp = facts.lift !== null ? Math.round(facts.lift * 100) : null;

  const solarStep = (
    <li className="demo-part" data-demo-step="solar">
      <div className="demo-part-head">
        <span className="demo-step-num" aria-hidden="true">
          1
        </span>
        <div className="demo-part-body">
          <h4>Sonnenwind lesen</h4>
          <p>
            Sonnenwind bringt Energie in die Magnetosphäre. <strong>Bz</strong> ist die
            Nord-Süd-Komponente: negative Werte koppeln besonders gut. <strong>v</strong> ist
            die Geschwindigkeit.
          </p>
          <p>
            In diesem Sturm: Bz am tiefsten{" "}
            <strong>{fmtNum(solarWind.bzMin?.value ?? null, 1)} nT</strong>
            {solarWind.bzMin ? ` (${fmtDayTime(solarWind.bzMin.ms)})` : ""} · v am höchsten{" "}
            <strong>{fmtNum(solarWind.vMax?.value ?? null, 0)} km/s</strong>
            {solarWind.vMax ? ` (${fmtDayTime(solarWind.vMax.ms)})` : ""}.
          </p>
          <p className="muted">
            In der Live-Ansicht: „Solarwind am L1-Punkt“ und „Solarwind Bz und WINDMI-Modell-AL“
            unter Daten &amp; Modelle.
          </p>
        </div>
      </div>
      <div className="demo-chart">
        <LineChart
          times={source.series.times}
          timeMode="dm"
          xTicks={narrow ? 2 : 3}
          largeAxis={narrow}
          unit="Bz: nT (links) · v: km/s (rechts)"
          height={narrow ? 330 : 210}
          ariaLabel={`Sonnenwind Bz und Geschwindigkeit, ${facts.title}`}
          markers={onsetMarker}
          series={[
            { name: "Bz GSM (nT)", color: "var(--violet)", values: source.series.bz },
            {
              name: "Geschwindigkeit (km/s)",
              color: "var(--good)",
              values: source.series.v,
              axis: "right",
            },
          ]}
        />
        <p className="demo-caption">
          Bz (violett, linke Achse) und Geschwindigkeit (grün, rechte Achse) im ganzen
          Sturmfenster; die Markierung zeigt den Onset aus Schritt 2. Bz unter 0 heißt Süd.
        </p>
      </div>
    </li>
  );

  const probStep = (
    <li className="demo-part" data-demo-step="prob">
      <div className="demo-part-head">
        <span className="demo-step-num" aria-hidden="true">
          2
        </span>
        <div className="demo-part-body">
          <h4>Onset-Wahrscheinlichkeit lesen</h4>
          <p>
            Die rote Kurve zeigt die Wahrscheinlichkeit für einen AL-Onset in den nächsten 60
            Minuten (Wahrscheinlichkeitsmodell 3.0.0). Über {fmtNum(thresholdPct, 0)} % gilt
            ein Alarm.
          </p>
          {focus ? (
            <p>
              {focus.alertStartMs !== null
                ? `Ab ${fmtDayTime(focus.alertStartMs)} lag die Kurve über der Schwelle. `
                : ""}
              Höchster Wert vor dem Onset: <strong>{fmtPct(focus.maxProb, 0)}</strong>
              {focus.maxProbMs !== null ? ` um ${fmtClock(focus.maxProbMs)}` : ""}. Der
              beobachtete AL-Onset folgte am <strong>{fmtDayTime(focus.timeMs)}</strong>
              {focus.probAtOnset !== null
                ? `; am Onset lag die Wahrscheinlichkeit bei ${fmtPct(focus.probAtOnset, 0)}`
                : ""}
              .
            </p>
          ) : (
            <p className="muted">
              Für dieses Beispiel wurde kein bestätigter Onset im Archiv gefunden.
            </p>
          )}
          <div className="demo-chips">
            <span className="chip">Basisrate {fmtPct(prob.baseRate, 0)}</span>
            <span className="chip">
              Treffer {prob.hits}/{prob.onsets} ({fmtPct(prob.hitRate, 0)})
            </span>
            <span className="chip">Alarmdauer {fmtNum(prob.alertHours, 1)} h</span>
            <span className="chip">AUC {fmtNum(prob.auc, 3)}</span>
            <span className="chip">Brier {fmtNum(prob.brier, 3)}</span>
          </div>
        </div>
      </div>
      {facts.focusChart.times.length > 0 ? (
        <div className="demo-chart">
          <LineChart
            times={facts.focusChart.times}
            timeMode="dm"
            xTicks={narrow ? 2 : 3}
            largeAxis={narrow}
            unit="%"
            height={narrow ? 320 : 220}
            ariaLabel={`Onset-Wahrscheinlichkeit um den Onset am ${fmtDayTime(focus?.timeMs ?? null)}, ${facts.title}`}
            markers={onsetMarker}
            series={[
              {
                name: "Onset-Wahrscheinlichkeit (60 min)",
                color: "var(--bad)",
                values: facts.focusChart.probPct,
              },
              {
                name: `Schwelle ${fmtNum(thresholdPct, 0)} % (Alarm)`,
                color: "var(--muted)",
                values: facts.focusChart.thresholdPct,
                dashed: true,
              },
            ]}
          />
          <p className="demo-caption">
            3 Stunden vor bis 2 Stunden nach dem Onset. Gestrichelt = Schwelle; die Markierung
            zeigt den bestätigten AL-Onset. Dies ist das 60-Minuten-Modell 3.0.0, nicht die
            v5-Onset-Prognose und nicht die Aktivitätsprognose.
          </p>
        </div>
      ) : null}
    </li>
  );

  const alStep = (
    <li className="demo-part" data-demo-step="al">
      <div className="demo-part-head">
        <span className="demo-step-num" aria-hidden="true">
          {compact ? 1 : 3}
        </span>
        <div className="demo-part-body">
          <h4>{compact ? "WINDMI-Grenze lesen" : "WINDMI-AL mit der Beobachtung vergleichen"}</h4>
          <p>
            WINDMI rechnet aus dem Sonnenwind ein Modell-AL. Beobachtet:{" "}
            <strong>{fmtSigned(obsMin, 0)} nT</strong>
            {al.minObs ? ` (${fmtDayTime(al.minObs.ms)})` : ""}, WINDMI:{" "}
            <strong>{fmtSigned(modelMin, 0)} nT</strong>
            {al.minModel ? ` (${fmtDayTime(al.minModel.ms)})` : ""}.
            {windmiSentence ? ` ${windmiSentence}` : ""}
          </p>
          {al.arv !== null ? (
            <div className="demo-chips">
              <span className={`chip ${al.arv > 1 ? "warn" : "ok"}`}>
                ARV {fmtNum(al.arv, 2)} ({al.arv <= 1 ? "≤ 1" : "> 1"})
              </span>
              <span className="chip">r {fmtNum(al.cor, 2)}</span>
              <span className="chip">RMSE {fmtNum(al.rmse, 1)} nT</span>
            </div>
          ) : null}
          <p className="muted">
            ARV bis 1 ist nicht schlechter als eine Vorhersage mit dem Mittelwert; r (0 bis 1)
            beschreibt, wie ähnlich die Kurven laufen.
          </p>
        </div>
      </div>
      <div className="demo-chart">
        <LineChart
          times={source.series.times}
          timeMode="dm"
          xTicks={narrow ? 2 : 3}
          largeAxis={narrow}
          unit="nT"
          height={narrow ? (compact ? 320 : 330) : compact ? 220 : 240}
          ariaLabel={`Beobachtetes AL und WINDMI-Modell-AL, ${facts.title}`}
          markers={onsetMarker}
          series={[
            {
              name: "AL beobachtet (Kyoto, 5-min-Mittel)",
              color: "var(--warn)",
              values: source.series.alObs,
            },
            {
              name: "WINDMI Modell-AL",
              color: "var(--accent)",
              values: source.series.alModel,
            },
          ]}
        />
        <p className="demo-caption">
          Ganzer Sturmzeitraum: gelb = beobachtetes AL, blau = WINDMI-Modell. Nach unten heißt
          stärkerer Sturm; die Markierung zeigt den Onset.
        </p>
      </div>
    </li>
  );

  const balanceStep = (
    <li className="demo-part" data-demo-step="balance">
      <div className="demo-part-head">
        <span className="demo-step-num" aria-hidden="true">
          4
        </span>
        <div className="demo-part-body">
          <h4>Onset-Bilanz lesen</h4>
          <p>
            Von <strong>{prob.onsets}</strong> auswertbaren AL-Onsets hatten{" "}
            <strong>{prob.hits}</strong> einen Alarm in den 60 Minuten davor (
            {fmtPct(prob.hitRate, 0)}). Die Basisrate lag bei {fmtPct(prob.baseRate, 0)}: So
            oft folgt in diesem Sturm ohnehin ein Onset innerhalb von 60 Minuten.
            {liftPp !== null
              ? liftPp > 0
                ? ` Vorsprung: ${liftPp} Prozentpunkte.`
                : " Die Trefferquote liegt nicht über der Basisrate."
              : ""}
          </p>
          <div className="demo-chips">
            <span className="chip">Alarmphasen {fmtNum(prob.alertEpisodes, 0)}</span>
            <span className="chip">Alarmdauer {fmtNum(prob.alertHours, 1)} h</span>
            <span className="chip">
              Fehlalarme {fmtNum(prob.falseAlertEpisodesPerDay, 2)} / Tag
            </span>
            <span className="chip">AUC {fmtNum(prob.auc, 3)}</span>
            <span className="chip">Brier {fmtNum(prob.brier, 3)}</span>
          </div>
          <p className="muted">
            Eine hohe Trefferquote allein sagt wenig: Vergleiche sie mit Basisrate und
            Alarmdauer. AUC trennt aktive von ruhigen Phasen (0,5 = Zufall, 1 = perfekt); Brier
            ist der mittlere quadratische Fehler der Wahrscheinlichkeit (kleiner ist besser).
          </p>
        </div>
      </div>
    </li>
  );

  return (
    <article
      id={`demo-${facts.slug}`}
      className={`card demo-case${compact ? " demo-case-compact" : ""}`}
      data-storm-demo={facts.grade}
      data-demo-compact={compact ? "true" : undefined}
    >
      <div className="demo-case-head">
        <div className="demo-case-title">
          <div className="demo-badges">
            <span className={`demo-grade demo-grade-${facts.grade.toLowerCase()}`}>
              {facts.grade} · Kp max {facts.kpMaxNotation}
            </span>
            <span className="chip">Archivdaten · {source.window.stepMinutes}-min</span>
            {compact ? <span className="chip">Grenzfall · kompakt</span> : null}
          </div>
          <h3>
            {facts.grade}: {facts.title}
          </h3>
          <p className="demo-intro">{config.intro}</p>
        </div>
        <Link href={`/sturm/${facts.slug}`} className="btn-with-icon demo-link-btn">
          Ganze Sturm-Seite ansehen
          <MaterialIcon name="arrow_forward" />
        </Link>
      </div>

      <div className="demo-numbers">
        <div className="demo-number">
          <span className="demo-number-label">Kp max</span>
          <strong className="demo-number-value">{facts.kpMaxNotation}</strong>
          <span className="demo-number-sub">
            {facts.grade} · Dst min {fmtSigned(facts.dstMin, 0)} nT
          </span>
        </div>
        <div className="demo-number">
          <span className="demo-number-label">AL beobachtet min</span>
          <strong className="demo-number-value">
            {fmtSigned(obsMin, 0)} <small>nT</small>
          </strong>
          <span className="demo-number-sub">{fmtDayTime(al.minObs?.ms ?? null)}</span>
        </div>
        <div className="demo-number">
          <span className="demo-number-label">WINDMI-AL min</span>
          <strong className="demo-number-value">
            {fmtSigned(modelMin, 0)} <small>nT</small>
          </strong>
          <span className="demo-number-sub">{fmtDayTime(al.minModel?.ms ?? null)}</span>
        </div>
        <div className="demo-number">
          <span className="demo-number-label">Onsets mit Alarm</span>
          <strong className="demo-number-value">
            {prob.hits}/{prob.onsets}
          </strong>
          <span className="demo-number-sub">
            {fmtPct(prob.hitRate, 0)} · Basisrate {fmtPct(prob.baseRate, 0)}
          </span>
        </div>
      </div>

      <p className={`demo-lesson ${isG4 || facts.grade === "G5" ? "warn" : "ok"}`}>
        <strong>Merksatz:</strong> {config.lesson}
      </p>

      <ol className="demo-parts">
        {compact ? (
          <>
            {alStep}
            {probStep}
          </>
        ) : (
          <>
            {solarStep}
            {probStep}
            {alStep}
            {balanceStep}
          </>
        )}
      </ol>

      <details className="demo-details">
        <summary>
          Daten und Methode zu diesem Beispiel
          <MaterialIcon name="expand_more" className="disclosure-icon" />
        </summary>
        <div className="demo-details-body">
          <p>
            <strong>Fenster:</strong> {fmtWindow(facts.windowStartMs, facts.windowEndMs)} ·{" "}
            {source.window.stepMinutes}-Minuten-Raster.
          </p>
          <ul className="tight">
            <li>
              <strong>Datenbasis:</strong> {facts.observedOnsets} beobachtete AL-Onsets; davon{" "}
              {prob.onsets} für die 60-Minuten-Wahrscheinlichkeit auswertbar (Fenster vollständig
              im Sturmfenster). {fmtNum(al.n, 0)} AL-Vergleichspunkte nach 12 h Einschwingzeit,{" "}
              {fmtNum(prob.n, 0)} Wahrscheinlichkeits-Schritte.
            </li>
            <li>
              <strong>Sonnenwind:</strong> {facts.sourceNotes.solarWind}.
            </li>
            <li>
              <strong>AL und Dst:</strong> {facts.sourceNotes.al}; {facts.sourceNotes.dst}.
            </li>
            <li>
              <strong>Kp:</strong> {facts.sourceNotes.kp}.
            </li>
            <li>
              <strong>Hinweis:</strong> {facts.sourceNotes.note}
            </li>
            <li>
              <strong>Modelle:</strong> WINDMI und Wahrscheinlichkeitsmodell 3.0.0 (nicht die
              v5-Onset-Prognose und nicht die Aktivitätsprognose) unverändert; Werte aus der
              Sturm-Gegenprobe, keine neue Anpassung. Gezeigter Onset: der bestätigte Onset mit
              der höchsten Wahrscheinlichkeit in den 60 Minuten davor (bei Gleichstand der
              früheste).
            </li>
          </ul>
        </div>
      </details>
    </article>
  );
}

export default function StormDemos({ onOpenLive }: StormDemosProps) {
  const [sources, setSources] = useState<Record<string, StormDemoSource>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [attempt, setAttempt] = useState(0);
  const narrow = useNarrowScreen();

  useEffect(() => {
    let cancelled = false;
    setErrors({});
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
    for (const demo of STORM_DEMOS) {
      const url = new URL(`${basePath}/data/storms/${demo.slug}.json`, window.location.origin).href;
      fetch(url, { cache: "no-store" })
        .then(async (response) => {
          if (!response.ok) {
            throw new Error(`Sturmdatei ${demo.slug} nicht erreichbar (HTTP ${response.status}).`);
          }
          return (await response.json()) as StormDemoSource;
        })
        .then(
          (source) => {
            if (cancelled) return;
            setSources((previous) => ({ ...previous, [demo.slug]: source }));
          },
          (reason: unknown) => {
            if (cancelled) return;
            setErrors((previous) => ({
              ...previous,
              [demo.slug]:
                reason instanceof Error
                  ? reason.message
                  : "Beispieldaten konnten nicht geladen werden.",
            }));
          },
        );
    }
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const pending = STORM_DEMOS.some((demo) => !sources[demo.slug] && !errors[demo.slug]);

  return (
    <div className="storm-demos">
      <div className="section-head demo-head">
        <div>
          <p className="card-label demo-kicker">Beispiele · Demo</p>
          <h2 id="beispiele-title">Drei echte Stürme aus dem Archiv: G3, G4 und G5</h2>
          <p className="muted demo-lead">
            Lies drei vergangene Stürme mit denselben Größen wie in der Live-Ansicht:
            Sonnenwind, 60-Minuten-Wahrscheinlichkeit, WINDMI-AL und Onset-Bilanz. Archivdaten
            (ACE, Kyoto, GFZ), keine Live-Werte; G5 ist ein kompakter Grenzfall.
          </p>
        </div>
        <button type="button" className="demo-action-btn" onClick={() => onOpenLive()}>
          Zur Live-Vorhersage
        </button>
      </div>

      <section className="card demo-orientation" aria-label="Einordnung der Modelle">
        <p>
          <strong>Kurz eingeordnet:</strong> Die Beispiele zeigen das historische
          60-Minuten-Modell 3.0.0 (Wahrscheinlichkeit) und WINDMI (Modell-AL). Die Live-App zeigt
          zusätzlich die v5-Onset-Prognose (15/30/60 min) und die experimentelle
          Aktivitätsprognose |AL| in nT. Die Modelle werden nicht gemischt; historische
          Aktivitätswerte enthalten die Archivdateien nicht.
        </p>
      </section>

      <nav className="demo-jump" aria-label="Beispiele">
        {STORM_DEMOS.map((demo) => (
          <a key={demo.slug} href={`#demo-${demo.slug}`} className="demo-jump-link">
            {demo.label}
          </a>
        ))}
      </nav>

      {pending ? <div className="alert">Beispieldaten werden aus dem Sturmarchiv geladen …</div> : null}

      {STORM_DEMOS.map((config) => {
        const source = sources[config.slug];
        if (source) {
          return (
            <DemoCard
              key={config.slug}
              config={config}
              facts={deriveStormDemo(config, source)}
              source={source}
              narrow={narrow}
            />
          );
        }
        const error = errors[config.slug];
        if (!error) return null;
        return (
          <article
            key={config.slug}
            id={`demo-${config.slug}`}
            className="card demo-case demo-error-card"
            data-storm-demo-error={config.slug}
          >
            <div className="alert error">
              {error} Die Beispiele brauchen die Archivdateien unter <code>data/storms/</code>.
              <div>
                <button
                  type="button"
                  className="btn-with-icon demo-retry-btn"
                  onClick={() => setAttempt((value) => value + 1)}
                  data-demo-retry={config.slug}
                >
                  <MaterialIcon name="refresh" />
                  Erneut laden
                </button>
              </div>
            </div>
          </article>
        );
      })}

      <section className="card demo-howto" aria-labelledby="demo-howto-title">
        <h3 id="demo-howto-title">Wo findest du das in der Live-Ansicht?</h3>
        <div className="demo-map-grid">
          <div className="demo-map">
            <span className="demo-map-step">Schritt 1 · Sonnenwind</span>
            <p>
              „Solarwind am L1-Punkt“ und „Solarwind Bz und WINDMI-Modell-AL“ unter Daten &amp;
              Modelle zeigen Bz, Geschwindigkeit, Dichte und Modell-AL.
            </p>
            <div className="demo-map-actions">
              <button
                type="button"
                className="linklike"
                onClick={() => onOpenLive({ sub: "daten" })}
                data-demo-open="daten"
              >
                In Daten &amp; Modelle öffnen
              </button>
            </div>
          </div>
          <div className="demo-map">
            <span className="demo-map-step">Schritt 2 · Wahrscheinlichkeit</span>
            <p>
              Die große Prozentzahl im „Hauptmodell · 60-Minuten-Modell 3.0.0“ in der Übersicht
              ist dieselbe 60-Minuten-Wahrscheinlichkeit. Die Schwelle ist in den Einstellungen
              wählbar (Standard 50 %).
            </p>
            <div className="demo-map-actions">
              <button
                type="button"
                className="linklike"
                onClick={() => onOpenLive({ sub: "uebersicht" })}
                data-demo-open="uebersicht"
              >
                In der Übersicht ansehen
              </button>
              <button
                type="button"
                className="linklike"
                onClick={() => onOpenLive({ sub: "einstellungen" })}
                data-demo-open="einstellungen"
              >
                Schwelle in Einstellungen
              </button>
            </div>
          </div>
          <div className="demo-map">
            <span className="demo-map-step">Schritt 3 · WINDMI und AL</span>
            <p>
              „Deterministisch · WINDMI“ und „Solarwind Bz und WINDMI-Modell-AL“ in Daten &amp;
              Modelle zeigen Modell-AL und beobachtetes AL. Bestätigte Onsets stehen im Verlauf
              der Onset-Kachel (v5) und im Tab „Prüfung“.
            </p>
            <div className="demo-map-actions">
              <button
                type="button"
                className="linklike"
                onClick={() => onOpenLive({ sub: "daten" })}
                data-demo-open="daten-windmi"
              >
                WINDMI und AL öffnen
              </button>
            </div>
          </div>
          <div className="demo-map">
            <span className="demo-map-step">Schritt 4 · Weitere Modelle</span>
            <p>
              Die v5-Onset-Prognose (15/30/60 min) steht als „Zweites Modell (v5)“ in Daten &amp;
              Modelle. Die experimentelle Aktivitätsprognose |AL| zeigt dort 30/60-min-Werte in
              nT sowie den Aktivitätsverlauf; die Ampel steht in der Übersicht. Beide Modelle
              sind nicht das 60-Minuten-Modell 3.0.0 und werden nicht mit ihm gemischt.
            </p>
            <div className="demo-map-actions">
              <button
                type="button"
                className="linklike"
                onClick={() => onOpenLive({ sub: "daten", hash: "zweites-modell" })}
                data-demo-open="v5"
              >
                Zum zweiten Modell (v5)
              </button>
              <button
                type="button"
                className="linklike"
                onClick={() => onOpenLive({ sub: "daten", hash: "aktivitaetsprognose" })}
                data-demo-open="aktivitaet"
              >
                Zur Aktivitätsprognose
              </button>
              <button
                type="button"
                className="linklike"
                onClick={() => onOpenLive({ sub: "daten", hash: "aktivitaetsverlauf" })}
                data-demo-open="aktivitaetsverlauf"
              >
                Zum Aktivitätsverlauf
              </button>
            </div>
          </div>
        </div>
        <p className="muted demo-howto-note">
          Die Demo zeigt das Wahrscheinlichkeitsmodell 3.0.0 und WINDMI aus dem Sturmarchiv. Die
          Aktivitätsprognose ist experimentell, kein amtlicher Alarm und keine Wahrscheinlichkeit;
          ihre Stufen 200 / 300 / 500 nT gelten nur für das H=60-Mittel.
        </p>
        <div className="demo-actions">
          <button type="button" className="demo-action-btn" onClick={() => onOpenLive()}>
            Zur Live-Vorhersage
          </button>
          <Link href="/sturm" className="btn-with-icon demo-link-btn">
            Alle Stürme G1–G5 ansehen
            <MaterialIcon name="arrow_forward" />
          </Link>
        </div>
      </section>

      <details className="card demo-glossary">
        <summary>
          Kennzahlen einfach erklärt
          <MaterialIcon name="expand_more" className="disclosure-icon" />
        </summary>
        <dl className="demo-glossary-list">
          <dt>Basisrate</dt>
          <dd>
            Anteil der 5-Minuten-Schritte, in denen innerhalb der nächsten 60 Minuten ohnehin ein
            AL-Onset folgt. Hohe Basisrate heißt: viele Onsets, auch ohne Alarm.
          </dd>
          <dt>Trefferquote</dt>
          <dd>
            Anteil der auswertbaren beobachteten Onsets, vor denen es in den 60 Minuten davor
            mindestens einen Alarm gab. Immer mit der Basisrate vergleichen.
          </dd>
          <dt>ARV</dt>
          <dd>
            Fehlervarianz geteilt durch die Varianz des beobachteten AL. Bis 1 ist das Modell
            nicht schlechter als eine Vorhersage mit dem Mittelwert; über 1 ist es schlechter.
          </dd>
          <dt>r</dt>
          <dd>
            Korrelation zwischen WINDMI-Modell-AL und beobachtetem AL (0 bis 1). Höher heißt: Die
            Kurven laufen ähnlicher im Takt.
          </dd>
          <dt>AUC</dt>
          <dd>
            Wie gut die Wahrscheinlichkeit aktive von ruhigen Phasen trennt (0,5 = Zufall,
            1 = perfekt).
          </dd>
          <dt>Brier</dt>
          <dd>Mittlerer quadratischer Fehler der Wahrscheinlichkeit. Kleiner ist besser.</dd>
          <dt>Alarmdauer</dt>
          <dd>
            Gesamtzeit im Sturmfenster, in der die Wahrscheinlichkeit über der Schwelle lag.
          </dd>
          <dt>Fehlalarm-Episoden pro Tag</dt>
          <dd>
            Alarmphasen ohne Onset in den nächsten 60 Minuten, geteilt durch die Fensterlänge in
            Tagen.
          </dd>
          <dt>Aktivitätsprognose |AL|</dt>
          <dd>
            Experimentelle Vorhersage der mittleren AL-Stärke in nT für H=30 und H=60 min (Mittel
            und oberes Quartil) aus 1-Minuten-SWPC-Daten. Keine Wahrscheinlichkeit und kein
            amtlicher Alarm; die Stufen 200 / 300 / 500 nT gelten nur für das H=60-Mittel.
          </dd>
        </dl>
      </details>
    </div>
  );
}
