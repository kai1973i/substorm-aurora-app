"use client";

import { useEffect, useMemo, useState } from "react";
import ActivityHistoryChart from "@/components/ActivityHistoryChart";
import MaterialIcon from "@/components/MaterialIcon";
import {
  ACTIVITY_ARCHIVE_DEFAULT_URL,
  ACTIVITY_ARCHIVE_SERIES,
  fetchActivityArchive,
  type ActivityArchiveState,
  type ActivityArchiveStatusKind,
} from "@/lib/substorm-activity-archive";
import {
  ACTIVITY_HISTORY_HORIZON_COLORS,
  ACTIVITY_HISTORY_WINDOWS,
  activityChartViewFromArchive,
  activityHistoryAnchorMs,
  activityGapReasonText,
  activitySeriesHighlight,
  activitySeriesValue,
  dailyActivitySummary,
  latestActivityValues,
  showActivityStageLines,
  visibleActivitySeries,
  type ActivityHistoryDays,
  type ActivityHistoryHorizon,
  type ActivitySeriesPoint,
  type ActivitySeriesVariant,
} from "@/lib/activity-history-series";
import {
  parseActivityVerification,
  type ActivityVerification,
} from "@/lib/substorm-activity-verification";
import {
  ACTIVITY_VERIFICATION_DATA_URL,
  fetchJsonWithEmbeddedFallback,
} from "@/lib/data-links";
import activityVerificationRaw from "../../public/data/activity-verification.json";
import { activityVerificationWatch } from "@/lib/substorm-activity-watch";
import { normalizeActivityHash } from "@/lib/activity-navigation";
import {
  hasBackupMarker,
  sourceBackupLabel,
  sourceBackupSummary,
} from "@/lib/archive-source-label";

