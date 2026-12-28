import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  autoBumpAllowed,
  bumpVersion,
  classifyVersionBump,
  countsTowardVersionEffort,
  effortLines,
  hasBreakingChange,
  releaseNotesFromSubjects,
  structuredReleaseNotesFromSubjects,
  upsertGeneratedChangelog,
} from "../src/lib/version-bump.ts";

test("effort counts code, docs, workflows and package.json but not generated data or lockfiles", () => {
  for (const path of [
    "src/app/page.tsx",
    "src/lib/version-bump.ts",
    "tests/version-bump.test.ts",
    "scripts/bump-version.mts",
    ".github/workflows/deploy.yml",
    "README.md",
    "package.json",
    "public/sw.js",
  ]) {
    assert.equal(countsTowardVersionEffort(path), true, path);
  }
  for (const path of [
    "package-lock.json",
    "data-snapshot.json",
    "public/data/places.json",
    "public/data/storms/index.json",
    "public/models/substorm-onset/live_models.json",
    "src/lib/probabilistic-model.json",
    "src/lib/probabilistic-model-sml.json",
    "public/icons/icon-192.png",
    "next-env.d.ts",
    "src/types/global.d.ts",
    "tsconfig.tsbuildinfo",
  ]) {
    assert.equal(countsTowardVersionEffort(path), false, path);
  }
});

test("effortLines sums added and deleted lines of counted files only", () => {
  assert.equal(
    effortLines([
      { path: "src/a.ts", added: 10, deleted: 2 },
      { path: "README.md", added: 3, deleted: 4 },
      { path: "package-lock.json", added: 500, deleted: 400 },
      { path: "public/data/x.json", added: 900, deleted: 0 },
    ]),
    19,
  );
  assert.equal(effortLines([]), 0);
});

test("effort thresholds choose patch, minor or major", () => {
  assert.equal(classifyVersionBump(0), "none");
  assert.equal(classifyVersionBump(1), "patch");
  assert.equal(classifyVersionBump(99), "patch");
  assert.equal(classifyVersionBump(100), "minor");
  assert.equal(classifyVersionBump(999), "minor");
  assert.equal(classifyVersionBump(1000), "major");
  assert.equal(classifyVersionBump(5000), "major");
  assert.equal(classifyVersionBump(5, true), "major");
  assert.equal(classifyVersionBump(0, true), "major");
});

test("breaking change markers in commit messages force a major bump", () => {
  assert.equal(hasBreakingChange("Normale Nachricht ohne Marker"), false);
  assert.equal(hasBreakingChange("Betrifft etwas Wichtiges"), false);
  assert.equal(hasBreakingChange("feat: neues Oval\n\nBREAKING CHANGE: Antwortformat geändert"), true);
  assert.equal(hasBreakingChange("BREAKING-CHANGE: alt"), true);
  assert.equal(hasBreakingChange("feat(api)!: Antwortformat geändert"), true);
  assert.equal(hasBreakingChange("fix: Ausrufezeichen ohne Bedeutung!"), false);
});

test("a version already changed in the push is kept as an explicit release", () => {
  assert.equal(autoBumpAllowed("1.0.0", "1.0.0"), true);
  assert.equal(autoBumpAllowed(null, "1.0.0"), true);
  assert.equal(autoBumpAllowed("1.0.0", "2.0.0"), false);
  assert.equal(autoBumpAllowed("1.0.0", " 1.1.0 "), false);
});

test("version bumps reset lower parts and reject invalid versions", () => {
  assert.equal(bumpVersion("1.0.0", "none"), "1.0.0");
  assert.equal(bumpVersion("1.0.0", "patch"), "1.0.1");
  assert.equal(bumpVersion("1.2.3", "patch"), "1.2.4");
  assert.equal(bumpVersion("1.2.3", "minor"), "1.3.0");
  assert.equal(bumpVersion("1.9.9", "minor"), "1.10.0");
  assert.equal(bumpVersion("1.2.3", "major"), "2.0.0");
  assert.equal(bumpVersion(" 1.2.3 ", "patch"), "1.2.4");
  assert.throws(() => bumpVersion("eins", "patch"), /Ungültige SemVer-Version/);
});

