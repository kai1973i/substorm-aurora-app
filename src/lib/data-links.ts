/**
 * Links and runtime loading for daily verification files from the data repository.
 *
 * The three daily verification files are not part of the immutable data release
 * manifest. The PWA fetches them from the data repository at runtime and keeps a
 * build-time fallback in public/data for outages. On a network, HTTP or parse error
 * the embedded file is returned.
 *
 * Daily files:
 * - onset-verification.json (schema onset-live-verification/1)
 * - activity-verification.json (schema activity-verification/1)
 * - validation-live-operational.json (status file of the live log evaluation)
 */
export const DATA_REPO_RAW_BASE =
  "https://raw.githubusercontent.com/kai1973i/substorm-aurora-data/main/public/data";
export const ONSET_VERIFICATION_DATA_URL = `${DATA_REPO_RAW_BASE}/onset-verification.json`;
export const ACTIVITY_VERIFICATION_DATA_URL = `${DATA_REPO_RAW_BASE}/activity-verification.json`;
export const LIVE_OPERATIONAL_DATA_URL = `${DATA_REPO_RAW_BASE}/validation-live-operational.json`;

export type DailyDataSource = "live" | "embedded";

export interface DailyJsonResult<T> {
  value: T | null;
  source: DailyDataSource;
  error: string | null;
}

export interface DailyJsonOptions<T> {
  url: string;
  embedded: T | null;
  parse: (input: unknown) => T | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/** Validate the live operational status file shape. */
export function parseLiveOperational(input: unknown): Record<string, unknown> | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  if (typeof raw.status !== "string") return null;
  const allowed = new Set([
    "ok",
    "test_locked",
    "no_archive",
    "no_omni_coverage",
    "too_few_samples",
    "omni_unavailable",
    "insufficient_log",
    "too_few_predictions",
    "data_error",
    "error",
  ]);
  if (!allowed.has(raw.status)) return null;
  if (raw.generatedAt !== null && typeof raw.generatedAt !== "string") return null;
  return raw;
}

/**
 * Fetch a daily JSON file and validate it. On any error returns the embedded
 * fallback together with the error message (the value is null if no fallback exists).
 */
export async function fetchJsonWithEmbeddedFallback<T>(
  options: DailyJsonOptions<T>,
): Promise<DailyJsonResult<T>> {
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(options.url, {
      cache: "no-store",
      signal: AbortSignal.timeout(options.timeoutMs ?? 12_000),
    });
    if (!response.ok) {
      return {
        value: options.embedded,
        source: "embedded",
        error: `Prüfdatei nicht erreichbar (HTTP ${response.status}).`,
      };
    }
    let parsed: T | null = null;
    try {
      parsed = options.parse(await response.json());
    } catch {
      parsed = null;
    }
    if (parsed === null) {
      return {
        value: options.embedded,
        source: "embedded",
        error: "Prüfdatei hat ein unbekanntes Format.",
      };
    }
    return { value: parsed, source: "live", error: null };
  } catch (error) {
    return {
      value: options.embedded,
      source: "embedded",
      error: error instanceof Error ? error.message : "Prüfdatei nicht erreichbar.",
    };
  }
}
