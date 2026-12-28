import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatBuildId } from "../src/lib/app-version.ts";
import {
  fetchPwaVersionInfo,
  isNewerPwaVersion,
  parsePwaVersionInfo,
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
