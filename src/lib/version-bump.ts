/**
 * Automatische Version nach Aufwand für den Pages-Deploy.
 * Reine Rechenregeln; Git-Zugriff und Dateien liegen in scripts/bump-version.mts.
 */
export type VersionBump = "none" | "patch" | "minor" | "major";

export interface ChangedFile {
  path: string;
  added: number;
  deleted: number;
}

export const MINOR_AFTER_LINES = 100;
export const MAJOR_AFTER_LINES = 1000;

const COUNTED_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".mts",
  ".cjs",
  ".css",
  ".md",
  ".yml",
  ".yaml",
]);

/**
 * Counts hand-written code, styles, workflows, docs and package.json.
 * Generated data, models, lockfiles, declaration files and binaries do not count.
 */
export function countsTowardVersionEffort(path: string): boolean {
  const normalized = path.replace(/\\/g, "/").replace(/^\.\//, "");
  if (
    normalized === "data-snapshot.json" ||
    normalized.startsWith("public/data/") ||
    normalized.startsWith("public/models/") ||
    /^src\/lib\/probabilistic-model(?:-sml)?\.json$/.test(normalized)
  ) {
    return false;
  }
  const name = normalized.split("/").pop() ?? "";
  if (name === "package-lock.json" || name === "next-env.d.ts" || name.endsWith(".d.ts")) {
    return false;
  }
  if (name === "package.json") return true;
  const dot = name.lastIndexOf(".");
  return dot > 0 && COUNTED_EXTENSIONS.has(name.slice(dot).toLowerCase());
}

export function effortLines(files: readonly ChangedFile[]): number {
  let total = 0;
  for (const file of files) {
    if (countsTowardVersionEffort(file.path)) {
      total += Math.max(0, file.added) + Math.max(0, file.deleted);
    }
  }
  return total;
}

/** SEVERE markers: "BREAKING CHANGE" in the body or "type(scope)!:" in the subject. */
export function hasBreakingChange(messages: string): boolean {
  return /BREAKING[ -]CHANGE|^[A-Za-z][A-Za-z0-9-]*(?:\([^)\n]+\))?!:/im.test(messages);
}

export function classifyVersionBump(effort: number, breaking = false): VersionBump {
  if (breaking || effort >= MAJOR_AFTER_LINES) return "major";
  if (effort >= MINOR_AFTER_LINES) return "minor";
  if (effort > 0) return "patch";
  return "none";
}

/** A version already changed in this push is an explicit release and is kept. */
export function autoBumpAllowed(previousVersion: string | null, currentVersion: string): boolean {
  return previousVersion === null || previousVersion.trim() === currentVersion.trim();
}

