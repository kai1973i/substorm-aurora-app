import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ACTIVITY_HINT_DEFAULT_MIN_STAGE,
  ACTIVITY_HINT_RELEASE_NT,
  ACTIVITY_HINT_STAGES,
  ACTIVITY_HINT_THRESHOLD_NT,
  ACTIVITY_STAGE_IDS,
  ACTIVITY_STAGE_INFO,
  ACTIVITY_STAGE_THRESHOLDS_NT,
  activityHintThresholdNt,
  activityHintVisible,
  activityStageForH60Mean,
  advanceActivityHint,
  createActivityHintState,
  normalizeActivityHintMinStage,
  type ActivityHintSample,
  type ActivityHintState,
} from "../src/lib/activity-hint.ts";

function sample(overrides: Partial<ActivityHintSample> = {}): ActivityHintSample {
  return {
    enabled: true,
    visible: true,
    minStage: "orange",
    status: "ok",
    h60MeanNt: 100,
    issueMs: Date.parse("2026-12-27T10:00:00Z"),
    nowMs: Date.parse("2026-12-27T10:05:00Z"),
    ...overrides,
  };
}

test("four activity stages map H=60 means at 200, 300 and 500 nT", () => {
  assert.equal(ACTIVITY_HINT_THRESHOLD_NT, 200);
  assert.equal(ACTIVITY_HINT_RELEASE_NT, 180);
  assert.equal(ACTIVITY_HINT_DEFAULT_MIN_STAGE, "orange");
  assert.deepEqual(ACTIVITY_STAGE_THRESHOLDS_NT, { yellow: 200, orange: 300, red: 500 });
  assert.deepEqual(ACTIVITY_STAGE_IDS, ["green", "yellow", "orange", "red"]);
  assert.deepEqual(ACTIVITY_HINT_STAGES, ["yellow", "orange", "red"]);
  assert.deepEqual(
    ACTIVITY_STAGE_IDS.map((id) => [id, ACTIVITY_STAGE_INFO[id].colorName, ACTIVITY_STAGE_INFO[id].label]),
    [
      ["green", "Grün", "Niedrig"],
      ["yellow", "Gelb", "Erhöht"],
      ["orange", "Orange", "Hoch"],
      ["red", "Rot", "Sehr hoch"],
    ],
  );
  assert.equal(activityStageForH60Mean(null), null);
  assert.equal(activityStageForH60Mean(Number.NaN), null);
  assert.equal(activityStageForH60Mean(Number.POSITIVE_INFINITY), null);
  assert.equal(activityStageForH60Mean(-10), "green");
  assert.equal(activityStageForH60Mean(199.9), "green");
  assert.equal(activityStageForH60Mean(200), "yellow");
  assert.equal(activityStageForH60Mean(299.9), "yellow");
  assert.equal(activityStageForH60Mean(300), "orange");
  assert.equal(activityStageForH60Mean(499.9), "orange");
  assert.equal(activityStageForH60Mean(500), "red");
  assert.equal(activityHintThresholdNt("yellow"), 200);
  assert.equal(activityHintThresholdNt("orange"), 300);
  assert.equal(activityHintThresholdNt("red"), 500);
  assert.equal(normalizeActivityHintMinStage("yellow"), "yellow");
  assert.equal(normalizeActivityHintMinStage("orange"), "orange");
  assert.equal(normalizeActivityHintMinStage("red"), "red");
  for (const invalid of [undefined, null, "green", "blue", "", 300]) {
    assert.equal(normalizeActivityHintMinStage(invalid), "orange");
  }
});

test("activity hints are off by default, optional and have no effect when disabled", () => {
  const initial = createActivityHintState();
  const step = advanceActivityHint(initial, sample({ enabled: false, h60MeanNt: 600 }));
  assert.equal(step.trigger, false);
  assert.equal(step.state, initial);
  assert.equal(activityHintVisible(step.state), false);
});

