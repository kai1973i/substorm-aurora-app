import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const deploy = readFileSync(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8");
const verify = readFileSync(new URL("../.github/workflows/verify.yml", import.meta.url), "utf8");

function stepScript(name: string): string {
  const step = deploy.split(`      - name: ${name}\n`)[1]?.split("\n      - name: ")[0];
  assert.ok(step, `missing step ${name}`);
  const script = step.split("        run: |\n")[1];
  assert.ok(script, `missing script for ${name}`);
  return script.split("\n").map((line) => line.replace(/^          /, "")).join("\n");
}

test("deploy gate permits only dispatch or a successful same-repository main push", () => {
  const expression = deploy.match(/  build:\n    if: >-\n((?:      .*\n)+)/)?.[1];
  assert.ok(expression);
  const gate = new Function("github", `return (${expression.trim()});`) as (event: object) => boolean;
  const run = { conclusion: "success", event: "push", head_branch: "main", head_repository: { full_name: "owner/repo" } };
  const evaluate = (changes: object = {}, eventName = "workflow_run") =>
    gate({ event_name: eventName, repository: "owner/repo", event: { workflow_run: { ...run, ...changes } } });

  assert.equal(evaluate(), true);
  assert.equal(evaluate({}, "workflow_dispatch"), true);
  assert.equal(evaluate({}, "push"), false);
  assert.equal(evaluate({ conclusion: "failure" }), false);
  assert.equal(evaluate({ conclusion: "cancelled" }), false);
  assert.equal(evaluate({ event: "pull_request" }), false);
  assert.equal(evaluate({ head_branch: "other" }), false);
  assert.equal(evaluate({ head_repository: { full_name: "other/repo" } }), false);
});

test("workflow wiring pins checkout and artifact to the successful run and attempt", () => {
  assert.match(deploy, /workflow_run:\n    workflows: \[Verify\]\n    types: \[completed\]\n    branches: \[main\]/);
  assert.match(deploy, /workflow_dispatch:/);
  assert.doesNotMatch(deploy, /^  push:/m);
  assert.match(deploy, /ref: \$\{\{ github\.event_name == 'workflow_run' && github\.event\.workflow_run\.head_sha \|\| github\.ref \}\}/);
  assert.match(deploy, /name: push-range-\$\{\{ github\.event\.workflow_run\.id \}\}-\$\{\{ github\.event\.workflow_run\.run_attempt \}\}/);
  assert.match(deploy, /run-id: \$\{\{ github\.event\.workflow_run\.id \}\}/);
  assert.match(deploy, /github-token: \$\{\{ github\.token \}\}/);
  assert.match(deploy, /run: GITHUB_SHA="\$BUILD_SHA" npm run build/);
  assert.match(deploy, /BUILD_SHA: \$\{\{ github\.event_name == 'workflow_run' && github\.event\.workflow_run\.head_sha \|\| github\.sha \}\}/);
  assert.match(deploy, /if: github\.event_name == 'workflow_run' && steps\.push_range\.outputs\.before != '0{40}'/);
  assert.match(verify, /name: push-range-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}/);
  assert.match(verify, /name: Upload push range\n        if: github\.event_name == 'push'/);
  assert.doesNotMatch(verify, /workflow_call:/);
});

test("push range validation rejects missing, malformed and mismatched data", () => {
  const temp = mkdtempSync(join(tmpdir(), "deploy-range-"));
  const sha = "a".repeat(40);
  const before = "b".repeat(40);
  const output = join(temp, "output");
  const file = join(temp, "push-range", "push-range.json");
  mkdirSync(join(temp, "push-range"));
  const run = () => spawnSync("bash", ["-e", "-o", "pipefail", "-c", stepScript("Validate push range")], {
    env: { ...process.env, RUNNER_TEMP: temp, GITHUB_OUTPUT: output, EXPECTED_SHA: sha },
  });
  try {
    assert.notEqual(run().status, 0);
    for (const range of [{ before, after: "c".repeat(40) }, { before: "invalid", after: sha }, { before: [before], after: sha }]) {
      writeFileSync(file, JSON.stringify(range));
      assert.notEqual(run().status, 0);
    }
    writeFileSync(file, JSON.stringify({ before, after: sha }));
    assert.equal(run().status, 0);
    assert.equal(readFileSync(output, "utf8"), `before=${before}\nafter=${sha}\n`);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("build-base check fails closed after rebase and accepts the verified base", () => {
  const temp = mkdtempSync(join(tmpdir(), "deploy-base-"));
  const git = join(temp, "git");
  writeFileSync(git, '#!/bin/sh\ncase "$2" in HEAD) printf "%s\\n" "$FAKE_HEAD";; HEAD^) printf "%s\\n" "$FAKE_PARENT";; *) exit 1;; esac\n', { mode: 0o755 });
  const run = (bump: string, head: string, parent: string) => spawnSync("bash", ["-e", "-o", "pipefail", "-c", stepScript("Verify build base")], {
    env: { ...process.env, PATH: `${temp}:${process.env.PATH}`, VERIFIED_SHA: "verified", BUMP: bump, FAKE_HEAD: head, FAKE_PARENT: parent },
  }).status;
  try {
    assert.equal(run("", "verified", "old"), 0);
    assert.equal(run("none", "verified", "old"), 0);
    assert.equal(run("patch", "version-commit", "verified"), 0);
    assert.notEqual(run("patch", "version-commit", "unverified"), 0);
    assert.notEqual(run("none", "unverified", "verified"), 0);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
