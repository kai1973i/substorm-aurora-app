/**
 * Structured, linkable release notes shared by manual and generated changelog entries,
 * version.json and the PWA update notice. Pure helpers; no storage, no markup.
 */
export type AppChangeCategory = "neu" | "verbessert" | "behoben" | "wichtig";

export interface AppChangeNote {
  text: string;
  category: AppChangeCategory;
  /** Optional app-relative deep link, e.g. "?tab=live&sub=daten#aktivitaetsprognose". */
  link?: string;
}

export const APP_CHANGE_CATEGORIES: readonly AppChangeCategory[] = [
  "neu",
  "verbessert",
  "behoben",
  "wichtig",
];

export const APP_CHANGE_CATEGORY_LABELS: Record<AppChangeCategory, string> = {
  neu: "Neu",
  verbessert: "Verbessert",
  behoben: "Behoben",
  wichtig: "Wichtig",
};

export function isAppChangeCategory(value: unknown): value is AppChangeCategory {
  return typeof value === "string" && (APP_CHANGE_CATEGORIES as readonly string[]).includes(value);
}

export function inferAppChangeCategory(text: string): AppChangeCategory {
  const value = text.toLowerCase();
  if (/\b(breaking|sicherheit|gesperrt|testfenster|warnung|achtung|wichtig)\b/.test(value)) return "wichtig";
  if (/\b(fehler|korrigiert|behoben|behebt|repariert|fix)\b/.test(value)) return "behoben";
  if (/\b(neu|ergänzt|hinzugefügt|eingeführt|startet|verfügbar)\b/.test(value)) return "neu";
  return "verbessert";
}

/** Accepts a string or a {text, category?, link?} object; returns null for empty values. */
export function normalizeAppChangeNote(
  raw: unknown,
  fallbackCategory?: AppChangeCategory,
): AppChangeNote | null {
  if (typeof raw === "string") {
    const text = raw.trim();
    if (!text) return null;
    return { text, category: fallbackCategory ?? inferAppChangeCategory(text) };
  }
  if (!raw || typeof raw !== "object") return null;
  const value = raw as { text?: unknown; category?: unknown; link?: unknown };
  if (typeof value.text !== "string" || value.text.trim() === "") return null;
  const text = value.text.trim();
  const category = isAppChangeCategory(value.category)
    ? value.category
    : (fallbackCategory ?? inferAppChangeCategory(text));
  const link =
    typeof value.link === "string" && appLinkHref(value.link) !== null
      ? value.link.trim()
      : undefined;
  return { text, category, ...(link ? { link } : {}) };
}

/**
 * Resolves an app-relative link to a safe same-origin href under the Pages base path.
 * Rejects absolute, protocol and protocol-relative URLs; returns null when invalid.
 */
export function appLinkHref(
  link: string | undefined | null,
  basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "",
): string | null {
  if (typeof link !== "string") return null;
  const value = link.trim();
  if (value === "") return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith("//")) return null;
  if (!/^(?:\?|#|\/(?!\/))/.test(value)) return null;
  const base = basePath.replace(/\/+$/, "");
  if (value.startsWith("/")) return `${base}${value}` || "/";
  return `${base}/${value}` || value;
}

/** Suggests a deep link from scope and wording; undefined when no matching section is known. */
export function releaseNoteLink(text: string, scope = ""): string | undefined {
  const haystack = `${scope} ${text}`.toLowerCase();
  if (/verlauf/.test(haystack)) {
    return "?tab=live&sub=daten#aktivitaetsverlauf";
  }
  if (/aktivität|aktivitaets|activity|al\/ae|hinge|tail|prognose/.test(haystack)) {
    return "?tab=live&sub=daten#aktivitaetsprognose";
  }
  if (/prüf|pruef|validier|verifikation|omni|drift|wächter|waechter|watch/.test(haystack)) {
    return "?tab=pruefung#aktivitaetspruefung";
  }
  if (/version|changelog|versionsverlauf|hinweis/.test(haystack)) {
    return "#versionsverlauf";
  }
  return undefined;
}