test("default minimum stage orange triggers once per stage and episode", () => {
  let state = createActivityHintState();
  let step = advanceActivityHint(state, sample({ h60MeanNt: 250 }));
  assert.equal(step.trigger, false);
  assert.equal(activityHintVisible(step.state), false);
  state = step.state;

  step = advanceActivityHint(state, sample({ h60MeanNt: 299.9 }));
  assert.equal(step.trigger, false);
  assert.equal(activityHintVisible(step.state), false);
  state = step.state;

  step = advanceActivityHint(state, sample({ h60MeanNt: 300 }));
  assert.equal(step.trigger, true);
  assert.equal(step.state.inEpisode, true);
  assert.equal(step.state.notified, true);
  assert.equal(step.state.triggeredStage, "orange");
  assert.equal(step.state.triggeredValueNt, 300);
  assert.equal(step.state.triggeredAtMs, sample().nowMs);
  assert.equal(step.state.triggeredIssueMs, sample().issueMs);
  assert.equal(activityHintVisible(step.state), true);
  state = step.state;

  // Still orange: no repeated hint, trigger time stays at the first orange trigger.
  step = advanceActivityHint(state, sample({ h60MeanNt: 450, nowMs: sample().nowMs + 60_000 }));
  assert.equal(step.trigger, false);
  assert.equal(step.state.triggeredStage, "orange");
  assert.equal(step.state.triggeredAtMs, sample().nowMs);
  state = step.state;

  // Escalation to red triggers once.
  step = advanceActivityHint(state, sample({ h60MeanNt: 550, nowMs: sample().nowMs + 120_000 }));
  assert.equal(step.trigger, true);
  assert.equal(step.state.triggeredStage, "red");
  assert.equal(step.state.triggeredValueNt, 550);
  assert.equal(step.state.triggeredAtMs, sample().nowMs + 120_000);
  state = step.state;

  // Falling back to orange does not trigger the orange stage again in this episode.
  step = advanceActivityHint(state, sample({ h60MeanNt: 490, nowMs: sample().nowMs + 180_000 }));
  assert.equal(step.trigger, false);
  assert.equal(step.state.inEpisode, true);
  assert.equal(step.state.triggeredStage, "red");
  state = step.state;

  // Below release threshold ends the episode.
  step = advanceActivityHint(state, sample({ h60MeanNt: 179.9, nowMs: sample().nowMs + 240_000 }));
  assert.equal(step.trigger, false);
  assert.equal(step.state.inEpisode, false);
  assert.equal(step.state.notified, false);
  assert.equal(step.state.triggeredStage, null);
  assert.equal(step.state.triggeredValueNt, null);
  assert.equal(activityHintVisible(step.state), false);
  state = step.state;

  // Yellow alone does not trigger at minimum orange.
  step = advanceActivityHint(state, sample({ h60MeanNt: 220, nowMs: sample().nowMs + 600_000 }));
  assert.equal(step.trigger, false);
  assert.equal(activityHintVisible(step.state), false);
  state = step.state;

  // A new episode later triggers orange again.
  step = advanceActivityHint(state, sample({ h60MeanNt: 310, nowMs: sample().nowMs + 660_000 }));
  assert.equal(step.trigger, true);
  assert.equal(step.state.triggeredStage, "orange");
});

test("minimum yellow escalates yellow, orange and red at most once per stage and episode", () => {
  let state = createActivityHintState();
  let step = advanceActivityHint(state, sample({ minStage: "yellow", h60MeanNt: 199.9 }));
  assert.equal(step.trigger, false);
  state = step.state;

  step = advanceActivityHint(state, sample({ minStage: "yellow", h60MeanNt: 200 }));
  assert.equal(step.trigger, true);
  assert.equal(step.state.triggeredStage, "yellow");
  state = step.state;

  step = advanceActivityHint(state, sample({ minStage: "yellow", h60MeanNt: 260 }));
  assert.equal(step.trigger, false);
  state = step.state;

  step = advanceActivityHint(state, sample({ minStage: "yellow", h60MeanNt: 300 }));
  assert.equal(step.trigger, true);
  assert.equal(step.state.triggeredStage, "orange");
  state = step.state;

  step = advanceActivityHint(state, sample({ minStage: "yellow", h60MeanNt: 450 }));
  assert.equal(step.trigger, false);
  state = step.state;

  step = advanceActivityHint(state, sample({ minStage: "yellow", h60MeanNt: 500 }));
  assert.equal(step.trigger, true);
  assert.equal(step.state.triggeredStage, "red");
  state = step.state;

  // Hysteresis: 190 nT keeps the episode active, 320 nT does not repeat orange.
  step = advanceActivityHint(state, sample({ minStage: "yellow", h60MeanNt: 190 }));
  assert.equal(step.trigger, false);
  assert.equal(step.state.inEpisode, true);
  state = step.state;
  step = advanceActivityHint(state, sample({ minStage: "yellow", h60MeanNt: 320 }));
  assert.equal(step.trigger, false);
  state = step.state;

  step = advanceActivityHint(state, sample({ minStage: "yellow", h60MeanNt: 179.9 }));
  assert.equal(step.state.inEpisode, false);
  state = step.state;

  step = advanceActivityHint(state, sample({ minStage: "yellow", h60MeanNt: 210 }));
  assert.equal(step.trigger, true);
  assert.equal(step.state.triggeredStage, "yellow");
});

test("a direct jump triggers only the highest reached stage", () => {
  const step = advanceActivityHint(
    createActivityHintState(),
    sample({ minStage: "yellow", h60MeanNt: 650 }),
  );
  assert.equal(step.trigger, true);
  assert.equal(step.state.triggeredStage, "red");
  assert.equal(step.state.triggeredValueNt, 650);
  assert.equal(step.state.triggeredAtMs, sample().nowMs);
});

