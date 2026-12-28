import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  ONSET_FEATURE_COLUMNS,
  type OnsetRawRow,
} from "../src/lib/substorm-onset-features.ts";
import {
  ONSET_MAX_DATA_AGE_MINUTES,
  type OnsetLiveData,
} from "../src/lib/substorm-onset.ts";
import {
  ACTIVITY_HORIZONS,
  ACTIVITY_MODEL_NAMES,
  parseActivityManifest,
  parseActivityModelBundle,
  predictActivityModels,
  type ActivityModelSet,
  type ActivityPrediction,
} from "../src/lib/substorm-activity-models.ts";
import {
  buildActivityForecastStatus,
  type ActivityForecastStatus,
} from "../src/lib/substorm-activity.ts";

const MODEL_DIR = new URL("../public/models/activity/", import.meta.url);
const manifestText = readFileSync(new URL("live_models.json", MODEL_DIR), "utf8");
const manifest = JSON.parse(manifestText) as {
  schema: string;
  experimental: boolean;
  model_names: string[];
  horizons_minutes: number[];
  feature_columns: string[];
  target: string;
  test_window: {
    start: string;
    end_exclusive: string;
    status: string;
    evaluated: boolean;
  };
  evaluation: {
    top_decile_threshold_train_p90_nt: number;
    top_1pct_threshold_train_p99_nt: number;
    validation_2025: { rows: number; period_utc: string[] };
    calibration_window: { rows: number; period_utc: string[]; note?: string };
    live_domain?: any;
    models: Record<string, Record<string, any>>;
  };
  tail_map?: any;
  models: Record<string, any>;
  files: Array<{
    path: string;
    bytes: number;
    sha256: string;
    horizon_minutes: number;
    model_name: string;
  }>;
};
const fileTexts = new Map<string, string>(
  manifest.files.map((entry) => [
    entry.path,
    readFileSync(new URL(entry.path, MODEL_DIR), "utf8"),
  ]),
);
const models: ActivityModelSet = parseActivityModelBundle(manifestText, fileTexts);

const onsetFixture = JSON.parse(
  readFileSync(new URL("./fixtures/substormOnsetGolden.json", import.meta.url), "utf8"),
) as {
  featureColumns: string[];
  liveCase: {
    issueMs: number;
    rangeEndMs: number;
    rawRows: Array<Record<string, number | null>>;
    features: number[];
  };
  vxGoldenCase: {
    issueMs: number;
    rangeEndMs: number;
    rawRows: Array<Record<string, number | null>>;
    fallbackFeatures: number[];
  };
};
const golden = JSON.parse(
  readFileSync(new URL("./fixtures/activityHorizonGolden.json", import.meta.url), "utf8"),
) as {
  cases: Record<
    string,
    Record<string, Record<string, { raw: number; value_nt: number }>>
  >;
};

function finiteOrNaN(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : Number.NaN;
}

function rawRowsFromGolden(
  rows: Array<Record<string, number | null>>,
  useVxGse: boolean,
): OnsetRawRow[] {
  return rows.map((row) => {
    const speed = finiteOrNaN(row.speed);
    const density = finiteOrNaN(row.density);
    const vxGse = finiteOrNaN(row.vx_gse);
    return {
      tMs: row.tMs as number,
      bt: finiteOrNaN(row.bt),
      bx_gsm: finiteOrNaN(row.bx_gsm),
      by_gsm: finiteOrNaN(row.by_gsm),
      bz_gsm: finiteOrNaN(row.bz_gsm),
      speed,
      density,
      temperature: finiteOrNaN(row.temperature),
      vx: useVxGse && Number.isFinite(vxGse) ? vxGse : Number.isFinite(speed) ? -speed : Number.NaN,
      pressure:
        Number.isFinite(density) && Number.isFinite(speed)
          ? 2.0e-6 * density * speed * speed
          : Number.NaN,
    };
  });
}

function liveData(
  rows: Array<Record<string, number | null>>,
  rangeEndMs: number,
  useVxGse = true,
): OnsetLiveData {
  return {
    source: "SOLAR1",
    fallbackUsed: false,
    rawRows: rawRowsFromGolden(rows, useVxGse),
    referenceMs: rangeEndMs,
    ignoredForbiddenRows: 0,
  };
}

