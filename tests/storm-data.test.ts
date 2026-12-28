import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const DIR = new URL("../public/data/storms/", import.meta.url);
const SPINUP_STEPS = 144;
const readJson = (name: string) => JSON.parse(readFileSync(new URL(name, DIR), "utf8"));

function levelForKp(kp: number): string {
  if (kp >= 9.0) return "G5";
  if (kp >= 7.66) return "G4";
  if (kp >= 6.66) return "G3";
  if (kp >= 5.66) return "G2";
  return "G1";
}

function notationForKp(kp: number): string {
  const base = Math.floor(kp + 1e-9);
  const third = Math.round((kp - base) * 3);
  if (third === 0) return String(base);
  if (third === 1) return `${base}+`;
  return `${base + 1}−`;
}

const round = (x: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round(x * f) / f;
};

test("Sturmarchiv: Kp max passt zur Stufe und zur Notation", () => {
  const index = readJson("index.json") as {
    storms: { slug: string; level: string; kpMax: number; kpMaxNotation: string }[];
  };
  assert.equal(index.storms.length, 179);
  for (const row of index.storms) {
    const detail = readJson(`${row.slug}.json`);
    for (const value of [
      { level: row.level, kpMax: row.kpMax, notation: row.kpMaxNotation },
      { level: detail.level, kpMax: detail.kpMax, notation: detail.kpMaxNotation },
      {
        level: detail.level,
        kpMax: detail.summary.kpMax,
        notation: detail.summary.kpMaxNotation,
      },
    ]) {
      assert.equal(levelForKp(value.kpMax), value.level, `${row.slug}: Stufe zu Kp max`);
      assert.equal(notationForKp(value.kpMax), value.notation, `${row.slug}: Kp-Notation`);
    }
    assert.equal(detail.kpMax, row.kpMax, `${row.slug}: Kp max im Detail`);
  }
});

test("Sturmarchiv: AL-Minima nennen den Zeitpunkt des ausgewiesenen Werts nach 12 h", () => {
  const index = readJson("index.json") as { storms: { slug: string }[] };
  for (const row of index.storms) {
    const detail = readJson(`${row.slug}.json`);
    const { times, alObs, alModel } = detail.series;
    for (const [values, value, time] of [
      [alObs, detail.summary.al.minObs, detail.summary.al.minObsMs],
      [alModel, detail.summary.al.minModel, detail.summary.al.minModelMs],
    ] as const) {
      if (value === null) {
        assert.equal(time, null, `${row.slug}: Zeitpunkt ohne Wert`);
        continue;
      }
      const indexAtTime = times.indexOf(time);
      assert.ok(indexAtTime >= SPINUP_STEPS, `${row.slug}: Minimum vor Ablauf der Einschwingzeit`);
      assert.ok(indexAtTime >= 0 && indexAtTime < times.length, `${row.slug}: Zeitpunkt fehlt in der Serie`);
      assert.notEqual(values[indexAtTime], null, `${row.slug}: kein Wert am Zeitpunkt`);
      assert.equal(round(values[indexAtTime], 1), value, `${row.slug}: Wert am Zeitpunkt`);
    }
  }
});

test("Sturmarchiv: Onset-Liste nutzt dieselbe Bezugsgröße wie die Trefferquote", () => {
  const index = readJson("index.json") as { storms: { slug: string }[] };
  for (const row of index.storms) {
    const detail = readJson(`${row.slug}.json`);
    const prob = detail.summary.prob;
    const events = detail.onsetEvents as {
      evaluable: boolean;
      detected: boolean;
      alertLeadMin: number | null;
      maxProbBefore: number | null;
    }[];
    assert.ok(events.every((event) => typeof event.evaluable === "boolean"), `${row.slug}: evaluable fehlt`);
    const evaluable = events.filter((event) => event.evaluable);
    for (const event of events.filter((entry) => !entry.evaluable)) {
      assert.equal(event.detected, false, `${row.slug}: nicht auswertbarer Onset als erkannt`);
      assert.equal(event.alertLeadMin, null, `${row.slug}: Vorlaufzeit ohne Auswertbarkeit`);
      assert.equal(event.maxProbBefore, null, `${row.slug}: Wahrscheinlichkeit ohne Auswertbarkeit`);
    }
    if (prob) {
      assert.equal(evaluable.length, prob.onsets, `${row.slug}: auswertbare Onsets`);
      assert.equal(
        evaluable.filter((event) => event.detected).length,
        prob.hits,
        `${row.slug}: erkannte Onsets`,
      );
    } else {
      assert.equal(evaluable.length, 0, `${row.slug}: auswertbare Onsets ohne Kennzahlen`);
    }
  }
});
