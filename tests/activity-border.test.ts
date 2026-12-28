import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { buildOnsetSummary } from "../src/lib/substorm-onset-summary.ts";
import { ONSET_FEATURE_COLUMNS, ONSET_HISTORY_MINUTES, ONSET_HORIZONS, ONSET_MODEL_NAMES } from "../src/lib/substorm-onset-features.ts";
import { ACTIVITY_HORIZONS, ACTIVITY_MODEL_NAMES } from "../src/lib/substorm-activity-models.ts";
import type { OnsetModelPredictions } from "../src/lib/substorm-onset-models.ts";
import type { SubstormOnsetStatus, SubstormOnsetStatusKind } from "../src/lib/substorm-onset.ts";
import type { ActivityForecastStatus } from "../src/lib/substorm-activity.ts";

// Use the project's TypeScript compiler to render the real TSX components in Node,
// without a separate component-test dependency or a Next server.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const base = fileURLToPath(new URL(`../src/${specifier.slice(2)}`, import.meta.url));
      for (const ext of [".ts", ".tsx"]) {
        if (existsSync(base + ext)) return nextResolve(pathToFileURL(base + ext).href, context);
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith(".tsx")) {
      return {
        format: "module",
        shortCircuit: true,
        source: ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
          compilerOptions: { module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
        }).outputText,
      };
    }
    if (url.endsWith(".json")) {
      return {
        format: "module",
        shortCircuit: true,
        source: `export default ${readFileSync(fileURLToPath(url), "utf8")}`,
      };
    }
    return nextLoad(url, context);
  },
});

const { default: ActivityForecastSection, ActivitySummaryCard } =
  await import("../src/components/ActivityForecastSection.tsx");
const { OnsetSummaryCard } = await import("../src/components/OnsetLiveSection.tsx");
const { default: OnsetCard } = await import("../src/components/OnsetCard.tsx");

const noop = () => {};
const issueMs = Date.parse("2026-12-27T05:00:00Z");

function activityStatus(kind: SubstormOnsetStatusKind, h60: number | null): ActivityForecastStatus {
  const cell = (valueNt: number) => ({ raw: 1, valueNt });
  return {
    status: kind,
    issueMs: kind === "ok" ? issueMs : null,
    dataAgeMinutes: null,
    headline: `Kopf-${kind}`,
    detail: `Detail-${kind}`,
    historyMinutes: ONSET_HISTORY_MINUTES,
    horizons: ACTIVITY_HORIZONS,
    modelNames: ACTIVITY_MODEL_NAMES,
    featureCount: ONSET_FEATURE_COLUMNS.length,
    predictions: h60 === null ? null : {
      30: { tweedie15: cell(10), quantile75_full: cell(20) },
      60: { tweedie15: cell(h60), quantile75_full: cell(30) },
    },
    quality: null,
    watch: { level: "ok", flags: [] },
    inputsContext: null,
    inputsText: "",
    modelNote: "",
    methodNote: "",
    source: null,
    fallbackUsed: false,
  };
}

function onsetPredictions(stage: "under" | "mixed" | "over"): OnsetModelPredictions {
  const cell = (probability: number) => ({
    raw: 0,
    probability,
    thresholds: { alarm_budget_5pct: 0.5 },
  });
  const cells = (value: number) => ({ 15: cell(value), 30: cell(0.1), 60: cell(0.1) });
  return {
    lightgbm: cells(stage === "under" ? 0.1 : 0.8),
    xgboost: cells(stage === "over" ? 0.8 : 0.1),
  } as OnsetModelPredictions;
}