function assertPredictionAgainstGolden(
  status: ActivityForecastStatus,
  caseKey: "live" | "fallback",
  label: string,
): void {
  assert.ok(status.predictions, `${label}: predictions missing`);
  for (const horizon of ACTIVITY_HORIZONS) {
    for (const model of ACTIVITY_MODEL_NAMES) {
      const got: ActivityPrediction = status.predictions![horizon][model];
      const expected = golden.cases[String(horizon)][model][caseKey];
      const rawTolerance = 5e-3 + 1e-5 * Math.abs(expected.raw);
      const valueTolerance = 5e-3 + 1e-5 * Math.abs(expected.value_nt);
      assert.ok(
        Math.abs(got.raw - expected.raw) <= rawTolerance,
        `${label} ${model}/h${horizon} raw: ${got.raw} vs ${expected.raw}`,
      );
      assert.ok(
        Math.abs(got.valueNt - expected.value_nt) <= valueTolerance,
        `${label} ${model}/h${horizon} nT: ${got.valueNt} vs ${expected.value_nt}`,
      );
    }
  }
}

test("activity manifest and four boosters match the 99-feature contract and locked test", () => {
  assert.equal(manifest.schema, "activity_horizon_live_models_v2");
  assert.equal(manifest.experimental, true);
  assert.deepEqual([...manifest.feature_columns], [...ONSET_FEATURE_COLUMNS]);
  assert.deepEqual([...manifest.model_names].sort(), [...ACTIVITY_MODEL_NAMES].sort());
  assert.deepEqual([...manifest.horizons_minutes].sort((a, b) => a - b), [30, 60]);
  assert.equal(manifest.models.baseline_log1p, undefined);
  assert.equal(manifest.target, "al_abs_5m at t+H = max(0, -mean(AL over [t+H, t+H+5 min)))");
  assert.deepEqual(manifest.test_window, {
    start: "2026-11-01T00:00:00Z",
    end_exclusive: "2027-11-01T00:00:00Z",
    status: "locked",
    evaluated: false,
  });
  assert.equal(manifest.evaluation.validation_2025.rows, 87_516);
  assert.equal(manifest.evaluation.calibration_window.rows, 105_084);
  assert.deepEqual(parseActivityManifest(manifestText).feature_columns, [...ONSET_FEATURE_COLUMNS]);

  // Shipped tail map applies only to H=60 tweedie15: monotone upper hinge, no zero clipping.
  assert.deepEqual(manifest.tail_map, {
    horizon_minutes: 60,
    model_name: "tweedie15",
    formula: "p_cal = p_tweedie15 + beta * max(0, p_tweedie15 - threshold_nt)",
    threshold_nt: 200,
    beta: 0.78256757,
    target_top_decile_bias_fraction: -0.08,
    calibration_period_utc: ["2025-11-01T00:00:00Z", "2026-10-31T20:55:00Z"],
    monotone: true,
    zero_clipped_rows: 0,
  });
  assert.equal(manifest.evaluation.models.tweedie15["60"].calibration_window.bias_fraction, 0.1693);
  assert.equal(manifest.evaluation.models.tweedie15["60"].calibration_window.top_decile_bias_fraction, -0.08);
  assert.equal(manifest.evaluation.models.tweedie15["60"].validation_2025.bias_fraction, 0.2264);
  assert.equal(manifest.evaluation.models.tweedie15["60"].validation_2025.top_decile_bias_fraction, -0.0148);
  assert.equal(manifest.evaluation.models.tweedie15["30"].calibration_window.bias_fraction, 0.0035);
  assert.equal(manifest.evaluation.models.quantile75_full["60"].calibration_window.bias_fraction, 0.3017);

  // Live-domain check is shipped as a checked, development-only summary.
  const liveDomain = manifest.evaluation.live_domain;
  assert.equal(liveDomain.status, "checked");
  assert.equal(liveDomain.verdict, "passed_with_limitations");
  assert.deepEqual(liveDomain.period_utc, ["2025-01-01T00:00:00Z", "2026-10-31T20:55:00Z"]);
  assert.equal(liveDomain.rows_evaluated, 192_578);
  assert.equal(liveDomain.coverage_gate_pass_fraction, 0.999886);
  assert.equal(liveDomain.feature_corr_median, 0.8834);
  assert.equal(liveDomain.raw_coverage_120_mean, 0.7641);
  assert.deepEqual(Object.keys(liveDomain.models).sort(), [
    "h30_quantile75_full",
    "h30_tweedie15",
    "h60_quantile75_full",
    "h60_tweedie15",
    "h60_tweedie15_tail_hinge_200",
  ]);
  assert.equal(liveDomain.models.h60_tweedie15.live.bias_fraction, -0.0627);
  assert.equal(liveDomain.models.h60_tweedie15.live.top_decile_bias_fraction, -0.3247);
  assert.equal(liveDomain.models.h60_tweedie15_tail_hinge_200.live.bias_fraction, 0.1061);
  assert.equal(liveDomain.models.h60_tweedie15_tail_hinge_200.live.top_decile_bias_fraction, -0.1026);

  for (const horizon of ACTIVITY_HORIZONS) {
    for (const model of ACTIVITY_MODEL_NAMES) {
      const booster = models.boosters[horizon][model];
      assert.deepEqual(booster.featureNames, [...ONSET_FEATURE_COLUMNS]);
      assert.ok(booster.trees.length > 250, `${model}/h${horizon} trees`);
      assert.equal(
        booster.trees.length,
        manifest.models[model].horizons[String(horizon)].best_iteration,
      );
      assert.ok(manifest.evaluation.models[model][String(horizon)].validation_2025);
      assert.ok(manifest.evaluation.models[model][String(horizon)].calibration_window);
    }
  }

  // Four model files: sizes and SHA-256 are pinned; no baseline; tail map only as manifest metadata.
  assert.equal(manifest.files.length, 4);
  let totalBytes = 0;
  for (const entry of manifest.files) {
    const data = readFileSync(new URL(entry.path, MODEL_DIR));
    assert.equal(data.length, entry.bytes, `${entry.path} bytes`);
    assert.equal(
      createHash("sha256").update(data).digest("hex"),
      entry.sha256,
      `${entry.path} sha256`,
    );
    totalBytes += data.length;
  }
  assert.ok(totalBytes > 7_500_000 && totalBytes < 8_500_000, `total model bytes ${totalBytes}`);

  // Aggregated metadata only: no local paths or raw labels in the public manifest.
  assert.doesNotMatch(manifestText, /\/workspace|\/tmp\/|files_fingerprint|time_tag|rawRows/);
  assert.ok(manifestText.length < 50_000);
});

