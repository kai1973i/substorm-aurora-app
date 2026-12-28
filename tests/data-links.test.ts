import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ACTIVITY_VERIFICATION_DATA_URL,
  LIVE_OPERATIONAL_DATA_URL,
  ONSET_VERIFICATION_DATA_URL,
  fetchJsonWithEmbeddedFallback,
  parseLiveOperational,
} from "../src/lib/data-links.ts";

test("daily verification URLs point to the data repository", () => {
  for (const url of [
    ONSET_VERIFICATION_DATA_URL,
    ACTIVITY_VERIFICATION_DATA_URL,
    LIVE_OPERATIONAL_DATA_URL,
  ]) {
    assert.match(
      url,
      /^https:\/\/raw\.githubusercontent\.com\/kai1973i\/substorm-aurora-data\/main\/public\/data\//,
    );
    assert.doesNotMatch(url, /substorm-aurora-forecast|kai1973i\.github\.io/);
  }
  assert.match(ONSET_VERIFICATION_DATA_URL, /\/onset-verification\.json$/);
  assert.match(ACTIVITY_VERIFICATION_DATA_URL, /\/activity-verification\.json$/);
  assert.match(LIVE_OPERATIONAL_DATA_URL, /\/validation-live-operational\.json$/);
});

test("live operational parser accepts status files and rejects broken input", () => {
  assert.deepEqual(parseLiveOperational({ generatedAt: "2026-12-28T00:00:00Z", status: "test_locked" }), {
    generatedAt: "2026-12-28T00:00:00Z",
    status: "test_locked",
  });
  assert.ok(parseLiveOperational({ generatedAt: null, status: "ok" }));
  assert.equal(parseLiveOperational(null), null);
  assert.equal(parseLiveOperational({ status: "erfunden" }), null);
  assert.equal(parseLiveOperational({ status: "ok", generatedAt: 5 }), null);
});

test("daily fetch uses live data when valid and falls back to the embedded file on errors", async () => {
  const parse = (raw: unknown): { value: number } | null =>
    raw && typeof raw === "object" && typeof (raw as { value?: unknown }).value === "number"
      ? { value: (raw as { value: number }).value }
      : null;
  const embedded = { value: 7 };

  const live = await fetchJsonWithEmbeddedFallback({
    url: "https://example.invalid/daily.json",
    embedded,
    parse,
    fetchImpl: (async () => Response.json({ value: 42 })) as typeof fetch,
  });
  assert.deepEqual(live, { value: { value: 42 }, source: "live", error: null });

  const notFound = await fetchJsonWithEmbeddedFallback({
    url: "https://example.invalid/daily.json",
    embedded,
    parse,
    fetchImpl: (async () => new Response("not found", { status: 404 })) as typeof fetch,
  });
  assert.deepEqual(notFound.value, embedded);
  assert.equal(notFound.source, "embedded");
  assert.match(notFound.error ?? "", /HTTP 404/);

  const invalid = await fetchJsonWithEmbeddedFallback({
    url: "https://example.invalid/daily.json",
    embedded,
    parse,
    fetchImpl: (async () => Response.json({ value: "falsch" })) as typeof fetch,
  });
  assert.deepEqual(invalid.value, embedded);
  assert.equal(invalid.source, "embedded");
  assert.match(invalid.error ?? "", /unbekanntes Format/);

  const network = await fetchJsonWithEmbeddedFallback({
    url: "https://example.invalid/daily.json",
    embedded,
    parse,
    fetchImpl: (async () => {
      throw new Error("Netzwerk weg");
    }) as typeof fetch,
  });
  assert.deepEqual(network.value, embedded);
  assert.equal(network.source, "embedded");
  assert.match(network.error ?? "", /Netzwerk weg/);

  const noFallback = await fetchJsonWithEmbeddedFallback({
    url: "https://example.invalid/daily.json",
    embedded: null,
    parse,
    fetchImpl: (async () => new Response("", { status: 503 })) as typeof fetch,
  });
  assert.equal(noFallback.value, null);
  assert.equal(noFallback.source, "embedded");
  assert.match(noFallback.error ?? "", /HTTP 503/);
});

test("verification and live views load daily files at runtime with embedded fallback", async () => {
  for (const path of [
    "src/components/OnsetLiveSection.tsx",
    "src/components/ActivityHistoryCard.tsx",
    "src/components/ValidationTab.tsx",
    "src/components/ActivityCheckPanel.tsx",
  ]) {
    const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
    assert.match(source, /fetchJsonWithEmbeddedFallback/);
    assert.match(source, /VERIFICATION_FALLBACK|verificationFallback|fallbackLiveOp|fallbackOnsetVerification/);
    assert.doesNotMatch(source, /`\$\{basePath\}\/data\/(?:onset|activity)-verification\.json`/);
    assert.doesNotMatch(source, /import\s+\{\s*fetch(?:Onset|Activity)Verification/);
  }
});

