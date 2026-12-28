"use client";

import { useEffect, useState } from "react";
import checkRaw from "../../public/data/activity-check.json";
import verificationRaw from "../../public/data/activity-verification.json";
import manifestRaw from "../../public/models/activity/live_models.json";
import { parseActivityVerification, type ActivityVerification } from "@/lib/substorm-activity-verification";
import {
  ACTIVITY_VERIFICATION_DATA_URL,
  fetchJsonWithEmbeddedFallback,
} from "@/lib/data-links";
import { appLinkHref } from "@/lib/app-release-notes";

interface CheckMetrics {
  n: number;
  obs_mean_nt: number;
  pred_mean_nt: number;
  bias_nt: number;
  bias_fraction: number;
  mae_nt: number;
  rmse_nt: number;
  pearson_r: number;
}

interface CheckResult {
  overall: CheckMetrics;
  topDecileBiasFraction: number | null;
  topDecileBiasNt: number | null;
  topDecileObsMeanNt: number | null;
}

interface CheckFold {
  fold: number;
  testStartUtc: string;
  testEndUtc: string;
  trainRows: number;
  testRows: number;
  thresholdNt: number | null;
  beta: number | null;
  meanBiasFraction: number;
  topDecileBiasFraction: number;
}

interface CheckHorizon {
  blocks: number;
  evaluatedRows: number;
  folds: CheckFold[];
  results: Record<string, CheckResult>;
}

const check = checkRaw as unknown as {
  schema: string;
  generatedFrom: string;
  testWindow: { start: string; endExclusive: string; locked: boolean; evaluated: boolean };
  horizons: { h30: CheckHorizon; h60: CheckHorizon };
};

const manifest = manifestRaw as unknown as {
  evaluation: {
    top_decile_threshold_train_p90_nt: number;
    top_1pct_threshold_train_p99_nt: number;
    validation_2025: { rows: number; period_utc: string[] };
    calibration_window: { rows: number; period_utc: string[] };
    models: Record<
      string,
      Record<string, Record<string, CheckMetrics & { top_decile_bias_fraction: number }>>
    >;
    live_domain: {
      status: string;
      verdict: string;
      source: string;
      period_utc: string[];
      rows_evaluated: number;
      coverage_gate_pass_fraction: number;
      feature_corr_median: number;
      raw_coverage_120_mean: number;
      models: Record<string, { live: CheckMetrics & { top_decile_bias_fraction: number }; omni: CheckMetrics & { top_decile_bias_fraction: number } }>;
    };
  };
  tail_map: {
    horizon_minutes: number;
    model_name: string;
    formula: string;
    threshold_nt: number;
    beta: number;
    target_top_decile_bias_fraction: number;
    calibration_period_utc: string[];
    monotone: boolean;
    zero_clipped_rows: number;
  };
};

function parseActivityFallback(input: unknown): ActivityVerification | null {
  try {
    return parseActivityVerification(input);
  } catch {
    return null;
  }
}

const verificationFallback = parseActivityFallback(verificationRaw as unknown);
const live = manifest.evaluation.live_domain;
const tail = manifest.tail_map;