test("Python and JS parity: raw margins, links, H=60 tail map and values in nT", () => {
  for (const [caseKey, features] of [
    ["live", onsetFixture.liveCase.features],
    ["fallback", onsetFixture.vxGoldenCase.fallbackFeatures],
  ] as const) {
    const prediction = predictActivityModels(models, features);
    for (const horizon of ACTIVITY_HORIZONS) {
      for (const model of ACTIVITY_MODEL_NAMES) {
        const got = prediction[horizon][model];
        const expected = golden.cases[String(horizon)][model][caseKey];
        assert.ok(
          Math.abs(got.raw - expected.raw) <= 5e-3 + 1e-5 * Math.abs(expected.raw),
          `${caseKey} ${model}/h${horizon} raw: ${got.raw} vs ${expected.raw}`,
        );
        assert.ok(
          Math.abs(got.valueNt - expected.value_nt) <= 5e-3 + 1e-5 * Math.abs(expected.value_nt),
          `${caseKey} ${model}/h${horizon} nT: ${got.valueNt} vs ${expected.value_nt}`,
        );
        if (model === "tweedie15") {
          const linked = Math.max(0, Math.exp(got.raw));
          let expectedValue = linked;
          if (horizon === 60) {
            expectedValue = Math.max(
              0,
              linked +
                manifest.tail_map.beta * Math.max(0, linked - manifest.tail_map.threshold_nt),
            );
          }
          assert.ok(
            Math.abs(got.valueNt - expectedValue) < 1e-9,
            horizon === 60
              ? "H=60 Tweedie must be exp + clamp, then monotone hinge tail map"
              : "H=30 Tweedie link must be exp and clamp at 0, with no tail map",
          );
          assert.ok(got.valueNt > 0, "Tweedie mean must be positive for the golden case");
        } else {
          assert.equal(got.valueNt, Math.max(0, got.raw), "quantile link must be identity + clamp");
        }
      }
    }
  }
});

