/**
 * Erhöht package.json und package-lock.json nach dem Aufwand eines Push-Bereichs und
 * schreibt bei jeder automatischen Erhöhung sichtbare Versionshinweise in
 * src/lib/generated-changelog.json.
 * Aufruf:
 *   node --experimental-strip-types scripts/bump-version.mts \
 *     --before <sha> --after <sha> [--dry-run]
 *
 * Schreibt bump, version, effort und changelog_updated nach $GITHUB_OUTPUT, wenn gesetzt.
 * Eine in diesem Push bereits geänderte package.json-Version bleibt unverändert.
 * Führt selbst keinen Git-Commit und keinen Push aus.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  autoBumpAllowed,
  bumpVersion,
  classifyVersionBump,
  effortLines,
  hasBreakingChange,
  structuredReleaseNotesFromSubjects,
  upsertGeneratedChangelog,
  MAX_GENERATED_CHANGELOG_ENTRIES,
  type ChangedFile,
  type GeneratedChangelogEntry,
} from "../src/lib/version-bump.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
function valueOf(flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

const before = valueOf("--before");
const after = valueOf("--after");
const dryRun = args.includes("--dry-run");
if (!before || !after) {
  console.error(
    "Aufruf: node --experimental-strip-types scripts/bump-version.mts --before <sha> --after <sha> [--dry-run]",
  );
  process.exit(1);
}

function git(gitArgs: string[]): string {
  return execFileSync("git", gitArgs, { cwd: root, encoding: "utf8" });
}

for (const sha of [before, after]) {
  try {
    execFileSync("git", ["cat-file", "-e", `${sha}^{commit}`], { cwd: root, stdio: "ignore" });
  } catch {
    console.error(`Commit ${sha} nicht gefunden; bitte die vollständige Git-Historie auschecken.`);
    process.exit(1);
  }
}

const numstat = git(["diff", "--numstat", "--no-renames", before, after]).trim();
const files: ChangedFile[] = numstat
  ? numstat
      .split("\n")
      .map((line) => {
        const [addedRaw, deletedRaw, ...pathParts] = line.split("\t");
        return {
          path: pathParts.join("\t"),
          added: addedRaw === "-" ? 0 : Number(addedRaw),
          deleted: deletedRaw === "-" ? 0 : Number(deletedRaw),
        };
      })
      .filter((file) => Number.isFinite(file.added) && Number.isFinite(file.deleted))
  : [];

const messages = git(["log", "--format=%B", `${before}..${after}`]);
const subjects = git(["log", "--format=%s", `${before}..${after}`]);
const effort = effortLines(files);
const breaking = hasBreakingChange(messages);

const pkgPath = resolve(root, "package.json");
const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { version?: unknown };
if (typeof pkg.version !== "string") {
  console.error("package.json enthält keine Version.");
  process.exit(1);
}
let previousVersion: string | null = null;
try {
  const previousPkg = JSON.parse(git(["show", `${before}:package.json`])) as { version?: unknown };
  if (typeof previousPkg.version === "string") previousVersion = previousPkg.version;
} catch {
  // Kein package.json im Basiscommit: normale automatische Erhöhung.
}
const manualRelease = !autoBumpAllowed(previousVersion, pkg.version);
const bump = manualRelease ? "none" : classifyVersionBump(effort, breaking);
const nextVersion = bump === "none" ? pkg.version.trim() : bumpVersion(pkg.version, bump);
const automaticBump = !manualRelease && bump !== "none" && nextVersion !== pkg.version.trim();

console.log(
  `Aufwand: ${effort} Zeilen${breaking ? " (Breaking Change)" : ""} → ${bump}` +
    (manualRelease
      ? `; Version in package.json bereits auf ${pkg.version.trim()} gesetzt, keine automatische Erhöhung.`
      : nextVersion === pkg.version.trim()
        ? `; Version bleibt ${pkg.version.trim()}.`
        : `; Version ${pkg.version.trim()} → ${nextVersion}.`),
);

let changelogUpdated = false;
if (automaticBump) {
  const notes = structuredReleaseNotesFromSubjects(
    subjects,
    `Automatische Versionserhöhung auf ${nextVersion} (${bump}, ${effort} gezählte Zeilen)`,
  );
  const changes = notes.map((note) => note.text);
  let releaseDate: string | undefined;
  let releaseBuild: string | undefined;
  try {
    releaseDate = git(["show", "-s", "--format=%cs", after]).trim();
    releaseBuild = git(["rev-parse", "--short=7", after]).trim();
  } catch {
    // Ohne Git-Datum/Build bleibt der Eintrag trotzdem gültig.
  }
  const changelogPath = resolve(root, "src/lib/generated-changelog.json");
  let existing: GeneratedChangelogEntry[] = [];
  if (existsSync(changelogPath)) {
    try {
      const parsed = JSON.parse(readFileSync(changelogPath, "utf8")) as unknown;
      if (Array.isArray(parsed)) existing = parsed as GeneratedChangelogEntry[];
    } catch {
      console.error("src/lib/generated-changelog.json ist kein gültiges JSON.");
      process.exit(1);
    }
  }
  const updated = upsertGeneratedChangelog(
    existing,
    nextVersion,
    changes,
    MAX_GENERATED_CHANGELOG_ENTRIES,
    { date: releaseDate, build: releaseBuild, notes },
  );
  console.log(`Versionshinweise für ${nextVersion}: ${notes.length}`);
  for (const note of notes) console.log(`- [${note.category}] ${note.text}`);
  if (!dryRun) {
    writeFileSync(changelogPath, `${JSON.stringify(updated, null, 2)}\n`, "utf8");
    changelogUpdated = true;
  }
}

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `bump=${bump}\nversion=${nextVersion}\neffort=${effort}\nchangelog_updated=${changelogUpdated}\n`,
  );
}

if (!dryRun && automaticBump) {
  execFileSync("npm", ["version", nextVersion, "--no-git-tag-version", "--allow-same-version"], {
    cwd: root,
    stdio: ["ignore", "ignore", "inherit"],
  });
}