function fmtNt(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "–";
  return value.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function fmtSignedPct(value: number): string {
  if (!Number.isFinite(value)) return "–";
  const text = (value * 100).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return value > 0 ? `+${text} %` : `${text} %`;
}

function fmtUtc(iso: string | number | null | undefined): string {
  if (iso === null || iso === undefined) return "–";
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

const GAP_STATE_LABEL: Record<Exclude<ActivityArchiveStatusKind, "ok">, string> = {
  stale: "veraltet",
  incomplete: "unvollständig",
  data_error: "Datenfehler",
  model_error: "Modellfehler",
};

function periodLabel(days: ActivityHistoryDays): string {
  return days === 1 ? "24 h" : `${days} Tage`;
}

/** Short status note for a record without valid values. */
function shortStatusLabel(point: ActivitySeriesPoint): string {
  if (point.state === "ok") return "ok";
  return GAP_STATE_LABEL[point.state];
}

function parseActivityFallback(input: unknown): ActivityVerification | null {
  try {
    return parseActivityVerification(input);
  } catch {
    return null;
  }
}

const ACTIVITY_VERIFICATION_FALLBACK = parseActivityFallback(activityVerificationRaw as unknown);

export interface ActivityHistoryCardProps {
  /** Clock for the archive window end (rounded down to the minute). */
  nowMs: number;
}

/**
 * Archive-only activity history card in "Daten & Modelle", next to the detailed
 * activity tile. Shows issued archive values from the orphan branch `activity-log`
 * (24 h / 7 / 30 days), never a reconstruction. AL/AE verification stays separate and
 * clearly marked as locked during the test window.
 */
export default function ActivityHistoryCard({ nowMs }: ActivityHistoryCardProps) {
  const archiveUrl = process.env.NEXT_PUBLIC_ACTIVITY_ARCHIVE_URL ?? ACTIVITY_ARCHIVE_DEFAULT_URL;
  const verificationUrl = useMemo(() => {
    const configured = process.env.NEXT_PUBLIC_ACTIVITY_VERIFICATION_URL;
    if (configured) return configured;
    return ACTIVITY_VERIFICATION_DATA_URL;
  }, []);
  const [archiveState, setArchiveState] = useState<ActivityArchiveState>({
    archive: null,
    loading: true,
    error: null,
    unavailable: false,
  });
  const [verification, setVerification] = useState<ActivityVerification | null>(null);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [days, setDays] = useState<ActivityHistoryDays>(1);
  const [horizons, setHorizons] = useState<ActivityHistoryHorizon[]>([30, 60]);
  const [variant, setVariant] = useState<ActivitySeriesVariant>("both");
  const [showThresholds, setShowThresholds] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetchActivityArchive(archiveUrl).then((result) => {
      if (cancelled) return;
      setArchiveState({
        archive: result.archive,
        loading: false,
        error: result.error,
        unavailable: result.unavailable,
      });
    });
    fetchJsonWithEmbeddedFallback({
      url: verificationUrl,
      embedded: ACTIVITY_VERIFICATION_FALLBACK,
      parse: parseActivityFallback,
    }).then((result) => {
      if (cancelled) return;
      setVerification(result.value);
      setVerificationError(result.value ? null : result.error);
    });
    return () => {
      cancelled = true;
    };
  }, [archiveUrl, verificationUrl]);

  const archive = archiveState.archive;
  const anchorMs = useMemo(
    () => (archive ? activityHistoryAnchorMs(archive, nowMs) : Math.floor(nowMs / 60_000) * 60_000),
    [archive, nowMs],
  );
  const view = useMemo(
    () => (archive ? activityChartViewFromArchive(archive, { days, endMs: anchorMs }) : null),
    [archive, days, anchorMs],
  );
  const series = useMemo(() => visibleActivitySeries(horizons, variant), [horizons, variant]);
  const highlight = useMemo(() => (view ? activitySeriesHighlight(view, series) : null), [view, series]);
  const stageLinesAvailable = showActivityStageLines(horizons, variant);
  const thresholdsOn = showThresholds && stageLinesAvailable;
  const latest = useMemo(
    () => (view && days === 1 ? latestActivityValues(view, series) : null),
    [view, days, series],
  );
  const dailyRows = useMemo(
    () => (view && days > 1 ? dailyActivitySummary(view, series) : []),
    [view, days, series],
  );
  const recentRows = useMemo(
    () => (view && days === 1 ? [...view.points].slice(-12).reverse() : []),
    [view, days],
  );
  const archiveWatch = activityVerificationWatch(verification);

  let viewState: "loading" | "unavailable" | "error" | "empty" | "ok" = "ok";
  if (archiveState.loading) viewState = "loading";
  else if (!archive) viewState = archiveState.unavailable ? "unavailable" : "error";
  else if (!highlight || highlight.validPoints === 0) viewState = "empty";

  // Deep link "#aktivitaetsverlauf": re-scroll once the tile above has reached its final
  // height (live data and models load after the card first mounts).
  useEffect(() => {
    if (archiveState.loading) return;
    if (normalizeActivityHash(window.location.hash) !== "aktivitaetsverlauf") return;
    let observer: ResizeObserver | null = null;
    let stopTimer = 0;
    const scrollToCard = () => {
      if (normalizeActivityHash(window.location.hash) !== "aktivitaetsverlauf") return;
      document.getElementById("aktivitaetsverlauf")?.scrollIntoView({ block: "start" });
    };
    const firstTimer = window.setTimeout(scrollToCard, 120);
    const section = document.querySelector(".activity-live-section");
    if (section && typeof ResizeObserver !== "undefined") {
      let lastHeight = section.getBoundingClientRect().height;
      observer = new ResizeObserver(() => {
        const height = section.getBoundingClientRect().height;
        if (Math.abs(height - lastHeight) > 2) {
          lastHeight = height;
          scrollToCard();
        }
      });
      observer.observe(section);
      stopTimer = window.setTimeout(() => {
        observer?.disconnect();
        observer = null;
      }, 2500);
    }
    return () => {
      window.clearTimeout(firstTimer);
      window.clearTimeout(stopTimer);
      observer?.disconnect();
    };
  }, [archiveState.loading, viewState]);

  const toggleHorizon = (horizon: ActivityHistoryHorizon) => {
    setHorizons((previous) => {
      const next = new Set(previous);
      if (next.has(horizon)) {
        if (next.size === 1) return previous;
        next.delete(horizon);
      } else {
        next.add(horizon);
      }
      return ([30, 60] as const).filter((h) => next.has(h));
    });
  };

  const maxSeriesLabel =
    highlight?.max
      ? ACTIVITY_ARCHIVE_SERIES.find((item) => item.key === highlight.max!.key)?.label ?? ""
      : "";
  const gapCount =
    view && highlight ? Math.max(0, highlight.totalPoints - highlight.validPoints) : 0;

  return (
    <article
      id="aktivitaetsverlauf"
      className="card onset-card activity-history-card"
      aria-label="Aktivitätsverlauf |AL| (Archiv), experimentell"
      data-activity-history
      data-activity-history-status={viewState}
      data-activity-history-days={days}
      data-activity-history-valid={highlight?.validPoints ?? 0}
    >
      <div className="onset-head">
        <div>
          <div className="card-label">Aktivität · Verlauf</div>
          <h3>Aktivitätsverlauf |AL| · Archiv</h3>
        </div>
        <span className="chip">{periodLabel(days)} · Archiv</span>
      </div>

      <details className="overview-fold">
        <summary>
          Daten und Methode
          <MaterialIcon name="expand_more" className="disclosure-icon" />
        </summary>
        <p className="muted activity-history-intro">
          Tatsächlich ausgegebene Werte aus dem Workflow (Branch <code>activity-log</code>, ca. 32
          Tage, 15-Minuten-Takt), nicht neu berechnet. Lücken bleiben Lücken; keine Interpolation.
          H=60-Mittel mit oberer Hinge-Tail-Abbildung. Die Ampelstufen 200 / 300 / 500 nT gelten
          nur für das H=60-Mittel, nicht für H=30 oder das obere Quartil.
        </p>
      </details>

      {archive && viewState !== "loading" && viewState !== "unavailable" && viewState !== "error" ? (
        <div className="onset-controls">
          <div className="onset-control-row">
            <div className="segmented" role="group" aria-label="Zeitraum">
              {ACTIVITY_HISTORY_WINDOWS.map((option) => (
                <button
                  key={option}
                  type="button"
                  className="seg-btn"
                  aria-pressed={days === option}
                  onClick={() => setDays(option)}
                  data-activity-history-window={option}
                >
                  {periodLabel(option)}
                </button>
              ))}
            </div>
            <div className="segmented" role="group" aria-label="Horizonte">
              {([30, 60] as const).map((horizon) => (
                <button
                  key={horizon}
                  type="button"
                  className="seg-btn horizon-toggle"
                  aria-pressed={horizons.includes(horizon)}
                  onClick={() => toggleHorizon(horizon)}
                  data-activity-history-horizon-toggle={horizon}
                >
                  <span
                    className="horizon-dot"
                    style={{ background: ACTIVITY_HISTORY_HORIZON_COLORS[horizon] }}
                  />
                  {horizon} min
                </button>
              ))}
            </div>
          </div>
          <div className="onset-control-row">
            <div className="segmented" role="group" aria-label="Variante">
              <button
                type="button"
                className="seg-btn"
                aria-pressed={variant === "both"}
                onClick={() => setVariant("both")}
                data-activity-history-variant="both"
              >
                Beide
              </button>
              <button
                type="button"
                className="seg-btn"
                aria-pressed={variant === "tweedie15"}
                onClick={() => setVariant("tweedie15")}
                data-activity-history-variant="tweedie15"
              >
                Mittel
              </button>
              <button
                type="button"
                className="seg-btn"
                aria-pressed={variant === "quantile75_full"}
                onClick={() => setVariant("quantile75_full")}
                data-activity-history-variant="quantile75_full"
              >
                oberes Quartil
              </button>
            </div>
            <button
              type="button"
              className={`seg-btn threshold-toggle ${thresholdsOn ? "threshold-on" : ""}`}
              aria-pressed={thresholdsOn}
              disabled={!stageLinesAvailable}
              title={
                stageLinesAvailable
                  ? "Ampelstufen 200 / 300 / 500 nT für H=60-Mittel ein- oder ausblenden"
                  : "Ampelstufen gelten nur für das H=60-Mittel (H=60 und Variante Mittel wählen)"
              }
              onClick={() => setShowThresholds((value) => !value)}
              data-activity-history-threshold-toggle
            >
              Ampelstufen
            </button>
          </div>
        </div>
      ) : null}

      {viewState === "loading" ? <p className="muted">Archiv wird geladen …</p> : null}

      {viewState === "unavailable" ? (
        <p className="muted">
          Archiv startet mit dem ersten Workflow-Lauf (Branch <code>activity-log</code>).
        </p>
      ) : null}

      {viewState === "error" ? (
        <p className="muted">{archiveState.error ?? "Archiv derzeit nicht verfügbar."}</p>
      ) : null}

      {viewState === "empty" && view && highlight ? (
        <div className="onset-body">
          <div className="onset-headline">Keine gültigen archivierten Ausgaben im Zeitraum</div>
          <p className="muted">
            Im gewählten Zeitraum ({periodLabel(days)}) hat der Workflow keine gültige Ausgabe
            gespeichert{view.totalPoints > 0 ? ` (${view.totalPoints} Ausgaben ohne gültigen Wert)` : ""}.
            Wechsle zu 7 oder 30 Tagen, sobald das Archiv weiter gefüllt ist.
          </p>
          {view.totalPoints > 0 && gapCount > 0 ? (
            <p className="muted" data-activity-history-gap-detail>
              Letzte Ausgabe: {shortStatusLabel(view.points[view.points.length - 1])}.
            </p>
          ) : null}
        </div>
      ) : null}

      {viewState === "ok" && view && highlight ? (
        <div className="onset-body">
          <ActivityHistoryChart
            view={view}
            horizons={horizons}
            variant={variant}
            showThresholds={showThresholds}
          />

          <p className="muted activity-history-meta" data-activity-history-meta>
            {highlight.validPoints} gültige Ausgaben im Zeitraum ({highlight.totalPoints} Ausgaben
            gesamt{gapCount > 0 ? `, davon ${gapCount} ohne gültigen Wert` : ""})
            {archive?.updatedAt ? ` · Archivstand ${fmtUtc(archive.updatedAt)}` : ""}.
            {highlight.max
              ? ` Höchstwert ${fmtNt(highlight.max.value)} nT (${maxSeriesLabel}) um ${fmtUtc(highlight.max.t)}.`
              : ""}
          </p>
          <p className="muted activity-history-source" data-activity-history-source>
            Quellen im Zeitraum: {sourceBackupSummary(view.points)}.
          </p>
          {hasBackupMarker(view.points, "imap") || hasBackupMarker(view.points, "ace") ? (
            <p className="muted activity-history-backup-note" data-activity-history-backup-note>
              Backup-Kennzeichnung:{" "}
              {hasBackupMarker(view.points, "imap")
                ? "IMAP-Backup füllt fehlende SOLAR-1-Werte (orange im Quellenband)"
                : "ACE-Backup als letzter Rückfall (rot im Quellenband)"}
              .
            </p>
          ) : null}

          {days === 1 && latest ? (
            <p className="muted activity-history-latest" data-activity-history-latest>
              Letzte gültige Ausgabe {fmtUtc(latest.t)}
              {latest.source
                ? ` (${sourceBackupLabel(latest.source, latest.imapBackup, latest.aceBackup)})`
                : ""}:{" "}
              {latest.values
                .map((entry) => `${entry.label} ${fmtNt(entry.value)} nT`)
                .join(" · ")}
              .
            </p>
          ) : null}

          {((days === 1 && recentRows.length > 0) || (days !== 1 && dailyRows.length > 0)) ? (
            <details className="onset-details" data-activity-history-table>
              <summary>
                {days === 1 ? "Letzte Ausgaben als Tabelle" : "Tageszusammenfassung als Tabelle"}
                <MaterialIcon name="expand_more" className="disclosure-icon" />
              </summary>
              <p className="muted activity-table-hint">
                Tabelle seitlich wischen, um alle Spalten zu sehen.
              </p>
              {days === 1 ? (
                <div className="table-scroll">
                  <table aria-label="Letzte archivierte Aktivitätsprognosen">
                    <thead>
                      <tr>
                        <th scope="col">Ausgabe (UTC)</th>
                        {series.map((item) => (
                          <th key={item.key} scope="col" className="num">
                            {item.label}
                          </th>
                        ))}
                        <th scope="col">Quelle</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentRows.map((point) => (
                        <tr key={point.t} data-activity-history-row={new Date(point.t).toISOString()}>
                          <td>{fmtUtc(point.t)}</td>
                          {series.map((item) => (
                            <td key={item.key} className="num">
                              {point.state === "ok"
                                ? fmtNt(activitySeriesValue(point, item))
                                : "–"}
                            </td>
                          ))}
                          <td>
                            {sourceBackupLabel(point.source, point.imapBackup, point.aceBackup)}
                          </td>
                          <td
                            title={point.state !== "ok" ? activityGapReasonText(point) : undefined}
                          >
                            {shortStatusLabel(point)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="table-scroll">
                  <table aria-label="Tageszusammenfassung des Aktivitätsarchivs">
                    <thead>
                      <tr>
                        <th scope="col">Tag (UTC)</th>
                        <th scope="col" className="num">Ausgaben</th>
                        <th scope="col" className="num">gültig</th>
                        <th scope="col" className="num">Lücken</th>
                        {series.map((item) => (
                          <th key={item.key} scope="col" className="num">
                            ⌀ {item.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {dailyRows.map((row) => (
                        <tr key={row.dateKey} data-activity-history-day={row.dateKey}>
                          <td>{row.label}</td>
                          <td className="num">{row.records}</td>
                          <td className="num">{row.valid}</td>
                          <td className="num">{row.gaps}</td>
                          {series.map((item) => (
                            <td key={item.key} className="num">
                              {row.means[item.key] === null || row.means[item.key] === undefined
                                ? "–"
                                : `${fmtNt(row.means[item.key])} nT`}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </details>
          ) : (
            <p className="muted">Noch keine Ausgaben im Zeitraum.</p>
          )}

          <details className="overview-fold">
            <summary>
              Hinweise zur Lesart
              <MaterialIcon name="expand_more" className="disclosure-icon" />
            </summary>
            <p className="muted activity-history-note">
              Experimentell, kein amtlicher Alarm und keine Wahrscheinlichkeit; keine Aussage zu
              Polarlichtsichtbarkeit, Dunkelheit oder Wolken. Oberes Quartil ist eine Schätzung
              (75 % der beobachteten 5-Minuten-Mittel liegen darunter), kein Grenzwert.
            </p>
          </details>
        </div>
      ) : null}

      <details
        className="onset-details activity-verification"
        aria-label="Verzögerte AL/AE-Prüfung des Aktivitätsarchivs"
      >
        <summary>
          Verzögerte AL/AE-Prüfung und Kennzahlen
          <MaterialIcon name="expand_more" className="disclosure-icon" />
        </summary>
        {verificationError ? (
          <p className="muted">{verificationError}</p>
        ) : verification ? (
          verification.status === "ok" && verification.metrics ? (
            <>
              <p className="muted">
                {verification.description}
                {verification.aeMeanNt !== null
                  ? ` AE im Vergleichsfenster im Mittel ${fmtNt(verification.aeMeanNt)} nT.`
                  : ""}
              </p>
              <p className={archiveWatch.flags.length > 0 ? "muted activity-watch-warn" : "muted"}>
                Driftwächter Archiv:{" "}
                {archiveWatch.flags.length > 0
                  ? archiveWatch.flags.join(" · ")
                  : "keine Auffälligkeiten (Bias und RMSE der letzten 7 Tage gegenüber Gesamt)."}
              </p>
              <p className="muted activity-table-hint">
                Tabelle seitlich wischen, um alle Spalten zu sehen.
              </p>
              <div className="table-scroll">
                <table aria-label="Archivierte Aktivitätsprognosen gegen OMNI AL, gesamt und letzte 7 Tage">
                  <thead>
                    <tr>
                      <th scope="col">Variante</th>
                      <th scope="col">Zeitraum</th>
                      <th scope="col" className="num">n</th>
                      <th scope="col" className="num">Bias</th>
                      <th scope="col" className="num">MAE (nT)</th>
                      <th scope="col" className="num">RMSE (nT)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ACTIVITY_ARCHIVE_SERIES.flatMap((item) =>
                      (["all", "last7d"] as const).map((period) => {
                        const m = verification.metrics?.[String(item.horizon)]?.[item.key]?.[period];
                        return (
                          <tr key={`${item.key}-${period}`}>
                            <td>{item.label}</td>
                            <td>{period === "all" ? "gesamt" : "letzte 7 Tage"}</td>
                            <td className="num">{m ? m.n : "–"}</td>
                            <td className="num">{m ? fmtSignedPct(m.bias_fraction) : "–"}</td>
                            <td className="num">{m ? fmtNt(m.mae_nt) : "–"}</td>
                            <td className="num">{m ? fmtNt(m.rmse_nt) : "–"}</td>
                          </tr>
                        );
                      }),
                    )}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <p className="muted" data-activity-history-verification-status={verification.status}>
              {verification.status === "test_locked"
                ? "Das gesperrte Testfenster 2026-11-01 bis 2027-10-31 wird nicht ausgewertet. Das Archiv enthält bisher nur Ausgaben aus diesem Zeitraum; es wurden keine OMNI-Testdaten geladen."
                : verification.status === "no_archive"
                  ? "Noch kein Archiv für die verzögerte Prüfung vorhanden."
                  : verification.description}
              {verification.error ? ` (${verification.error})` : ""}
            </p>
          )
        ) : (
          <p className="muted">Prüfdatei wird geladen …</p>
        )}
      </details>
    </article>
  );
}