test("activity tail map applies only to H=60 tweedie15 and never clips values to zero", () => {
  const features = onsetFixture.liveCase.features;
  const original = predictActivityModels(models, features);
  const h60Linked = Math.max(0, Math.exp(original[60].tweedie15.raw));
  const expectedH60 =
    h60Linked + manifest.tail_map.beta * Math.max(0, h60Linked - manifest.tail_map.threshold_nt);
  assert.ok(
    Math.abs(original[60].tweedie15.valueNt - expectedH60) < 1e-9,
    "shipped H=60 mean uses the hinge map",
  );
  // H=30 mean and both quantiles stay untouched by the H=60 map.
  assert.ok(
    Math.abs(original[30].tweedie15.valueNt - Math.max(0, Math.exp(original[30].tweedie15.raw))) <
      1e-9,
    "H=30 mean has no tail map",
  );
  for (const horizon of ACTIVITY_HORIZONS) {
    assert.equal(
      original[horizon].quantile75_full.valueNt,
      Math.max(0, original[horizon].quantile75_full.raw),
      "quantile is never tail-mapped",
    );
  }

  // Force the hinge to bite with a synthetic threshold to verify beta and monotonicity.
  const synthetic: ActivityModelSet = {
    ...models,
    manifest: {
      ...models.manifest,
      tail_map: { ...models.manifest.tail_map, threshold_nt: 100, beta: 0.5 },
    },
  };
  const mapped = predictActivityModels(synthetic, features);
  const expected = Math.max(0, h60Linked + 0.5 * Math.max(0, h60Linked - 100));
  assert.ok(Math.abs(mapped[60].tweedie15.valueNt - expected) < 1e-9);
  assert.equal(mapped[60].tweedie15.raw, original[60].tweedie15.raw, "raw margin stays unchanged");
  assert.equal(mapped[30].tweedie15.valueNt, original[30].tweedie15.valueNt);
  assert.equal(mapped[60].quantile75_full.valueNt, original[60].quantile75_full.valueNt);
});

test("activity status: live golden case passes gates and uses observation time + 1 min as issue time", () => {
  const c = onsetFixture.liveCase;
  const status = buildActivityForecastStatus({
    data: liveData(c.rawRows, c.rangeEndMs),
    models,
    modelState: "ready",
    nowMs: c.issueMs,
  });
  assert.equal(status.status, "ok");
  assert.equal(status.issueMs, c.issueMs);
  assert.equal(status.issueMs, Math.floor(c.rangeEndMs / 60_000) * 60_000 + 60_000);
  assert.equal(status.headline, "Aktivitätsprognose für 30/60 min");
  assert.equal(status.featureCount, 99);
  assert.equal(status.source, "SOLAR1");
  assert.equal(status.dataAgeMinutes, 1);
  assert.ok(status.quality!.rawRowsIn120minWindow >= 60, "live golden case has enough raw minutes");
  assert.equal(status.quality!.rawCoverage120, 110 / 120);
  assert.ok(status.quality!.imfValidFrac120 >= 0.5);
  assert.ok(status.quality!.plasmaValidFrac120 >= 0.5);
  assertPredictionAgainstGolden(status, "live", "live");

  // The browser clock only drives the age check; it never becomes the issue time.
  const later = buildActivityForecastStatus({
    data: liveData(c.rawRows, c.rangeEndMs),
    models,
    modelState: "ready",
    nowMs: c.rangeEndMs + 5 * 60_000,
  });
  assert.equal(later.status, "ok");
  assert.equal(later.issueMs, c.issueMs);
  assert.equal(later.dataAgeMinutes, 5);
  assertPredictionAgainstGolden(later, "live", "live later clock");

  // vx fallback (-speed) on the vx golden case produces the Python fallback golden values.
  const vx = onsetFixture.vxGoldenCase;
  const fallback = buildActivityForecastStatus({
    data: liveData(vx.rawRows, vx.rangeEndMs, false),
    models,
    modelState: "ready",
    nowMs: vx.issueMs,
  });
  assert.equal(fallback.status, "ok");
  assert.equal(fallback.issueMs, vx.issueMs);
  assertPredictionAgainstGolden(fallback, "fallback", "fallback");

  assert.match(status.modelNote, /Testfenster 2026-11 bis 2027-10 gesperrt/);
  assert.match(status.modelNote, /Live-Domäne mit archiviertem SWPC-ACE gegen OMNI geprüft/);
  assert.match(status.modelNote, /Hinge-Tail-Abbildung/);
  assert.doesNotMatch(status.modelNote, /nicht geprüft/);
  assert.match(status.methodNote, /Browseruhr/);
  assert.doesNotMatch(status.modelNote, /SuperMAG-Label/);
});

