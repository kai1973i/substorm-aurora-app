"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import MaterialIcon from "@/components/MaterialIcon";
import { sourceBackupLabel } from "@/lib/archive-source-label";
import {
  ACTIVITY_HISTORY_HORIZON_COLORS,
  ACTIVITY_HISTORY_STAGE_LINES,
  activityGapReasonText,
  activitySeriesValue,
  showActivityStageLines,
  visibleActivitySeries,
  type ActivityChartView,
  type ActivityHistoryHorizon,
  type ActivityHistorySeries,
  type ActivitySeriesVariant,
} from "@/lib/activity-history-series";

interface Props {
  view: ActivityChartView;
  horizons: readonly ActivityHistoryHorizon[];
  variant: ActivitySeriesVariant;
  showThresholds: boolean;
}

const W = 720;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function dateShort(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}.`;
}

function hm(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

function fmtDateTime(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${hm(ms)} UTC`;
}

function fmtNt(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "–";
  return `${value.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} nT`;
}

function tickLabel(ms: number, index: number, lastIndex: number, spanMs: number): string {
  if (spanMs <= 36 * 3_600_000) {
    return index === 0 || index === lastIndex ? `${dateShort(ms)} ${hm(ms)}` : hm(ms);
  }
  return dateShort(ms);
}

function useIsNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 720px)");
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return narrow;
}

interface SeriesSegment {
  t: number;
  value: number;
}

function buildSeriesSegments(
  view: ActivityChartView,
  series: ActivityHistorySeries,
): SeriesSegment[][] {
  const segments: SeriesSegment[][] = [];
  let current: SeriesSegment[] = [];
  let prevT: number | null = null;
  const flush = () => {
    if (current.length > 0) segments.push(current);
    current = [];
    prevT = null;
  };
  for (const point of view.points) {
    const value = activitySeriesValue(point, series);
    if (value === null) {
      flush();
      continue;
    }
    if (prevT !== null && point.t - prevT > view.maxGapMs) flush();
    current.push({ t: point.t, value });
    prevT = point.t;
  }
  flush();
  return segments;
}