function onsetStatus(
  kind: SubstormOnsetStatusKind,
  probabilities: OnsetModelPredictions | null,
): SubstormOnsetStatus {
  return {
    status: kind,
    probabilities,
    issueMs: kind === "ok" ? issueMs : null,
    dataAgeMinutes: null,
    quality: null,
    headline: `Kopf-${kind}`,
    detail: `Detail-${kind}`,
    historyMinutes: ONSET_HISTORY_MINUTES,
    horizons: ONSET_HORIZONS,
    modelNames: ONSET_MODEL_NAMES,
    featureCount: ONSET_FEATURE_COLUMNS.length,
    inputsContext: null,
    inputsText: "",
    modelNote: "",
    methodNote: "",
    source: null,
    fallbackUsed: false,
  };
}

function activityCards(status: ActivityForecastStatus): [string, string] {
  return [
    renderToStaticMarkup(createElement(ActivitySummaryCard, {
      status, modelState: "ready", onOpenDetails: noop,
    })),
    renderToStaticMarkup(createElement(ActivityForecastSection, {
      status, modelState: "ready", manifest: null,
    })),
  ];
}

function onsetCards(status: SubstormOnsetStatus, withSummary = true): [string, string] {
  const summary = status.probabilities && withSummary
    ? buildOnsetSummary({
        probabilities: status.probabilities,
        history: null,
        baseRates: { 15: 0.05, 30: 0.1, 60: 0.2 },
      })
    : null;
  return [
    renderToStaticMarkup(createElement(OnsetSummaryCard, {
      status, modelState: "ready", onRetryModels: noop, onOpenDetails: noop,
    })),
    renderToStaticMarkup(createElement(OnsetCard, {
      status, modelState: "ready", summary, historyReady: false, onRetryModels: noop,
    })),
  ];
}

test("activity borders use the same stage as both rendered scales", () => {
  for (const [value, stage] of [[100, "green"], [200, "yellow"], [300, "orange"], [500, "red"]] as const) {
    const [compact, detailed] = activityCards(activityStatus("ok", value));
    for (const html of [compact, detailed]) {
      assert.match(html, new RegExp(`data-activity-border-stage="${stage}"`));
    }
    assert.match(compact, new RegExp(`aria-current="true" data-activity-ampel-lamp="${stage}"`));
    assert.match(detailed, new RegExp(`data-activity-stage="${stage}"`));
    assert.match(detailed, new RegExp(`aria-current="true" data-activity-stage-step="${stage}"`));
  }
});

test("live activity and onset tiles show SOLAR-1 and keep the backup markers", () => {
  const activity = {
    ...activityStatus("ok", 300),
    source: "SOLAR1",
    imapBackupUsed: true,
    imapBackupRows: 12,
    aceBackupUsed: false,
    aceBackupRows: 0,
  };
  const [, activityHtml] = activityCards(activity);
  assert.match(activityHtml, /SOLAR-1 · IMAP-Backup 12 min/);
  assert.doesNotMatch(activityHtml, /SOLAR1/);

  const onset = {
    ...onsetStatus("ok", onsetPredictions("under")),
    quality: {
      issueMs,
      lastEarthMinuteMs: issueMs - 60_000,
      tailGapMinutes: 0,
      rawRowsIn120minWindow: 120,
      rawCoverage120: 1,
      imfValidFrac120: 1,
      plasmaValidFrac120: 1,
      imfFilledFrac120: 0,
      plasmaFilledFrac120: 0,
      newellCov120: 1,
      vbsCov120: 1,
    },
    source: "SOLAR1",
    imapBackupUsed: true,
    imapBackupRows: 12,
    aceBackupUsed: false,
    aceBackupRows: 0,
  };
  const [, onsetHtml] = onsetCards(onset);
  assert.match(onsetHtml, /Quelle SOLAR-1 \(IMAP-Backup 12 min\)/);
  assert.doesNotMatch(onsetHtml, /SOLAR1/);
});

