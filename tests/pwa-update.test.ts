import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatBuildId } from "../src/lib/app-version.ts";
import {
  fetchPwaVersionInfo,
  isNewerPwaVersion,
  parsePwaVersionInfo,
  pwaReloadUrl,
  pwaVersionUrl,
  reconcilePwaUpdate,
  type PwaVersionInfo,
} from "../src/lib/pwa-update.ts";

const current: PwaVersionInfo = {
  version: "1.0.0",
  build: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  builtAt: "2026-12-25T10:00:00.000Z",
};

test("version.json parser accepts valid payloads and rejects broken files", () => {
  assert.deepEqual(parsePwaVersionInfo(current), current);
  assert.equal(parsePwaVersionInfo(null), null);
  assert.equal(parsePwaVersionInfo({ version: "", build: "aaaaaaa", builtAt: current.builtAt }), null);
  assert.equal(parsePwaVersionInfo({ version: "1.0.1", build: "", builtAt: current.builtAt }), null);
  assert.equal(parsePwaVersionInfo({ version: "1.0.1", build: "bbbbbbb", builtAt: "gestern" }), null);
  assert.equal(parsePwaVersionInfo({ version: 1, build: "bbbbbbb", builtAt: current.builtAt }), null);
  assert.equal(parsePwaVersionInfo({ ...current, sequence: 42 })?.sequence, 42);
  for (const bad of [0, -1, 1.5, "42", null]) {
    const parsed = parsePwaVersionInfo({ ...current, sequence: bad });
    assert.equal(parsed?.sequence, undefined);
    assert.equal("sequence" in (parsed ?? {}), false);
  }
});

test("version.json parser keeps optional release notes and drops invalid entries", () => {
  const withChanges = parsePwaVersionInfo({
    ...current,
    changes: ["Neue Kachel", "  " , 42, "Gate korrigiert"],
  });
  assert.deepEqual(withChanges?.changes, ["Neue Kachel", "Gate korrigiert"]);
  const withoutChanges = parsePwaVersionInfo({ ...current, changes: ["", null] });
  assert.equal(withoutChanges?.changes, undefined);
  assert.equal("changes" in (withoutChanges ?? {}), false);
});

test("version.json parser keeps structured notes, infers categories and drops unsafe links", () => {
  const parsed = parsePwaVersionInfo({
    ...current,
    notes: [
      { text: "Neue Kachel", category: "neu", link: "?tab=live#aktivitaetsprognose" },
      { text: "Fehler behoben", link: "javascript:alert(1)" },
      { text: "  ", category: "fix" },
      42,
    ],
  });
  assert.deepEqual(parsed?.notes, [
    { text: "Neue Kachel", category: "neu", link: "?tab=live#aktivitaetsprognose" },
    { text: "Fehler behoben", category: "behoben" },
  ]);
  const flattened = parsePwaVersionInfo({ ...current, notes: [{ text: "x", category: "erfunden" }] });
  assert.equal(flattened?.notes?.[0].category, "verbessert");
});

test("update check flags newer builds and ignores identical or stale version files", () => {
  assert.equal(isNewerPwaVersion(current, current), false);
  assert.equal(formatBuildId(current.build), "aaaaaaa");

  assert.equal(
    isNewerPwaVersion(
      { version: "1.0.0", build: "bbbbbbb", builtAt: "2026-12-25T10:05:00.000Z" },
      current,
    ),
    true,
    "a later build with the same version number is an update",
  );
  assert.equal(
    isNewerPwaVersion(
      { version: "1.0.1", build: "bbbbbbb", builtAt: "2026-12-25T10:05:00.000Z" },
      current,
    ),
    true,
  );
  assert.equal(
    isNewerPwaVersion(
      { version: "1.0.0", build: "bbbbbbb", builtAt: "2026-12-25T09:55:00.000Z" },
      current,
    ),
    false,
    "a stale cached version.json must not prompt while the open build is newer",
  );
  assert.equal(
    isNewerPwaVersion(
      { version: "1.1.0", build: "bbbbbbb", builtAt: current.builtAt },
      current,
    ),
    true,
    "without differing build times, a higher SemVer version wins",
  );
  assert.equal(
    isNewerPwaVersion(
      { version: "0.9.0", build: "bbbbbbb", builtAt: current.builtAt },
      current,
    ),
    false,
  );
});

