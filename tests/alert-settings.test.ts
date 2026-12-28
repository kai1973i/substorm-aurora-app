import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALERT_STORAGE_KEY,
  ALERT_THRESHOLD_DEFAULT,
  ALERT_THRESHOLD_VALUES,
  DEFAULT_ALERT_SETTINGS,
  normalizeAlertThreshold,
  parseAlertSettings,
  serializeAlertSettings,
} from "../src/lib/alert-settings.ts";

test("alert settings use a versioned key and safe defaults", () => {
  assert.equal(ALERT_STORAGE_KEY, "substorm-alert-v1");
  assert.deepEqual(DEFAULT_ALERT_SETTINGS, {
    observerAlert: false,
    bzPreWarning: false,
    systemNotify: false,
    activityHint: false,
    activityHintMinStage: "orange",
    showLocalTime: false,
    threshold: 0.5,
  });
  assert.deepEqual(parseAlertSettings(null), DEFAULT_ALERT_SETTINGS);
  assert.deepEqual(parseAlertSettings(""), DEFAULT_ALERT_SETTINGS);
  assert.deepEqual(parseAlertSettings("{broken"), DEFAULT_ALERT_SETTINGS);
  assert.deepEqual(parseAlertSettings("[]"), DEFAULT_ALERT_SETTINGS);
  assert.deepEqual(parseAlertSettings("null"), DEFAULT_ALERT_SETTINGS);
});

test("alert settings accept only real booleans, known thresholds and known hint stages", () => {
  assert.deepEqual(
    parseAlertSettings(
      JSON.stringify({
        observerAlert: 1,
        bzPreWarning: "true",
        systemNotify: true,
        showLocalTime: true,
        threshold: 0.4,
      }),
    ),
    {
      observerAlert: false,
      bzPreWarning: false,
      systemNotify: true,
      activityHint: false,
      activityHintMinStage: "orange",
      showLocalTime: true,
      threshold: 0.4,
    },
  );
  assert.equal(parseAlertSettings(JSON.stringify({ activityHint: true })).activityHint, true);
  assert.equal(parseAlertSettings(JSON.stringify({ activityHint: "true" })).activityHint, false);
  assert.equal(parseAlertSettings(JSON.stringify({ showLocalTime: true })).showLocalTime, true);
  assert.equal(parseAlertSettings(JSON.stringify({ showLocalTime: "true" })).showLocalTime, false);
  assert.equal(parseAlertSettings(JSON.stringify({ showLocalTime: 1 })).showLocalTime, false);
  for (const stage of ["yellow", "orange", "red"] as const) {
    assert.equal(parseAlertSettings(JSON.stringify({ activityHintMinStage: stage })).activityHintMinStage, stage);
  }
  for (const invalid of [undefined, null, "green", "blue", "300", 300]) {
    assert.equal(
      parseAlertSettings(JSON.stringify({ activityHintMinStage: invalid })).activityHintMinStage,
      "orange",
    );
  }
  // Older stored settings without the field keep the safe default (minimum orange).
  assert.equal(
    parseAlertSettings(JSON.stringify({ activityHint: true })).activityHintMinStage,
    "orange",
  );
  for (const threshold of ALERT_THRESHOLD_VALUES) {
    assert.equal(normalizeAlertThreshold(threshold), threshold);
  }
  for (const invalid of [undefined, null, "0.3", Number.NaN, 0.25, 0.7, -1, 2]) {
    assert.equal(normalizeAlertThreshold(invalid), ALERT_THRESHOLD_DEFAULT);
  }
  assert.equal(normalizeAlertThreshold(0.30000000000000004), 0.3);
  assert.deepEqual(
    parseAlertSettings(JSON.stringify({ observerAlert: true, threshold: 0.25 })),
    { ...DEFAULT_ALERT_SETTINGS, observerAlert: true },
  );
});

test("alert settings serialize normalized JSON and round-trip", () => {
  const saved = {
    observerAlert: true,
    bzPreWarning: true,
    systemNotify: true,
    activityHint: true,
    activityHintMinStage: "yellow" as const,
    showLocalTime: true,
    threshold: 0.2,
  };
  assert.equal(
    serializeAlertSettings(saved),
    JSON.stringify({
      observerAlert: true,
      bzPreWarning: true,
      systemNotify: true,
      activityHint: true,
      activityHintMinStage: "yellow",
      showLocalTime: true,
      threshold: 0.2,
    }),
  );
  assert.deepEqual(parseAlertSettings(serializeAlertSettings(saved)), saved);
  assert.deepEqual(
    parseAlertSettings(serializeAlertSettings({ ...DEFAULT_ALERT_SETTINGS, threshold: 0.55 })),
    DEFAULT_ALERT_SETTINGS,
  );
  assert.deepEqual(
    parseAlertSettings(
      serializeAlertSettings({
        ...saved,
        activityHintMinStage: "invalid" as unknown as "red",
      }),
    ),
    { ...saved, activityHintMinStage: "orange" },
  );
});
