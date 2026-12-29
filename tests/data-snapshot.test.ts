import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DAILY_FALLBACK_FILES,
  DATA_ONLY_REPORTS,
  DATA_REPO,
  DATA_SNAPSHOT_FILE,
  PWA_DATA_ROOT_FILES,
  isAllowedSnapshotPath,
  parseSnapshotFile,
  validateDailyFallbackFiles,
  verifyDataSnapshot,
} from "../scripts/lib/data-snapshot.ts";
import { parseOnsetVerification } from "../src/lib/substorm-onset-verification.ts";
import { parseActivityVerification } from "../src/lib/substorm-activity-verification.ts";
import { parseLiveOperational } from "../src/lib/data-links.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

test("data-snapshot.json matches every core and PWA data file and the locked contract", () => {
  assert.deepEqual(verifyDataSnapshot(ROOT), []);
  const snapshot = parseSnapshotFile(read(DATA_SNAPSHOT_FILE), DATA_SNAPSHOT_FILE);
  assert.equal(snapshot.schema, "aurora-data-release/1");
  assert.equal(snapshot.dataRelease, "data-2027.01.05");
  assert.match(snapshot.dataCommit, /^[0-9a-f]{40}$/);
  assert.ok(Number.isFinite(Date.parse(snapshot.createdAt)));
  assert.deepEqual(snapshot.testWindow, {
    start: "2026-11-01T00:00:00Z",
    endExclusive: "2027-11-01T00:00:00Z",
    locked: true,
  });
  assert.equal(snapshot.compat.pwaMinVersion, "7.0.0");
  assert.deepEqual(snapshot.compat.schemas, {
    liveSourceValidation: "live-source-validation/2",
    onsetArchive: "onset-archive/1",
    activityArchive: "activity-archive/1",
    onsetVerification: "onset-live-verification/1",
    activityVerification: "activity-verification/1",
    activityModelManifest: "activity_horizon_live_models_v2",
  });

  assert.equal(snapshot.core.length, 21);
  assert.equal(snapshot.pwaData.length, 203);
  const corePaths = snapshot.core.map((entry) => entry.pwaPath);
  for (const required of [
    "src/lib/windmi.ts",
    "src/lib/holdout-guard.ts",
    "src/lib/substorm-activity-watch.ts",
    "src/lib/probabilistic-model.json",
    "src/lib/probabilistic-model-sml.json",
    "src/lib/positive-bay.ts",
    "src/lib/substorm-onset-archive.ts",
    "src/lib/substorm-activity-archive.ts",
  ]) {
    assert.ok(corePaths.includes(required), `core file missing: ${required}`);
  }
  for (const entry of snapshot.core) {
    assert.equal(entry.dataPath, entry.pwaPath);
    assert.match(entry.sha256, /^[0-9a-f]{64}$/);
    assert.ok(entry.bytes > 0);
  }

  const dataPaths = snapshot.pwaData.map((entry) => entry.pwaPath);
  for (const required of [
    "public/models/substorm-onset/live_models.json",
    "public/models/activity/live_models.json",
    "public/data/storms/index.json",
    ...PWA_DATA_ROOT_FILES.map((file) => `public/data/${file}`),
  ]) {
    assert.ok(dataPaths.includes(required), `PWA data file missing: ${required}`);
  }
  for (const entry of snapshot.pwaData) {
    assert.ok(isAllowedSnapshotPath(entry.pwaPath), `unexpected manifest path ${entry.pwaPath}`);
    assert.equal(DAILY_FALLBACK_FILES.includes(entry.pwaPath), false);
    assert.equal(DATA_ONLY_REPORTS.includes(entry.pwaPath), false);
  }
  for (const path of DAILY_FALLBACK_FILES) {
    assert.equal(dataPaths.includes(path), false, `daily file must not be in manifest: ${path}`);
  }
});

