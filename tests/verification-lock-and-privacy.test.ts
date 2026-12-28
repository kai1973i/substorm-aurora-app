import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

function read(path: string): string {
  return readFileSync(join(ROOT, path), "utf8");
}

test("onset and live verification UI explain the locked test window", () => {
  const panel = read("src/components/OnsetVerificationPanel.tsx");
  assert.match(panel, /verification\.status === "test_locked"/);
  assert.match(panel, /gesperrten Testfenster 2026-11-01 bis/);
  assert.match(panel, /keine OMNI-Testdaten geladen oder ausgewertet/);

  const history = read("src/components/OnsetHistoryCard.tsx");
  assert.match(history, /verification\.status === "test_locked"/);
  assert.match(history, /Testfenster gesperrt/);

  const validation = read("src/components/ValidationTab.tsx");
  assert.match(validation, /liveOp\.status === "test_locked"/);
  assert.match(validation, /keine OMNI-Testdaten geladen oder ausgewertet/);
});

test("public JSON files contain no local absolute paths", () => {
  const localPath = /(?:\/tmp\/|\/workspace\/|\/home\/|[A-Za-z]:\\)/;
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(join(ROOT, dir))) {
      const rel = join(dir, entry);
      if (statSync(join(ROOT, rel)).isDirectory()) walk(rel);
      else if (entry.endsWith(".json")) files.push(rel);
    }
  };
  walk("public");
  assert.ok(files.length > 0);
  for (const file of files) {
    assert.doesNotMatch(read(file), localPath, `${file} contains a local absolute path`);
  }
});