test("activity stale gate: no values after 15 minutes and no numbers in quality fields", () => {
  const c = onsetFixture.liveCase;
  const data = liveData(c.rawRows, c.rangeEndMs);
  const base = { data, models, modelState: "ready" as const };
  const minuteMs = 60_000;

  const fresh = buildActivityForecastStatus({
    ...base,
    nowMs: c.rangeEndMs + 10 * minuteMs,
  });
  assert.equal(fresh.status, "ok");
  assert.ok(fresh.predictions);

  const boundary = buildActivityForecastStatus({
    ...base,
    nowMs: c.rangeEndMs + ONSET_MAX_DATA_AGE_MINUTES * minuteMs,
  });
  assert.equal(boundary.status, "ok");
  assert.equal(boundary.dataAgeMinutes, ONSET_MAX_DATA_AGE_MINUTES);

  const stale = buildActivityForecastStatus({
    ...base,
    nowMs: c.rangeEndMs + ONSET_MAX_DATA_AGE_MINUTES * minuteMs + 1,
  });
  assert.equal(stale.status, "stale");
  assert.equal(stale.predictions, null);
  assert.equal(stale.quality, null);
  assert.equal(stale.issueMs, c.issueMs);
  assert.equal(stale.headline, "Keine Aussage – SWPC-Daten veraltet");
  assert.equal(stale.dataAgeMinutes, ONSET_MAX_DATA_AGE_MINUTES + 1);
  assert.match(stale.detail, /Grenze 15 min/);
  assert.match(stale.detail, /keine Aktivitätswerte berechnet/);

  // Age check wins over incomplete coverage.
  const shortRows = c.rawRows.slice(0, 80);
  const lastRawMs = shortRows[shortRows.length - 1].tMs as number;
  const staleShort = buildActivityForecastStatus({
    data: liveData(shortRows, lastRawMs),
    models,
    modelState: "ready",
    nowMs: lastRawMs + 30 * minuteMs,
  });
  assert.equal(staleShort.status, "stale");
  assert.equal(staleShort.predictions, null);
});

test("activity coverage gates: incomplete inputs never emit nT values", () => {
  const c = onsetFixture.liveCase;

  const noBxRows = rawRowsFromGolden(c.rawRows, true).map((row) => ({
    ...row,
    bx_gsm: Number.NaN,
  }));
  const noBx = buildActivityForecastStatus({
    data: {
      source: "SOLAR1",
      fallbackUsed: false,
      rawRows: noBxRows,
      referenceMs: c.rangeEndMs,
      ignoredForbiddenRows: 0,
    },
    models,
    modelState: "ready",
    nowMs: c.issueMs,
  });
  assert.equal(noBx.status, "incomplete");
  assert.equal(noBx.predictions, null);
  assert.equal(noBx.quality!.imfValidFrac120, 0);
  assert.match(noBx.detail, /IMF gültig 0,0 %/);

  const shortRows = c.rawRows.slice(0, 80);
  const lastRawMs = shortRows[shortRows.length - 1].tMs as number;
  const short = buildActivityForecastStatus({
    data: liveData(shortRows, lastRawMs),
    models,
    modelState: "ready",
    nowMs: lastRawMs + 60_000,
  });
  assert.equal(short.status, "incomplete");
  assert.equal(short.predictions, null);
  assert.ok(short.quality!.rawCoverage120 < 0.5);
  assert.match(short.detail, /Rohabdeckung 120 min/);

  const magOnlyRows = rawRowsFromGolden(c.rawRows, true).map((row) => ({
    ...row,
    speed: Number.NaN,
    vx: Number.NaN,
    density: Number.NaN,
    temperature: Number.NaN,
    pressure: Number.NaN,
  }));
  const noShift = buildActivityForecastStatus({
    data: {
      source: "SOLAR1",
      fallbackUsed: false,
      rawRows: magOnlyRows,
      referenceMs: c.rangeEndMs,
      ignoredForbiddenRows: 0,
    },
    models,
    modelState: "ready",
    nowMs: c.issueMs,
  });
  assert.equal(noShift.status, "incomplete");
  assert.equal(noShift.predictions, null);
  assert.match(noShift.detail, /keine Erdzeit-Minuten/);
});