test("activity cards stay neutral for unavailable or invalid stages", () => {
  for (const kind of ["loading", "model_error", "data_error", "stale", "incomplete"] as const) {
    // Even an accidentally retained prediction must not colour a non-ok card.
    for (const html of activityCards(activityStatus(kind, 500))) {
      assert.doesNotMatch(html, /data-activity-border-stage=/, kind);
      assert.match(html, new RegExp(`Kopf-${kind}`));
    }
  }
  for (const value of [null, Number.NaN, Infinity]) {
    for (const html of activityCards(activityStatus("ok", value))) {
      assert.doesNotMatch(html, /data-activity-border-stage=/, String(value));
    }
  }
  const missingIssue = { ...activityStatus("ok", 500), issueMs: null };
  assert.doesNotMatch(activityCards(missingIssue)[1], /data-activity-border-stage=/);
});

test("onset borders use the same overall verdict as summary and active lamp", () => {
  for (const stage of ["under", "mixed", "over"] as const) {
    const [compact, detailed] = onsetCards(onsetStatus("ok", onsetPredictions(stage)));
    for (const html of [compact, detailed]) {
      assert.match(html, new RegExp(`data-onset-ampel-state="${stage}"`));
    }
    assert.match(compact, new RegExp(`data-onset-summary-state="${stage}"`));
    assert.match(detailed, new RegExp(`data-onset-ampel="${stage}"`));
    assert.match(detailed, new RegExp(`aria-current="true" data-onset-ampel-lamp="${stage}"`));
  }
});

test("onset cards stay neutral when status, probabilities or detailed summary are unavailable", () => {
  for (const kind of ["loading", "model_error", "data_error", "stale", "incomplete"] as const) {
    for (const html of onsetCards(onsetStatus(kind, onsetPredictions("over")))) {
      assert.match(html, /data-onset-ampel-state="unavailable"/, kind);
      assert.match(html, /Keine Ampelbewertung/);
    }
  }
  for (const html of onsetCards(onsetStatus("ok", null))) {
    assert.match(html, /data-onset-ampel-state="unavailable"/);
  }
  assert.match(onsetCards(onsetStatus("ok", onsetPredictions("over")), false)[1],
    /data-onset-ampel-state="unavailable"/);
});

test("card CSS shares lamp colours and uses theme-aware neutral and status variables", () => {
  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selectors: match[1].split(",").map((selector) => selector.trim()),
    body: match[2],
  }));
  const bodyFor = (selector: string) => {
    const rule = rules.find((entry) => entry.selectors.includes(selector));
    assert.ok(rule, `missing CSS selector ${selector}`);
    return rule.body;
  };
  for (const stage of ["green", "yellow", "orange", "red"]) {
    const cardRule = bodyFor(`.activity-card[data-activity-border-stage="${stage}"]`);
    assert.equal(cardRule, bodyFor(`.activity-ampel-lamp-${stage}`));
    assert.match(cardRule, /--stage-color:/);
  }
  assert.match(bodyFor(".activity-card[data-activity-border-stage]"),
    /--stage-color:\s*var\(--border\)/);
  assert.match(bodyFor(".onset-card"), /border-left:\s*3px solid var\(--border\)/);
  for (const [state, color] of [["under", "good"], ["mixed", "warn"], ["over", "bad"]]) {
    assert.match(bodyFor(`.onset-card[data-onset-ampel-state="${state}"]`),
      new RegExp(`border-left-color:\\s*var\\(--${color}\\)`));
    assert.match(bodyFor(`.onset-traffic-light-${state}`),
      new RegExp(`--onset-ampel-color:\\s*var\\(--${color}\\)`));
    assert.match(bodyFor(`.onset-summary-${state} .onset-summary-dot`),
      new RegExp(`--summary-status-color:\\s*var\\(--${color}\\)`));
  }
  for (const selector of [":root", 'html[data-night="true"]']) {
    const theme = bodyFor(selector);
    for (const color of ["border", "good", "warn", "bad"]) {
      assert.match(theme, new RegExp(`--${color}:`), `${selector} --${color}`);
    }
  }
});