export function bumpVersion(version: string, bump: VersionBump): string {
  if (bump === "none") return version.trim();
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/.exec(version.trim());
  if (!match) throw new Error(`Ungültige SemVer-Version: ${version}`);
  let major = Number(match[1]);
  let minor = Number(match[2]);
  let patch = Number(match[3]);
  if (bump === "major") {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (bump === "minor") {
    minor += 1;
    patch = 0;
  } else {
    patch += 1;
  }
  return `${major}.${minor}.${patch}`;
}

import {
  releaseNoteLink,
  type AppChangeNote,
} from "./app-release-notes.ts";

export interface GeneratedChangelogEntry {
  version: string;
  date?: string;
  build?: string;
  changes: string[];
  notes?: AppChangeNote[];
}

export interface GeneratedChangelogMeta {
  date?: string;
  build?: string;
  notes?: readonly AppChangeNote[];
}

export const MAX_RELEASE_NOTES = 8;
export const MAX_GENERATED_CHANGELOG_ENTRIES = 20;

/**
 * Builds visible release notes from one-subject-per-line git log output (`%s`). Merge and
 * version-bump commits are skipped, duplicates removed and the list capped. If nothing
 * remains, the fallback line is used so the note list is never empty.
 */
export function releaseNotesFromSubjects(subjectsText: string, fallback: string): string[] {
  const seen = new Set<string>();
  const notes: string[] = [];
  for (const rawLine of subjectsText.split(/\r?\n/)) {
    const subject = rawLine.replace(/\s*\[skip ci\]\s*$/i, "").trim();
    if (!subject) continue;
    if (/^Merge (pull request|branch|remote-tracking)/i.test(subject)) continue;
    if (/^Version \d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)? \(Aufwand:/i.test(subject)) continue;
    if (seen.has(subject)) continue;
    seen.add(subject);
    notes.push(subject);
  }
  if (notes.length > MAX_RELEASE_NOTES) {
    const extra = notes.length - MAX_RELEASE_NOTES;
    return [
      ...notes.slice(0, MAX_RELEASE_NOTES),
      `Weitere ${extra} Änderung${extra === 1 ? "" : "en"} in dieser Version.`,
    ];
  }
  if (notes.length > 0) return notes;
  const cleanFallback = fallback.trim();
  return [cleanFallback || "Aktualisierung der App."];
}

/**
 * Builds structured, understandable release notes from git subjects. Conventional prefixes
 * (feat/fix/perf/...) become categories and a short sentence; a matching app section becomes
 * a deep link. Falls back to one plain note when nothing remains.
 */
export function structuredReleaseNotesFromSubjects(
  subjectsText: string,
  fallback: string,
): AppChangeNote[] {
  const seen = new Set<string>();
  const notes: AppChangeNote[] = [];
  const push = (subject: string) => {
    const id = subject.trim();
    if (!id || seen.has(id)) return;
    seen.add(id);
    const conventional = /^(feat|fix|perf|refactor|docs|style|test|tests|chore|build|ci|revert)(?:\(([^)]+)\))?(!)?:\s*(.+)$/i.exec(id);
    const type = conventional?.[1].toLowerCase() ?? "";
    const scope = conventional?.[2] ?? "";
    const breaking = Boolean(conventional?.[3]) || /BREAKING[ -]CHANGE/i.test(id);
    let body = (conventional?.[4] ?? id).replace(/\s*\[skip ci\]\s*$/i, "").trim();
    if (!body) return;
    body = body.charAt(0).toUpperCase() + body.slice(1);
    if (!/[.!?]$/.test(body)) body += ".";
    let category: AppChangeNote["category"] = "verbessert";
    if (breaking) category = "wichtig";
    else if (type === "feat") category = "neu";
    else if (type === "fix" || type === "revert") category = "behoben";
    const link = releaseNoteLink(body, scope);
    notes.push({ text: body, category, ...(link ? { link } : {}) });
  };
  for (const rawLine of subjectsText.split(/\r?\n/)) {
    const subject = rawLine.replace(/\s*\[skip ci\]\s*$/i, "").trim();
    if (!subject) continue;
    if (/^Merge (pull request|branch|remote-tracking)/i.test(subject)) continue;
    if (/^Version \d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)? \(Aufwand:/i.test(subject)) continue;
    push(subject);
  }
  if (notes.length > MAX_RELEASE_NOTES) {
    const extra = notes.length - MAX_RELEASE_NOTES;
    return [
      ...notes.slice(0, MAX_RELEASE_NOTES),
      {
        text: `Weitere ${extra} Änderung${extra === 1 ? "" : "en"} in dieser Version.`,
        category: "verbessert",
      },
    ];
  }
  if (notes.length > 0) return notes;
  const cleanFallback = fallback.trim() || "Aktualisierung der App.";
  return [
    {
      text: /[.!?]$/.test(cleanFallback) ? cleanFallback : `${cleanFallback}.`,
      category: "verbessert",
    },
  ];
}

/** Inserts or replaces the generated entry for `version`, newest first, capped for size. */
export function upsertGeneratedChangelog(
  entries: readonly GeneratedChangelogEntry[],
  version: string,
  changes: readonly string[],
  maxEntries = MAX_GENERATED_CHANGELOG_ENTRIES,
  meta?: GeneratedChangelogMeta,
): GeneratedChangelogEntry[] {
  const key = version.trim();
  const clean = changes.map((change) => change.trim()).filter((change) => change !== "");
  const notes = meta?.notes
    ?.map((note) => ({
      text: note.text.trim(),
      category: note.category,
      ...(note.link ? { link: note.link } : {}),
    }))
    .filter((note) => note.text !== "");
  const entry: GeneratedChangelogEntry = {
    version: key,
    ...(meta?.date ? { date: meta.date } : {}),
    ...(meta?.build ? { build: meta.build } : {}),
    changes: clean.length > 0 ? clean : ["Aktualisierung der App."],
    ...(notes && notes.length > 0 ? { notes } : {}),
  };
  const rest = entries.filter(
    (item) =>
      item && typeof item.version === "string" && item.version.trim() !== key && Array.isArray(item.changes),
  );
  return [entry, ...rest].slice(0, Math.max(1, maxEntries));
}
