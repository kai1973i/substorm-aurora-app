/**
 * In-app release notes. Manual entries live in `APP_CHANGELOG` (newest first) and take
 * precedence. The deploy workflow writes generated entries for automatic version bumps to
 * `generated-changelog.json`, so "Was ist neu" and version.json stay filled without a manual
 * entry. The footer shows the entry for the running version and the full version history
 * with date and build; the installed-PWA update notice shows the changes of the newer remote
 * version from version.json.
 */
import generatedRaw from "./generated-changelog.json" with { type: "json" };
import {
  inferAppChangeCategory,
  normalizeAppChangeNote,
  type AppChangeNote,
} from "./app-release-notes.ts";

export type {
  AppChangeCategory,
  AppChangeNote,
} from "./app-release-notes.ts";
export {
  APP_CHANGE_CATEGORIES,
  APP_CHANGE_CATEGORY_LABELS,
  appLinkHref,
  inferAppChangeCategory,
  isAppChangeCategory,
  normalizeAppChangeNote,
} from "./app-release-notes.ts";

export interface AppChangeEntry {
  version: string;
  /** Release date (YYYY-MM-DD, UTC) when known. */
  date?: string;
  /** Short or full commit hash of the deployed build when known. */
  build?: string;
  changes: string[];
  /** Structured notes (category, optional deep link). Derived from changes if absent. */
  notes?: AppChangeNote[];
}

export const APP_CHANGELOG: readonly AppChangeEntry[] = [
  {
    version: "1.4.0",
    date: "2026-12-27",
    build: "fb072de",
    changes: [
      "Neue experimentelle Aktivitätsampel „Aktivitätsprognose |AL| (30/60 min)“ in der Übersicht mit ausführlicher Kachel unter „Daten & Modelle“: je Horizont Mittel (tweedie15) und oberes Quartil (quantile75_full) in nT.",
      "Die vier Modellgewichte (ca. 7,8 MB) werden mit der Übersicht geladen, sobald Live-Daten vorliegen; gleiche Qualitätsgates wie v5, keine Aussage bei veralteten Daten, kein amtlicher Alarm und kein Ersatz für Hauptmodell oder Oval.",
      "In-App-Hinweis „Was ist neu“ im Footer und in der PWA-Aktualisierungsmeldung ergänzt; das Testfenster 2026-11 bis 2027-10 bleibt gesperrt.",
    ],
    notes: [
      {
        text: "Neue experimentelle Aktivitätsampel „Aktivitätsprognose |AL| (30/60 min)“ in der Übersicht mit ausführlicher Kachel unter „Daten & Modelle“: je Horizont Mittel (tweedie15) und oberes Quartil (quantile75_full) in nT.",
        category: "neu",
        link: "?tab=live&sub=daten#aktivitaetsprognose",
      },
      {
        text: "Die vier Modellgewichte (ca. 7,8 MB) werden mit der Übersicht geladen, sobald Live-Daten vorliegen; gleiche Qualitätsgates wie v5, keine Aussage bei veralteten Daten, kein amtlicher Alarm und kein Ersatz für Hauptmodell oder Oval.",
        category: "verbessert",
        link: "?tab=live&sub=daten#aktivitaetsprognose",
      },
      {
        text: "In-App-Hinweis „Was ist neu“ im Footer und in der PWA-Aktualisierungsmeldung ergänzt; das Testfenster 2026-11 bis 2027-10 bleibt gesperrt.",
        category: "wichtig",
        link: "?tab=pruefung#aktivitaetspruefung",
      },
    ],
  },
];

function cleanOptionalString(raw: unknown): string | undefined {
  return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : undefined;
}

function normalizeNotes(raw: unknown): AppChangeNote[] | undefined {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : raw ? [raw] : [];
  const notes = list
    .map((item) => normalizeAppChangeNote(item))
    .filter((item): item is AppChangeNote => item !== null);
  return notes.length > 0 ? notes : undefined;
}

