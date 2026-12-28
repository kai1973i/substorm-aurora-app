import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  STORM_DEMOS,
  deriveStormDemo,
  type StormDemoSource,
} from "../src/lib/storm-demo.ts";

function loadStorm(slug: string): StormDemoSource {
  return JSON.parse(
    readFileSync(new URL(`../public/data/storms/${slug}.json`, import.meta.url), "utf8"),
  ) as StormDemoSource;
}

function demo(grade: "G3" | "G4" | "G5") {
  const config = STORM_DEMOS.find((entry) => entry.grade === grade);
  assert.ok(config, `Demo-Konfiguration für ${grade} fehlt`);
  const source = loadStorm(config.slug);
  return { config, source, facts: deriveStormDemo(config, source) };
}

test("Demo-Beispiele: je ein G3-, G4- und G5-Sturm aus dem Archiv, G5 kompakt", () => {
  assert.deepEqual(
    STORM_DEMOS.map((entry) => entry.grade),
    ["G3", "G4", "G5"],
  );
  const g3 = demo("G3");
  const g4 = demo("G4");
  const g5 = demo("G5");
  assert.equal(g3.source.level, "G3");
  assert.equal(g4.source.level, "G4");
  assert.equal(g5.source.level, "G5");
  assert.equal(g3.facts.slug, "2024-10-06");
  assert.equal(g4.facts.slug, "2024-10-10");
  assert.equal(g5.facts.slug, "2024-05-10");
  assert.equal(g3.config.compact, undefined);
  assert.equal(g4.config.compact, undefined);
  assert.equal(g5.config.compact, true);
});

test("alle Demo-Beispiele passen zum Sturmarchiv und haben einen Fokus-Onset", () => {
  const index = JSON.parse(
    readFileSync(new URL("../public/data/storms/index.json", import.meta.url), "utf8"),
  ) as { storms: Array<{ slug: string; level: string }> };
  for (const config of STORM_DEMOS) {
    const entry = index.storms.find((storm) => storm.slug === config.slug);
    assert.ok(entry, `Sturm ${config.slug} fehlt im Archivindex`);
    assert.equal(entry.level, config.grade);
    const { facts } = demo(config.grade);
    assert.ok(facts.focusOnset, `${config.slug} ohne Fokus-Onset`);
    assert.ok(facts.focusChart.times.length > 0, `${config.slug} ohne Fokusdiagramm`);
    assert.ok(facts.prob.onsets > 0 && facts.prob.hits >= 0);
  }
});

test("G3-Beispiel 2024-10-06: Werte stammen aus dem Archiv", () => {
  const { facts } = demo("G3");
  const focus = facts.focusOnset;
  assert.ok(focus);
  assert.equal(new Date(focus.timeMs).toISOString(), "2024-10-08T08:20:00.000Z");
  assert.equal(focus.maxProbMs, Date.parse("2024-10-08T07:20:00.000Z"));
  assert.ok(Math.abs((focus.maxProb ?? 0) - 0.9173) < 0.002);
  assert.equal(focus.alertStartMs, Date.parse("2024-10-08T01:50:00.000Z"));
  assert.ok(Math.abs((focus.probAtOnset ?? 0) - 0.6417) < 0.002);
  assert.equal(facts.al.minObs?.value, -1237.4);
  assert.equal(facts.al.minModel?.value, -935.3);
  assert.equal(facts.al.arv, 0.672);
  assert.equal(facts.al.cor, 0.668);
  assert.equal(facts.prob.hits, 19);
  assert.equal(facts.prob.onsets, 36);
  assert.equal(facts.prob.auc, 0.757);
  assert.equal(facts.prob.brier, 0.2432);
  assert.equal(facts.prob.baseRate, 0.436);
  assert.ok(facts.focusChart.times.length > 50);
  assert.equal(facts.focusChart.times[0], focus.timeMs - 3 * 3600_000);
  assert.ok(facts.focusChart.times[facts.focusChart.times.length - 1] <= focus.timeMs + 2 * 3600_000);
  assert.ok(facts.focusChart.times.every((t) => t <= focus.timeMs + 2 * 3600_000));
});

test("G4-Beispiel 2024-10-10: Werte stammen aus dem Archiv", () => {
  const { facts } = demo("G4");
  const focus = facts.focusOnset;
  assert.ok(focus);
  assert.equal(new Date(focus.timeMs).toISOString(), "2024-10-10T16:41:00.000Z");
  assert.equal(focus.maxProbMs, Date.parse("2024-10-10T16:30:00.000Z"));
  assert.ok(Math.abs((focus.maxProb ?? 0) - 0.9999) < 0.001);
  assert.equal(focus.alertStartMs, Date.parse("2024-10-10T15:45:00.000Z"));
  assert.ok((focus.probAtOnset ?? 0) > 0.99);
  assert.equal(facts.al.minObs?.value, -3226.2);
  assert.equal(facts.al.minModel?.value, -3972.2);
  assert.equal(facts.al.arv, 2.67);
  assert.equal(facts.prob.hits, 22);
  assert.equal(facts.prob.onsets, 32);
  assert.equal(facts.observedOnsets, 35);
  assert.equal(facts.prob.auc, 0.85);
  assert.equal(facts.prob.brier, 0.145);
  assert.equal(facts.prob.baseRate, 0.415);
  assert.equal(facts.prob.threshold, 0.5);
  assert.ok(facts.focusChart.times.length > 50);
  assert.ok(
    facts.focusChart.thresholdPct.every((v) => v === null || v === 50),
  );
});