function fmt(value: number | null | undefined, digits = 1): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "–";
  return value.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function pct(value: number | null | undefined, digits = 1, signed = true): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "–";
  const text = (value * 100).toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${signed && value > 0 ? "+" : ""}${text} %`;
}

function day(iso: string): string {
  return iso.slice(0, 10);
}

const FORWARD_ROWS: Array<{ horizon: "h30" | "h60"; key: string; label: string }> = [
  { horizon: "h30", key: "tweedie15_raw", label: "H=30 Mittel, roh (ausgeliefert)" },
  { horizon: "h30", key: "quantile75_full", label: "H=30 oberes Quartil (ausgeliefert)" },
  { horizon: "h60", key: "tweedie15_raw", label: "H=60 Mittel, roh ohne Tail-Abbildung" },
  { horizon: "h60", key: "tweedie15_tail_hinge_200_forward", label: "H=60 Mittel, mit Hinge-Tail (ausgeliefert)" },
  { horizon: "h60", key: "quantile75_full", label: "H=60 oberes Quartil (ausgeliefert)" },
];

const LIVE_ROWS: Array<{ key: string; label: string }> = [
  { key: "h30_tweedie15", label: "H=30 Mittel" },
  { key: "h30_quantile75_full", label: "H=30 oberes Quartil" },
  { key: "h60_tweedie15", label: "H=60 Mittel, roh ohne Tail" },
  { key: "h60_tweedie15_tail_hinge_200", label: "H=60 Mittel, mit Hinge-Tail" },
  { key: "h60_quantile75_full", label: "H=60 oberes Quartil" },
];

function archiveVerificationText(verification: ActivityVerification): string {
  if (verification.status === "test_locked") {
    return "Das gesperrte Testfenster 2026-11-01 bis 2027-10-31 wird nicht ausgewertet. Das Archiv enthält bisher nur Ausgaben aus diesem Zeitraum; es wurden keine OMNI-Testdaten geladen (Status test_locked).";
  }
  if (verification.status === "no_archive") {
    return "Das Aktivitätsarchiv (Branch activity-log) enthält noch keine gültige Ausgabe; die verzögerte AL/AE-Prüfung startet mit dem ersten Workflow-Lauf.";
  }
  if (verification.status === "omni_unavailable") {
    return `OMNI AL/AE war beim letzten Prüflauf nicht verfügbar${verification.error ? ` (${verification.error})` : ""}; die vorherige Prüfdatei bleibt erhalten.`;
  }
  return verification.description;
}

/**
 * Detailed checks of the experimental activity models in the "Prüfung" tab:
 * offline forward chaining, H=60 hinge tail trade-off, live-domain check against OMNI and
 * the delayed archive verification. Aggregated values only; the locked test window is not
 * evaluated.
 */
export default function ActivityCheckPanel() {
  const [verification, setVerification] = useState<ActivityVerification | null>(
    verificationFallback,
  );

  useEffect(() => {
    let cancelled = false;
    const url = process.env.NEXT_PUBLIC_ACTIVITY_VERIFICATION_URL || ACTIVITY_VERIFICATION_DATA_URL;
    fetchJsonWithEmbeddedFallback<ActivityVerification>({
      url,
      embedded: verificationFallback,
      parse: parseActivityFallback,
    }).then((result) => {
      if (!cancelled && result.value) setVerification(result.value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="activity-check" id="aktivitaetspruefung" data-activity-check>
      <div className="section-head" style={{ marginBottom: 4 }}>
        <h3>Aktivitätsprognose |AL| (30/60 min): Prüfdetails (experimentell)</h3>
        <span className="muted">Offline-Berichte · Live-Domäne · verzögertes AL-Archiv</span>
      </div>
      <p className="muted">
        Ziel ist ausschließlich die mittlere |AL| in einem 5-Minuten-Fenster aus OMNI-AL/AE;
        AE dient nur als Kontext. Kein Kp, kein OVATION, keine SuperMAG-Eingaben. Das
        chronologische Testfenster {check.testWindow.start.slice(0, 10)} bis{" "}
        {check.testWindow.endExclusive.slice(0, 10)} ist{" "}
        <strong>gesperrt und nicht ausgewertet</strong>. Die Kachel ist experimentell, kein
        Alarm und kein Ersatz für Hauptmodell oder Oval.
      </p>

      <h4>Vorwärtsprüfung in Zeitblöcken (Vergangenheit → Zukunft)</h4>
      <p className="muted">
        {check.horizons.h60.blocks} chronologische Blöcke, {check.horizons.h60.evaluatedRows.toLocaleString("de-DE")} ausgewertete
        Zeilen nach dem nicht auswertbaren Startblock. Gezeigt: Kennzahlen über alle
        ausgewerteten Zeilen und Top-Dezil-Bias gegen die im Training festgelegte
        Top-Dezil-Schwelle (p90 = {fmt(manifest.evaluation.top_decile_threshold_train_p90_nt)} nT).
      </p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Modell</th>
              <th className="num">n</th>
              <th className="num">Bias</th>
              <th className="num">MAE (nT)</th>
              <th className="num">RMSE (nT)</th>
              <th className="num">r</th>
              <th className="num">Top-Dezil-Bias</th>
            </tr>
          </thead>
          <tbody>
            {FORWARD_ROWS.map(({ horizon, key, label }) => {
              const result = check.horizons[horizon].results[key];
              if (!result) return null;
              return (
                <tr key={`${horizon}-${key}`}>
                  <td>{label}</td>
                  <td className="num">{result.overall.n.toLocaleString("de-DE")}</td>
                  <td className="num">{pct(result.overall.bias_fraction)}</td>
                  <td className="num">{fmt(result.overall.mae_nt)}</td>
                  <td className="num">{fmt(result.overall.rmse_nt)}</td>
                  <td className="num">{fmt(result.overall.pearson_r, 3)}</td>
                  <td className="num">{pct(result.topDecileBiasFraction)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <details className="activity-check-folds">
        <summary>Einzelne Vorwärtsblöcke H=30 und H=60</summary>
        {(["h30", "h60"] as const).map((horizon) => (
          <div key={horizon}>
            <p className="muted">
              <strong>H={horizon === "h30" ? 30 : 60} min</strong> — {check.horizons[horizon].blocks} Blöcke, Startblock ohne
              Vorhersage ausgeschlossen, {check.horizons[horizon].evaluatedRows.toLocaleString("de-DE")} Zeilen.
            </p>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Block</th>
                    <th>Testzeitraum (UTC)</th>
                    <th className="num">Trainingszeilen</th>
                    <th className="num">Testzeilen</th>
                    {horizon === "h60" ? <th className="num">β Hinge</th> : null}
                    <th className="num">Mittelwert-Bias</th>
                    <th className="num">Top-Dezil-Bias</th>
                  </tr>
                </thead>
                <tbody>
                  {check.horizons[horizon].folds.map((fold) => (
                    <tr key={fold.fold}>
                      <td>{fold.fold}</td>
                      <td>{day(fold.testStartUtc)} – {day(fold.testEndUtc)}</td>
                      <td className="num">{fold.trainRows.toLocaleString("de-DE")}</td>
                      <td className="num">{fold.testRows.toLocaleString("de-DE")}</td>
                      {horizon === "h60" ? <td className="num">{fmt(fold.beta ?? undefined, 4)}</td> : null}
                      <td className="num">{pct(fold.meanBiasFraction)}</td>
                      <td className="num">{pct(fold.topDecileBiasFraction)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </details>

      <h4>H=60-Tail-Abbildung: Mittelwert gegen oberen Tail</h4>
      <p className="muted">
        Nur H=60-Mittel (<code>{tail.model_name}</code>) nutzt die monotone Hinge-Abbildung{" "}
        <code>{tail.formula}</code> mit Schwelle {tail.threshold_nt} nT und β {fmt(tail.beta, 8)}{" "}
        (Fit im Kalibrierfenster {day(tail.calibration_period_utc[0])} bis{" "}
        {day(tail.calibration_period_utc[1])}, Ziel Top-Dezil-Bias{" "}
        {pct(tail.target_top_decile_bias_fraction)}). Keine Zeile wird auf 0 geklemmt
        (zero_clipped_rows = {tail.zero_clipped_rows}), die Abbildung ist monoton. H=30 und
        beide Quantil-Modelle bleiben ohne Tail-Abbildung.
      </p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Datensatz H=60 Mittel</th>
              <th className="num">Bias</th>
              <th className="num">Top-Dezil-Bias</th>
              <th className="num">MAE (nT)</th>
              <th className="num">RMSE (nT)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Validierung 2025, mit Hinge ({manifest.evaluation.validation_2025.rows.toLocaleString("de-DE")} Zeilen)</td>
              <td className="num">{pct(manifest.evaluation.models.tweedie15["60"].validation_2025.bias_fraction)}</td>
              <td className="num">{pct(manifest.evaluation.models.tweedie15["60"].validation_2025.top_decile_bias_fraction)}</td>
              <td className="num">{fmt(manifest.evaluation.models.tweedie15["60"].validation_2025.mae_nt)}</td>
              <td className="num">{fmt(manifest.evaluation.models.tweedie15["60"].validation_2025.rmse_nt)}</td>
            </tr>
            <tr>
              <td>Kalibrierfenster, mit Hinge ({manifest.evaluation.calibration_window.rows.toLocaleString("de-DE")} Zeilen)</td>
              <td className="num">{pct(manifest.evaluation.models.tweedie15["60"].calibration_window.bias_fraction)}</td>
              <td className="num">{pct(manifest.evaluation.models.tweedie15["60"].calibration_window.top_decile_bias_fraction)}</td>
              <td className="num">{fmt(manifest.evaluation.models.tweedie15["60"].calibration_window.mae_nt)}</td>
              <td className="num">{fmt(manifest.evaluation.models.tweedie15["60"].calibration_window.rmse_nt)}</td>
            </tr>
            <tr>
              <td>Vorwärtsblöcke, mit Hinge</td>
              <td className="num">{pct(check.horizons.h60.results.tweedie15_tail_hinge_200_forward?.overall.bias_fraction)}</td>
              <td className="num">{pct(check.horizons.h60.results.tweedie15_tail_hinge_200_forward?.topDecileBiasFraction)}</td>
              <td className="num">{fmt(check.horizons.h60.results.tweedie15_tail_hinge_200_forward?.overall.mae_nt)}</td>
              <td className="num">{fmt(check.horizons.h60.results.tweedie15_tail_hinge_200_forward?.overall.rmse_nt)}</td>
            </tr>
            <tr>
              <td>Live-Domäne, mit Hinge</td>
              <td className="num">{pct(live.models.h60_tweedie15_tail_hinge_200?.live.bias_fraction)}</td>
              <td className="num">{pct(live.models.h60_tweedie15_tail_hinge_200?.live.top_decile_bias_fraction)}</td>
              <td className="num">{fmt(live.models.h60_tweedie15_tail_hinge_200?.live.mae_nt)}</td>
              <td className="num">{fmt(live.models.h60_tweedie15_tail_hinge_200?.live.rmse_nt)}</td>
            </tr>
            <tr>
              <td>Live-Domäne, roh ohne Hinge</td>
              <td className="num">{pct(live.models.h60_tweedie15?.live.bias_fraction)}</td>
              <td className="num">{pct(live.models.h60_tweedie15?.live.top_decile_bias_fraction)}</td>
              <td className="num">{fmt(live.models.h60_tweedie15?.live.mae_nt)}</td>
              <td className="num">{fmt(live.models.h60_tweedie15?.live.rmse_nt)}</td>
            </tr>
            <tr>
              <td>OMNI auf denselben Zeilen, roh</td>
              <td className="num">{pct(live.models.h60_tweedie15?.omni.bias_fraction)}</td>
              <td className="num">{pct(live.models.h60_tweedie15?.omni.top_decile_bias_fraction)}</td>
              <td className="num">{fmt(live.models.h60_tweedie15?.omni.mae_nt)}</td>
              <td className="num">{fmt(live.models.h60_tweedie15?.omni.rmse_nt)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="muted">
        Trade-off: Die Hinge-Abbildung hebt den oberen Tail an und senkt den Top-Dezil-Bias
        (live von {pct(live.models.h60_tweedie15?.live.top_decile_bias_fraction)} auf{" "}
        {pct(live.models.h60_tweedie15_tail_hinge_200?.live.top_decile_bias_fraction)}), macht
        den Mittelwert aber bewusst positiv (live {pct(live.models.h60_tweedie15_tail_hinge_200?.live.bias_fraction)})
        und erhöht den RMSE gegenüber roh ({fmt(live.models.h60_tweedie15_tail_hinge_200?.live.rmse_nt)}{" "}
        statt {fmt(live.models.h60_tweedie15?.live.rmse_nt)} nT). H=60-Mittel roh ohne
        Tail-Abbildung liegt auf der Live-Domäne beim RMSE nur +2,6 % über OMNI
        ({fmt(live.models.h60_tweedie15?.live.rmse_nt)} gegen {fmt(live.models.h60_tweedie15?.omni.rmse_nt)} nT).
      </p>

      <h4>Live-Domäne: 1-Minuten-SWPC-ACE-Archiv gegen OMNI</h4>
      <p className="muted">
        Entwicklungszeitraum {day(live.period_utc[0])} bis {day(live.period_utc[1])} (Testfenster
        nicht enthalten), {live.rows_evaluated.toLocaleString("de-DE")} ausgewertete Zeilen.
        Gates bestanden: {pct(live.coverage_gate_pass_fraction, 2, false)}; mittlere Rohabdeckung 120 min{" "}
        {pct(live.raw_coverage_120_mean, 1, false)}; Median-Feature-Korrelation live vs. OMNI{" "}
        {fmt(live.feature_corr_median, 3)}. Die Gates sind auf Live-Daten die gleichen wie im
        Betrieb; ein niedriger Median zeigt die bekannte Verteilungsverschiebung der
        Füll-/Abdeckungsmerkmale.
      </p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th rowSpan={2}>Variante</th>
              <th colSpan={4} className="num">Live (SWPC ACE 1-min)</th>
              <th colSpan={4} className="num">OMNI auf denselben Zeilen</th>
            </tr>
            <tr>
              <th className="num">Bias</th>
              <th className="num">MAE</th>
              <th className="num">RMSE</th>
              <th className="num">Top-Dezil-Bias</th>
              <th className="num">Bias</th>
              <th className="num">MAE</th>
              <th className="num">RMSE</th>
              <th className="num">Top-Dezil-Bias</th>
            </tr>
          </thead>
          <tbody>
            {LIVE_ROWS.map(({ key, label }) => {
              const row = live.models[key];
              if (!row) return null;
              return (
                <tr key={key}>
                  <td>{label}</td>
                  <td className="num">{pct(row.live.bias_fraction)}</td>
                  <td className="num">{fmt(row.live.mae_nt)} nT</td>
                  <td className="num">{fmt(row.live.rmse_nt)} nT</td>
                  <td className="num">{pct(row.live.top_decile_bias_fraction)}</td>
                  <td className="num">{pct(row.omni.bias_fraction)}</td>
                  <td className="num">{fmt(row.omni.mae_nt)} nT</td>
                  <td className="num">{fmt(row.omni.rmse_nt)} nT</td>
                  <td className="num">{pct(row.omni.top_decile_bias_fraction)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h4>Verzögerte AL/AE-Prüfung des Archivs</h4>
      <p className="muted">
        {verification
          ? archiveVerificationText(verification)
          : "Die Prüfdatei ist derzeit weder im Daten-Repo noch eingebaut verfügbar."}
      </p>
      {verification?.status === "ok" && verification.metrics ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Variante</th>
                <th>Zeitraum</th>
                <th className="num">n</th>
                <th className="num">Bias</th>
                <th className="num">MAE (nT)</th>
                <th className="num">RMSE (nT)</th>
              </tr>
            </thead>
            <tbody>
              {(["h30_tweedie15", "h30_quantile75_full", "h60_tweedie15", "h60_quantile75_full"] as const).flatMap(
                (key) =>
                  (["all", "last7d"] as const).map((period) => {
                    const horizon = key.startsWith("h60") ? "60" : "30";
                    const m = verification.metrics?.[horizon]?.[key]?.[period];
                    return (
                      <tr key={`${key}-${period}`}>
                        <td>{key}</td>
                        <td>{period === "all" ? "gesamt" : "letzte 7 Tage"}</td>
                        <td className="num">{m ? m.n : "–"}</td>
                        <td className="num">{m ? pct(m.bias_fraction) : "–"}</td>
                        <td className="num">{m ? fmt(m.mae_nt) : "–"}</td>
                        <td className="num">{m ? fmt(m.rmse_nt) : "–"}</td>
                      </tr>
                    );
                  }),
              )}
            </tbody>
          </table>
        </div>
      ) : null}
      <p className="muted">
        Die rollierende AL/AE-Prüfung ist keine Testfenster-Auswertung und kein amtlicher
        Alarm. Archivstand und Verlauf stehen in der Verlaufskachel unter der ausführlichen
        Aktivitätskachel in „Daten &amp; Modelle“ (<a href={appLinkHref("?tab=live&sub=daten#aktivitaetsverlauf") ?? "#aktivitaetsverlauf"}>Aktivitätsverlauf</a>).
      </p>
    </div>
  );
}
