"use client";

import { useEffect, useRef } from "react";
import {
  ChartHint,
  ChartTooltip,
  closeChartOnBlur,
  nearestTimeIndex,
  useChartSelection,
  useIsNarrow,
  utcClock,
  utcDateTime,
  utcDayMonth,
} from "@/components/ChartShared";

export interface ChartSeries {
  name: string;
  color: string;
  values: (number | null)[];
  dashed?: boolean;
  axis?: "left" | "right";
}

export interface ChartMarker {
  time: number;
  label: string;
  color?: string;
}

export interface ChartThreshold {
  value: number;
  label: string;
  /** Line and label color; defaults to the warning color. */
  color?: string;
  /** Scale the threshold belongs to; defaults to the left axis. */
  axis?: "left" | "right";
}

export interface ChartMissingBand {
  /** Start of the missing range in the same unit as times (ms). */
  from: number;
  /** End of the missing range in the same unit as times (ms). */
  to: number;
  /** Short label shown inside wide bands and in the accessible title. */
  label?: string;
}

interface LineChartProps {
  times: number[];
  series: ChartSeries[];
  height?: number;
  unit?: string;
  timeMode?: "hm" | "dm";
  ariaLabel?: string;
  /** Optional vertical markers (for example an observed onset). */
  markers?: ChartMarker[];
  /** Number of intervals on the time axis (default 6). Lower values avoid label overlap. */
  xTicks?: number;
  /** Larger axis text and margins for narrow screens (pair with the 520px CSS rule). */
  largeAxis?: boolean;
  /** Optional horizontal warning thresholds, drawn like the activity history stage lines. */
  thresholds?: ChartThreshold[];
  /** Optional short description shown in the crosshair tooltip meta line. */
  tooltipMeta?: string;
  /** Optional shaded time ranges for missing data (for example IL gaps). */
  missingBands?: ChartMissingBand[];
}

function formatTick(t: number, mode: "hm" | "dm"): string {
  return mode === "hm" ? utcClock(t) : `${utcDayMonth(t)} ${utcClock(t)}`;
}

