"use client";

import { useEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import {
  ChartAxes,
  ChartHint,
  ChartTooltip,
  closeChartOnBlur,
  historyChartLayout,
  nearestTimeIndex,
  timeAxisTicks,
  useChartSelection,
  useIsNarrow,
  utcClock,
  utcDateTime,
  utcDateTimeShort,
} from "@/components/ChartShared";
import {
  ONSET_HORIZONS,
  type OnsetHorizon,
} from "@/lib/substorm-onset-features";
import { sourceBackupLabel } from "@/lib/archive-source-label";
import {
  ONSET_HORIZON_COLORS,
  gapReasonText,
  visibleModels,
  type OnsetChartView,
  type OnsetModelMode,
  type OnsetSeriesPoint,
} from "@/lib/substorm-onset-series";

interface Props {
  view: OnsetChartView;
  horizons: readonly OnsetHorizon[];
  modelMode: OnsetModelMode;
  showThresholds: boolean;
  /** Lower 5%-alarm-budget threshold per horizon (provisional). */
  thresholds: Record<OnsetHorizon, number> | null;
  baseRates: Record<OnsetHorizon, number>;
  observedOnsetsMs: readonly number[];
}

const MINUTE_MS = 60_000;

function fmtPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "–";
  return `${(value * 100).toFixed(1).replace(".", ",")} %`;
}

function fmtWholePct(value: number): string {
  return `${(value * 100).toFixed(0)} %`;
}

interface LineSegment {
  points: Array<{ t: number; value: number }>;
  isolated: boolean;
}

function buildSeriesSegments(
  points: readonly OnsetSeriesPoint[],
  horizon: OnsetHorizon,
  model: "lightgbm" | "xgboost",
  maxGapMs: number | null,
): LineSegment[] {
  const segments: LineSegment[] = [];
  let current: Array<{ t: number; value: number }> = [];
  let prevT: number | null = null;
  const flush = () => {
    if (current.length > 0) {
      segments.push({ points: current, isolated: current.length === 1 });
      current = [];
    }
  };
  for (const point of points) {
    const raw = point.probabilities[model][horizon];
    if (raw === null || !Number.isFinite(raw)) {
      flush();
      prevT = null;
      continue;
    }
    if (maxGapMs !== null && prevT !== null && point.t - prevT > maxGapMs) flush();
    current.push({ t: point.t, value: raw });
    prevT = point.t;
  }
  flush();
  return segments;
}

interface BandSegment {
  points: Array<{ t: number; low: number; high: number }>;
}

function buildBandSegments(
  points: readonly OnsetSeriesPoint[],
  horizon: OnsetHorizon,
  maxGapMs: number | null,
): BandSegment[] {
  const segments: BandSegment[] = [];
  let current: Array<{ t: number; low: number; high: number }> = [];
  let prevT: number | null = null;
  const flush = () => {
    if (current.length >= 2) segments.push({ points: current });
    current = [];
  };
  for (const point of points) {
    const l = point.probabilities.lightgbm[horizon];
    const x = point.probabilities.xgboost[horizon];
    if (l === null || x === null || !Number.isFinite(l) || !Number.isFinite(x)) {
      flush();
      prevT = null;
      continue;
    }
    if (maxGapMs !== null && prevT !== null && point.t - prevT > maxGapMs) flush();
    current.push({ t: point.t, low: Math.min(l, x), high: Math.max(l, x) });
    prevT = point.t;
  }
  flush();
  return segments;
}

/**
 * Touch- and mouse-friendly SVG chart for reconstructed and archived Onset histories.
 * Supports 1–3 active horizons, one or both models, provisional threshold lines, model
 * spread bands, source bands, confirmed AL-onset markers and a crosshair tooltip.
 * Missing values break lines; nothing is interpolated or drawn as 0.
 */