test("embedded daily fallback files exist, are valid and the manifest excludes them", () => {
  assert.deepEqual(validateDailyFallbackFiles(ROOT), []);
  const onset = parseOnsetVerification(JSON.parse(read("public/data/onset-verification.json")));
  assert.ok(onset, "onset fallback must parse");
  assert.equal(onset.schema, "onset-live-verification/1");
  const activity = parseActivityVerification(JSON.parse(read("public/data/activity-verification.json")));
  assert.equal(activity.schema, "activity-verification/1");
  const liveOp = parseLiveOperational(JSON.parse(read("public/data/validation-live-operational.json")));
  assert.ok(liveOp, "live operational fallback must parse");
  for (const status of [onset.status, activity.status, String(liveOp?.status)]) {
    assert.ok(["test_locked", "no_archive", "ok", "omni_unavailable", "too_few_samples", "too_few_predictions"].includes(status));
  }
  const snapshot = parseSnapshotFile(read(DATA_SNAPSHOT_FILE), DATA_SNAPSHOT_FILE);
  for (const entry of snapshot.pwaData) {
    assert.equal(entry.pwaPath.endsWith("-verification.json"), false);
    assert.notEqual(entry.pwaPath, "public/data/validation-live-operational.json");
  }
});

test("public/models and public/data contain no stray reports or raw labels", () => {
  const snapshot = parseSnapshotFile(read(DATA_SNAPSHOT_FILE), DATA_SNAPSHOT_FILE);
  const expected = new Set([
    ...snapshot.pwaData.map((entry) => entry.pwaPath),
    ...DAILY_FALLBACK_FILES,
  ]);
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(join(ROOT, dir))) {
      const rel = join(dir, entry);
      if (statSync(join(ROOT, rel)).isDirectory()) walk(rel);
      else files.push(rel);
    }
  };
  walk("public/models");
  walk("public/data");
  for (const file of files) {
    assert.ok(expected.has(file), `unexpected public snapshot file ${file}`);
    assert.doesNotMatch(file, /validation-(?:supermag|live-source|oval-satellite\.json|sml-model)/);
    assert.doesNotMatch(file, /omni_min\d+\.asc$/i);
  }
  assert.equal(files.length, 203 + DAILY_FALLBACK_FILES.length);
});

test("runtime code and workflows contain no reference to the original repository", () => {
  const oldRepo = /substorm-aurora-forecast/;
  const files: string[] = [
    "README.md",
    "VALIDATION.md",
    "next.config.ts",
    "package.json",
    "public/sw.js",
  ];
  const walk = (dir: string, filter: RegExp) => {
    for (const entry of readdirSync(join(ROOT, dir))) {
      const rel = join(dir, entry);
      if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, filter);
      else if (filter.test(entry)) files.push(rel);
    }
  };
  walk("src", /\.(ts|tsx)$/);
  walk("scripts", /\.(ts|mts|mjs)$/);
  walk(".github/workflows", /\.ya?ml$/);
  for (const file of files) {
    const text = read(file);
    assert.doesNotMatch(text, oldRepo, `${file} still references the original repository`);
  }
  for (const dir of ["src/lib/substorm-onset-archive.ts", "src/lib/substorm-activity-archive.ts", "src/lib/data-links.ts"]) {
    const text = read(dir);
    assert.match(text, new RegExp(DATA_REPO));
  }
});

test("PWA workflows verify the snapshot and keep data updates behind a pull request", () => {
  const verify = read(".github/workflows/verify.yml");
  assert.match(verify, /npm run snapshot:check/);
  assert.match(verify, /Run tests/);
  assert.match(verify, /Type check/);
  assert.match(verify, /scripts\/gem-metrics\.mts/);
  assert.match(verify, /GITHUB_PAGES: "true"/);
  assert.match(verify, /NEXT_PUBLIC_BASE_PATH: "\/\$\{\{ github\.event\.repository\.name \}\}"/);

  const snapshot = read(".github/workflows/data-snapshot.yml");
  assert.match(snapshot, /workflow_dispatch:/);
  assert.match(snapshot, /cron:/);
  assert.match(snapshot, /pull-requests: write/);
  assert.match(snapshot, /npm run snapshot:sync -- --tag "\$TAG"/);
  assert.match(snapshot, /npm run snapshot:check/);
  assert.match(snapshot, /gh pr create/);
  assert.match(snapshot, /data-snapshot\/\$\{TAG\}/);
  assert.doesNotMatch(snapshot, /git push[^\n]*main/);

  const deploy = read(".github/workflows/deploy.yml");
  assert.match(deploy, /scripts\/bump-version\.mts/);
  assert.match(deploy, /NEXT_PUBLIC_BASE_PATH: "\/\$\{\{ github\.event\.repository\.name \}\}"/);
});