function formatAxisValue(v: number): string {
  const digits = Math.abs(v) >= 100 ? 0 : 1;
  return v.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function formatValue(v: number | null, unit: string): string {
  if (v === null || !Number.isFinite(v)) return "–";
  const text = v.toLocaleString("de-DE", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  if (!unit) return text;
  return unit === "%" ? `${text} %` : `${text} ${unit}`;
}

function displaySeriesName(name: string): string {
  return name.replace(/\s·\s(?:linke|rechte) Achse$/, "");
}

export default function LineChart({
  times,
  series,
  height = 280,
  unit = "",
  timeMode = "hm",
  ariaLabel,
  markers,
  xTicks = 6,
  largeAxis = false,
  thresholds,
  tooltipMeta,
  missingBands,
}: LineChartProps) {
  const narrow = useIsNarrow();
  const svgRef = useRef<SVGSVGElement | null>(null);

  const thresholdList = thresholds ?? [];
  const finite = series.flatMap((s) =>
    s.values.filter((v): v is number => v !== null && Number.isFinite(v)),
  );
  const firstTime = times[0];
  const lastTime = times[times.length - 1];
  const W = largeAxis ? 920 : narrow ? 480 : 720;
  const leftSeries = series.filter((s) => s.axis !== "right");
  const rightSeries = series.filter((s) => s.axis === "right");
  const hasRight = rightSeries.length > 0;
  const leftThresholds = thresholdList.filter((t) => t.axis !== "right");
  const rightThresholds = hasRight ? thresholdList.filter((t) => t.axis === "right") : [];
  const ml = largeAxis ? 108 : 82;
  const mr = hasRight ? (largeAxis ? 82 : 64) : largeAxis ? 22 : 16;
  const marginL = !largeAxis && narrow ? 86 : ml;
  const marginR = !largeAxis && narrow ? (hasRight ? 72 : 16) : mr;
  const mt = largeAxis ? 36 : 22;
  const mb = largeAxis ? 40 : 30;
  const plotW = W - marginL - marginR;
  const plotH = height - mt - mb;
  const tMin = times[0];
  const tMax = times[times.length - 1];

  const indexAtClientX = (clientX: number): number | null => {
    const svg = svgRef.current;
    if (!svg || times.length === 0) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const sx = ((clientX - rect.left) / rect.width) * W;
    const t = tMin + ((sx - marginL) / plotW) * (tMax - tMin);
    const index = nearestTimeIndex(times, t);
    return index >= 0 ? index : null;
  };

  const { selected, close, onPointerDown, onPointerMove, onPointerLeave, onKeyDown } =
    useChartSelection({ count: times.length, indexAtClientX });

  useEffect(() => {
    close();
  }, [times.length, firstTime, lastTime, series.length, close]);

  if (times.length === 0 || finite.length === 0) {
    return <div className="chart-empty">Keine Daten für die Darstellung verfügbar.</div>;
  }

  const scaleFor = (list: ChartSeries[], extra: number[]) => {
    const vals = [
      ...list.flatMap((s) =>
        s.values.filter((v): v is number => v !== null && Number.isFinite(v)),
      ),
      ...extra,
    ];
    const src = vals.length > 0 ? vals : finite;
    let lo = Math.min(...src);
    let hi = Math.max(...src);
    if (lo === hi) {
      lo -= 1;
      hi += 1;
    }
    const pad = (hi - lo) * 0.08;
    lo -= pad;
    hi += pad;
    return { min: lo, max: hi };
  };

  const leftScale = scaleFor(
    leftSeries,
    leftThresholds.map((t) => t.value),
  );
  const rightScale = scaleFor(
    rightSeries,
    rightThresholds.map((t) => t.value),
  );
  const leftColor = leftSeries[0]?.color ?? "var(--muted)";
  const rightColor = rightSeries[0]?.color ?? "var(--muted)";

  const x = (t: number) => marginL + ((t - tMin) / Math.max(1, tMax - tMin)) * plotW;
  const yOn = (v: number, sc: { min: number; max: number }) =>
    mt + ((sc.max - v) / (sc.max - sc.min)) * plotH;
  const scaleForSeries = (s: ChartSeries) => (s.axis === "right" ? rightScale : leftScale);

  const yTicks = 5;
  const xIntervals =
    narrow && !largeAxis ? 2 : Math.max(1, Math.min(12, Math.round(xTicks)));
  const axisFont = narrow ? 17 : 12;
  const axisStyle = largeAxis ? undefined : { fontSize: axisFont };
  const strokeWidth = narrow ? 3.4 : 2.2;
  const shortUnit = unit && unit.length <= 4 ? unit : "";
  const displayUnit = shortUnit || unit;

  const valueAt = (s: ChartSeries, index: number): number | null => {
    const value = s.values[index];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  };

  const gapPoints = times
    .map((t, index) => ({ t, index }))
    .filter(({ index }) => !series.some((s) => valueAt(s, index) !== null));

  const selectedTime =
    selected !== null && selected >= 0 && selected < times.length ? times[selected] : null;
  const selectedX = selectedTime !== null ? x(selectedTime) : null;
  const selectedHasValue =
    selected !== null && selected >= 0 && series.some((s) => valueAt(s, selected) !== null);
  const closeTooltip = () => {
    close();
    svgRef.current?.focus();
  };

  const describedUnit = displayUnit ? `, Einheit ${displayUnit}` : "";
  const chartLabel =
    ariaLabel
      ? `${ariaLabel}${describedUnit}. Mit Pfeiltasten oder Zeiger Werte abfragen.`
      : `Diagramm${describedUnit}. Mit Pfeiltasten oder Zeiger Werte abfragen.`;

  return (
    <div
      className="chart-wrap onset-history-chart"
      onBlur={(event) => closeChartOnBlur(event, close)}
    >
      <div className="onset-chart-key" aria-hidden="true">
        {series.map((s) => (
          <span className="legend-item" key={s.name}>
            <span
              className={`onset-direction-swatch ${
                s.dashed ? "onset-direction-dashed" : "onset-direction-solid"
              }`}
              style={{ borderTopColor: s.color }}
            />
            {s.name}
          </span>
        ))}
        {thresholdList.length > 0 ? (
          <span className="legend-item">
            <span className="onset-direction-swatch onset-direction-dotted" />
            Schwelle
          </span>
        ) : null}
        {gapPoints.length > 0 ? (
          <span className="legend-item">
            <span className="activity-chart-gap-swatch" />
            Ausgabe ohne Wert
          </span>
        ) : null}
        {displayUnit ? <span className="legend-unit">UTC · {displayUnit}</span> : null}
      </div>
      <div className="onset-chart-shell">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${height}`}
          className="chart-svg onset-chart-svg"
          role="img"
          aria-label={chartLabel}
          tabIndex={0}
          preserveAspectRatio="none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeave}
          onKeyDown={onKeyDown}
        >
          {Array.from({ length: yTicks + 1 }, (_, i) => {
            const v = leftScale.min + ((leftScale.max - leftScale.min) * i) / yTicks;
            const yy = yOn(v, leftScale);
            return (
              <g key={`y${i}`}>
                <line x1={marginL} x2={W - marginR} y1={yy} y2={yy} className="grid" />
                <text
                  x={marginL - 8}
                  y={yy + (largeAxis ? 4 : axisFont * 0.32)}
                  textAnchor="end"
                  className="axis-label"
                  style={
                    hasRight
                      ? { ...(axisStyle ?? {}), fill: leftColor }
                      : axisStyle
                  }
                >
                  {formatAxisValue(v)}
                  {shortUnit ? ` ${shortUnit}` : ""}
                </text>
              </g>
            );
          })}
          {hasRight
            ? Array.from({ length: yTicks + 1 }, (_, i) => {
                const v = rightScale.min + ((rightScale.max - rightScale.min) * i) / yTicks;
                const yy = yOn(v, rightScale);
                return (
                  <text
                    key={`yr${i}`}
                    x={W - marginR + 8}
                    y={yy + (largeAxis ? 4 : axisFont * 0.32)}
                    textAnchor="start"
                    className="axis-label"
                    style={{ ...(axisStyle ?? {}), fill: rightColor }}
                  >
                    {formatAxisValue(v)}
                    {shortUnit ? ` ${shortUnit}` : ""}
                  </text>
                );
              })
            : null}
          {leftScale.min < 0 && leftScale.max > 0 ? (
            <line
              x1={marginL}
              x2={W - marginR}
              y1={yOn(0, leftScale)}
              y2={yOn(0, leftScale)}
              className="zero-line"
            />
          ) : null}
          {hasRight && rightScale.min < 0 && rightScale.max > 0 ? (
            <line
              x1={marginL}
              x2={W - marginR}
              y1={yOn(0, rightScale)}
              y2={yOn(0, rightScale)}
              className="zero-line"
              opacity={0.55}
            />
          ) : null}
          {Array.from({ length: xIntervals + 1 }, (_, i) => {
            const t = tMin + ((tMax - tMin) * i) / xIntervals;
            const xx = x(t);
            return (
              <g key={`x${i}`}>
                <line x1={xx} x2={xx} y1={mt} y2={height - mb} className="grid" />
                <text
                  x={xx}
                  y={height - (largeAxis ? 12 : 9)}
                  textAnchor={i === 0 ? "start" : i === xIntervals ? "end" : "middle"}
                  className="axis-label axis-x"
                  style={axisStyle}
                >
                  {formatTick(t, timeMode)}
                </text>
              </g>
            );
          })}

          {missingBands?.map((band, index) => {
            const from = Math.max(tMin, Math.min(tMax, band.from));
            const to = Math.max(tMin, Math.min(tMax, band.to));
            if (to <= from) return null;
            const x1 = x(from);
            const width = Math.max(2, x(to) - x1);
            const label = band.label ?? "Lücke";
            return (
              <g key={`missing-${index}`}>
                <rect
                  x={x1}
                  y={mt}
                  width={width}
                  height={plotH}
                  className="chart-missing-band"
                >
                  <title>Datenlücke {label}</title>
                </rect>
                {width >= 34 ? (
                  <text
                    x={x1 + width / 2}
                    y={mt + 14}
                    textAnchor="middle"
                    className="axis-label"
                  >
                    {label}
                  </text>
                ) : null}
              </g>
            );
          })}

          {thresholdList.map((threshold, index) => {
            if (threshold.axis === "right" && !hasRight) return null;
            const scale = threshold.axis === "right" ? rightScale : leftScale;
            const yy = yOn(threshold.value, scale);
            if (yy < mt || yy > height - mb) return null;
            const color = threshold.color ?? "var(--warn)";
            return (
              <line
                key={`threshold-${threshold.label}-${index}`}
                x1={marginL}
                x2={W - marginR}
                y1={yy}
                y2={yy}
                stroke={color}
                strokeWidth={1.2}
                strokeDasharray="5 4"
                opacity={0.75}
                data-line-threshold={threshold.label}
              />
            );
          })}

          {series.map((s) => {
            let d = "";
            let pen = false;
            for (let i = 0; i < s.values.length && i < times.length; i++) {
              const v = s.values[i];
              if (v === null || !Number.isFinite(v)) {
                pen = false;
                continue;
              }
              const px = x(times[i]);
              const py = yOn(v, scaleForSeries(s));
              d += `${pen ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`;
              pen = true;
            }
            return (
              <path
                key={s.name}
                d={d}
                fill="none"
                stroke={s.color}
                strokeWidth={s.dashed ? strokeWidth * 0.8 : strokeWidth}
                strokeDasharray={s.dashed ? "7 5" : undefined}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            );
          })}

          {markers?.map((marker, index) => {
            if (!Number.isFinite(marker.time) || marker.time < tMin || marker.time > tMax) {
              return null;
            }
            const xx = x(marker.time);
            // Conservative label width so the marker label stays inside the plot even with
            // larger axis text on narrow screens (34px axis labels, 30px marker label).
            const labelCharWidth = largeAxis ? 17 : 14;
            const labelSpace = marker.label.length * labelCharWidth + 8;
            const anchorEnd = xx + labelSpace > W - marginR;
            return (
              <g key={`marker-${index}`}>
                <line
                  x1={xx}
                  x2={xx}
                  y1={mt}
                  y2={height - mb}
                  stroke={marker.color ?? "var(--text)"}
                  strokeWidth={1}
                  strokeDasharray="4 4"
                  opacity={0.78}
                />
                <text
                  x={anchorEnd ? xx - 4 : xx + 4}
                  y={mt + 12}
                  textAnchor={anchorEnd ? "end" : "start"}
                  className="axis-label axis-marker"
                  style={{ ...(axisStyle ?? {}), fill: marker.color ?? "var(--text)" }}
                >
                  {marker.label}
                </text>
              </g>
            );
          })}

          {gapPoints.map(({ t, index }) => (
            <circle
              key={`gap-${index}`}
              cx={x(t).toFixed(1)}
              cy={height - mb - 4}
              r={narrow ? 4 : 3}
              className="activity-chart-gap-dot"
              data-line-gap={new Date(t).toISOString()}
            />
          ))}

          {selectedTime !== null && selectedX !== null ? (
            <g pointerEvents="none">
              <line
                x1={selectedX}
                x2={selectedX}
                y1={mt}
                y2={height - mb}
                className="onset-crosshair"
                strokeWidth={1.2}
              />
              {series.map((s) => {
                if (selected === null) return null;
                const value = valueAt(s, selected);
                if (value === null) return null;
                return (
                  <circle
                    key={`sel-${s.name}`}
                    cx={selectedX}
                    cy={yOn(value, scaleForSeries(s))}
                    r={narrow ? 5 : 3.6}
                    fill={s.color}
                    stroke="#0e1528"
                    strokeWidth={1.5}
                  />
                );
              })}
            </g>
          ) : null}

          {missingBands?.map((band, index) => {
            const from = Math.max(tMin, Math.min(tMax, band.from));
            const to = Math.max(tMin, Math.min(tMax, band.to));
            if (to <= from) return null;
            const x1 = x(from);
            const width = Math.max(2, x(to) - x1);
            const label = band.label ?? "Lücke";
            return (
              <g key={`missing-${index}`}>
                <rect
                  x={x1}
                  y={mt}
                  width={width}
                  height={plotH}
                  className="chart-missing-band"
                >
                  <title>Datenlücke {label}</title>
                </rect>
                {width >= 34 ? (
                  <text
                    x={x1 + width / 2}
                    y={mt + 14}
                    textAnchor="middle"
                    className="axis-label"
                  >
                    {label}
                  </text>
                ) : null}
              </g>
            );
          })}

          {thresholdList.map((threshold, index) => {
            if (threshold.axis === "right" && !hasRight) return null;
            const scale = threshold.axis === "right" ? rightScale : leftScale;
            const yy = yOn(threshold.value, scale);
            if (yy < mt || yy > height - mb) return null;
            return (
              <text
                key={`threshold-label-${threshold.label}-${index}`}
                x={W - marginR - 4}
                y={yy + axisFont}
                textAnchor="end"
                className="activity-chart-threshold-label"
                style={axisStyle}
              >
                {threshold.label}
              </text>
            );
          })}

          <rect
            x={marginL}
            y={mt}
            width={plotW}
            height={plotH}
            fill="transparent"
            data-line-chart-hit
            style={{ pointerEvents: "all" }}
          />
        </svg>

        {selectedTime !== null && selectedX !== null ? (
          <ChartTooltip
            time={selectedTime}
            x={selectedX}
            width={W}
            narrow={narrow}
            meta={tooltipMeta}
            onClose={closeTooltip}
            data-line-tooltip
          >
            {selectedHasValue ? (
              <div className="onset-tooltip-rows">
                {series.map((s) => (
                  <div className="onset-tooltip-row" key={s.name}>
                    <span
                      className="onset-tooltip-horizon"
                      style={{ color: s.color }}
                    >
                      {displaySeriesName(s.name)}
                    </span>
                    <span className="onset-tooltip-values">
                      <span>
                        {formatValue(
                          selected !== null ? valueAt(s, selected) : null,
                          shortUnit,
                        )}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="onset-tooltip-gap">
                <strong>Lücke:</strong> Keine gültigen Werte an diesem Zeitpunkt.
              </div>
            )}
          </ChartTooltip>
        ) : null}
      </div>
      <ChartHint narrow={narrow} />
    </div>
  );
}