export default function OnsetHistoryChart({
  view,
  horizons,
  modelMode,
  showThresholds,
  thresholds,
  baseRates,
  observedOnsetsMs,
}: Props) {
  const narrow = useIsNarrow();
  const layout = historyChartLayout(narrow);
  const { W, H, ML, MR, MT, MB, plotW, plotH, axisFont, strokeWidth } = layout;
  const points = view.points;
  const models = visibleModels(modelMode);
  const activeHorizons = useMemo(
    () => ONSET_HORIZONS.filter((h) => horizons.includes(h)),
    [horizons],
  );
  const tMin = view.fromMs;
  const tMax = view.toMs;
  const pointTimes = useMemo(() => points.map((point) => point.t), [points]);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const finiteValues = useMemo(() => {
    const out: number[] = [];
    for (const point of points) {
      for (const model of models) {
        for (const horizon of activeHorizons) {
          const value = point.probabilities[model][horizon];
          if (value !== null && Number.isFinite(value)) out.push(value);
        }
      }
    }
    return out;
  }, [points, models, activeHorizons]);

  const thresholdValues = useMemo(() => {
    if (!showThresholds || !thresholds) return [];
    return activeHorizons
      .map((h) => thresholds[h])
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  }, [showThresholds, thresholds, activeHorizons]);

  const indexAtClientX = (clientX: number): number | null => {
    const svg = svgRef.current;
    if (!svg || pointTimes.length === 0) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const svgX = ((clientX - rect.left) / rect.width) * W;
    const ratio = Math.min(1, Math.max(0, (svgX - ML) / plotW));
    const index = nearestTimeIndex(pointTimes, tMin + ratio * (tMax - tMin));
    return index >= 0 ? index : null;
  };

  const { selected, close, onPointerDown, onPointerMove, onPointerLeave, onKeyDown } =
    useChartSelection({ count: points.length, indexAtClientX });

  useEffect(() => {
    close();
  }, [view.mode, view.fromMs, view.toMs, view.points.length, horizons, modelMode, close]);

  if (points.length === 0 || finiteValues.length === 0) {
    return (
      <div className="chart-empty" data-onset-history-chart="empty">
        Keine gültigen Punkte für die gewählten Horizonte und Modelle verfügbar.
      </div>
    );
  }

  let maxValue = Math.max(...finiteValues);
  if (thresholdValues.length > 0) maxValue = Math.max(maxValue, ...thresholdValues);
  const yMaxPct = Math.min(
    100,
    Math.max(20, Math.ceil((maxValue * 100 - 1e-9) / 20) * 20),
  );
  const yMax = yMaxPct / 100;
  const x = (t: number) => ML + ((t - tMin) / Math.max(1, tMax - tMin)) * plotW;
  const y = (v: number) => MT + ((yMax - v) / yMax) * plotH;
  const spanMs = tMax - tMin;

  const yTicks = Array.from({ length: 5 }, (_, i) => {
    const pct = (yMaxPct * i) / 4;
    return { y: y(pct / 100), label: `${pct.toLocaleString("de-DE")} %` };
  });
  const xTicks = timeAxisTicks(tMin, tMax, narrow ? 2 : 4, x, spanMs);

  const pointsInView = observedOnsetsMs.filter((t) => t >= tMin && t <= tMax);
  const drawOutcomeMarkers = pointsInView.length > 0 && pointsInView.length <= 80;
  const gapPoints = points
    .map((point, index) => ({ point, index }))
    .filter(({ point }) => point.state !== "ok");

  const selectedPoint =
    selected !== null && selected >= 0 && selected < points.length
      ? points[selected]
      : null;
  const selectedX = selectedPoint ? x(selectedPoint.t) : null;
  const closeTooltip = () => {
    close();
    svgRef.current?.focus();
  };

  const ariaLabel = `Verlauf der Onset-Wahrscheinlichkeiten (${view.mode === "archive" ? "Archiv" : "Rückblick"}), ${utcDateTimeShort(tMin)} bis ${utcDateTimeShort(tMax)}. ${
    modelMode === "both" ? "LightGBM durchgezogen, XGBoost gestrichelt" : modelMode === "lightgbm" ? "LightGBM" : "XGBoost"
  }, Horizonte ${activeHorizons.join(", ")} Minuten. Mit Pfeiltasten oder Zeiger Werte abfragen.`;

  const nearestObservedOnset =
    selectedPoint !== null
      ? pointsInView.find((t) => Math.abs(t - selectedPoint.t) <= 5 * MINUTE_MS) ?? null
      : null;

  return (
    <div
      className="chart-wrap onset-history-chart"
      onBlur={(event) => closeChartOnBlur(event, close)}
    >
      <div className="onset-chart-key" aria-hidden="true">
        {activeHorizons.flatMap((horizon) =>
          models.map((model) => (
            <span className="legend-item" key={`key-${model}-${horizon}`}>
              <span
                className={`onset-direction-swatch ${
                  model === "xgboost" ? "onset-direction-dashed" : "onset-direction-solid"
                }`}
                style={{ borderTopColor: ONSET_HORIZON_COLORS[horizon] }}
              />
              {horizon} min {model === "lightgbm" ? "LightGBM" : "XGBoost"}
            </span>
          )),
        )}
        {showThresholds && thresholds ? (
          <span className="legend-item">
            <span className="onset-direction-swatch onset-direction-dotted" />
            Schwelle (vorläufig)
          </span>
        ) : null}
        {drawOutcomeMarkers ? (
          <span className="legend-item">
            <span className="onset-outcome-swatch" />
            AL-Onset (bestätigt)
          </span>
        ) : null}
        {gapPoints.length > 0 ? (
          <span className="legend-item">
            <span className="activity-chart-gap-swatch" />
            Ausgabe ohne Wert
          </span>
        ) : null}
        <span className="legend-unit">UTC · Wahrscheinlichkeit in %</span>
      </div>

      <div className="onset-chart-shell">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="chart-svg onset-chart-svg"
          role="img"
          aria-label={ariaLabel}
          tabIndex={0}
          data-onset-history-chart={view.mode}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeave}
          onKeyDown={onKeyDown}
        >
          <ChartAxes layout={layout} yTicks={yTicks} xTicks={xTicks} />

          {/* Source band (multiple sources or any backup marker) */}
          {view.mode === "archive" &&
          (view.sourceSegments.length > 1 ||
            view.points.some((point) => point.imapBackup || point.aceBackup))
            ? view.sourceSegments.map((segment, index) => {
                const x0 = x(Math.max(tMin, segment.fromMs));
                const x1 = x(Math.min(tMax, segment.toMs));
                const width = Math.max(2, x1 - x0);
                const backupKind = segment.imapBackup
                  ? "IMAP"
                  : segment.aceBackup
                    ? "ACE"
                    : null;
                return (
                  <rect
                    key={`src-${index}-${segment.source}-${backupKind ?? "base"}`}
                    x={x0}
                    y={MT}
                    width={width}
                    height={narrow ? 5 : 3}
                    rx={1}
                    fill={
                      backupKind
                        ? backupKind === "IMAP"
                          ? "var(--warn)"
                          : "var(--bad)"
                        : segment.source === "SOLAR1"
                          ? "var(--accent)"
                          : segment.source === "ACE"
                            ? "var(--violet)"
                            : "var(--muted)"
                    }
                    opacity={0.85}
                    aria-label={sourceBackupLabel(
                      segment.source,
                      segment.imapBackup,
                      segment.aceBackup,
                    )}
                    data-onset-source-band={segment.source}
                    data-onset-source-band-backup={backupKind ?? undefined}
                  />
                );
              })
            : null}

          {/* Threshold lines */}
          {showThresholds && thresholds
            ? activeHorizons.map((horizon) => {
                const threshold = thresholds[horizon];
                if (typeof threshold !== "number" || !Number.isFinite(threshold)) return null;
                const yy = y(threshold);
                return (
                  <line
                    key={`thr-${horizon}`}
                    x1={ML}
                    x2={W - MR}
                    y1={yy}
                    y2={yy}
                    stroke={ONSET_HORIZON_COLORS[horizon]}
                    strokeWidth={1.2}
                    strokeDasharray="5 4"
                    opacity={0.75}
                    data-onset-threshold-line={horizon}
                  />
                );
              })
            : null}

          {/* Model spread bands (both models only) */}
          {modelMode === "both"
            ? activeHorizons.map((horizon) => {
                const segments = buildBandSegments(points, horizon, view.maxGapMs);
                if (segments.length === 0) return null;
                let d = "";
                for (const segment of segments) {
                  const upper = segment.points.map(
                    (p) => `${x(p.t).toFixed(1)},${y(p.high).toFixed(1)}`,
                  );
                  const lower = [...segment.points]
                    .reverse()
                    .map((p) => `${x(p.t).toFixed(1)},${y(p.low).toFixed(1)}`);
                  d += `M${upper.join("L")}L${lower.join("L")}Z`;
                }
                return (
                  <path
                    key={`band-${horizon}`}
                    data-onset-history-band={horizon}
                    d={d}
                    fill={ONSET_HORIZON_COLORS[horizon]}
                    fillOpacity={0.12}
                    stroke="none"
                  />
                );
              })
            : null}

          {/* Series lines and isolated/early archive points */}
          {activeHorizons.flatMap((horizon) =>
            models.flatMap((model) => {
              const segments = buildSeriesSegments(points, horizon, model, view.maxGapMs);
              const dashed = model === "xgboost";
              const color = ONSET_HORIZON_COLORS[horizon];
              const elements: ReactNode[] = [];
              let line = "";
              const circles: Array<{ t: number; value: number }> = [];
              for (const segment of segments) {
                if (segment.points.length === 1) {
                  circles.push(segment.points[0]);
                  continue;
                }
                segment.points.forEach((p, idx) => {
                  const px = x(p.t).toFixed(1);
                  const py = y(p.value).toFixed(1);
                  line += `${idx === 0 ? "M" : "L"}${px},${py}`;
                  if (view.mode === "archive" && points.length <= 12) circles.push(p);
                });
              }
              if (line) {
                elements.push(
                  <path
                    key={`line-${model}-${horizon}`}
                    data-onset-history-series={`${model}-${horizon}`}
                    d={line}
                    fill="none"
                    stroke={color}
                    strokeWidth={dashed ? strokeWidth * 0.8 : strokeWidth}
                    strokeDasharray={dashed ? "7 5" : undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />,
                );
              }
              if (circles.length > 0) {
                elements.push(
                  <g key={`dots-${model}-${horizon}`}>
                    {circles.map((p, idx) => (
                      <circle
                        key={idx}
                        cx={x(p.t).toFixed(1)}
                        cy={y(p.value).toFixed(1)}
                        r={narrow ? 3.4 : 2.4}
                        fill={color}
                        stroke="#0e1528"
                        strokeWidth={1}
                        data-onset-history-dot={`${model}-${horizon}`}
                      />
                    ))}
                  </g>,
                );
              }
              return elements;
            }),
          )}

          {gapPoints.map(({ point, index }) => (
            <circle
              key={`gap-${index}`}
              cx={x(point.t).toFixed(1)}
              cy={H - MB - 4}
              r={narrow ? 4 : 3}
              className="activity-chart-gap-dot"
              data-onset-history-gap={point.state}
            />
          ))}

          {/* Confirmed AL onsets (only if not too dense for the visible window) */}
          {drawOutcomeMarkers
            ? pointsInView.map((t) => {
                const xx = x(t);
                return (
                  <g key={`onset-${t}`} data-onset-outcome={new Date(t).toISOString()}>
                    <line
                      x1={xx}
                      x2={xx}
                      y1={MT + 4}
                      y2={H - MB}
                      className="onset-outcome-line"
                      strokeWidth={1}
                    />
                    <path
                      d={`M${xx - 4},${MT + 4} L${xx + 4},${MT + 4} L${xx},${MT + 10} Z`}
                      fill="var(--text)"
                      opacity={0.8}
                    />
                  </g>
                );
              })
            : null}

          {/* Crosshair and selected values */}
          {selectedPoint && selectedX !== null ? (
            <g pointerEvents="none">
              <line
                x1={selectedX}
                x2={selectedX}
                y1={MT}
                y2={H - MB}
                className="onset-crosshair"
                strokeWidth={1.2}
              />
              {activeHorizons.flatMap((horizon) =>
                models.map((model) => {
                  const value = selectedPoint.probabilities[model][horizon];
                  if (value === null || !Number.isFinite(value)) return null;
                  return (
                    <circle
                      key={`sel-${model}-${horizon}`}
                      cx={selectedX}
                      cy={y(value)}
                      r={narrow ? 5 : 3.6}
                      fill={ONSET_HORIZON_COLORS[horizon]}
                      stroke="#0e1528"
                      strokeWidth={1.5}
                    />
                  );
                }),
              )}
            </g>
          ) : null}

          {showThresholds && thresholds
            ? activeHorizons.map((horizon) => {
                const threshold = thresholds[horizon];
                if (typeof threshold !== "number" || !Number.isFinite(threshold)) return null;
                const yy = y(threshold);
                return (
                  <text
                    key={`thr-label-${horizon}`}
                    x={W - MR - 4}
                    y={yy + axisFont}
                    textAnchor="end"
                    className="activity-chart-threshold-label"
                    style={{ fontSize: axisFont }}
                  >
                    {fmtWholePct(threshold)}
                  </text>
                );
              })
            : null}

          {/* Pointer capture overlay */}
          <rect
            x={ML}
            y={MT}
            width={plotW}
            height={plotH}
            fill="transparent"
            data-onset-chart-hit
            style={{ pointerEvents: "all" }}
          />
        </svg>

        {selectedPoint && selectedX !== null ? (
          <ChartTooltip
            time={selectedPoint.t}
            x={selectedX}
            width={W}
            narrow={narrow}
            onClose={closeTooltip}
            meta={
              <>
                {view.mode === "archive" ? "Archivierte Ausgabe" : "Rückblick (neu berechnet)"}
                {selectedPoint.source
                  ? ` · ${sourceBackupLabel(selectedPoint.source, selectedPoint.imapBackup, selectedPoint.aceBackup)}`
                  : ""}
                {selectedPoint.dataAgeMinutes !== null
                  ? ` · Datenalter ${selectedPoint.dataAgeMinutes} min`
                  : ""}
              </>
            }
            footer={
              nearestObservedOnset !== null ? (
                <div className="onset-tooltip-foot onset-tooltip-onset">
                  Bestätigter AL-Onset um {utcClock(nearestObservedOnset)} UTC
                </div>
              ) : undefined
            }
            data-onset-tooltip
          >
            {selectedPoint.state === "ok" ? (
              <div className="onset-tooltip-rows">
                {activeHorizons.map((horizon) => {
                  const l = selectedPoint.probabilities.lightgbm[horizon];
                  const xg = selectedPoint.probabilities.xgboost[horizon];
                  return (
                    <div className="onset-tooltip-row" key={horizon}>
                      <span
                        className="onset-tooltip-horizon"
                        style={{ color: ONSET_HORIZON_COLORS[horizon] }}
                      >
                        {horizon} min
                      </span>
                      <span className="onset-tooltip-values">
                        {modelMode !== "xgboost" ? <span>L {fmtPct(l)}</span> : null}
                        {modelMode !== "lightgbm" ? <span>X {fmtPct(xg)}</span> : null}
                      </span>
                    </div>
                  );
                })}
                <div className="onset-tooltip-foot">
                  Typisch:{" "}
                  {activeHorizons
                    .map((h) => `${h} min ${fmtPct(baseRates[h])}`)
                    .join(" · ")}
                </div>
                {showThresholds && thresholds ? (
                  <div className="onset-tooltip-foot">
                    Schwelle (vorläufig):{" "}
                    {activeHorizons
                      .map((h) => `${h} min ${fmtWholePct(thresholds[h])}`)
                      .join(" · ")}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="onset-tooltip-gap">
                <strong>Lücke:</strong> {gapReasonText(selectedPoint)}
              </div>
            )}
          </ChartTooltip>
        ) : null}
      </div>
      <ChartHint narrow={narrow} />
    </div>
  );
}
