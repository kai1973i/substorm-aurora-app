import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("history charts do not add native SVG title tooltips", () => {
  const activity = readFileSync(
    new URL("../src/components/ActivityHistoryChart.tsx", import.meta.url),
    "utf8",
  );
  const onset = readFileSync(
    new URL("../src/components/OnsetHistoryChart.tsx", import.meta.url),
    "utf8",
  );

  assert.doesNotMatch(activity, /<title\b/);
  assert.doesNotMatch(onset, /<title\b/);
  assert.match(activity, /data-activity-tooltip/);
  assert.match(onset, /data-onset-tooltip/);
});