function normalizeEntries(raw: unknown): AppChangeEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: AppChangeEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const value = item as {
      version?: unknown;
      date?: unknown;
      build?: unknown;
      changes?: unknown;
      notes?: unknown;
    };
    if (typeof value.version !== "string" || value.version.trim() === "") continue;
    const notes = normalizeNotes(value.notes);
    const changes = Array.isArray(value.changes)
      ? value.changes
          .filter((change): change is string => typeof change === "string" && change.trim() !== "")
          .map((change) => change.trim())
      : [];
    const effectiveChanges =
      changes.length > 0 ? changes : (notes?.map((note) => note.text) ?? []);
    if (effectiveChanges.length === 0) continue;
    const date = cleanOptionalString(value.date);
    const build = cleanOptionalString(value.build);
    entries.push({
      version: value.version.trim(),
      ...(date ? { date } : {}),
      ...(build ? { build } : {}),
      changes: effectiveChanges,
      ...(notes ? { notes } : {}),
    });
  }
  return entries;
}

/** Generated entries from the deploy workflow (automatic version bumps). */
export const GENERATED_CHANGELOG: readonly AppChangeEntry[] = normalizeEntries(generatedRaw);

/** Structured notes for one entry; plain changes get inferred categories. */
export function appChangeNotesForEntry(entry: AppChangeEntry): AppChangeNote[] {
  if (entry.notes && entry.notes.length > 0) return entry.notes.map((note) => ({ ...note }));
  return entry.changes.map((text) => ({
    text,
    category: inferAppChangeCategory(text),
  }));
}

/**
 * Manual entries win over generated entries for the same version. Returns the note list for
 * a version or null when neither source has an entry.
 */
export function pickAppChanges(
  version: string,
  manual: readonly AppChangeEntry[],
  generated: readonly AppChangeEntry[],
): string[] | null {
  const key = version.trim();
  const manualEntry = manual.find((item) => item.version === key);
  if (manualEntry && manualEntry.changes.length > 0) return [...manualEntry.changes];
  const generatedEntry = generated.find((item) => item.version === key);
  if (generatedEntry && generatedEntry.changes.length > 0) return [...generatedEntry.changes];
  return null;
}

/** Structured notes for a version from manual or generated entries, or null when none exist. */
export function pickAppChangeNotes(
  version: string,
  manual: readonly AppChangeEntry[],
  generated: readonly AppChangeEntry[],
): AppChangeNote[] | null {
  const key = version.trim();
  const entry =
    manual.find((item) => item.version === key) ??
    generated.find((item) => item.version === key);
  if (!entry) return null;
  const notes = appChangeNotesForEntry(entry);
  return notes.length > 0 ? notes : null;
}

/** Changes of a given version from manual or generated notes, or null when none exist. */
export function appChangesForVersion(version: string): string[] | null {
  return pickAppChanges(version, APP_CHANGELOG, GENERATED_CHANGELOG);
}

/** Structured notes of a given version from manual or generated notes. */
export function appChangeNotesForVersion(version: string): AppChangeNote[] | null {
  return pickAppChangeNotes(version, APP_CHANGELOG, GENERATED_CHANGELOG);
}

function versionParts(version: string): number[] {
  const core = version.trim().split("-", 1)[0];
  const parts = core.split(".").map((part) => Number(part));
  return parts.length === 3 && parts.every(Number.isFinite) ? parts : [0, 0, 0];
}

function dateRank(entry: AppChangeEntry): number | null {
  if (!entry.date) return null;
  const ms = Date.parse(entry.date);
  return Number.isFinite(ms) ? ms : null;
}

/** Newest first: SemVer descending, then date descending. Manual wins for equal versions. */
export function appChangelogTimeline(
  manual: readonly AppChangeEntry[] = APP_CHANGELOG,
  generated: readonly AppChangeEntry[] = GENERATED_CHANGELOG,
): AppChangeEntry[] {
  const manualVersions = new Set(manual.map((entry) => entry.version.trim()));
  const merged: AppChangeEntry[] = [
    ...manual,
    ...generated.filter((entry) => !manualVersions.has(entry.version.trim())),
  ];
  return [...merged].sort((a, b) => {
    // Newest version first; date breaks ties when a legacy entry has no build metadata.
    const av = versionParts(a.version);
    const bv = versionParts(b.version);
    for (let i = 0; i < 3; i++) {
      if (av[i] !== bv[i]) return bv[i] - av[i];
    }
    const aDate = dateRank(a);
    const bDate = dateRank(b);
    if (aDate !== null && bDate !== null && aDate !== bDate) return bDate - aDate;
    if ((aDate === null) !== (bDate === null)) return aDate === null ? 1 : -1;
    return 0;
  });
}
