/**
 * Syncs the PWA repository with a data release tag from kai1973i/substorm-aurora-data.
 *
 * Usage:
 *   node --experimental-strip-types scripts/sync-data-snapshot.mts --sync --tag data-2026.12.28
 *   node --experimental-strip-types scripts/sync-data-snapshot.mts --sync --tag data-2026.12.28 --data-repo-dir /path/to/data-tag
 *   node --experimental-strip-types scripts/sync-data-snapshot.mts --check
 *
 * --sync downloads release-manifest.json and all listed core and immutable PWA data
 * files from the data tag (or reads them from a local data-repo directory at that tag),
 * copies the three daily verification files as embedded fallback, writes
 * data-snapshot.json, removes stale snapshot files under public/models and public/data
 * and verifies all hashes. The immutable manifest never contains the daily files.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DAILY_FALLBACK_FILES,
  DATA_REPO_RAW_BASE,
  DATA_SNAPSHOT_FILE,
  isAllowedSnapshotPath,
  isDailyFallbackPath,
  isValidReleaseTag,
  parseSnapshotFile,
  verifyDataSnapshot,
  walkFiles,
  type DataSnapshot,
} from "./lib/data-snapshot.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);

function valueOf(flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index >= 0 && args[index + 1] ? args[index + 1] : undefined;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

async function fetchBuffer(url: string): Promise<Buffer> {
  const response = await fetch(url, {
    headers: { "User-Agent": "substorm-aurora-app-snapshot" },
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} für ${url}`);
  return Buffer.from(await response.arrayBuffer());
}

async function readSource(
  relPath: string,
  tag: string,
  localDir: string | null,
): Promise<Buffer> {
  if (localDir) {
    const abs = join(localDir, relPath);
    if (!existsSync(abs) || !statSync(abs).isFile()) {
      throw new Error(`Datei fehlt im Daten-Repo-Stand ${tag}: ${relPath}`);
    }
    return readFileSync(abs);
  }
  return fetchBuffer(`${DATA_REPO_RAW_BASE}/${tag}/${relPath}`);
}

function pruneDirectory(root: string, relDir: string, keep: Set<string>): void {
  const absDir = join(root, relDir);
  if (!existsSync(absDir)) return;
  for (const entry of readdirSync(absDir, { withFileTypes: true })) {
    const rel = `${relDir}/${entry.name}`;
    const abs = join(absDir, entry.name);
    if (entry.isDirectory()) {
      pruneDirectory(root, rel, keep);
      if (readdirSync(abs).length === 0) rmSync(abs, { recursive: true, force: true });
    } else if (entry.isFile() && !keep.has(rel)) {
      rmSync(abs, { force: true });
    }
  }
}

async function sync(tag: string, localDir: string | null): Promise<void> {
  if (!isValidReleaseTag(tag)) fail(`Ungültiger Tag: ${tag} (erwartet data-JJJJ.MM.TT)`);
  if (localDir && !existsSync(localDir)) fail(`Daten-Repo-Verzeichnis fehlt: ${localDir}`);

  const manifestBytes = await readSource("release-manifest.json", tag, localDir);
  const manifestText = manifestBytes.toString("utf8");
  const manifest = parseSnapshotFile(manifestText, "release-manifest.json");
  if (manifest.dataRelease !== tag) {
    fail(`Manifest-Tag ${manifest.dataRelease} passt nicht zu --tag ${tag}.`);
  }

  const tasks: Array<{ sourcePath: string; destPath: string; expected?: { bytes: number; sha256: string } }> = [];
  for (const entry of manifest.core) {
    if (entry.dataPath !== entry.pwaPath || !entry.pwaPath.startsWith("src/lib/")) {
      fail(`Ungültiger Kern-Eintrag im Manifest: ${entry.pwaPath}`);
    }
    tasks.push({
      sourcePath: entry.dataPath,
      destPath: entry.pwaPath,
      expected: { bytes: entry.bytes, sha256: entry.sha256 },
    });
  }
  for (const entry of manifest.pwaData) {
    if (!isAllowedSnapshotPath(entry.pwaPath) || isDailyFallbackPath(entry.pwaPath)) {
      fail(`Nicht erlaubte PWA-Datei im Manifest: ${entry.pwaPath}`);
    }
    tasks.push({
      sourcePath: entry.pwaPath,
      destPath: entry.pwaPath,
      expected: { bytes: entry.bytes, sha256: entry.sha256 },
    });
  }
  for (const path of DAILY_FALLBACK_FILES) {
    tasks.push({ sourcePath: path, destPath: path });
  }

  const results = new Array<Buffer>(tasks.length);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const index = next++;
      if (index >= tasks.length) return;
      const task = tasks[index];
      const buffer = await readSource(task.sourcePath, tag, localDir);
      if (task.expected) {
        const actualBytes = buffer.length;
        if (actualBytes !== task.expected.bytes) {
          throw new Error(`${task.sourcePath}: ${actualBytes} statt ${task.expected.bytes} Bytes im Daten-Tag ${tag}.`);
        }
        const { createHash } = await import("node:crypto");
        const actualSha = createHash("sha256").update(buffer).digest("hex");
        if (actualSha !== task.expected.sha256) {
          throw new Error(`${task.sourcePath}: SHA-256 passt nicht zum Manifest des Daten-Tags ${tag}.`);
        }
      }
      results[index] = buffer;
    }
  };
  await Promise.all(Array.from({ length: 8 }, () => worker()));

  for (let i = 0; i < tasks.length; i++) {
    const dest = join(ROOT, tasks[i].destPath);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, results[i]);
  }
  writeFileSync(join(ROOT, DATA_SNAPSHOT_FILE), manifestBytes);

  const keep = new Set<string>([
    ...manifest.pwaData.map((entry) => entry.pwaPath),
    ...DAILY_FALLBACK_FILES,
  ]);
  pruneDirectory(ROOT, "public/models", keep);
  pruneDirectory(ROOT, "public/data", keep);

  const issues = verifyDataSnapshot(ROOT);
  if (issues.length > 0) {
    console.error("Datenstand-Prüfung fehlgeschlagen:");
    for (const issue of issues) console.error(`- ${issue}`);
    process.exit(1);
  }
  console.log(
    `Datenstand ${tag} übernommen: ${manifest.core.length} Kern-Dateien, ${manifest.pwaData.length} PWA-Dateien, ${DAILY_FALLBACK_FILES.length} Rückfalldateien.`,
  );
}

async function main(): Promise<void> {
  if (args.includes("--sync")) {
    const tag = valueOf("--tag");
    if (!tag) fail("Aufruf: --sync --tag data-JJJJ.MM.TT [--data-repo-dir <Pfad>]");
    await sync(tag, valueOf("--data-repo-dir") ? resolve(valueOf("--data-repo-dir")!) : null);
    return;
  }
  if (args.includes("--check") || args.length === 0) {
    const issues = verifyDataSnapshot(ROOT);
    if (issues.length > 0) {
      console.error("Datenstand-Prüfung fehlgeschlagen:");
      for (const issue of issues) console.error(`- ${issue}`);
      process.exit(1);
    }
    const snapshot = parseSnapshotFile(readFileSync(join(ROOT, DATA_SNAPSHOT_FILE), "utf8"), DATA_SNAPSHOT_FILE);
    console.log(
      `Datenstand gültig: ${snapshot.dataRelease} (${snapshot.core.length} Kern-Dateien, ${snapshot.pwaData.length} PWA-Dateien, ${DAILY_FALLBACK_FILES.length} Rückfalldateien).`,
    );
    return;
  }
  fail("Aufruf: --sync --tag data-JJJJ.MM.TT [--data-repo-dir <Pfad>] | --check");
}

await main();
