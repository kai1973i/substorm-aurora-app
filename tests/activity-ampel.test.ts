import { test } from "node:test";
import assert from "node:assert/strict";
import { activityAmpelView, compactActivityWatchFlag } from "../src/lib/activity-ampel.ts";
import { activityStageForH60Mean } from "../src/lib/activity-hint.ts";
import { ONSET_HISTORY_MINUTES } from "../src/lib/substorm-onset-features.ts";
import { ACTIVITY_HORIZONS, ACTIVITY_MODEL_NAMES } from "../src/lib/substorm-activity-models.ts";
import type {
  ActivityForecastStatus,
  ActivityForecastStatusKind,
} from "../src/lib/substorm-activity.ts";
import type { OnsetModelLoadState } from "../src/lib/substorm-onset.ts";

function predictions(h30Mean: number, h30Quantile: number, h60Mean: number, h60Quantile: number) {
  return {
    30: {
      tweedie15: { raw: 1, valueNt: h30Mean },
      quantile75_full: { raw: 1, valueNt: h30Quantile },
    },
    60: {
      tweedie15: { raw: 1, valueNt: h60Mean },
      quantile75_full: { raw: 1, valueNt: h60Quantile },
    },
  } as unknown as NonNullable<ActivityForecastStatus["predictions"]>;
}

function makeStatus(
  kind: ActivityForecastStatusKind,
  preds: ActivityForecastStatus["predictions"] = null,
  watchFlags: string[] = [],
): ActivityForecastStatus {
  return {
    status: kind,
    issueMs: kind === "ok" ? Date.parse("2026-12-27T05:00:00Z") : null,
    dataAgeMinutes: kind === "ok" ? 3 : null,
    headline: `Kopf-${kind}`,
    detail: `Detail-${kind}`,
    historyMinutes: ONSET_HISTORY_MINUTES,
    horizons: ACTIVITY_HORIZONS,
    modelNames: ACTIVITY_MODEL_NAMES,
    featureCount: 99,
    predictions: kind === "ok" ? preds : null,
    quality: null,
    watch: { level: watchFlags.length > 0 ? "watch" : "ok", flags: watchFlags },
    inputsContext: null,
    inputsText: "",
    modelNote: "",
    methodNote: "",
    source: "SOLAR-1",
    fallbackUsed: false,
  };
}

test("ampel shows four stages with thresholds and only the 30 min tile when ok", () => {
  const status = makeStatus("ok", predictions(34, 59.3, 42.9, 59.4));
  const view = activityAmpelView(status, "ready");
  assert.equal(view.showAmpel, true);
  assert.equal(view.showRetry, false);
  assert.equal(view.stage, "green");
  assert.equal(view.stageInfo?.label, "Niedrig");
  assert.equal(view.h60MeanNt, 42.9);
  assert.deepEqual(
    view.horizons.map((h) => [h.horizon, h.tweedie15Nt, h.quantile75FullNt]),
    [[30, 34, 59.3]],
  );
  assert.deepEqual(
    view.lamps.map((lamp) => [lamp.id, lamp.colorName, lamp.label, lamp.rangeLabel, lamp.active]),
    [
      ["green", "Grün", "Niedrig", "unter 200 nT", true],
      ["yellow", "Gelb", "Erhöht", "200 bis < 300 nT", false],
      ["orange", "Orange", "Hoch", "300 bis < 500 nT", false],
      ["red", "Rot", "Sehr hoch", "ab 500 nT", false],
    ],
  );
});

test("ampel switches the active lamp at the 200, 300 and 500 nT thresholds", () => {
  const cases: Array<[number, string]> = [
    [199.9, "green"],
    [200, "yellow"],
    [299.9, "yellow"],
    [300, "orange"],
    [499.9, "orange"],
    [500, "red"],
  ];
  for (const [h60Mean, expected] of cases) {
    const view = activityAmpelView(
      makeStatus("ok", predictions(10, 20, h60Mean, 25)),
      "ready",
    );
    assert.equal(view.stage, expected, `${h60Mean} nT`);
    assert.equal(view.showAmpel, true, `${h60Mean} nT`);
    assert.deepEqual(
      view.lamps.filter((lamp) => lamp.active).map((lamp) => lamp.id),
      [expected],
      `${h60Mean} nT`,
    );
  }
  assert.equal(activityStageForH60Mean(null), null);
});

test("non-ok states hide the ampel and only model errors with failed loading show retry", () => {
  const kinds: ActivityForecastStatusKind[] = [
    "loading",
    "model_error",
    "data_error",
    "stale",
    "incomplete",
  ];
  for (const kind of kinds) {
    for (const modelState of ["loading", "ready", "error"] as OnsetModelLoadState[]) {
      const view = activityAmpelView(makeStatus(kind), modelState);
      assert.equal(view.statusKind, kind);
      assert.equal(view.showAmpel, false, `${kind}/${modelState}`);
      assert.equal(view.stage, null, `${kind}/${modelState}`);
      assert.equal(view.h60MeanNt, null, `${kind}/${modelState}`);
      assert.deepEqual(view.horizons, [], `${kind}/${modelState}`);
      assert.equal(view.lamps.length, 4, `${kind}/${modelState}`);
      assert.equal(
        view.lamps.some((lamp) => lamp.active),
        false,
        `${kind}/${modelState}`,
      );
      assert.equal(
        view.showRetry,
        kind === "model_error" && modelState === "error",
        `${kind}/${modelState}`,
      );
    }
  }
});

test("quality watch flags stay visible on the ampel without hiding or changing it", () => {
  const aceFlag =
    "Backup-Quelle ACE aktiv: nicht mit SOLAR-1-Historie geprüft; die Live-Prüfung nutzt ACE als Proxy";
  const flags = ["IMF-Lücken gefüllt 17,5 %", aceFlag];
  const status = makeStatus("ok", predictions(34, 59.3, 242, 280), flags);
  const view = activityAmpelView(status, "ready");
  assert.equal(view.showAmpel, true);
  assert.equal(view.stage, "yellow");
  assert.equal(view.h60MeanNt, 242);
  // The compact ampel shortens only the long ACE flag; the detailed tile keeps the full text.
  assert.deepEqual(view.watchFlags, ["IMF-Lücken gefüllt 17,5 %", "Backup-Quelle ACE aktiv"]);
  assert.equal(compactActivityWatchFlag(aceFlag), "Backup-Quelle ACE aktiv");
  assert.equal(compactActivityWatchFlag(flags[0]), flags[0]);
  assert.equal(status.watch.flags[1], aceFlag);
  assert.equal(view.showRetry, false);

  const calm = activityAmpelView(makeStatus("ok", predictions(34, 59.3, 42.9, 59.4)), "ready");
  assert.deepEqual(calm.watchFlags, []);
});

test("ok status without predictions or with non-finite H=60 mean never shows an ampel", () => {
  for (const preds of [null, predictions(10, 20, Number.NaN, 25)]) {
    const view = activityAmpelView(makeStatus("ok", preds), "ready");
    assert.equal(view.showAmpel, false);
    assert.equal(view.stage, null);
    assert.equal(view.h60MeanNt, null);
    assert.equal(view.showRetry, false);
  }
});