test("deployment sequence orders builds ahead of build time and SemVer", () => {
  const currentSequence = { ...current, sequence: 41 };
  const retriedOlder = {
    ...current,
    version: "1.0.1",
    build: "bbbbbbb",
    builtAt: "2026-12-26T10:00:00.000Z",
    sequence: 40,
  };
  assert.equal(
    isNewerPwaVersion(retriedOlder, currentSequence),
    false,
    "a retried older workflow run must not look newer because it has a later build time",
  );
  const nextRun = {
    ...current,
    build: "ccccccc",
    builtAt: "2026-12-25T09:00:00.000Z",
    sequence: 42,
  };
  assert.equal(isNewerPwaVersion(nextRun, currentSequence), true);
  assert.equal(
    isNewerPwaVersion({ ...current, build: "bbbbbbb", builtAt: "2026-12-26T10:00:00.000Z" }, current),
    true,
    "without a sequence the build time still detects newer builds",
  );
});

test("reload URL uses a fresh cache-busting token and keeps app navigation", () => {
  const reloaded = new URL(
    pwaReloadUrl(
      "https://example.test/substorm-aurora-app/?tab=live&sub=daten#aktivitaetsverlauf",
      "abcdef1234567890",
      1700,
    ),
  );
  assert.equal(reloaded.pathname, "/substorm-aurora-app/");
  assert.equal(reloaded.searchParams.get("_v"), "abcdef1-1700");
  assert.equal(reloaded.searchParams.has("reload"), false);
  assert.equal(reloaded.searchParams.get("tab"), "live");
  assert.equal(reloaded.searchParams.get("sub"), "daten");
  assert.equal(reloaded.hash, "#aktivitaetsverlauf");
  const second = new URL(pwaReloadUrl(reloaded.toString(), "abcdef1234567890", 1701));
  assert.notEqual(second.searchParams.get("_v"), reloaded.searchParams.get("_v"));
  assert.equal(new URL(pwaReloadUrl("https://example.test/", "", 1700)).searchParams.get("_v"), "new-1700");
});

