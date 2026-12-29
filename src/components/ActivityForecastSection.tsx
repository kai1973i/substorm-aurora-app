"use client";

import { useState } from "react";
import MaterialIcon from "@/components/MaterialIcon";
import {
  ACTIVITY_HORIZONS,
  ACTIVITY_MODEL_LABELS,
  ACTIVITY_MODEL_NAMES,
  type ActivityForecastQuality,
  type ActivityForecastStatus,
} from "@/lib/substorm-activity";
import type { ActivityModelManifest } from "@/lib/substorm-activity-models";
import {
  ACTIVITY_HINT_RELEASE_NT,
  ACTIVITY_STAGE_IDS,
  ACTIVITY_STAGE_INFO,
  activityHintThresholdNt,
  activityHintVisible,
  activityStageForH60Mean,
  type ActivityHintState,
} from "@/lib/activity-hint";
import { ONSET_MAX_DATA_AGE_MINUTES, type OnsetModelLoadState } from "@/lib/substorm-onset";
import { activityAmpelView } from "@/lib/activity-ampel";
import ActivityHistoryCard from "@/components/ActivityHistoryCard";
import { sourceDisplayName } from "@/lib/source-display";

function fmtNt(value: number): string {
  if (!Number.isFinite(value)) return "–";
  return value.toLocaleString("de-DE", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

function fmtNum(value: number, digits: number): string {
  if (!Number.isFinite(value)) return "–";
  return value.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtPct(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return "–";
  return `${(value * 100).toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })} %`;
}

function fmtSignedPct(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return "–";
  const text = (value * 100).toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return value > 0 ? `+${text} %` : `${text} %`;
}

function fmtUtc(ms: number): string {
  const d = new Date(ms);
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

function sourceLabel(status: ActivityForecastStatus): string {
  const base = `${sourceDisplayName(status.source)}${status.fallbackUsed ? " (Backup)" : ""}`;
  const tags: string[] = [];
  if (status.imapBackupUsed && status.source !== "IMAP") {
    tags.push(`IMAP-Backup ${status.imapBackupRows ?? 0} min`);
  }
  if (status.aceBackupUsed && status.source !== "ACE") {
    tags.push(`ACE-Backup ${status.aceBackupRows ?? 0} min`);
  }
  return tags.length > 0 ? `${base} · ${tags.join(" · ")}` : base;
}

function fmtShortUtc(ms: number): string {
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime())) return "–";
  return (
    d.toLocaleTimeString("de-DE", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }) + " UTC"
  );
}

function windowFor(issueMs: number, horizon: 30 | 60): { startMs: number; endMs: number } {
  const startMs = issueMs + horizon * 60_000;
  return { startMs, endMs: startMs + 5 * 60_000 };
}

function qualityChips(quality: ActivityForecastQuality | null) {
  if (!quality) return null;
  const covOk = Number.isFinite(quality.rawCoverage120) && quality.rawCoverage120 >= 0.5;
  const imfOk = Number.isFinite(quality.imfValidFrac120) && quality.imfValidFrac120 >= 0.5;
  const plasmaOk =
    Number.isFinite(quality.plasmaValidFrac120) && quality.plasmaValidFrac120 >= 0.5;
  return (
    <div className="chips onset-chips">
      <span className={`chip ${covOk ? "ok" : "warn"}`}>
        Fenster {quality.rawRowsIn120minWindow}/120 min
      </span>
      <span className={`chip ${imfOk ? "ok" : "warn"}`}>IMF gültig {fmtPct(quality.imfValidFrac120)}</span>
      <span className={`chip ${plasmaOk ? "ok" : "warn"}`}>
        Plasma gültig {fmtPct(quality.plasmaValidFrac120)}
      </span>
    </div>
  );
}

export interface ActivityForecastSectionProps {
  /** Status is computed by the page; the page also loads the models. */
  status: ActivityForecastStatus;
  manifest: ActivityModelManifest | null;
  modelState: OnsetModelLoadState;
  onRetryModels?: () => void;
  /** Jumps back to the compact ampel in the overview. */
  onOpenAmpel?: () => void;
  /** Page clock for the archive history window. */
  nowMs?: number;
  activityHintEnabled?: boolean;
  activityHintState?: ActivityHintState;
}

/**
 * Detailed experimental activity tile in "Daten & Modelle". The page loads the four
 * models (about 7.8 MB) when the overview is visible, this tab is open or the activity
 * hint is on, and passes status, manifest and model state in. Never shows a value when
 * the v5-equivalent quality or data-age gates fail. The experimental marking stays until
 * the live check against AL/AE has been completed.
 */
export default function ActivityForecastSection({
  status,
  manifest,
  modelState,
  onRetryModels,
  onOpenAmpel,
  nowMs,
  activityHintEnabled = false,
  activityHintState,
}: ActivityForecastSectionProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);

  const ok = status.status === "ok" && status.predictions !== null && status.issueMs !== null;
  const predictions = status.predictions;
  const issueMs = status.issueMs;
  const h60MeanNt = ok && predictions ? predictions[60].tweedie15.valueNt : null;
  const stageId = activityStageForH60Mean(h60MeanNt);
  const stageInfo = stageId ? ACTIVITY_STAGE_INFO[stageId] : null;
  const activeHintStage =
    activityHintEnabled && activityHintState && activityHintVisible(activityHintState)
      ? activityHintState.triggeredStage
      : null;
  const activeHintInfo = activeHintStage ? ACTIVITY_STAGE_INFO[activeHintStage] : null;
  const activeHintThreshold =
    activeHintStage !== null ? activityHintThresholdNt(activeHintStage) : null;

  const metricRows = ok && predictions && manifest
    ? (["validation_2025", "calibration_window"] as const).flatMap((period) =>
        ACTIVITY_HORIZONS.flatMap((horizon) =>
          ACTIVITY_MODEL_NAMES.map((model) => ({
            period,
            horizon,
            model,
            metrics: manifest!.evaluation.models[model][String(horizon)][period],
          })),
        ),
      )
    : [];

  return (
    <div className="activity-live-section">
    <article
      id="aktivitaetsprognose"
      className={`card onset-card activity-card activity-status-${status.status}`}
      aria-label={`Aktivitätsprognose |AL| (30/60 min), experimentell bis zur Live-Absicherung: ${status.headline}`}
      data-activity-status={status.status}
      data-activity-border-stage={stageId ?? undefined}
      data-activity-experimental
    >
      <div className="onset-head">
        <div>
          <div className="card-label">
            Experimentell · noch nicht gegen Live-Betrieb abgesichert
          </div>
          <h3>Aktivitätsprognose |AL| (30/60 min)</h3>
        </div>
        <div className="onset-head-actions">
          {onOpenAmpel ? (
            <button
              type="button"
              className="linklike"
              onClick={onOpenAmpel}
              data-activity-open-ampel
            >
              Zur Ampel in der Übersicht
            </button>
          ) : null}
          <span className="chip">30 / 60 min · nT</span>
        </div>
      </div>

      <details className="overview-fold">
        <summary>
          Daten, Modelle und Rechenweg
          <MaterialIcon name="expand_more" className="disclosure-icon" />
        </summary>
        <p className="muted activity-data-ref" data-activity-data-models>
          <strong>Experimentell:</strong> Die Kennzeichnung bleibt, bis die Live-Prüfung gegen
          AL/AE abgeschlossen ist. Daten und Modelle: 1-Minuten-SWPC-Daten (SOLAR-1 primär,
          IMAP-Backup füllt Lücken von SOLAR-1 und ist gekennzeichnet, ACE als letzter Rückfall),
          Ziel |AL| aus OMNI-AL/AE, vier LightGBM-Modelle (H=30/60 min; Mittel mit
          Hinge-Tail-Abbildung für H=60, oberes Quartil ohne).
        </p>
        {ok && predictions && issueMs !== null ? (
          <p className="activity-lead">
            Prognostiziert die mittlere |AL| in einem 5-Minuten-Fenster. Je Horizont zwei
            Varianten: <strong>Mittel</strong> (Tweedie 1,5; für H=60 mit oberer
            Hinge-Tail-Abbildung) und <strong>oberes Quartil</strong> (75-%-Quantil, α = 0,75).
          </p>
        ) : null}
      </details>

      {ok && predictions && issueMs !== null ? (
        <div className="onset-body">
          {status.watch.flags.length > 0 ? (
            <p className="muted activity-watch-warn" role="note" data-activity-watch>
              <strong>Qualitätshinweis:</strong> {status.watch.flags.join(" · ")}.
            </p>
          ) : null}
          {stageId && stageInfo && h60MeanNt !== null ? (
            <div
              className={`activity-stage activity-stage-${stageId}`}
              data-activity-stage={stageId}
              role="group"
              aria-label={`Experimentelle Aktivitätsstufe H=60-Mittel: ${stageInfo.colorName}, ${stageInfo.label}, ${fmtNt(h60MeanNt)} nT`}
            >
              <div className="activity-stage-head">
                <div>
                  <span className="card-label">Experimentelle Aktivitätsstufe · H=60-Mittel</span>
                  <div className="activity-stage-current">
                    <span className={`activity-stage-badge activity-stage-badge-${stageId}`}>
                      {stageInfo.colorName} · {stageInfo.label}
                    </span>
                    <strong data-activity-stage-value>{fmtNt(h60MeanNt)} nT</strong>
                  </div>
                </div>
                <span className="chip">Stufen 200 / 300 / 500 nT</span>
              </div>
              <ol className="activity-stage-scale" aria-label="Vierstufige Skala des H=60-Mittels">
                {ACTIVITY_STAGE_IDS.map((id) => {
                  const info = ACTIVITY_STAGE_INFO[id];
                  const active = id === stageId;
                  return (
                    <li
                      key={id}
                      className={`activity-stage-step activity-stage-step-${id}${active ? " active" : ""}`}
                      aria-current={active ? "true" : undefined}
                      data-activity-stage-step={id}
                    >
                      <span className="activity-stage-step-label">
                        <strong>{info.colorName}</strong> · {info.label}
                      </span>
                      <span className="activity-stage-step-range">{info.rangeLabel}</span>
                    </li>
                  );
                })}
              </ol>
              <details className="overview-fold overview-fold-tight">
                <summary>
                  Hinweise zur Stufe
                  <MaterialIcon name="expand_more" className="disclosure-icon" />
                </summary>
                <p className="muted activity-stage-note">
                  Experimentell, kein amtlicher Alarm und keine Wahrscheinlichkeit. Farbe nur
                  zusammen mit Stufe und Wert lesen. Grün heißt „nicht erhöht“ nach diesem Modell,
                  nicht Entwarnung; Rot heißt mögliche starke Aktivität, keine Aussage zu
                  Polarlichtsichtbarkeit, Dunkelheit oder Wolken. Basis: H=60-Mittel (tweedie15
                  mit Hinge-Tail-Abbildung).
                </p>
              </details>
            </div>
          ) : null}
          {activityHintState &&
          activeHintStage !== null &&
          activeHintInfo !== null &&
          activeHintThreshold !== null &&
          activityHintState.triggeredAtMs !== null ? (
            <p
              className={`activity-hint-inline activity-hint-inline-${activeHintStage}`}
              role="status"
              data-activity-hint-inline
              data-activity-hint-stage={activeHintStage}
            >
              <strong>
                Lokaler experimenteller Aktivitätshinweis – Stufe {activeHintInfo.colorName} (
                {activeHintInfo.label}):
              </strong>{" "}
              H=60-Mittel erreichte{" "}
              {fmtNt(activityHintState.triggeredValueNt ?? h60MeanNt ?? Number.NaN)} nT (Schwelle ≥{" "}
              {activeHintThreshold} nT). Einmal je Stufe und Episode, zurückgesetzt unter{" "}
              {ACTIVITY_HINT_RELEASE_NT} nT; kein amtlicher Alarm, kein Push, nur bei geöffnetem,
              sichtbarem Tab.
            </p>
          ) : null}

          <div className="onset-horizon-grid activity-horizon-grid">
            {ACTIVITY_HORIZONS.map((horizon) => {
              const cells = predictions[horizon];
              const { startMs, endMs } = windowFor(issueMs, horizon);
              return (
                <div
                  className="onset-horizon activity-horizon"
                  key={horizon}
                  data-activity-horizon={horizon}
                >
                  <div className="onset-horizon-top">
                    <span className="onset-horizon-label">in {horizon} min</span>
                    <span className="chip">
                      {fmtShortUtc(startMs)}–{fmtShortUtc(endMs)}
                    </span>
                  </div>
                  <div className="activity-values">
                    <div className="activity-value-cell">
                      <span className="activity-value-label">Mittel</span>
                      <span
                        className="activity-value"
                        data-activity-value={`${horizon}-tweedie15`}
                      >
                        {fmtNt(cells.tweedie15.valueNt)} <small>nT</small>
                      </span>
                    </div>
                    <div className="activity-value-cell">
                      <span className="activity-value-label">oberes Quartil</span>
                      <span
                        className="activity-value"
                        data-activity-value={`${horizon}-quantile75_full`}
                      >
                        {fmtNt(cells.quantile75_full.valueNt)} <small>nT</small>
                      </span>
                    </div>
                  </div>
                  <div className="onset-horizon-ref">
                    Fenster {fmtUtc(startMs)}–{fmtUtc(endMs)}
                  </div>
                </div>
              );
            })}
          </div>

          <ul className="onset-facts" aria-label="Kurzfassung der Aktivitätsprognose">
            <li>
              <span className="onset-fact-label">Ausgabezeit (Erdzeit)</span>
              <span className="onset-fact-value">{fmtUtc(issueMs)}</span>
            </li>
            <li>
              <span className="onset-fact-label">Jüngste aktive Beobachtung</span>
              <span className="onset-fact-value">
                {sourceLabel(status)} ·{" "}
                {typeof status.dataAgeMinutes === "number"
                  ? `${status.dataAgeMinutes} min alt`
                  : "–"}
              </span>
            </li>
            <li>
              <span className="onset-fact-label">Fenster</span>
              <span className="onset-fact-value">
                {ACTIVITY_HORIZONS.map((horizon) => {
                  const { startMs, endMs } = windowFor(issueMs, horizon);
                  return `H=${horizon}: ${fmtShortUtc(startMs)}–${fmtShortUtc(endMs)}`;
                }).join(" · ")}
              </span>
            </li>
            <li>
              <span className="onset-fact-label">Einordnung</span>
              <span className="onset-fact-value">
                keine Wahrscheinlichkeit, kein amtlicher Alarm
              </span>
            </li>
          </ul>

          <details className="overview-fold">
            <summary>
              Hinweise zu Quartil und Gültigkeit
              <MaterialIcon name="expand_more" className="disclosure-icon" />
            </summary>
            <p className="onset-outdoor-note">
              Das obere Quartil ist eine Schätzung (75 % der beobachteten 5-Minuten-Mittel liegen
              darunter), kein fester Grenzwert und keine Garantie. Ausgabezeit ist die jüngste
              aktive Beobachtungsminute + 1 Minute (Erdzeit), nie die Browseruhr. Für draußen gilt
              weiterhin das 60-Minuten-Modell 3.0.0 und das Polarlicht-Oval; diese Kachel ist
              experimentell und wird nicht mit ihnen gemischt.
            </p>
          </details>

          <details
            className="onset-details"
            open={detailsOpen}
            onToggle={(e) => setDetailsOpen(e.currentTarget.open)}
          >
            <summary>
              Werte, Fenster und Prüfdetails
              <MaterialIcon name="expand_more" className="disclosure-icon" />
            </summary>
            <p className="muted activity-table-hint">
              Tabelle seitlich wischen, um alle Spalten zu sehen.
            </p>
            <div className="table-scroll">
              <table aria-label="Aktivitätsprognose in nT je Horizont und Variante">
                <thead>
                  <tr>
                    <th scope="col">Horizont</th>
                    <th scope="col">Fenster (UTC)</th>
                    <th scope="col" className="num">Mittel (nT)</th>
                    <th scope="col" className="num">oberes Quartil (nT)</th>
                    <th scope="col" className="num">Rohwert Mittel</th>
                    <th scope="col" className="num">Rohwert Quantil</th>
                  </tr>
                </thead>
                <tbody>
                  {ACTIVITY_HORIZONS.map((horizon) => {
                    const cells = predictions[horizon];
                    const { startMs, endMs } = windowFor(issueMs, horizon);
                    return (
                      <tr key={horizon}>
                        <th scope="row">{horizon} min</th>
                        <td>
                          {fmtUtc(startMs)}–{fmtUtc(endMs)}
                        </td>
                        <td className="num">{fmtNt(cells.tweedie15.valueNt)}</td>
                        <td className="num">{fmtNt(cells.quantile75_full.valueNt)}</td>
                        <td className="num">{fmtNum(cells.tweedie15.raw, 4)}</td>
                        <td className="num">{fmtNum(cells.quantile75_full.raw, 4)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="muted onset-issue">
              Ausgabezeit {fmtUtc(issueMs)} (Erdzeit) · jüngste Erdzeit-Minute{" "}
              {fmtUtc(status.quality?.lastEarthMinuteMs ?? Number.NaN)} · Randlücke{" "}
              {status.quality?.tailGapMinutes ?? 0} min · Quelle {sourceLabel(status)}.
            </p>
            {qualityChips(status.quality)}
            <p className="muted" data-activity-watch-details>
              Qualitäts- und Driftwächter:{" "}
              {status.watch.flags.length > 0
                ? status.watch.flags.join(" · ")
                : "keine Auffälligkeiten bei Gate-Reserve, Füllgrad, Randlücke und Quelle (SOLAR-1)."}
            </p>
            <p className="muted">
              Rohwerte: Tweedie-Margin (log) bzw. Quantil-Margin (nT). Ausgabe in nT: Mittel ={" "}
              <code>max(0, exp(raw))</code>, für H=60 danach <code>p + 0,7826·max(0, p − 200 nT)</code>{" "}
              (monotone obere Hinge-Tail-Abbildung, ohne 0-Klemmung); oberes Quartil ={" "}
              <code>max(0, raw)</code>. Kein Baseline-Modell.
            </p>
            {metricRows.length > 0 ? (
            <div className="table-scroll">
              <table aria-label="Kennzahlen der Aktivitätsmodelle auf Validierung und Kalibrierfenster">
                <thead>
                  <tr>
                    <th scope="col">Zeitraum</th>
                    <th scope="col">H</th>
                    <th scope="col">Variante</th>
                    <th scope="col" className="num">MAE (nT)</th>
                    <th scope="col" className="num">RMSE (nT)</th>
                    <th scope="col" className="num">Bias</th>
                    <th scope="col" className="num">Top-Dezil-Bias</th>
                  </tr>
                </thead>
                <tbody>
                  {metricRows.map(({ period, horizon, model, metrics }) => (
                    <tr key={`${period}-${horizon}-${model}`}>
                      <td>{period === "validation_2025" ? "Validierung 2025" : "Kalibrierfenster"}</td>
                      <td>{horizon} min</td>
                      <td>
                        {ACTIVITY_MODEL_LABELS[model]}
                        {horizon === 60 && model === "tweedie15" ? " + Tail-Abbildung" : ""}
                      </td>
                      <td className="num">{fmtNt(metrics.mae_nt)}</td>
                      <td className="num">{fmtNt(metrics.rmse_nt)}</td>
                      <td className="num">{fmtSignedPct(metrics.bias_fraction)}</td>
                      <td className="num">{fmtSignedPct(metrics.top_decile_bias_fraction)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            ) : null}
            <p className="muted onset-holdout-line">
              Validierung: 2025-01-01 bis 2025-10-31 20:55 UTC (87.516 Zeilen). Kalibrierfenster:
              2025-11-01 bis 2026-10-31 20:55 UTC (105.084 Zeilen); im Quellprojekt auch für den
              Fit der H=60-Tail-Abbildung genutzt (Schwelle 200 nT, β = 0,7826, Ziel
              Top-Dezil-Bias −8 %), die für H=60-Mittel ausgeliefert wird. Kennzahlen für H=60-Mittel
              sind mit dieser Abbildung berechnet; H=30 und oberes Quartil ohne Tail-Abbildung.
              Top-Dezil-Schwelle aus dem Training: p90 = 299,8 nT. Testfenster 2026-11-01 bis
              2027-10-31 gesperrt und nicht ausgewertet.
            </p>
            <p className="muted onset-holdout-note">
              Grenzen: Die Modelle wurden auf 5-Minuten-UTC-Daten (OMNI) trainiert und laufen hier auf
              1-Minuten-SWPC-Rohdaten (kausale Erdzeit). Die Live-Domäne wurde mit archivierten
              ACE-1-Minuten-Daten gegen OMNI geprüft (2025-01 bis 2026-10; 99,99 % Gates bestanden,
              Merkmalskorrelation Median 0,883, Rohabdeckung 76,4 %). Für das H=60-Mittel roh ohne
              Tail-Abbildung liegt der Live-RMSE +2,6 % über OMNI auf denselben Zeiten; mit
              Tail-Abbildung beträgt der Live-Top-Dezil-Bias −10,3 %, der Mittelwertbias +10,6 %
              (Kalibrierung +16,9 %, Validierung +22,6 %). SOLAR-1-Historie und Testfenster bleiben
              ungeprüft. Das obere Quartil überschätzt den Mittelwert systematisch. Keine Aussage
              bei Datenalter über {ONSET_MAX_DATA_AGE_MINUTES} Minuten oder zu geringer Abdeckung.
            </p>
            <p className="muted onset-note">{status.inputsText}</p>
            <p className="muted onset-note">{status.modelNote}</p>
          </details>
        </div>
      ) : (
        <div className="onset-body">
          <div className="onset-headline">{status.headline}</div>
          <p className="muted">{status.detail}</p>
          {status.status === "stale" && status.dataAgeMinutes !== null ? (
            <div className="chips onset-chips">
              <span className="chip warn">
                Datenalter {status.dataAgeMinutes} min · Grenze {ONSET_MAX_DATA_AGE_MINUTES} min
              </span>
            </div>
          ) : null}
          {qualityChips(status.quality)}
          {status.status === "model_error" && modelState === "error" ? (
            <button type="button" className="btn-with-icon onset-retry" onClick={onRetryModels}>
              <MaterialIcon name="refresh" />
              Modell erneut laden
            </button>
          ) : null}
          <details className="overview-fold">
            <summary>
              Eingaben und Modellhinweis
              <MaterialIcon name="expand_more" className="disclosure-icon" />
            </summary>
            <p className="muted onset-note">{status.inputsText}</p>
            <p className="muted onset-note">{status.modelNote}</p>
          </details>
        </div>
      )}

      <details className="overview-fold">
        <summary>
          Methode und Datenstand
          <MaterialIcon name="expand_more" className="disclosure-icon" />
        </summary>
        <p className="muted onset-method">{status.methodNote}</p>
      </details>
    </article>
    <ActivityHistoryCard nowMs={nowMs ?? status.issueMs ?? 0} />
    </div>
  );
}

/** Short label for the visible quality note and full text for the fold. */
function splitActivityWatchFlag(flag: string): { short: string; detail: string | null } {
  const sep = flag.indexOf(": ");
  if (sep <= 0) return { short: flag, detail: null };
  return { short: flag.slice(0, sep), detail: flag.slice(sep + 2) };
}

export interface ActivitySummaryCardProps {
  status: ActivityForecastStatus;
  modelState: OnsetModelLoadState;
  onRetryModels?: () => void;
  /** Opens the detailed activity tile in "Daten & Modelle". */
  onOpenDetails: () => void;
}

/**
 * Compact traffic-light tile on the main view. Shows only the four-stage ampel with the
 * H=60 mean and the 30 min values and links to the detailed tile in "Daten & Modelle".
 * Stays marked experimental until the live check against AL/AE is complete.
 */
export function ActivitySummaryCard({
  status,
  modelState,
  onRetryModels,
  onOpenDetails,
}: ActivitySummaryCardProps) {
  const ampel = activityAmpelView(status, modelState);
  const stageId = ampel.stage;
  const stageInfo = ampel.stageInfo;
  const h60MeanNt = ampel.h60MeanNt;
  const watchItems = ampel.watchFlags.map(splitActivityWatchFlag);
  const watchDetails = ampel.watchFlags.filter((flag) => flag.includes(": "));

  return (
    <article
      id="aktivitaetsampel"
      className={`card onset-card activity-card activity-summary activity-status-${status.status}`}
      aria-label={`Aktivitätsampel |AL| (30/60 min), experimentell bis zur Live-Absicherung: ${status.headline}`}
      data-activity-summary
      data-activity-summary-status={status.status}
      data-activity-border-stage={ampel.showAmpel ? stageId : undefined}
      data-activity-experimental
    >
      <div className="onset-head">
        <div>
          <div className="card-label">
            Experimentell · noch nicht gegen Live-Betrieb abgesichert
          </div>
          <h3>Aktivitätsampel |AL| (30/60 min)</h3>
        </div>
        <button
          type="button"
          className="linklike"
          onClick={onOpenDetails}
          data-activity-open-details
        >
          Details unter Daten &amp; Modelle
        </button>
      </div>

      {ampel.showAmpel && stageId && stageInfo && h60MeanNt !== null ? (
        <div className="onset-body">
          <div className="activity-ampel-layout">
            <div className="activity-ampel-main">
              <ol
                className="activity-ampel-lamps"
                aria-label="Vierstufige Aktivitätsampel des H=60-Mittels (Stufen 200, 300 und 500 nT)"
              >
                {ampel.lamps.map((lamp) => (
                  <li
                    key={lamp.id}
                    className={`activity-ampel-lamp activity-ampel-lamp-${lamp.id}${lamp.active ? " active" : ""}`}
                    aria-current={lamp.active ? "true" : undefined}
                    data-activity-ampel-lamp={lamp.id}
                  >
                    <strong>
                      {lamp.colorName} · {lamp.label}
                    </strong>
                    <span className="activity-ampel-lamp-range">{lamp.rangeLabel}</span>
                  </li>
                ))}
              </ol>
              <p
                className={`activity-ampel-current activity-stage-${stageId}`}
                data-activity-ampel-stage={stageId}
              >
                <strong>
                  {stageInfo.colorName} · {stageInfo.label}
                </strong>{" "}
                <span>
                  H=60-Mittel{" "}
                  <strong data-activity-ampel-value>{fmtNt(h60MeanNt)} nT</strong>
                </span>
                <span className="activity-ampel-current-note">Stufe = H=60-Mittel</span>
              </p>
            </div>
            <div
              className="activity-ampel-horizons"
              aria-label="Prognosewerte in 30 Minuten"
            >
              {ampel.horizons.map(({ horizon, tweedie15Nt, quantile75FullNt }) => (
                <div
                  className="activity-ampel-horizon"
                  key={horizon}
                  data-activity-summary-horizon={horizon}
                >
                  <span className="activity-ampel-horizon-label">in {horizon} min</span>
                  <span className="activity-ampel-value">
                    <span className="muted">Mittel</span>{" "}
                    <strong data-activity-summary-value={`${horizon}-tweedie15`}>
                      {fmtNt(tweedie15Nt)} nT
                    </strong>
                  </span>
                  <span className="activity-ampel-value">
                    <span className="muted">oberes Quartil</span>{" "}
                    <strong data-activity-summary-value={`${horizon}-quantile75_full`}>
                      {fmtNt(quantile75FullNt)} nT
                    </strong>
                  </span>
                </div>
              ))}
            </div>
          </div>
          {ampel.watchFlags.length > 0 ? (
            <div className="muted activity-watch-warn" role="note" data-activity-watch>
              <p>
                <strong>Qualitätshinweis:</strong>{" "}
                {watchItems.map((item) => item.short).join(" · ")}.
              </p>
              {watchDetails.length > 0 ? (
                <details className="overview-fold overview-fold-tight">
                  <summary>
                    Erklärung zum Qualitätshinweis
                    <MaterialIcon name="expand_more" className="disclosure-icon" />
                  </summary>
                  <ul>
                    {watchDetails.map((flag) => (
                      <li key={flag}>{flag}.</li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          ) : null}
          <details className="overview-fold">
            <summary>
              Hinweise zur Lesart
              <MaterialIcon name="expand_more" className="disclosure-icon" />
            </summary>
            <p className="muted activity-summary-note">
              Experimentell, kein amtlicher Alarm und keine Wahrscheinlichkeit; keine Aussage zu
              Polarlichtsichtbarkeit, Dunkelheit oder Wolken. Farbe nur mit Stufe und Wert lesen.
            </p>
          </details>
        </div>
      ) : (
        <div className="onset-body">
          <div className="onset-headline">{status.headline}</div>
          <p className="muted">{status.detail}</p>
          {ampel.showRetry ? (
            <button type="button" className="btn-with-icon onset-retry" onClick={onRetryModels}>
              <MaterialIcon name="refresh" />
              Modell erneut laden
            </button>
          ) : null}
          <p className="muted activity-summary-note">
            Experimentell, kein amtlicher Alarm und keine Aussage zu Polarlichtsichtbarkeit.
          </p>
        </div>
      )}
    </article>
  );
}
