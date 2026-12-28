import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("the data cards' shared grid can shrink below its preferred 300px track", () => {
  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  const page = readFileSync(new URL("../src/app/page.tsx", import.meta.url), "utf8");
  const grid = css.match(/\.grid-2\s*\{([^}]*)\}/);

  assert.ok(grid, "missing shared two-column grid");
  assert.match(grid[1], /grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(min\(100%,\s*300px\),\s*1fr\)\)/);
  assert.doesNotMatch(grid[1], /overflow(?:-x)?\s*:/);
  assert.match(page, /id="live-panel-daten"[\s\S]*?className="grid grid-2"/);
});

test("the overview oval grid can shrink below its preferred 320px track", () => {
  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  const page = readFileSync(new URL("../src/app/page.tsx", import.meta.url), "utf8");
  const grid = css.match(/\.two-col\s*\{([^}]*)\}/);

  assert.ok(grid, "missing shared two-column layout");
  assert.match(grid[1], /grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(min\(100%,\s*320px\),\s*1fr\)\)/);
  assert.doesNotMatch(grid[1], /overflow(?:-x)?\s*:/);
  assert.match(page, /className="two-col"[^>]*data-oval-section/);
});
