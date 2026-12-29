/**
 * Pinned data snapshot for the PWA repository.
 *
 * `data-snapshot.json` mirrors `release-manifest.json` of a data repository tag
 * (`kai1973i/substorm-aurora-data`). Core files are copied to `src/lib`, immutable
 * PWA data files to `public`. The three daily verification files are runtime-fetched
 * from the data repository and are intentionally NOT part of the manifest. Copies in
 * `public/data` serve as embedded fallback and are checked separately.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export const DATA_SNAPSHOT_FILE = "data-snapshot.json";
export const DATA_RELEASE_SCHEMA = "aurora-data-release/1";
export const DATA_REPO = "kai1973i/substorm-aurora-data";
export const DATA_REPO_RAW_BASE = `https://raw.githubusercontent.com/${DATA_REPO}`;
export const RELEASE_TAG_PATTERN = /^data-(\d{4})\.(\d{2})\.(\d{2})$/;
export const PWA_MIN_VERSION = "7.0.0";

export const DAILY_FALLBACK_FILES: readonly string[] = [
  "public/data/activity-verification.json",
  "public/data/onset-verification.json",
  "public/data/validation-live-operational.json",
];

export const PWA_DATA_ROOT_FILES: readonly string[] = [
  "activity-check.json",
  "gem-2000-10.json",
  "ground-ring-stations.json",
  "onset-holdout.json",
  "places.json",
  "validation-ground-substorm.json",
  "validation-model.json",
  "validation-oval-satellite-all.json",
  "validation-positive-bay.json",
];

export const SNAPSHOT_DIRS: readonly string[] = ["public/models", "public/data/storms"];

export const EXPECTED_COMPAT_SCHEMAS: Record<string, string> = {
  liveSourceValidation: "live-source-validation/2",
  onsetArchive: "onset-archive/1",
  activityArchive: "activity-archive/1",
  onsetVerification: "onset-live-verification/1",
  activityVerification: "activity-verification/1",
  activityModelManifest: "activity_horizon_live_models_v2",
};

export const DATA_ONLY_REPORTS: readonly string[] = [
  "public/data/validation-live.json",
  "public/data/validation-live-source.json",
  "public/data/validation-magnetometer-index.json",
  "public/data/validation-oval-live.json",
  "public/data/validation-oval-satellite.json",
  "public/data/validation-oval-satellite-cgm.json",
  "public/data/validation-sml-model.json",
  "public/data/validation-supermag.json",
  "public/data/validation-supermag-phase2.json",
];

export interface SnapshotFileEntry {
  pwaPath: string;
  bytes: number;
  sha256: string;
}

export interface CoreSnapshotEntry extends SnapshotFileEntry {
  dataPath: string;
}

export interface DataSnapshot {
  schema: string;
  dataRelease: string;
  dataCommit: string;
  createdAt: string;
  core: CoreSnapshotEntry[];
  pwaData: SnapshotFileEntry[];
  compat: {
    pwaMinVersion: string;
    schemas: Record<string, string>;
  };
  testWindow: {
    start: string;
    endExclusive: string;
    locked: boolean;
  };
}

export function sha256(bytes: Buffer | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function isValidReleaseTag(tag: string): boolean {
  const match = RELEASE_TAG_PATTERN.exec(tag);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function isDailyFallbackPath(relPath: string): boolean {
  return DAILY_FALLBACK_FILES.includes(relPath);
}

export function isAllowedSnapshotPath(relPath: string): boolean {
  if (SNAPSHOT_DIRS.some((dir) => relPath.startsWith(`${dir}/`))) return true;
  return PWA_DATA_ROOT_FILES.some((file) => relPath === `public/data/${file}`);
}

export function walkFiles(root: string, relDir: string): string[] {
  const absDir = join(root, relDir);
  if (!existsSync(absDir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(absDir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const rel = `${relDir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...walkFiles(root, rel));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

function checkFileEntry(
  root: string,
  entry: unknown,
  label: string,
  issues: string[],
): SnapshotFileEntry | null {
  if (!entry || typeof entry !== "object") {
    issues.push(`${label}: ungültiger Eintrag.`);
    return null;
  }
  const value = entry as Record<string, unknown>;
  if (typeof value.pwaPath !== "string" || value.pwaPath === "") {
    issues.push(`${label}: pwaPath fehlt.`);
    return null;
  }
  if (typeof value.bytes !== "number" || !Number.isInteger(value.bytes) || value.bytes < 0) {
    issues.push(`${label}: bytes für ${value.pwaPath} ist ungültig.`);
  }
  if (typeof value.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(value.sha256)) {
    issues.push(`${label}: sha256 für ${value.pwaPath} ist ungültig.`);
  }
  const abs = join(root, value.pwaPath);
  if (!existsSync(abs) || !statSync(abs).isFile()) {
    issues.push(`${label}: Datei fehlt: ${value.pwaPath}.`);
    return value as unknown as SnapshotFileEntry;
  }
  const contents = readFileSync(abs);
  if (value.bytes !== contents.length) {
    issues.push(`${label}: ${value.pwaPath} hat ${contents.length} statt ${String(value.bytes)} Bytes.`);
  }
  const actualSha = sha256(contents);
  if (value.sha256 !== actualSha) {
    issues.push(`${label}: ${value.pwaPath} hat eine abweichende SHA-256-Prüfsumme.`);
  }
  return value as unknown as SnapshotFileEntry;
}

export function validateDailyFallbackFiles(root: string): string[] {
  const issues: string[] = [];
  for (const relPath of DAILY_FALLBACK_FILES) {
    const abs = join(root, relPath);
    if (!existsSync(abs)) {
      issues.push(`Tägliche Rückfalldatei fehlt: ${relPath}.`);
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(abs, "utf8"));
    } catch {
      issues.push(`Tägliche Rückfalldatei ist kein gültiges JSON: ${relPath}.`);
      continue;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      issues.push(`Tägliche Rückfalldatei ist kein JSON-Objekt: ${relPath}.`);
      continue;
    }
    const value = parsed as Record<string, unknown>;
    if (relPath.endsWith("onset-verification.json")) {
      if (value.schema !== "onset-live-verification/1") {
        issues.push(`${relPath}: Schema ${String(value.schema)} statt onset-live-verification/1.`);
      }
    } else if (relPath.endsWith("activity-verification.json")) {
      if (value.schema !== "activity-verification/1") {
        issues.push(`${relPath}: Schema ${String(value.schema)} statt activity-verification/1.`);
      }
    }
    const allowedStatuses = new Set([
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
    if (typeof value.status !== "string" || !allowedStatuses.has(value.status)) {
      issues.push(`${relPath}: Status ${String(value.status)} ist ungültig.`);
    }
    if (typeof value.generatedAt !== "string" || !Number.isFinite(Date.parse(value.generatedAt))) {
      issues.push(`${relPath}: generatedAt fehlt oder ist ungültig.`);
    }
  }
  return issues;
}

export function verifyDataSnapshot(root: string): string[] {
  const issues: string[] = [];
  const snapshotPath = join(root, DATA_SNAPSHOT_FILE);
  if (!existsSync(snapshotPath)) return [`${DATA_SNAPSHOT_FILE} fehlt.`];
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(snapshotPath, "utf8"));
  } catch (error) {
    return [`${DATA_SNAPSHOT_FILE} ist kein gültiges JSON: ${error instanceof Error ? error.message : String(error)}`];
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return [`${DATA_SNAPSHOT_FILE} ist kein JSON-Objekt.`];
  }
  const snapshot = raw as Partial<DataSnapshot>;
  if (snapshot.schema !== DATA_RELEASE_SCHEMA) {
    issues.push(`${DATA_SNAPSHOT_FILE}: Schema ${String(snapshot.schema)} statt ${DATA_RELEASE_SCHEMA}.`);
  }
  if (typeof snapshot.dataRelease !== "string" || !isValidReleaseTag(snapshot.dataRelease)) {
    issues.push(`${DATA_SNAPSHOT_FILE}: dataRelease ${String(snapshot.dataRelease)} ist kein gültiger Tag data-JJJJ.MM.TT.`);
  }
  if (typeof snapshot.dataCommit !== "string" || !/^[0-9a-f]{40}$/i.test(snapshot.dataCommit)) {
    issues.push(`${DATA_SNAPSHOT_FILE}: dataCommit ist kein 40-stelliger SHA.`);
  }
  if (typeof snapshot.createdAt !== "string" || !Number.isFinite(Date.parse(snapshot.createdAt))) {
    issues.push(`${DATA_SNAPSHOT_FILE}: createdAt ist ungültig.`);
  }
  if (snapshot.compat?.pwaMinVersion !== PWA_MIN_VERSION) {
    issues.push(`${DATA_SNAPSHOT_FILE}: compat.pwaMinVersion ${String(snapshot.compat?.pwaMinVersion)} statt ${PWA_MIN_VERSION}.`);
  }
  const schemas = snapshot.compat?.schemas;
  if (!schemas || typeof schemas !== "object") {
    issues.push(`${DATA_SNAPSHOT_FILE}: compat.schemas fehlt.`);
  } else {
    for (const [key, expected] of Object.entries(EXPECTED_COMPAT_SCHEMAS)) {
      if ((schemas as Record<string, unknown>)[key] !== expected) {
        issues.push(`${DATA_SNAPSHOT_FILE}: compat.schemas.${key} ${String((schemas as Record<string, unknown>)[key])} statt ${expected}.`);
      }
    }
  }
  if (
    snapshot.testWindow?.start !== "2026-11-01T00:00:00Z" ||
    snapshot.testWindow?.endExclusive !== "2027-11-01T00:00:00Z" ||
    snapshot.testWindow?.locked !== true
  ) {
    issues.push(`${DATA_SNAPSHOT_FILE}: testWindow passt nicht zur gesperrten Sperre.`);
  }

  const core = Array.isArray(snapshot.core) ? snapshot.core : [];
  if (!Array.isArray(snapshot.core)) issues.push(`${DATA_SNAPSHOT_FILE}: core fehlt oder ist kein Array.`);
  const seenCore = new Set<string>();
  for (const entry of core as unknown[]) {
    const checked = checkFileEntry(root, entry, `${DATA_SNAPSHOT_FILE} core`, issues);
    if (!checked) continue;
    const rawEntry = entry as Record<string, unknown>;
    if (seenCore.has(checked.pwaPath)) issues.push(`${DATA_SNAPSHOT_FILE} core: doppelter Eintrag ${checked.pwaPath}.`);
    seenCore.add(checked.pwaPath);
    if (!checked.pwaPath.startsWith("src/lib/") || !checked.pwaPath.endsWith(".ts") && !checked.pwaPath.endsWith(".json")) {
      issues.push(`${DATA_SNAPSHOT_FILE} core: unerwarteter Pfad ${checked.pwaPath}.`);
    }
    if (rawEntry.dataPath !== checked.pwaPath) {
      issues.push(`${DATA_SNAPSHOT_FILE} core: dataPath passt nicht zu ${checked.pwaPath}.`);
    }
  }
  if (core.length === 0) issues.push(`${DATA_SNAPSHOT_FILE}: core ist leer.`);

  const pwaData = Array.isArray(snapshot.pwaData) ? snapshot.pwaData : [];
  if (!Array.isArray(snapshot.pwaData)) issues.push(`${DATA_SNAPSHOT_FILE}: pwaData fehlt oder ist kein Array.`);
  const seenData = new Set<string>();
  for (const entry of pwaData as unknown[]) {
    const checked = checkFileEntry(root, entry, `${DATA_SNAPSHOT_FILE} pwaData`, issues);
    if (!checked) continue;
    if (seenData.has(checked.pwaPath)) issues.push(`${DATA_SNAPSHOT_FILE} pwaData: doppelter Eintrag ${checked.pwaPath}.`);
    seenData.add(checked.pwaPath);
    if (isDailyFallbackPath(checked.pwaPath)) {
      issues.push(`${DATA_SNAPSHOT_FILE} pwaData: ${checked.pwaPath} ist täglich veränderlich und darf nicht im Manifest stehen.`);
    }
    if (DATA_ONLY_REPORTS.includes(checked.pwaPath)) {
      issues.push(`${DATA_SNAPSHOT_FILE} pwaData: ${checked.pwaPath} ist ein reiner Bericht und gehört nicht in die PWA.`);
    }
    if (!isAllowedSnapshotPath(checked.pwaPath)) {
      issues.push(`${DATA_SNAPSHOT_FILE} pwaData: unerwartete Datei ${checked.pwaPath}.`);
    }
  }

  for (const dir of ["public/models", "public/data"]) {
    for (const rel of walkFiles(root, dir)) {
      if (seenData.has(rel) || isDailyFallbackPath(rel)) continue;
      issues.push(`Unerwartete Datei in ${dir}: ${rel}.`);
    }
  }
  for (const rel of DAILY_FALLBACK_FILES) {
    if (seenData.has(rel)) issues.push(`Tägliche Prüfdatei steht fälschlich im Manifest: ${rel}.`);
  }

  issues.push(...validateDailyFallbackFiles(root));
  return issues;
}

export function parseSnapshotFile(text: string, label: string): DataSnapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(`${label} ist kein gültiges JSON.`);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`${label} ist kein JSON-Objekt.`);
  }
  const snapshot = raw as Partial<DataSnapshot>;
  if (snapshot.schema !== DATA_RELEASE_SCHEMA) {
    throw new Error(`${label}: Schema ${String(snapshot.schema)} wird nicht unterstützt.`);
  }
  if (typeof snapshot.dataRelease !== "string" || !isValidReleaseTag(snapshot.dataRelease)) {
    throw new Error(`${label}: dataRelease ist ungültig.`);
  }
  if (!Array.isArray(snapshot.core) || !Array.isArray(snapshot.pwaData)) {
    throw new Error(`${label}: core oder pwaData fehlt.`);
  }
  return snapshot as DataSnapshot;
}