test("minimum red ignores lower stages and keeps the red episode until below 180 nT", () => {
  let state = createActivityHintState();
  let step = advanceActivityHint(state, sample({ minStage: "red", h60MeanNt: 499.9 }));
  assert.equal(step.trigger, false);
  state = step.state;

  step = advanceActivityHint(state, sample({ minStage: "red", h60MeanNt: 500 }));
  assert.equal(step.trigger, true);
  assert.equal(step.state.triggeredStage, "red");
  state = step.state;

  step = advanceActivityHint(state, sample({ minStage: "red", h60MeanNt: 300 }));
  assert.equal(step.trigger, false);
  assert.equal(step.state.inEpisode, true);
  assert.equal(step.state.triggeredStage, "red");
  state = step.state;

  step = advanceActivityHint(state, sample({ minStage: "red", h60MeanNt: 179.9 }));
  assert.equal(step.state.inEpisode, false);
  assert.equal(step.state.triggeredStage, null);
});

test("raising the minimum stage clears a lower active hint", () => {
  let state: ActivityHintState = createActivityHintState();
  let step = advanceActivityHint(state, sample({ minStage: "yellow", h60MeanNt: 220 }));
  assert.equal(step.trigger, true);
  assert.equal(step.state.triggeredStage, "yellow");
  state = step.state;

  step = advanceActivityHint(state, sample({ minStage: "orange", h60MeanNt: 250 }));
  assert.equal(step.trigger, false);
  assert.equal(step.state.inEpisode, false);
  assert.equal(step.state.triggeredStage, null);
  state = step.state;

  step = advanceActivityHint(state, sample({ minStage: "orange", h60MeanNt: 320 }));
  assert.equal(step.trigger, true);
  assert.equal(step.state.triggeredStage, "orange");
  state = step.state;

  step = advanceActivityHint(state, sample({ minStage: "red", h60MeanNt: 330 }));
  assert.equal(step.trigger, false);
  assert.equal(step.state.inEpisode, false);
  assert.equal(step.state.triggeredStage, null);
  state = step.state;

  step = advanceActivityHint(state, sample({ minStage: "red", h60MeanNt: 550 }));
  assert.equal(step.trigger, true);
  assert.equal(step.state.triggeredStage, "red");
});

test("activity hint never triggers while the browser tab is hidden and catches up when visible", () => {
  const initial = createActivityHintState();
  const hidden = advanceActivityHint(initial, sample({ visible: false, h60MeanNt: 600 }));
  assert.equal(hidden.trigger, false);
  assert.equal(hidden.state, initial);
  // Repeated hidden updates with any value still neither trigger nor change the episode.
  for (const h60MeanNt of [600, 320, 100, null]) {
    const step = advanceActivityHint(initial, sample({ visible: false, h60MeanNt }));
    assert.equal(step.trigger, false);
    assert.equal(step.state, initial);
  }
  // A visible sample with the same value then triggers and catches up.
  const visible = advanceActivityHint(initial, sample({ visible: true, h60MeanNt: 600 }));
  assert.equal(visible.trigger, true);
  assert.equal(visible.state.triggeredStage, "red");
  assert.equal(visible.state.triggeredValueNt, 600);

  // An active episode stays untouched while hidden, even if the value drops below release.
  const active = advanceActivityHint(initial, sample({ visible: true, h60MeanNt: 320 })).state;
  for (const h60MeanNt of [600, 100]) {
    const step = advanceActivityHint(active, sample({ visible: false, h60MeanNt }));
    assert.equal(step.trigger, false);
    assert.equal(step.state, active);
  }

  // Disabling still clears the in-memory state while hidden.
  const disabled = advanceActivityHint(active, sample({ enabled: false, visible: false }));
  assert.equal(disabled.trigger, false);
  assert.equal(disabled.state.inEpisode, false);
  assert.equal(disabled.state.triggeredStage, null);
});

test("page passes browser-tab visibility into activity hints and re-evaluates on visibilitychange", () => {
  const page = readFileSync(new URL("../src/app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /setTabVisible\(document\.visibilityState === "visible"\)/);
  assert.match(page, /document\.addEventListener\("visibilitychange", update\)/);
  assert.match(page, /visible: tabVisible && document\.visibilityState === "visible"/);
  assert.match(page, /tabVisible,\s*activityHintMinStage,/);
});

test("activity hint ignores non-ok status and resets in-memory state when disabled", () => {
  const state = createActivityHintState();
  for (const status of ["loading", "model_error", "data_error", "stale", "incomplete"] as const) {
    const step = advanceActivityHint(state, sample({ status, h60MeanNt: 500 }));
    assert.equal(step.trigger, false);
    assert.equal(step.state, state);
  }
  const active: ActivityHintState = {
    inEpisode: true,
    notified: true,
    triggeredAtMs: 1,
    triggeredIssueMs: 2,
    triggeredStage: "orange",
    triggeredValueNt: 320,
    lastH60MeanNt: 320,
  };
  const disabled = advanceActivityHint(active, sample({ enabled: false }));
  assert.equal(disabled.state.inEpisode, false);
  assert.equal(disabled.state.triggeredAtMs, null);
  assert.equal(disabled.state.triggeredStage, null);
  assert.equal(disabled.state.triggeredValueNt, null);
});