test("activity loading, model error and data error states stay without values", () => {
  const c = onsetFixture.liveCase;
  const data = liveData(c.rawRows, c.rangeEndMs);

  const loading = buildActivityForecastStatus({
    data,
    models: null,
    modelState: "loading",
    nowMs: c.issueMs,
  });
  assert.equal(loading.status, "loading");
  assert.equal(loading.predictions, null);
  assert.match(loading.headline, /Modell wird geladen/);

  const modelError = buildActivityForecastStatus({
    data,
    models: null,
    modelState: "error",
    nowMs: c.issueMs,
  });
  assert.equal(modelError.status, "model_error");
  assert.equal(modelError.predictions, null);
  assert.match(modelError.headline, /Modell nicht geladen/);

  const dataError = buildActivityForecastStatus({
    data: null,
    dataError: "Keine aktive zulässige SWPC-Quelle.",
    models,
    modelState: "ready",
    nowMs: c.issueMs,
  });
  assert.equal(dataError.status, "data_error");
  assert.equal(dataError.predictions, null);
  assert.equal(dataError.issueMs, null);
  assert.match(dataError.headline, /Live-Daten nicht verfügbar/);
});

test("activity manifest rejects extra models, wrong links and an unlocked test window", () => {
  const again = (): any => JSON.parse(manifestText);
  const withBaseline = again();
  withBaseline.model_names.push("baseline_log1p");
  assert.throws(() => parseActivityManifest(JSON.stringify(withBaseline)), /Modellliste/);

  const wrongLink = again();
  wrongLink.models.tweedie15.transform = "clip0";
  assert.throws(() => parseActivityManifest(JSON.stringify(wrongLink)), /verlangt Transform exp_clip0/);

  const unlocked = again();
  unlocked.test_window.evaluated = true;
  assert.throws(() => parseActivityManifest(JSON.stringify(unlocked)), /gesperrt und unausgewertet/);

  const missingFile = again();
  missingFile.files.pop();
  assert.throws(() => parseActivityManifest(JSON.stringify(missingFile)), /files passt nicht/);
});

test("activity manifest rejects a missing or invalid tail map and an unchecked live domain", () => {
  const again = (): any => JSON.parse(manifestText);
  const missingTail = again();
  delete missingTail.tail_map;
  assert.throws(() => parseActivityManifest(JSON.stringify(missingTail)), /tail_map fehlt/);

  const wrongHorizon = again();
  wrongHorizon.tail_map.horizon_minutes = 30;
  assert.throws(() => parseActivityManifest(JSON.stringify(wrongHorizon)), /nur für H=60/);

  const badBeta = again();
  badBeta.tail_map.beta = 0;
  assert.throws(() => parseActivityManifest(JSON.stringify(badBeta)), /beta ungültig/);

  const clipped = again();
  clipped.tail_map.zero_clipped_rows = 3;
  assert.throws(() => parseActivityManifest(JSON.stringify(clipped)), /keine Zeilen auf 0/);

  const nonMonotone = again();
  nonMonotone.tail_map.monotone = false;
  assert.throws(() => parseActivityManifest(JSON.stringify(nonMonotone)), /muss monoton sein/);

  const wrongFormula = again();
  wrongFormula.tail_map.formula = "p_cal = max(0, a + b * p)";
  assert.throws(() => parseActivityManifest(JSON.stringify(wrongFormula)), /Formel ist unerwartet/);

  const unchecked = again();
  unchecked.evaluation.live_domain.status = "unchecked";
  assert.throws(() => parseActivityManifest(JSON.stringify(unchecked)), /live_domain muss geprüft sein/);

  const failedVerdict = again();
  failedVerdict.evaluation.live_domain.verdict = "failed";
  assert.throws(() => parseActivityManifest(JSON.stringify(failedVerdict)), /Urteil unerwartet/);

  const testLeak = again();
  testLeak.evaluation.live_domain.period_utc[1] = "2026-11-01T00:00:00Z";
  assert.throws(() => parseActivityManifest(JSON.stringify(testLeak)), /Zeitraum ungültig/);

  const missingLiveModel = again();
  delete missingLiveModel.evaluation.live_domain.models.h60_tweedie15_tail_hinge_200;
  assert.throws(() => parseActivityManifest(JSON.stringify(missingLiveModel)), /unerwartete Einträge/);
});
