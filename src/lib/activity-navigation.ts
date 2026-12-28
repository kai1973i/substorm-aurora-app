/**
 * Pure routing helpers for activity deep links. The compact ampel lives in the overview,
 * the detailed activity tile in "Daten & Modelle". Anchors inside the detailed tile
 * (prediction card, history/verification) belong to the "daten" sub tab.
 */
export const ACTIVITY_ANCHORS = ["aktivitaetsprognose", "aktivitaetsverlauf"] as const;
export type ActivityAnchor = (typeof ACTIVITY_ANCHORS)[number];
export const ONSET_ANCHORS = ["zweites-modell"] as const;
export type OnsetAnchor = (typeof ONSET_ANCHORS)[number];

/** Hash without leading "#", percent-decoded; invalid escapes fall back to the raw text. */
export function normalizeActivityHash(hash: string): string {
  const stripped = hash.replace(/^#/, "");
  try {
    return decodeURIComponent(stripped);
  } catch {
    return stripped;
  }
}

export function isActivityAnchorHash(hash: string): boolean {
  const value = normalizeActivityHash(hash);
  return (ACTIVITY_ANCHORS as readonly string[]).includes(value);
}

export function isOnsetAnchorHash(hash: string): boolean {
  const value = normalizeActivityHash(hash);
  return (ONSET_ANCHORS as readonly string[]).includes(value);
}

/**
 * Sub tab for the first render from query and hash. Activity anchors win over a stale
 * "sub" parameter, so old overview links still land on the detailed tile.
 */
export function resolveLiveSubTabFromLink(input: {
  tab: string | null;
  sub: string | null;
  hash: string;
  liveSubTabs: readonly string[];
}): string | null {
  if (
    (isActivityAnchorHash(input.hash) || isOnsetAnchorHash(input.hash)) &&
    (input.tab === null || input.tab === "live")
  ) {
    return "daten";
  }
  if (input.sub !== null && input.liveSubTabs.includes(input.sub)) return input.sub;
  return null;
}

/** A hash change to an activity anchor switches to the live tab and the detailed tile. */
export function activityHashChangeTarget(hash: string): { tab: "live"; sub: "daten" } | null {
  return isActivityAnchorHash(hash) ? { tab: "live", sub: "daten" } : null;
}

/** A hash change to the second model switches to details and opens it. */
export function onsetHashChangeTarget(hash: string): { tab: "live"; sub: "daten" } | null {
  return isOnsetAnchorHash(hash) ? { tab: "live", sub: "daten" } : null;
}