test("update notice checks every tab, throttles return events and reloads cache-safely", () => {
  const source = readFileSync(
    new URL("../src/components/PwaUpdateNotice.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /isInstalledStandalone|display-mode/);
  assert.match(source, /const CHECK_INTERVAL_MS = 15 \* 60_000;/);
  assert.match(source, /const MIN_CHECK_SPACING_MS = 60_000;/);
  assert.match(source, /if \(!force && now - lastCheckAt < MIN_CHECK_SPACING_MS\) return;/);
  assert.match(source, /void check\(true\);/);
  assert.match(
    source,
    /const onInterval = \(\) => \{\s*if \(document\.visibilityState === "visible"\) void check\(true\);\s*\};/,
  );
  assert.match(source, /window\.setInterval\(onInterval, CHECK_INTERVAL_MS\)/);
  assert.match(source, /document\.addEventListener\("visibilitychange", onVisible\)/);
  assert.match(source, /window\.addEventListener\("online", onOnline\)/);
  assert.match(source, /window\.addEventListener\("pageshow", onPageShow\)/);
  assert.match(source, /window\.addEventListener\("focus", onFocus\)/);
  assert.match(source, /pwaReloadUrl\(window\.location\.href, update\.build\)/);
  assert.match(source, /RELOAD_FALLBACK_MS/);
  assert.doesNotMatch(source, /refreshPwaServiceWorkers|pwaScopeUrl/);

  const worker = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.doesNotMatch(worker, /addEventListener\("fetch"/);
  assert.match(worker, /event\.waitUntil\(self\.skipWaiting\(\)\)/);
  const alerts = readFileSync(
    new URL("../src/components/useObserverAlert.ts", import.meta.url),
    "utf8",
  );
  assert.match(alerts, /updateViaCache: "none"/);
  const route = readFileSync(
    new URL("../src/app/version.json/route.ts", import.meta.url),
    "utf8",
  );
  assert.match(route, /Cache-Control/);
  assert.match(route, /no-store/);
  assert.match(route, /APP_BUILD_SEQUENCE/);
  const deploy = readFileSync(
    new URL("../.github/workflows/deploy.yml", import.meta.url),
    "utf8",
  );
  assert.match(
    deploy,
    /NEXT_PUBLIC_BUILD_SEQUENCE: \$\{\{ github\.event_name == 'workflow_run' && github\.event\.workflow_run\.id \|\| github\.run_id \}\}/,
  );
});

test("PWA update notice can collapse details and be postponed for the session without storage", () => {
  const source = readFileSync(new URL("../src/components/PwaUpdateNotice.tsx", import.meta.url), "utf8");
  assert.match(source, /data-pwa-update-postpone/);
  assert.match(source, />\s*Später\s*</);
  assert.match(source, /aria-expanded=\{detailsOpen\}/);
  assert.match(source, /Details ausblenden/);
  assert.match(source, /Details anzeigen/);
  assert.match(source, /data-pwa-update-notes/);
  assert.match(source, /Wird beim nächsten Öffnen der App wieder angezeigt/);
  assert.match(source, /postponed\?\.build === update\.build && postponed\.version === update\.version/);
  assert.doesNotMatch(source, /localStorage|sessionStorage/, "postponing stays in memory, no new storage");
});

test("valid responses reconcile notices while invalid responses preserve them", () => {
  const newer = { ...current, build: "bbbbbbb", builtAt: "2026-12-25T10:05:00.000Z" };
  const next = { ...current, build: "ccccccc", builtAt: "2026-12-25T10:10:00.000Z" };
  assert.equal(reconcilePwaUpdate(null, newer, current), newer);
  assert.equal(reconcilePwaUpdate(newer, { ...newer }, current), newer);
  assert.equal(reconcilePwaUpdate(newer, null, current), newer);
  assert.equal(reconcilePwaUpdate(newer, current, current), null);
  assert.equal(reconcilePwaUpdate(newer, next, current), next);
});

test("timeout covers response body and aborts the request; retries can succeed", async () => {
  const originalFetch = globalThis.fetch;
  let requestSignal: AbortSignal | undefined;
  try {
    globalThis.fetch = (async (_url, init) => {
      requestSignal = init?.signal as AbortSignal;
      return { ok: true, json: () => new Promise(() => {}) } as unknown as Response;
    }) as typeof fetch;
    await assert.rejects(fetchPwaVersionInfo("/version.json", new AbortController().signal, fetch, 20));
    assert.equal(requestSignal?.aborted, true);
    globalThis.fetch = (async () => ({ ok: true, json: async () => current }) as Response) as typeof fetch;
    assert.deepEqual(await fetchPwaVersionInfo("/version.json", new AbortController().signal, fetch, 100), current);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("abort, HTTP errors, invalid JSON and broken payloads do not block retries", async () => {
  const originalFetch = globalThis.fetch;
  let requestSignal: AbortSignal | undefined;
  try {
    globalThis.fetch = (async (_url, init) => {
      requestSignal = init?.signal as AbortSignal;
      return new Promise<Response>(() => {});
    }) as typeof fetch;
    const controller = new AbortController();
    const pending = fetchPwaVersionInfo("/version.json", controller.signal, fetch, 1_000);
    controller.abort();
    await assert.rejects(pending);
    assert.equal(requestSignal?.aborted, true);
    globalThis.fetch = (async () => ({ ok: false }) as Response) as typeof fetch;
    assert.equal(await fetchPwaVersionInfo("/version.json", new AbortController().signal, fetch), null);
    globalThis.fetch = (async () => new Response("{invalid")) as typeof fetch;
    await assert.rejects(fetchPwaVersionInfo("/version.json", new AbortController().signal, fetch), SyntaxError);
    globalThis.fetch = (async () => ({ ok: true, json: async () => ({}) }) as Response) as typeof fetch;
    assert.equal(await fetchPwaVersionInfo("/version.json", new AbortController().signal, fetch), null);
    globalThis.fetch = (async () => ({ ok: true, json: async () => current }) as Response) as typeof fetch;
    assert.deepEqual(await fetchPwaVersionInfo("/version.json", new AbortController().signal, fetch), current);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("timeout releases a hung fetch even if it ignores abort", async () => {
  let requestSignal: AbortSignal | undefined;
  const hungFetch = (async (_url, init) => {
    requestSignal = init?.signal as AbortSignal;
    return new Promise<Response>(() => {});
  }) as typeof fetch;
  await assert.rejects(fetchPwaVersionInfo("/version.json", new AbortController().signal, hungFetch, 20));
  assert.equal(requestSignal?.aborted, true);
  const successfulFetch = (async () => Response.json(current)) as typeof fetch;
  assert.deepEqual(await fetchPwaVersionInfo("/version.json", new AbortController().signal, successfulFetch), current);
});

test("PWA update notice cleans up and releases the in-flight guard", () => {
  const source = readFileSync(new URL("../src/components/PwaUpdateNotice.tsx", import.meta.url), "utf8");
  assert.match(source, /new AbortController/);
  assert.match(source, /fetchPwaVersionInfo\([^;]*controller\.signal/);
  assert.match(source, /controller\.abort\(\)/);
  assert.match(source, /finally\s*\{[\s\S]*inFlight = false;/);
  assert.match(source, /setReloading\(false\)/);
});

test("version file URL follows the configured base path", () => {
  const previous = process.env.NEXT_PUBLIC_BASE_PATH;
  try {
    delete process.env.NEXT_PUBLIC_BASE_PATH;
    assert.equal(pwaVersionUrl(), "/version.json");
    process.env.NEXT_PUBLIC_BASE_PATH = "/substorm-aurora-app/";
    assert.equal(pwaVersionUrl(), "/substorm-aurora-app/version.json");
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_BASE_PATH;
    else process.env.NEXT_PUBLIC_BASE_PATH = previous;
  }
});
