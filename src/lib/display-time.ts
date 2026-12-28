/**
 * Display-only helpers for optional local-time labels in the UI.
 * Never use these helpers for calculations, buckets, archives, test windows or
 * forecasts: all of those stay in UTC.
 */

/**
 * Format an instant in the device time zone (or an explicit IANA zone for tests)
 * as a German date/time with a short zone name, e.g. "27.12.2026, 09:03 MEZ".
 * Returns null for invalid instants or an unsupported time zone.
 */
export function formatLocalTime(
  value: string | number | Date,
  timeZone?: string,
): string | null {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  try {
    return date.toLocaleString("de-DE", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "short",
      ...(timeZone ? { timeZone } : {}),
    });
  } catch {
    // Unknown or unsupported time zone: show no local time instead of failing.
    return null;
  }
}

/** Optional UI suffix " · Ortszeit …" when the user enabled local time. */
export function localTimeSuffix(
  value: string | number | Date,
  enabled: boolean,
  timeZone?: string,
): string {
  if (!enabled) return "";
  const text = formatLocalTime(value, timeZone);
  return text ? ` · Ortszeit ${text}` : "";
}