export default function ActivityHistoryChart({
  view,
  horizons,
  variant,
  showThresholds,
}: Props) {
  const narrow = useIsNarrow();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [pinned, setPinned] = useState(false);

  const series = useMemo(() => visibleActivitySeries(horizons, variant), [horizons, variant]);
  const thresholdsOn = showThresholds && showActivityStageLines(horizons, variant);
  const points = view.points;
  const tMin = view.fromMs;
  const tMax = Math.max(view.toMs, view.fromMs + 1);
  const spanMs = tMax - tMin;
  const H = narrow ? 360 : 280;
  const ML = narrow ? 86 : 48;
  const MR = narrow ? 14 : 16;
  const MT = narrow ? 22 : 14;
  const MB = narrow ? 42 : 34;
  const plotW = W - ML - MR;
  const plotH = H - MT - MB;
  const axisFont = narrow ? 18 : 12;

  const { yMax, yStep, yTickCount } = useMemo(() => {
    let maxVal = 10;
    for (const point of points) {
      for (const item of series) {
        const value = activitySeriesValue(point, item);
        if (value !== null && value > maxVal) maxVal = value;
      }
    }
    if (thresholdsOn) maxVal = Math.max(maxVal, 500);
    let step = 100;
    for (const candidate of [10, 25, 50, 100, 200]) {
      step = candidate;
      if (Math.ceil(maxVal / candidate) <= 5) break;
    }
    const max = Math.ceil(maxVal / step) * step;
    return { yMax: max, yStep: step, yTickCount: Math.round(max / step) };
  }, [points, series, thresholdsOn]);

  const x = (t: number) => ML + ((t - tMin) / spanMs) * plotW;
  const y = (value: number) => MT + plotH - (Math.min(yMax, Math.max(0, value)) / yMax) * plotH;
  const strokeWidth = narrow ? 3.4 : 2.2;
  const xTickValues = useMemo(
    () => Array.from({ length: 5 }, (_, i) => tMin + (spanMs * i) / 4),
    [tMin, spanMs],
  );

  const gapPoints = points
    .map((point, index) => ({ point, index }))
    .filter(({ point }) => point.state !== "ok");
  const thresholdsVisible = thresholdsOn && ACTIVITY_HISTORY_STAGE_LINES.some((line) => line.nt <= yMax);

  useEffect(() => {
    setSelected(null);
    setPinned(false);
  }, [view.fromMs, view.toMs, horizons, variant]);

  const selectNearest = (clientX: number) => {
    if (points.length === 0) return;
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const sx = ((clientX - rect.left) / rect.width) * W;
    const t = tMin + ((sx - ML) / plotW) * spanMs;
    let nearest = 0;
    let nearestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < points.length; i++) {
      const dist = Math.abs(points[i].t - t);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = i;
      }
    }
    setSelected(nearest);
  };

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    setPinned(true);
    selectNearest(event.clientX);
  };
  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    selectNearest(event.clientX);
  };
  const onPointerLeave = () => {
    if (!pinned) setSelected(null);
  };
  const onKeyDown = (event: ReactKeyboardEvent<SVGSVGElement>) => {
    if (points.length === 0) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      setSelected((prev) => (prev === null ? 0 : Math.min(points.length - 1, prev + 1)));
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      setSelected((prev) => (prev === null ? points.length - 1 : Math.max(0, prev - 1)));
    } else if (event.key === "Home") {
      event.preventDefault();
      setSelected(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setSelected(points.length - 1);
    } else if (event.key === "Escape") {
      setSelected(null);
      setPinned(false);
    }
  };

  const selectedPoint =
    selected !== null && selected >= 0 && selected < points.length ? points[selected] : null;
  const selectedX = selectedPoint ? x(selectedPoint.t) : null;
  const closeTooltip = () => {
    setSelected(null);
    setPinned(false);
  };

  const horizonLabel = [...horizons].sort((a, b) => a - b).join(", ");
  const variantLabel =
    variant === "both" ? "Mittel und oberes Quartil" : variant === "tweedie15" ? "Mittel" : "oberes Quartil";
  const ariaLabel = `Verlauf der Aktivität |AL| (Archiv), ${fmtDateTime(tMin)} bis ${fmtDateTime(tMax)}, Horizonte ${horizonLabel} Minuten, ${variantLabel}. ${
    thresholdsVisible ? "Ampelstufen 200, 300 und 500 nT gelten nur für H=60-Mittel. " : ""
  }Mit Pfeiltasten oder Zeiger Werte abfragen.`;

  return (
    <div className="chart-wrap activity-history-chart">
      <div className="onset-chart-key" aria-hidden="true">
        {series.map((item) => (
          <span className="legend-item" key={item.key}>
            <span
              className={`onset-direction-swatch ${
                item.model === "tweedie15" ? "onset-direction-solid" : "onset-direction-dashed"
              }`}
              style={{ borderTopColor: ACTIVITY_HISTORY_HORIZON_COLORS[item.horizon] }}
            />
            {item.label}
          </span>
        ))}
        {thresholdsVisible ? (
          <span className="legend-item">
            <span className="onset-direction-swatch onset-direction-dotted" />
            Ampelstufe H=60-Mittel
          </span>
        ) : null}
        {gapPoints.length > 0 ? (
          <span className="legend-item">
            <span className="activity-chart-gap-swatch" />
            Ausgabe ohne Wert
          </span>
        ) : null}
        <span className="legend-unit">UTC · |AL| in nT</span>
      </div>

      <div className="onset-chart-shell">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="chart-svg onset-chart-svg"
          role="img"
          aria-label={ariaLabel}
          tabIndex={0}
          data-activity-history-chart="archive"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeave}
          onKeyDown={onKeyDown}
        >
          {Array.from({ length: yTickCount + 1 }, (_, i) => {
            const value = yStep * i;
            const yy = y(value);
            return (
              <g key={`y${i}`}>
                <line x1={ML} x2={W - MR} y1={yy} y2={yy} className="grid" />
                <text
                  x={ML - 6}
                  y={yy + axisFont * 0.32}
                  textAnchor="end"
                  className="axis-label"
                  style={{ fontSize: axisFont }}
                >
                  {value.toLocaleString("de-DE")} nT
                </text>
              </g>
            );
          })}

          {xTickValues.map((t, i) => {
            const xx = x(t);
            return (
              <g key={`x${i}`}>
                <line x1={xx} x2={xx} y1={MT} y2={H - MB} className="grid" />
                <text
                  x={xx}
                  y={H - MB + axisFont + 8}
                  textAnchor={i === 0 ? "start" : i === xTickValues.length - 1 ? "end" : "middle"}
                  className="axis-label"
                  style={{ fontSize: axisFont }}
                >
                  {tickLabel(t, i, xTickValues.length - 1, spanMs)}
                </text>
              </g>
            );
          })}

          {view.sourceSegments.length > 1 ||
          view.points.some((point) => point.imapBackup || point.aceBackup)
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
                    data-activity-source-band={segment.source}
                    data-activity-source-band-backup={backupKind ?? undefined}
                  />
                );
              })
            : null}

          {thresholdsOn
            ? ACTIVITY_HISTORY_STAGE_LINES.map((line) => {
                if (line.nt > yMax) return null;
                const yy = y(line.nt);
                return (
                  <g key={`stage-${line.nt}`}>
                    <line
                      x1={ML}
                      x2={W - MR}
                      y1={yy}
                      y2={yy}
                      className={`activity-chart-threshold activity-stage-${line.stage}`}
                      strokeDasharray="5 4"
                      data-activity-stage-line={line.nt}
                    />
                    <text
                      x={W - MR - 4}
                      y={yy + axisFont}
                      textAnchor="end"
                      className="activity-chart-threshold-label"
                      style={{ fontSize: axisFont }}
                    >
                      {line.nt} nT
                    </text>
                  </g>
                );
              })
            : null}

          {series.flatMap((item) => {
            const segments = buildSeriesSegments(view, item);
            const color = ACTIVITY_HISTORY_HORIZON_COLORS[item.horizon];
            const dashed = item.model === "quantile75_full";
            const elements: React.ReactNode[] = [];
            let line = "";
            const dots: SeriesSegment[] = [];
            for (const segment of segments) {
              if (segment.length === 1) {
                dots.push(segment[0]);
                continue;
              }
              segment.forEach((p, idx) => {
                line += `${idx === 0 ? "M" : "L"}${x(p.t).toFixed(1)},${y(p.value).toFixed(1)}`;
                if (points.length <= 12) dots.push(p);
              });
            }
            if (line) {
              elements.push(
                <path
                  key={`line-${item.key}`}
                  data-activity-history-series={item.key}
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
            if (dots.length > 0) {
              elements.push(
                <g key={`dots-${item.key}`}>
                  {dots.map((p, idx) => (
                    <circle
                      key={idx}
                      cx={x(p.t).toFixed(1)}
                      cy={y(p.value).toFixed(1)}
                      r={narrow ? 3.4 : 2.4}
                      fill={color}
                      stroke="#0e1528"
                      strokeWidth={1}
                      data-activity-history-dot={item.key}
                    />
                  ))}
                </g>,
              );
            }
            return elements;
          })}

          {gapPoints.map(({ point, index }) => (
            <circle
              key={`gap-${index}`}
              cx={x(point.t).toFixed(1)}
              cy={H - MB - 4}
              r={narrow ? 4 : 3}
              className="activity-chart-gap-dot"
              data-activity-history-gap={point.state}
            >
            </circle>
          ))}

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
              {series.map((item) => {
                const value = activitySeriesValue(selectedPoint, item);
                if (value === null) return null;
                return (
                  <circle
                    key={`sel-${item.key}`}
                    cx={selectedX}
                    cy={y(value)}
                    r={narrow ? 5 : 3.6}
                    fill={ACTIVITY_HISTORY_HORIZON_COLORS[item.horizon]}
                    stroke="#0e1528"
                    strokeWidth={1.5}
                  />
                );
              })}
            </g>
          ) : null}

          <rect
            x={ML}
            y={MT}
            width={plotW}
            height={plotH}
            fill="transparent"
            data-activity-chart-hit
            style={{ pointerEvents: "all" }}
          />
        </svg>

        {selectedPoint && selectedX !== null ? (
          <div
            className={`onset-chart-tooltip ${
              narrow
                ? "tooltip-mobile"
                : selectedX / W > 0.55
                  ? "tooltip-left"
                  : "tooltip-right"
            }`}
            style={
              narrow
                ? undefined
                : { left: `${Math.min(96, Math.max(4, (selectedX / W) * 100))}%` }
            }
            role="status"
            aria-live="polite"
            data-activity-tooltip
          >
            <div className="onset-tooltip-head">
              <strong>{fmtDateTime(selectedPoint.t)}</strong>
              <button
                type="button"
                className="icon-btn onset-tooltip-close"
                onClick={closeTooltip}
                aria-label="Werte schließen"
              >
                <MaterialIcon name="close" />
              </button>
            </div>
            <div className="onset-tooltip-meta">
              Archivierte Ausgabe
              {selectedPoint.source
                ? ` · ${sourceBackupLabel(selectedPoint.source, selectedPoint.imapBackup, selectedPoint.aceBackup)}`
                : ""}
              {selectedPoint.dataAgeMinutes !== null
                ? ` · Datenalter ${selectedPoint.dataAgeMinutes} min`
                : ""}
            </div>
            {selectedPoint.state === "ok" ? (
              <div className="onset-tooltip-rows">
                {series.map((item) => (
                  <div className="onset-tooltip-row" key={item.key}>
                    <span
                      className="onset-tooltip-horizon"
                      style={{ color: ACTIVITY_HISTORY_HORIZON_COLORS[item.horizon] }}
                    >
                      {item.label}
                    </span>
                    <span className="onset-tooltip-values">
                      <span>{fmtNt(activitySeriesValue(selectedPoint, item))}</span>
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="onset-tooltip-gap">
                <strong>Lücke:</strong> {activityGapReasonText(selectedPoint)}
              </div>
            )}
          </div>
        ) : null}
      </div>
      <p className="muted onset-chart-hint">
        Punkt antippen oder mit der Maus darüberfahren für Werte
        {narrow ? "." : "; mit den Pfeiltasten am Rechner durch die Punkte wechseln."}
      </p>
    </div>
  );
}
