/**
 * Experimental four-stage activity scale for the shipped H=60 mean and optional local hints.
 *
 * Stages (H=60 mean, tweedie15 with hinge tail map): green < 200 nT, yellow 200 to < 300 nT,
 * orange 300 to < 500 nT, red >= 500 nT. No official alarm, no probability, no visibility
 * statement. The optional hint is off by default, uses no push service and no new dependency.
 * Once opted in, it triggers at most once per stage and episode from the chosen minimum stage
 * (default orange); a direct jump triggers only the highest stage. The episode ends when the
 * H=60 mean falls below 180 nT (hysteresis). Triggered state stays in memory and only works
 * while the page is open and visible: {"visible: false"} returns the state unchanged and never
 * triggers, so a hidden browser tab cannot fire a hint; when visible again, the current value
 * is evaluated.
 */
import type { ActivityForecastStatusKind } from "./substorm-activity.ts";

export type ActivityStageId = "green" | "yellow" | "orange" | "red";
export type ActivityHintStage = Exclude<ActivityStageId, "green">;

export const ACTIVITY_STAGE_IDS: readonly ActivityStageId[] = Object.freeze([
  "green",
  "yellow",
  "orange",
  "red",
]);

export const ACTIVITY_HINT_STAGES: readonly ActivityHintStage[] = Object.freeze([
  "yellow",
  "orange",
  "red",
]);

export const ACTIVITY_STAGE_THRESHOLDS_NT = Object.freeze({
  yellow: 200,
  orange: 300,
  red: 500,
});

export const ACTIVITY_HINT_THRESHOLD_NT = ACTIVITY_STAGE_THRESHOLDS_NT.yellow;
export const ACTIVITY_HINT_RELEASE_NT = 180;
export const ACTIVITY_HINT_DEFAULT_MIN_STAGE: ActivityHintStage = "orange";

export interface ActivityStageInfo {
  id: ActivityStageId;
  /** Colour name is always shown together with label and value. */
  colorName: string;
  label: string;
  rangeLabel: string;
}

export const ACTIVITY_STAGE_INFO: Readonly<Record<ActivityStageId, ActivityStageInfo>> =
  Object.freeze({
    green: { id: "green", colorName: "Grün", label: "Niedrig", rangeLabel: "unter 200 nT" },
    yellow: { id: "yellow", colorName: "Gelb", label: "Erhöht", rangeLabel: "200 bis < 300 nT" },
    orange: { id: "orange", colorName: "Orange", label: "Hoch", rangeLabel: "300 bis < 500 nT" },
    red: { id: "red", colorName: "Rot", label: "Sehr hoch", rangeLabel: "ab 500 nT" },
  });

export function isActivityHintStage(value: unknown): value is ActivityHintStage {
  return value === "yellow" || value === "orange" || value === "red";
}

export function normalizeActivityHintMinStage(value: unknown): ActivityHintStage {
  return isActivityHintStage(value) ? value : ACTIVITY_HINT_DEFAULT_MIN_STAGE;
}

/** Pure H=60-mean to stage mapping; thresholds are fixed for the experimental display. */
export function activityStageForH60Mean(meanNt: number | null | undefined): ActivityStageId | null {
  if (typeof meanNt !== "number" || !Number.isFinite(meanNt)) return null;
  if (meanNt >= ACTIVITY_STAGE_THRESHOLDS_NT.red) return "red";
  if (meanNt >= ACTIVITY_STAGE_THRESHOLDS_NT.orange) return "orange";
  if (meanNt >= ACTIVITY_STAGE_THRESHOLDS_NT.yellow) return "yellow";
  return "green";
}

export function activityHintThresholdNt(stage: ActivityHintStage): number {
  return ACTIVITY_STAGE_THRESHOLDS_NT[stage];
}

export interface ActivityHintSample {
  enabled: boolean;
  /** True only while the browser tab is visible (document.visibilityState === "visible"). */
  visible: boolean;
  minStage?: ActivityHintStage;
  status: ActivityForecastStatusKind | "idle";
  h60MeanNt: number | null;
  issueMs: number | null;
  nowMs: number;
}

