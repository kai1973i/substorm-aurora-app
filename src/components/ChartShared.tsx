"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  FocusEvent as ReactFocusEvent,
  HTMLAttributes,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import MaterialIcon from "@/components/MaterialIcon";

const NARROW_QUERY = "(max-width: 720px)";

export function useIsNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const query = window.matchMedia(NARROW_QUERY);
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return narrow;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function utcClock(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

export function utcDayMonth(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}.`;
}

export function utcDateTime(ms: number): string {
  const d = new Date(ms);
  return `${utcDayMonth(ms)}${d.getUTCFullYear()} ${utcClock(ms)} UTC`;
}

export function utcDateTimeShort(ms: number): string {
  return `${utcDayMonth(ms)} ${utcClock(ms)} UTC`;
}

export function utcTickLabel(
  ms: number,
  index: number,
  lastIndex: number,
  spanMs: number,
): string {
  if (spanMs <= 36 * 3_600_000) {
    return index === 0 || index === lastIndex
      ? `${utcDayMonth(ms)} ${utcClock(ms)}`
      : utcClock(ms);
  }
  return utcDayMonth(ms);
}

export function nearestTimeIndex(times: readonly number[], target: number): number {
  if (times.length === 0) return -1;
  let lo = 0;
  let hi = times.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= target) lo = mid;
    else hi = mid;
  }
  return Math.abs(times[lo] - target) <= Math.abs(times[hi] - target) ? lo : hi;
}

/** Shared layout for the history charts (Onset and activity). */
export function historyChartLayout(narrow: boolean) {
  const W = narrow ? 480 : 720;
  const H = narrow ? 320 : 280;
  const ML = narrow ? 86 : 48;
  const MR = narrow ? 14 : 16;
  const MT = narrow ? 22 : 14;
  const MB = narrow ? 42 : 34;
  return {
    W,
    H,
    ML,
    MR,
    MT,
    MB,
    plotW: W - ML - MR,
    plotH: H - MT - MB,
    axisFont: narrow ? 17 : 12,
    strokeWidth: narrow ? 3.4 : 2.2,
  };
}

export type HistoryChartLayout = ReturnType<typeof historyChartLayout>;

export interface ChartYAxisTick {
  y: number;
  label: string;
}

export interface ChartXAxisTick {
  x: number;
  label: string;
  anchor: "start" | "middle" | "end";
}

export function timeAxisTicks(
  tMin: number,
  tMax: number,
  intervals: number,
  x: (time: number) => number,
  spanMs: number,
): ChartXAxisTick[] {
  return Array.from({ length: intervals + 1 }, (_, i) => {
    const t = tMin + ((tMax - tMin) * i) / intervals;
    return {
      x: x(t),
      label: utcTickLabel(t, i, intervals, spanMs),
      anchor: i === 0 ? "start" : i === intervals ? "end" : "middle",
    };
  });
}

export function ChartAxes({
  layout,
  yTicks,
  xTicks,
}: {
  layout: HistoryChartLayout;
  yTicks: ChartYAxisTick[];
  xTicks: ChartXAxisTick[];
}) {
  const { W, H, ML, MR, MT, MB, axisFont } = layout;
  return (
    <>
      {yTicks.map((tick, i) => (
        <g key={`y${i}`}>
          <line x1={ML} x2={W - MR} y1={tick.y} y2={tick.y} className="grid" />
          <text
            x={ML - 6}
            y={tick.y + axisFont * 0.32}
            textAnchor="end"
            className="axis-label"
            style={{ fontSize: axisFont }}
          >
            {tick.label}
          </text>
        </g>
      ))}
      {xTicks.map((tick, i) => (
        <g key={`x${i}`}>
          <line x1={tick.x} x2={tick.x} y1={MT} y2={H - MB} className="grid" />
          <text
            x={tick.x}
            y={H - MB + axisFont + 8}
            textAnchor={tick.anchor}
            className="axis-label"
            style={{ fontSize: axisFont }}
          >
            {tick.label}
          </text>
        </g>
      ))}
    </>
  );
}

interface ChartTooltipProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  time: number;
  x: number;
  width: number;
  narrow: boolean;
  meta?: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}

export function ChartTooltip({
  time,
  x,
  width,
  narrow,
  meta,
  footer,
  onClose,
  children,
  className,
  ...rest
}: ChartTooltipProps) {
  const position = narrow
    ? "tooltip-mobile"
    : x / width > 0.55
      ? "tooltip-left"
      : "tooltip-right";
  return (
    <div
      className={`onset-chart-tooltip ${position}${className ? ` ${className}` : ""}`}
      style={
        narrow
          ? undefined
          : { left: `${Math.min(96, Math.max(4, (x / width) * 100))}%` }
      }
      role="status"
      aria-live="polite"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
      {...rest}
    >
      <div className="onset-tooltip-head">
        <strong>{utcDateTime(time)}</strong>
        <button
          type="button"
          className="icon-btn onset-tooltip-close"
          onClick={onClose}
          aria-label="Werte schließen"
        >
          <MaterialIcon name="close" />
        </button>
      </div>
      {meta ? <div className="onset-tooltip-meta">{meta}</div> : null}
      {children}
      {footer}
    </div>
  );
}

interface ChartSelectionOptions {
  count: number;
  indexAtClientX: (clientX: number) => number | null;
}

export function useChartSelection({ count, indexAtClientX }: ChartSelectionOptions) {
  const [selected, setSelected] = useState<number | null>(null);
  const [pinned, setPinned] = useState(false);

  const close = useCallback(() => {
    setSelected(null);
    setPinned(false);
  }, []);

  const selectAt = (clientX: number): number | null => {
    const index = indexAtClientX(clientX);
    if (index === null || index < 0 || index >= count) return null;
    return index;
  };

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    const index = selectAt(event.clientX);
    if (index === null) return;
    setSelected(index);
    setPinned(true);
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.pointerType === "mouse" || pinned) {
      const index = selectAt(event.clientX);
      if (index !== null) setSelected(index);
    }
  };

  const onPointerLeave = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.pointerType === "mouse" && !pinned) setSelected(null);
  };

  const onKeyDown = (event: ReactKeyboardEvent<SVGSVGElement>) => {
    if (count <= 0) return;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      setPinned(true);
      setSelected((previous) => {
        if (previous === null) return event.key === "ArrowRight" ? 0 : count - 1;
        const next = event.key === "ArrowRight" ? previous + 1 : previous - 1;
        return Math.min(count - 1, Math.max(0, next));
      });
    } else if (event.key === "Home") {
      event.preventDefault();
      setPinned(true);
      setSelected(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setPinned(true);
      setSelected(count - 1);
    } else if (event.key === "Escape") {
      close();
    }
  };

  return { selected, close, onPointerDown, onPointerMove, onPointerLeave, onKeyDown };
}

export function closeChartOnBlur(
  event: ReactFocusEvent<HTMLDivElement>,
  close: () => void,
): void {
  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) close();
}

export function ChartHint({ narrow }: { narrow: boolean }) {
  return (
    <p className="muted onset-chart-hint">
      Punkt antippen oder mit der Maus darüberfahren für Werte
      {narrow ? "." : "; mit den Pfeiltasten am Rechner durch die Punkte wechseln."}
    </p>
  );
}
