import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { formatAppVersion, formatBuildId } from "../src/lib/app-version.ts";
import {
  APP_CHANGELOG,
  GENERATED_CHANGELOG,
  appChangeNotesForEntry,
  appChangeNotesForVersion,
  appChangesForVersion,
  appChangelogTimeline,
  appLinkHref,
  pickAppChangeNotes,
  pickAppChanges,
} from "../src/lib/changelog.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

test("app version label uses the short commit hash and a local fallback", () => {
  assert.equal(formatBuildId("c8fe1e1a2b3c4d5e6f708192a3b4c5d6e7f80910"), "c8fe1e1");
  assert.equal(formatBuildId("ABC1234"), "abc1234");
  assert.equal(formatBuildId("local"), "lokal");
  assert.equal(formatBuildId(""), "lokal");
  assert.equal(
    formatAppVersion("1.0.0", "c8fe1e1a2b3c4d5e6f708192a3b4c5d6e7f80910"),
    "Version 1.0.0 · Build c8fe1e1",
  );
  assert.equal(formatAppVersion("1.0.0", "local"), "Version 1.0.0 · Build lokal");
});

test("package and lockfile keep one valid SemVer version", () => {
  const pkg = JSON.parse(readFileSync(`${ROOT}/package.json`, "utf8")) as { version?: unknown };
  const lock = JSON.parse(readFileSync(`${ROOT}/package-lock.json`, "utf8")) as {
    version?: unknown;
    packages?: Record<string, { version?: unknown }>;
  };
  assert.equal(typeof pkg.version, "string");
  assert.match(pkg.version as string, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages?.[""]?.version, pkg.version);
});

test("the running version has visible release notes in the app", () => {
  const pkg = JSON.parse(readFileSync(`${ROOT}/package.json`, "utf8")) as { version: string };
  const changes = appChangesForVersion(pkg.version);
  assert.ok(changes && changes.length > 0, `changelog entry for ${pkg.version} missing`);
  assert.ok(
    APP_CHANGELOG.some((entry) => entry.version === pkg.version) ||
      GENERATED_CHANGELOG.some((entry) => entry.version === pkg.version),
    "running version must have a manual or generated changelog entry",
  );
  assert.ok(Array.isArray(GENERATED_CHANGELOG));
  assert.equal(appChangesForVersion("0.0.0-none"), null);
});

test("version timeline lists every version with date and build, newest first and manual wins", () => {
  const manual = [
    { version: "1.4.0", date: "2026-12-27", build: "fb072de", changes: ["manuell"], notes: [{ text: "manuell", category: "neu" as const }] },
    { version: "1.3.0", date: "2026-12-20", changes: ["älter"] },
  ];
  const generated = [
    { version: "1.4.0", date: "2026-12-27", build: "aaaaaaa", changes: ["generiert"] },
    { version: "1.5.0", build: "bbbbbbb", changes: ["neuer"], notes: [{ text: "neuer", category: "verbessert" as const, link: "#versionsverlauf" }] },
    { version: "1.2.0", changes: ["ohne Datum"] },
  ];
  const timeline = appChangelogTimeline(manual, generated);
  assert.deepEqual(timeline.map((entry) => entry.version), ["1.5.0", "1.4.0", "1.3.0", "1.2.0"]);
  assert.equal(timeline[0].version, "1.5.0", "undated newer SemVer still sorts first");
  assert.equal(timeline[1].date, "2026-12-27");
  assert.equal(timeline[1].build, "fb072de");
  assert.equal(timeline[1].changes[0], "manuell");
  assert.deepEqual(appChangeNotesForEntry(timeline[3])[0].category, "verbessert");
  assert.equal(appChangeNotesForVersion("1.4.0")?.length, 3);
  assert.deepEqual(pickAppChangeNotes("1.5.0", [], generated)?.[0], {
    text: "neuer",
    category: "verbessert",
    link: "#versionsverlauf",
  });
  assert.deepEqual(appChangeNotesForEntry(timeline[0])[0], {
    text: "neuer",
    category: "verbessert",
    link: "#versionsverlauf",
  });
  assert.equal(pickAppChangeNotes("1.2.3", [], [{ version: "1.2.3", changes: ["Neu: etwas"] }])?.[0].category, "neu");
});

test("release note links resolve under the base path and reject unsafe URLs", () => {
  assert.equal(appLinkHref("?tab=live&sub=daten#aktivitaetsprognose", ""), "/?tab=live&sub=daten#aktivitaetsprognose");
  assert.equal(appLinkHref("?tab=pruefung#aktivitaetspruefung", "/repo"), "/repo/?tab=pruefung#aktivitaetspruefung");
  assert.equal(appLinkHref("#versionsverlauf", "/repo/"), "/repo/#versionsverlauf");
  assert.equal(appLinkHref("https://example.org", "/repo"), null);
  assert.equal(appLinkHref("javascript:alert(1)"), null);
  assert.equal(appLinkHref("//example.org/x"), null);
  assert.equal(appLinkHref("relative/path"), null);
});

test("manual release notes win; generated notes fill versions without a manual entry", () => {
  assert.deepEqual(
    pickAppChanges(
      "1.2.3",
      [{ version: "1.2.3", changes: ["manuell"] }],
      [{ version: "1.2.3", changes: ["automatisch"] }],
    ),
    ["manuell"],
  );
  assert.deepEqual(
    pickAppChanges("1.2.4", [], [{ version: "1.2.4", changes: ["automatisch"] }]),
    ["automatisch"],
  );
  assert.equal(pickAppChanges("1.2.5", [], []), null);
});
