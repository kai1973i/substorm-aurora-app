/**
 * Outdoor quick status ("Jetzt beobachten?").
 *
 * Pure summary of existing values. It does not forecast anything new:
 *   - 60-minute onset probability and alarm threshold of model 3.0.0
 *   - trend against the same model on data from 60 minutes earlier
 *   - darkness (sun altitude below -6°), same rule as "Lokale Sichtbarkeit"
 *   - current cloud cover (low cloud if available, otherwise total; >= 80 % blocks),
 *     stale weather never counts as usable clouds
 *   - optional oval viewing context and a bright-moon contrast note (never a block)
 * Missing values stay unknown; they never count as zero or clear.
 */
import { DARK_SUN_ALT_DEG, type MoonInfo } from "./local-sky.ts";
import {
  LOCAL_CLOUD_BLOCK_PCT,
  WEATHER_STALE_MINUTES,
  cloudBlockingPct,
  isWeatherStale,
} from "./local-weather.ts";
import { formatOvalElevation, type OvalViewGuide } from "./oval-view.ts";

export const QUICK_MAX_DATA_AGE_MINUTES = 15;
export const QUICK_MOON_BRIGHT_ILLUMINATION = 0.4;
export const QUICK_ELEVATED_PROBABILITY = 0.15;
export const QUICK_TREND_STEADY_PP = 2;

export type QuickVerdict = "observe" | "standby" | "no_window" | "unknown";
export type TrendDirection = "rising" | "falling" | "steady";
export type CloudState = "ok" | "loading" | "error" | "no-location";

export interface QuickStatusInput {
  /** Probability for an onset within 60 minutes (0..1), or null if unavailable. */
  probability: number | null;
  /** User-selected alarm threshold (0..1); invalid values fall back to 0.5. */
  threshold: number;
  /** Current probability minus model probability on data from 60 minutes earlier, in percentage points. */
  trendPp: number | null;
  /** Solar altitude in degrees, or null if the location is invalid or still unknown. */
  sunAlt: number | null;
  /** Total cloud cover in percent (0..100); only used when cloudState is "ok". */
  cloudPct: number | null;
  /** Optional low cloud cover in percent. Low cloud decides blocking when present. */
  cloudLowPct?: number | null;
  cloudState: CloudState;
  locationValid: boolean;
  /** Age of the latest solar-wind data in minutes; null if unknown. */
  dataAgeMinutes: number | null;
  /** Age of the current weather observation in minutes; null if unknown. */
  weatherAgeMinutes?: number | null;
  /** Coarse viewing guide for a short oval context note and alert wording. */
  ovalView?: OvalViewGuide | null;
  /** Current moon; a bright moon adds a contrast note but never blocks. */
  moon?: MoonInfo | null;
}

export interface QuickStatus {
  verdict: QuickVerdict;
  title: string;
  reason: string;
  alarm: boolean | null;
  trend: TrendDirection | null;
  isDark: boolean | null;
  cloudKnown: boolean;
  cloudHeavy: boolean | null;
  effectiveThreshold: number;
  /** Oval and bright-moon note appended to the verdict and used in alert messages. */
  contextNote: string | null;
}