test("automatic bumps derive visible release notes from commit subjects", () => {
  const subjects = [
    "feat: neue Aktivitätskachel",
    "",
    "Version 1.4.1 (Aufwand: 120 Zeilen, minor) [skip ci]",
    "Merge pull request #7 from example/branch",
    "fix: Gate für Datenalter korrigiert [skip ci]",
    "fix: Gate für Datenalter korrigiert",
  ].join("\n");
  assert.deepEqual(releaseNotesFromSubjects(subjects, "Fallback"), [
    "feat: neue Aktivitätskachel",
    "fix: Gate für Datenalter korrigiert",
  ]);

  const many = Array.from({ length: 10 }, (_, i) => `Änderung ${i + 1}`).join("\n");
  const capped = releaseNotesFromSubjects(many, "Fallback");
  assert.equal(capped.length, 9);
  assert.equal(capped.at(-1), "Weitere 2 Änderungen in dieser Version.");

  assert.deepEqual(releaseNotesFromSubjects("\nMerge branch x\n", "  Automatische Erhöhung.  "), [
    "Automatische Erhöhung.",
  ]);
  assert.deepEqual(releaseNotesFromSubjects("", ""), ["Aktualisierung der App."]);
});

test("structured release notes categorize commit subjects, write sentences and add deep links", () => {
  const subjects = [
    "feat(aktivitaet): Aktivitätsverlauf mit AL-Prüfung",
    "fix(pruefung): Driftwächter korrigiert",
    "Version 1.4.1 (Aufwand: 120 Zeilen, minor) [skip ci]",
    "Merge pull request #7 from example/branch",
    "docs: README ergänzt",
    "feat!: Format der Verlaufshinweise geändert",
  ].join("\n");
  const notes = structuredReleaseNotesFromSubjects(subjects, "Fallback");
  assert.equal(notes.length, 4);
  assert.deepEqual(notes[0], {
    text: "Aktivitätsverlauf mit AL-Prüfung.",
    category: "neu",
    link: "?tab=live&sub=daten#aktivitaetsprognose",
  });
  assert.deepEqual(notes[1], {
    text: "Driftwächter korrigiert.",
    category: "behoben",
    link: "?tab=pruefung#aktivitaetspruefung",
  });
  assert.equal(notes[2].category, "verbessert");
  assert.equal(notes[3].category, "wichtig");
  assert.equal(notes[3].text, "Format der Verlaufshinweise geändert.");
  assert.deepEqual(structuredReleaseNotesFromSubjects("\nMerge branch x\n", "Aktualisierung"), [
    { text: "Aktualisierung.", category: "verbessert" },
  ]);
});

test("generated changelog stores date, build and structured notes when given", () => {
  const updated = upsertGeneratedChangelog(
    [],
    "1.5.0",
    ["Aktivitätsverlauf ergänzt."],
    20,
    {
      date: "2026-12-27",
      build: "abcdef1",
      notes: [{ text: "Aktivitätsverlauf ergänzt.", category: "neu", link: "#versionsverlauf" }],
    },
  );
  assert.deepEqual(updated, [
    {
      version: "1.5.0",
      date: "2026-12-27",
      build: "abcdef1",
      changes: ["Aktivitätsverlauf ergänzt."],
      notes: [{ text: "Aktivitätsverlauf ergänzt.", category: "neu", link: "#versionsverlauf" }],
    },
  ]);
});

test("generated changelog keeps newest entries and replaces the same version", () => {
  const existing = [
    { version: "1.4.1", changes: ["alt"] },
    { version: "1.4.0", changes: ["noch älter"] },
  ];
  const added = upsertGeneratedChangelog(existing, "1.4.2", ["neu", "  ", "zweite"]);
  assert.deepEqual(added, [
    { version: "1.4.2", changes: ["neu", "zweite"] },
    { version: "1.4.1", changes: ["alt"] },
    { version: "1.4.0", changes: ["noch älter"] },
  ]);
  const replaced = upsertGeneratedChangelog(added, "1.4.2", ["ersetzt"], 2);
  assert.deepEqual(replaced, [
    { version: "1.4.2", changes: ["ersetzt"] },
    { version: "1.4.1", changes: ["alt"] },
  ]);
  assert.deepEqual(upsertGeneratedChangelog([], "1.4.3", []), [
    { version: "1.4.3", changes: ["Aktualisierung der App."] },
  ]);
});

test("deploy workflow commits generated notes with every automatic version bump", () => {
  const workflow = readFileSync(
    new URL("../.github/workflows/deploy.yml", import.meta.url),
    "utf8",
  );
  assert.match(workflow, /scripts\/bump-version\.mts/);
  assert.match(
    workflow,
    /git add package\.json package-lock\.json src\/lib\/generated-changelog\.json/,
  );
});
