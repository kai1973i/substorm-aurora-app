/**
 * Pure view model for the compact activity ampel in the overview.
 *
 * Maps the externally managed status to the visible ampel state: four stages with
 * thresholds (green < 200, yellow < 300, orange < 500, red >= 500 nT H=60 mean), the
 * 30 min values and the retry condition. No alarm, no probability, no visibility
 * statement. The experimental marking stays until the live check is complete.
 */
import type { ActivityForecastStatus } from "./substorm-activity.ts";
import type { OnsetModelLoadState } from "./substorm-onset.ts";
import { ACTIVITY_HORIZONS } from "./substorm-activity-models.ts";
import {
  ACTIVITY_STAGE_IDS,
  ACTIVITY_STAGE_INFO,
  activityStageForH60Mean,
  type ActivityStageId,
  type ActivityStageInfo,
} from "./activity-hint.ts";

export interface ActivityAmpelHorizon {
  horizon: 30 | 60;
  tweedie15Nt: number;
  quantile75FullNt: number;
}

export interface ActivityAmpelLamp {
  id: ActivityStageId;
  colorName: string;
  label: string;
  rangeLabel: string;
  active: boolean;
}

/** Shorten long watch flags for the compact ampel; the detailed tile keeps the full text. */
export function compactActivityWatchFlag(flag: string): string {
  if (flag.startsWith("Backup-Quelle ACE aktiv")) return "Backup-Quelle ACE aktiv";
  return flag;
}

export interface ActivityAmpelView {
  statusKind: ActivityForecastStatus["status"];
  showAmpel: boolean;
  stage: ActivityStageId | null;
  stageInfo: ActivityStageInfo | null;
  h60MeanNt: number | null;
  horizons: ActivityAmpelHorizon[];
  lamps: ActivityAmpelLamp[];
  /** Quality and drift watch hints; they never hide or change the ampel. */
  watchFlags: string[];
  /** Retry button appears only when the model failed to load. */
  showRetry: boolean;
}

export function activityAmpelView(
  status: ActivityForecastStatus,
  modelState: OnsetModelLoadState,
): ActivityAmpelView {
  const predictions = status.status === "ok" ? status.predictions : null;
  const h60MeanNt =
    predictions !== null && Number.isFinite(predictions[60].tweedie15.valueNt)
      ? predictions[60].tweedie15.valueNt
      : null;
  const stage = activityStageForH60Mean(h60MeanNt);
  const stageInfo = stage ? ACTIVITY_STAGE_INFO[stage] : null;
  const lamps: ActivityAmpelLamp[] = ACTIVITY_STAGE_IDS.map((id) => ({
    id,
    colorName: ACTIVITY_STAGE_INFO[id].colorName,
    label: ACTIVITY_STAGE_INFO[id].label,
    rangeLabel: ACTIVITY_STAGE_INFO[id].rangeLabel,
    active: id === stage,
  }));
  // The compact ampel shows only the 30 min tile; H=60 appears once as the stage value above.
  const horizons: ActivityAmpelHorizon[] =
    predictions !== null
      ? ACTIVITY_HORIZONS.filter((horizon) => horizon === 30).map((horizon) => ({
          horizon,
          tweedie15Nt: predictions[horizon].tweedie15.valueNt,
          quantile75FullNt: predictions[horizon].quantile75_full.valueNt,
        }))
      : [];
  return {
    statusKind: status.status,
    showAmpel: predictions !== null && stage !== null && h60MeanNt !== null,
    stage,
    stageInfo,
    h60MeanNt,
    horizons,
    lamps,
    watchFlags: status.watch.flags.map(compactActivityWatchFlag),
    showRetry: status.status === "model_error" && modelState === "error",
  };
}