export const QUICK_TITLES: Record<QuickVerdict, string> = {
  observe: "Jetzt beobachten",
  standby: "Bereit halten",
  no_window: "Kein gutes Fenster",
  unknown: "Keine Aussage",
};

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function de(value: number, digits: number): string {
  return value.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function pct(value: number): string {
  return `${de(value * 100, 0)} %`;
}

/** Probability with one decimal (trailing ,0 removed), so 99.77 % never reads as 100 %. */
function probabilityPct(value: number): string {
  return `${de(value * 100, 1).replace(/,0$/, "")} %`;
}

function deg(value: number): string {
  const sign = value < 0 ? "−" : value > 0 ? "+" : "";
  return `${sign}${de(Math.abs(value), 0)}°`;
}

/** Short oval context for the quick verdict and local alert. */
export function formatQuickOvalContext(view: OvalViewGuide | null | undefined): string | null {
  if (!view || view.relation === "unavailable") return null;
  if (view.relation === "inside") return "Das Oval steht über dem Ort.";
  if (view.elevationDeg === null || view.redBeamElevationDeg === null) return null;
  const lower = formatOvalElevation(view.elevationDeg);
  if (view.visible) return `Unterkante ${lower}.`;
  if (view.redBeamElevationDeg > 0) {
    return `Unterkante ${lower}, rote Beamer möglich (${formatOvalElevation(view.redBeamElevationDeg)}).`;
  }
  return `Unterkante ${lower}, rote Beamer bleiben unter dem Horizont.`;
}

/** Bright moon above the horizon: contrast note only, never a blocking reason. */
export function formatBrightMoonNote(moon: MoonInfo | null | undefined): string | null {
  if (!moon || !finite(moon.altitudeDeg) || !finite(moon.illumination)) return null;
  if (moon.altitudeDeg <= 0 || moon.illumination < QUICK_MOON_BRIGHT_ILLUMINATION) return null;
  return `Heller Mond (${de(moon.illumination * 100, 0)} %, ${de(moon.altitudeDeg, 0)}° hoch): geringerer Kontrast, Polarlicht bleibt möglich.`;
}

/** Shared cloud state for the quick status from the local conditions state. */
export function cloudStateFromWeather(weather: {
  valid: boolean;
  cloud: number | null;
  cloudError: string | null;
  cloudLoading: boolean;
}): CloudState {
  if (!weather.valid) return "no-location";
  if (weather.cloud !== null) return "ok";
  if (weather.cloudError) return "error";
  if (weather.cloudLoading) return "loading";
  return "error";
}

export function trendDirection(deltaPp: number | null | undefined): TrendDirection | null {
  if (!finite(deltaPp)) return null;
  if (deltaPp >= QUICK_TREND_STEADY_PP) return "rising";
  if (deltaPp <= -QUICK_TREND_STEADY_PP) return "falling";
  return "steady";
}

export function deriveQuickStatus(input: QuickStatusInput): QuickStatus {
  const threshold =
    finite(input.threshold) && input.threshold > 0 && input.threshold <= 1 ? input.threshold : 0.5;
  const probability =
    finite(input.probability) && input.probability >= 0 && input.probability <= 1
      ? input.probability
      : null;
  const trendPp = finite(input.trendPp) ? input.trendPp : null;
  const trend = trendDirection(trendPp);
  const age = finite(input.dataAgeMinutes) ? Math.floor(Math.max(0, input.dataAgeMinutes)) : null;
  const locationValid = input.locationValid === true;
  const sunAlt = locationValid && finite(input.sunAlt) ? input.sunAlt : null;
  const cloudState: CloudState = input.cloudState ?? (locationValid ? "error" : "no-location");
  const weatherAge = finite(input.weatherAgeMinutes)
    ? Math.floor(Math.max(0, input.weatherAgeMinutes))
    : null;
  const cloudStale = isWeatherStale(weatherAge);
  const cloudTotalPct =
    cloudState === "ok" && finite(input.cloudPct) && !cloudStale
      ? Math.max(0, Math.min(100, input.cloudPct))
      : null;
  const cloudLowPct = finite(input.cloudLowPct)
    ? Math.max(0, Math.min(100, input.cloudLowPct))
    : null;
  const isDark = sunAlt === null ? null : sunAlt < DARK_SUN_ALT_DEG;
  const cloudKnown = cloudTotalPct !== null;
  const blockingPct = cloudKnown ? cloudBlockingPct(cloudLowPct, cloudTotalPct) : null;
  const cloudHeavy = blockingPct === null ? null : blockingPct >= LOCAL_CLOUD_BLOCK_PCT;
  const contextNote =
    [formatQuickOvalContext(input.ovalView), isDark ? formatBrightMoonNote(input.moon) : null]
      .filter(Boolean)
      .join(" ") || null;

  const base: QuickStatus = {
    verdict: "unknown",
    title: QUICK_TITLES.unknown,
    reason: "",
    alarm: null,
    trend,
    isDark,
    cloudKnown,
    cloudHeavy,
    effectiveThreshold: threshold,
    contextNote,
  };
  const result = (verdict: QuickVerdict, reason: string): QuickStatus => ({
    ...base,
    verdict,
    title: QUICK_TITLES[verdict],
    reason: [reason, contextNote].filter(Boolean).join(" "),
  });

  if (probability === null) {
    return result("unknown", "Für die 60-Minuten-Wahrscheinlichkeit fehlen gerade Daten.");
  }
  if (age !== null && age > QUICK_MAX_DATA_AGE_MINUTES) {
    return result(
      "unknown",
      `Die Solarwind-Daten sind ${Math.floor(age)} Minuten alt (Grenze ${QUICK_MAX_DATA_AGE_MINUTES} Minuten). Der Schnellstatus braucht frische Daten.`,
    );
  }

  const alarm = probability >= threshold;
  base.alarm = alarm;
  const pText = probabilityPct(probability);
  const thrText = pct(threshold);
  const cloudText = cloudTotalPct !== null ? `${de(cloudTotalPct, 0)} %` : "";
  const cloudDetail =
    cloudTotalPct !== null && cloudLowPct !== null
      ? `tiefe Wolken ${de(cloudLowPct, 0)} %${cloudTotalPct >= LOCAL_CLOUD_BLOCK_PCT ? `, gesamt ${de(cloudTotalPct, 0)} %` : ""}`
      : cloudText;
  const day = sunAlt !== null && sunAlt >= DARK_SUN_ALT_DEG;
  const cloudBlocks = cloudHeavy === true;

  if (alarm) {
    if (!locationValid) {
      return result(
        "standby",
        "Alarm aktiv. Ohne gültigen Standort lassen sich Dunkelheit und Bewölkung nicht prüfen.",
      );
    }
    if (sunAlt === null) {
      return result(
        "standby",
        "Alarm aktiv. Dunkelheit und Bewölkung werden noch berechnet.",
      );
    }
    if (day && cloudBlocks) {
      return result(
        "no_window",
        `Alarm aktiv, aber es ist zu hell (Sonne bei ${deg(sunAlt)}) und stark bewölkt (${cloudDetail}). Polarlicht ist jetzt nicht sichtbar.`,
      );
    }
    if (day) {
      return result(
        "no_window",
        `Alarm aktiv, aber es ist zu hell (Sonne bei ${deg(sunAlt)}). Polarlicht ist jetzt nicht sichtbar.`,
      );
    }
    if (cloudStale) {
      return result(
        "standby",
        `Alarm aktiv und dunkel. Die Wetterdaten sind ${weatherAge} Minuten alt (Grenze ${WEATHER_STALE_MINUTES}). Schau selbst nach oben.`,
      );
    }
    if (cloudBlocks) {
      return result(
        "no_window",
        `Alarm aktiv, aber stark bewölkt (${cloudDetail}). Der Himmel ist verdeckt.`,
      );
    }
    if (cloudKnown) {
      return result(
        "observe",
        `Alarm aktiv (${pText} ≥ Schwelle ${thrText}). Es ist dunkel und nicht stark bewölkt (${cloudDetail}). Jetzt nach Norden schauen.`,
      );
    }
    if (cloudState === "loading") {
      return result(
        "standby",
        "Alarm aktiv und dunkel. Die Bewölkung wird noch geladen – schau selbst nach oben.",
      );
    }
    return result(
      "standby",
      "Alarm aktiv und dunkel. Die Bewölkung ist nicht verfügbar – schau selbst nach oben.",
    );
  }

  if (day && cloudBlocks) {
    return result(
      "no_window",
      `Es ist zu hell (Sonne bei ${deg(sunAlt)}) und stark bewölkt (${cloudDetail}). Die Wahrscheinlichkeit liegt mit ${pText} unter der Schwelle ${thrText}.`,
    );
  }
  if (day) {
    return result(
      "no_window",
      `Es ist zu hell (Sonne bei ${deg(sunAlt)}). Die Wahrscheinlichkeit liegt mit ${pText} unter der Schwelle ${thrText}.`,
    );
  }
  if (cloudBlocks) {
    return result(
      "no_window",
      `Stark bewölkt (${cloudDetail}). Die Wahrscheinlichkeit liegt mit ${pText} unter der Schwelle ${thrText}.`,
    );
  }
  if (cloudStale) {
    return result(
      "standby",
      `Die Wetterdaten sind ${weatherAge} Minuten alt (Grenze ${WEATHER_STALE_MINUTES}). Die Bewölkung ist unsicher; schau selbst nach oben. Die Wahrscheinlichkeit liegt mit ${pText} unter der Schwelle ${thrText}.`,
    );
  }
  if (probability >= QUICK_ELEVATED_PROBABILITY) {
    return result(
      "standby",
      `Die Wahrscheinlichkeit liegt mit ${pText} unter der Schwelle ${thrText}, ist aber erhöht. Bedingungen im Blick behalten.`,
    );
  }
  return result(
    "no_window",
    `Die Wahrscheinlichkeit ist mit ${pText} niedrig. Ein Substurm in den nächsten 60 Minuten ist unwahrscheinlich.`,
  );
}