export interface ActivityHintState {
  inEpisode: boolean;
  notified: boolean;
  triggeredAtMs: number | null;
  triggeredIssueMs: number | null;
  /** Latest (highest) stage triggered in this episode; also used for the banner. */
  triggeredStage: ActivityHintStage | null;
  /** H=60 mean at the moment the latest stage triggered. */
  triggeredValueNt: number | null;
  lastH60MeanNt: number | null;
}

export function createActivityHintState(): ActivityHintState {
  return {
    inEpisode: false,
    notified: false,
    triggeredAtMs: null,
    triggeredIssueMs: null,
    triggeredStage: null,
    triggeredValueNt: null,
    lastH60MeanNt: null,
  };
}

function isClearedState(state: ActivityHintState): boolean {
  return (
    !state.inEpisode &&
    !state.notified &&
    state.triggeredAtMs === null &&
    state.triggeredIssueMs === null &&
    state.triggeredStage === null &&
    state.triggeredValueNt === null
  );
}

/**
 * Pure step. Returns the same state object when nothing changes so a polling clock does
 * not cause re-renders or repeated hints.
 */
export function advanceActivityHint(
  state: ActivityHintState,
  sample: ActivityHintSample,
): { state: ActivityHintState; trigger: boolean } {
  if (!sample.enabled) {
    if (isClearedState(state) && state.lastH60MeanNt === null) {
      return { state, trigger: false };
    }
    return { state: createActivityHintState(), trigger: false };
  }
  // Hidden browser tab: neither trigger nor change the episode; re-evaluate once visible.
  if (!sample.visible) {
    return { state, trigger: false };
  }
  if (sample.status !== "ok" || sample.h60MeanNt === null || !Number.isFinite(sample.h60MeanNt)) {
    return { state, trigger: false };
  }
  const mean = sample.h60MeanNt;
  if (mean < ACTIVITY_HINT_RELEASE_NT) {
    if (isClearedState(state) && state.lastH60MeanNt === mean) {
      return { state, trigger: false };
    }
    return {
      state: { ...createActivityHintState(), lastH60MeanNt: mean },
      trigger: false,
    };
  }

  const minStage = normalizeActivityHintMinStage(sample.minStage);
  const minIndex = ACTIVITY_HINT_STAGES.indexOf(minStage);
  let current = state;

  // If the user raises the minimum above the already-triggered stage, drop that lower
  // hint and treat a qualifying current value as a fresh episode.
  if (
    current.triggeredStage !== null &&
    ACTIVITY_HINT_STAGES.indexOf(current.triggeredStage) < minIndex
  ) {
    current = createActivityHintState();
  }

  const currentStage = activityStageForH60Mean(mean);
  const hintStage: ActivityHintStage | null =
    currentStage === "green" || currentStage === null ? null : currentStage;
  const currentIndex = hintStage === null ? -1 : ACTIVITY_HINT_STAGES.indexOf(hintStage);
  const notifiedIndex =
    current.triggeredStage === null ? -1 : ACTIVITY_HINT_STAGES.indexOf(current.triggeredStage);

  if (hintStage !== null && currentIndex >= minIndex && currentIndex > notifiedIndex) {
    return {
      state: {
        inEpisode: true,
        notified: true,
        triggeredAtMs: sample.nowMs,
        triggeredIssueMs: sample.issueMs,
        triggeredStage: hintStage,
        triggeredValueNt: mean,
        lastH60MeanNt: mean,
      },
      trigger: true,
    };
  }

  if (current === state && current.lastH60MeanNt === mean) {
    return { state, trigger: false };
  }
  return {
    state: { ...current, lastH60MeanNt: mean },
    trigger: false,
  };
}

/** True while the optional local hint is actively shown for the current episode. */
export function activityHintVisible(state: ActivityHintState): boolean {
  return state.inEpisode && state.notified && state.triggeredStage !== null;
}
