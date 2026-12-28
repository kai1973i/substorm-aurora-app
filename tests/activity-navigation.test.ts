import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ACTIVITY_ANCHORS,
  ONSET_ANCHORS,
  activityHashChangeTarget,
  isOnsetAnchorHash,
  onsetHashChangeTarget,
  isActivityAnchorHash,
  normalizeActivityHash,
  resolveLiveSubTabFromLink,
} from "../src/lib/activity-navigation.ts";

const LIVE_SUBTABS = ["uebersicht", "vor-ort", "einstellungen", "daten"];

test("activity deep links land on the detailed tile in Daten & Modelle", () => {
  for (const anchor of ACTIVITY_ANCHORS) {
    assert.equal(isActivityAnchorHash(`#${anchor}`), true, anchor);
    assert.equal(isActivityAnchorHash(anchor), true, anchor);
    assert.equal(isActivityAnchorHash(`#%61${anchor.slice(1)}`), true, `encoded ${anchor}`);
    // Old overview links must still resolve to the detailed tile.
    assert.equal(
      resolveLiveSubTabFromLink({
        tab: "live",
        sub: "uebersicht",
        hash: `#${anchor}`,
        liveSubTabs: LIVE_SUBTABS,
      }),
      "daten",
      anchor,
    );
    assert.equal(
      resolveLiveSubTabFromLink({
        tab: null,
        sub: null,
        hash: `#${anchor}`,
        liveSubTabs: LIVE_SUBTABS,
      }),
      "daten",
      anchor,
    );
    assert.deepEqual(activityHashChangeTarget(`#${anchor}`), { tab: "live", sub: "daten" });
  }
});

test("non-activity anchors do not hijack the selected sub tab", () => {
  for (const hash of ["", "#aktivitaetsampel", "#aktivitaetspruefung", "#schnellstatus"]) {
    assert.equal(isActivityAnchorHash(hash), false, hash);
    assert.equal(activityHashChangeTarget(hash), null, hash);
    assert.equal(
      resolveLiveSubTabFromLink({
        tab: "live",
        sub: "vor-ort",
        hash,
        liveSubTabs: LIVE_SUBTABS,
      }),
      "vor-ort",
      hash,
    );
  }
  // A valid "sub" parameter is kept when no activity anchor is present.
  assert.equal(
    resolveLiveSubTabFromLink({
      tab: null,
      sub: "einstellungen",
      hash: "",
      liveSubTabs: LIVE_SUBTABS,
    }),
    "einstellungen",
  );
  // Invalid sub tabs are ignored.
  assert.equal(
    resolveLiveSubTabFromLink({ tab: null, sub: "unbekannt", hash: "", liveSubTabs: LIVE_SUBTABS }),
    null,
  );
  // Activity anchors do not switch another main tab to the live sub tab.
  assert.equal(
    resolveLiveSubTabFromLink({
      tab: "pruefung",
      sub: "daten",
      hash: "#aktivitaetsverlauf",
      liveSubTabs: LIVE_SUBTABS,
    }),
    "daten",
  );
  assert.equal(
    resolveLiveSubTabFromLink({
      tab: "pruefung",
      sub: null,
      hash: "#aktivitaetsverlauf",
      liveSubTabs: LIVE_SUBTABS,
    }),
    null,
  );
});

test("onset deep link opens the details sub tab and second-model disclosure", () => {
  for (const anchor of ONSET_ANCHORS) {
    assert.equal(isOnsetAnchorHash(`#${anchor}`), true, anchor);
    assert.equal(isOnsetAnchorHash(anchor), true, anchor);
    assert.equal(
      resolveLiveSubTabFromLink({
        tab: "live",
        sub: "uebersicht",
        hash: `#${anchor}`,
        liveSubTabs: LIVE_SUBTABS,
      }),
      "daten",
      anchor,
    );
    assert.deepEqual(onsetHashChangeTarget(`#${anchor}`), { tab: "live", sub: "daten" });
  }
});

test("page shares onset models and exposes a compact overview card", () => {
  const page = readFileSync(new URL("../src/app/page.tsx", import.meta.url), "utf8");
  const section = readFileSync(
    new URL("../src/components/OnsetLiveSection.tsx", import.meta.url),
    "utf8",
  );
  assert.match(page, /<OnsetSummaryCard\b/);
  assert.match(page, /onsetModelState/);
  assert.match(page, /loadOnsetModels/);
  assert.match(page, /setOnsetDetailsOpen\(true\)/);
  assert.match(section, /export function OnsetSummaryCard/);
  assert.match(section, /Keine Ampelbewertung/);
  assert.match(section, /15, 30, 60|\[15, 30, 60\]/);
});

test("activity history is a visible card, no anchor opens the collapsed details", () => {
  const section = readFileSync(
    new URL("../src/components/ActivityForecastSection.tsx", import.meta.url),
    "utf8",
  );
  const card = readFileSync(
    new URL("../src/components/ActivityHistoryCard.tsx", import.meta.url),
    "utf8",
  );
  assert.match(section, /<ActivityHistoryCard\b/);
  assert.doesNotMatch(section, /ActivityHistoryPanel|shouldOpenActivityDetailsForHash/);
  assert.match(card, /id="aktivitaetsverlauf"/);
});

test("hash normalization strips the marker, decodes safely and never throws", () => {
  assert.equal(normalizeActivityHash("#aktivitaetsverlauf"), "aktivitaetsverlauf");
  assert.equal(normalizeActivityHash("aktivitaetsprognose"), "aktivitaetsprognose");
  assert.equal(normalizeActivityHash("#%E0%A4%A"), "%E0%A4%A");
  assert.equal(normalizeActivityHash(""), "");
});

test("page and detailed tile use the shared deep-link helpers", () => {
  const page = readFileSync(new URL("../src/app/page.tsx", import.meta.url), "utf8");
  const tile = readFileSync(
    new URL("../src/components/ActivityForecastSection.tsx", import.meta.url),
    "utf8",
  );
  assert.match(page, /resolveLiveSubTabFromLink\(/);
  assert.match(page, /activityHashChangeTarget\(/);
  assert.match(tile, /<ActivityHistoryCard\b/);
});