test("G5-Beispiel 2024-05-10: Grenzfall mit WINDMI-Überschätzung aus dem Archiv", () => {
  const { config, facts } = demo("G5");
  assert.equal(config.compact, true);
  assert.equal(facts.kpMaxNotation, "9");
  assert.equal(facts.dstMin, -406);
  const focus = facts.focusOnset;
  assert.ok(focus);
  assert.equal(new Date(focus.timeMs).toISOString(), "2024-05-10T18:37:00.000Z");
  assert.equal(focus.maxProbMs, Date.parse("2024-05-10T18:20:00.000Z"));
  assert.ok(Math.abs((focus.maxProb ?? 0) - 0.9999) < 0.001);
  assert.equal(focus.alertStartMs, Date.parse("2024-05-10T17:30:00.000Z"));
  assert.equal(facts.al.minObs?.value, -3337.6);
  assert.equal(facts.al.minModel?.value, -6089.1);
  assert.equal(facts.al.arv, 5.283);
  assert.equal(facts.al.cor, 0.463);
  assert.equal(facts.al.rmse, 1155.8);
  assert.equal(facts.prob.hits, 47);
  assert.equal(facts.prob.onsets, 50);
  assert.equal(facts.observedOnsets, 51);
  assert.equal(facts.prob.auc, 0.861);
  assert.equal(facts.prob.brier, 0.1795);
  assert.equal(facts.prob.baseRate, 0.518);
  assert.equal(facts.prob.threshold, 0.5);
  assert.equal(facts.prob.alertHours, 52.7);
  assert.ok(Math.abs((facts.lift ?? 0) - 0.422) < 0.002);
  assert.ok(facts.focusChart.times.length > 0);
});

test("Demo-Texte nutzen die heutigen Namen und erklären die Aktivitätsprognose ohne Archivwerte", () => {
  const component = readFileSync(
    new URL("../src/components/StormDemos.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(component, /Substurm-Ausblick/);
  assert.match(component, /Hauptmodell · 60-Minuten-Modell 3\.0\.0/);
  assert.match(component, /Daten &(?:amp;|) Modelle/);
  assert.match(component, /Aktivitätsprognose/);
  assert.match(component, /historische\s+Aktivitätswerte enthalten die Archivdateien nicht/);
  assert.match(component, /data-demo-open="v5"/);
  assert.match(component, /data-demo-open="aktivitaet"/);
  assert.match(component, /data-demo-open="aktivitaetsverlauf"/);
  assert.match(component, /Zum Aktivitätsverlauf/);
  assert.match(component, /hash: "aktivitaetsverlauf"/);
  // The demo only links to the activity section; it never loads activity archive or model values.
  assert.doesNotMatch(
    component,
    /activity_history|activity-verification|fetchActivityArchive|loadActivityModels|\/models\/activity\//,
  );
  // No fabricated activity values in the storm demo data layer.
  const lib = readFileSync(new URL("../src/lib/storm-demo.ts", import.meta.url), "utf8");
  assert.doesNotMatch(lib, /activity|aktivitaet/i);
});

test("Demo-Diagramme sind auf schmalen Bildschirmen größer und haben weniger X-Ticks", () => {
  const component = readFileSync(
    new URL("../src/components/StormDemos.tsx", import.meta.url),
    "utf8",
  );
  assert.match(component, /DEMO_NARROW_QUERY = "\(max-width: 520px\)"/);
  assert.equal(component.match(/largeAxis=\{narrow\}/g)?.length, 3);
  assert.equal(component.match(/xTicks=\{narrow \? 2 : 3\}/g)?.length, 3);
  assert.match(component, /height=\{narrow \? 330 : 210\}/);
  assert.match(component, /height=\{narrow \? 320 : 220\}/);
  assert.match(component, /height=\{narrow \? \(compact \? 320 : 330\) : compact \? 220 : 240\}/);

  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.demo-case \.chart-svg \.axis-label \{\s*font-size: 34px;/);
  assert.match(css, /\.demo-case \.chart-svg \.axis-x \{\s*font-size: 34px;/);
  assert.match(css, /\.demo-case \.chart-svg \.axis-marker \{\s*font-size: 30px;/);

  const chart = readFileSync(
    new URL("../src/components/LineChart.tsx", import.meta.url),
    "utf8",
  );
  assert.match(chart, /largeAxis\?: boolean/);
  assert.match(chart, /const ml = largeAxis \? 108 : 82;/);
  assert.match(chart, /const mr = hasRight \? \(largeAxis \? 82 : 64\) : largeAxis \? 22 : 16;/);
  assert.match(chart, /const mt = largeAxis \? 36 : 22;/);
  assert.match(chart, /const mb = largeAxis \? 40 : 30;/);
  assert.match(chart, /const labelCharWidth = largeAxis \? 17 : 14;/);
});
