import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ALERT_STORAGE_KEY,
  DEFAULT_ALERT_SETTINGS,
  serializeAlertSettings,
} from "../src/lib/alert-settings.ts";
import { PLACES_STORAGE_KEY } from "../src/lib/places.ts";
import { OUTDOOR_STORAGE_KEY } from "../src/lib/outdoor-settings.ts";
import { POSITIVE_BAY_STORAGE_KEY } from "../src/lib/positive-bay-store.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

function read(path: string): string {
  return readFileSync(join(ROOT, path), "utf8");
}

function rowContaining(notice: string, marker: string): string {
  const index = notice.indexOf(marker);
  assert.ok(index >= 0, `Zeile mit Marker fehlt: ${marker}`);
  const start = notice.lastIndexOf("<tr>", index);
  const end = notice.indexOf("</tr>", index);
  assert.ok(start >= 0 && end > index, `Tabellenzeile zu ${marker} nicht gefunden`);
  return notice.slice(start, end);
}

function windowsAround(text: string, needle: string, radius: number): string[] {
  const windows: string[] = [];
  let index = text.indexOf(needle);
  while (index !== -1) {
    windows.push(text.slice(Math.max(0, index - radius), index + needle.length + radius));
    index = text.indexOf(needle, index + needle.length);
  }
  assert.ok(windows.length > 0, `Marker fehlt: ${needle}`);
  return windows;
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(ROOT, dir))) {
    const rel = join(dir, entry);
    const full = join(ROOT, rel);
    if (statSync(full).isDirectory()) {
      out.push(...sourceFiles(rel));
    } else if (/\.(ts|tsx)$/.test(entry)) {
      out.push(relative(ROOT, full).replace(/\\/g, "/"));
    }
  }
  return out;
}

const notice = read("src/components/PrivacyNotice.tsx");

test("Datenschutz: Verantwortlicher nennt GitHub-Konto, fehlende Kontaktdaten und öffentlichen Kontaktweg", () => {
  const start = notice.indexOf("<h3>Verantwortlicher</h3>");
  const end = notice.indexOf("</div>", start);
  const section = notice.slice(start, end);
  assert.match(section, /GitHub-Konto <code>kai1973i<\/code>/);
  assert.match(section, /Name, Postanschrift und E-Mail[\s\S]*nicht genannt/);
  assert.match(section, /GitHub-Issue im Repository/);
  assert.match(section, /Issues sind öffentlich/);
  assert.match(section, /vertraulicher Kontaktweg besteht nicht/);
});

test("Datenschutz: Speichertabelle nennt alle Schlüssel und alle Felder von substorm-alert-v1", () => {
  const keys = [PLACES_STORAGE_KEY, ALERT_STORAGE_KEY, OUTDOOR_STORAGE_KEY, POSITIVE_BAY_STORAGE_KEY];
  assert.deepEqual(keys, [
    "substorm-places-v1",
    "substorm-alert-v1",
    "substorm-outdoor-v1",
    "substorm-positive-bay-v1",
  ]);
  const tableKeys = Array.from(
    notice.matchAll(/<td>\s*<code>(substorm-[^<]+)<\/code>\s*<\/td>/g),
    (match) => match[1],
  ).sort();
  assert.deepEqual(tableKeys, [...keys].sort());
  assert.match(notice, /speichert vier Einträge im <code>localStorage<\/code>/);
  const pbiRow = rowContaining(notice, `<code>${POSITIVE_BAY_STORAGE_KEY}</code>`);
  assert.match(pbiRow, /7 Tage/);
  assert.match(pbiRow, /24-Stunden-Kurve/);
  assert.match(notice, /Positivbucht-Ereignisse der letzten 7 Tage/);

  const alertRow = rowContaining(notice, `<code>${ALERT_STORAGE_KEY}</code>`);
  const serialized = JSON.parse(
    serializeAlertSettings({
      ...DEFAULT_ALERT_SETTINGS,
      activityHint: true,
      activityHintMinStage: "yellow",
      showLocalTime: true,
      threshold: 0.4,
    }),
  ) as Record<string, unknown>;
  const labels: Record<string, string> = {
    observerAlert: "Beobachtungsalarm",
    bzPreWarning: "Bz-Vorwarnung",
    systemNotify: "Systemhinweis",
    activityHint: "Aktivitätshinweise",
    activityHintMinStage: "Mindeststufe",
    showLocalTime: "Ortszeit-Anzeige",
    threshold: "Wahrscheinlichkeitsschwelle",
  };
  assert.deepEqual(Object.keys(serialized).sort(), Object.keys(labels).sort());
  for (const field of Object.keys(serialized)) {
    assert.ok(
      alertRow.includes(labels[field]),
      `substorm-alert-v1-Zeile erwähnt ${field} (${labels[field]}) nicht`,
    );
  }
  assert.match(notice, /Aktivitätshinweise \(Opt-in\)/);
  assert.match(notice, /kein Push, kein externer\s+Dienst/);
  assert.match(notice, /nur bei geöffnetem, sichtbarem Browser-Tab/);
  assert.match(notice, /Bei verstecktem Browser-Tab wird kein Hinweis\s+ausgelöst/);
  assert.match(notice, /Aktivitätshinweise\s+mit Mindeststufe/);
});

test("Datenschutz: Ortszeit-Anzeige ist als lokale Anzeige ohne Übertragung beschrieben", () => {
  const bulletStart = notice.indexOf("<strong>Ortszeit-Anzeige:</strong>");
  assert.ok(bulletStart >= 0, "Ortszeit-Abschnitt fehlt");
  const bulletEnd = notice.indexOf("</li>", bulletStart);
  const section = notice.slice(bulletStart, bulletEnd);
  assert.match(section, /standardmäßig aus/);
  assert.match(section, /Zeitzone/);
  assert.match(section, /nicht gespeichert und nicht\s+übertragen/);
  assert.match(section, /substorm-alert-v1/);
  assert.match(section, /Diagramme, Berechnungen und Datensätze\s+bleiben in UTC/);
  const alertRow = rowContaining(notice, `<code>${ALERT_STORAGE_KEY}</code>`);
  assert.match(alertRow, /Ortszeit-Anzeige/);
});

test("Datenschutz: GitHub Raw liefert Archive und Prüfdateien aus dem Daten-Repo", () => {
  const pagesRow = rowContaining(notice, "<strong>GitHub Pages</strong>");
  const rawRow = rowContaining(notice, "<code>raw.githubusercontent.com</code>");
  assert.match(pagesRow, /Skripte, Modelle, Ortsliste/);
  assert.doesNotMatch(pagesRow, /<code>activity-verification\.json<\/code>/);
  assert.doesNotMatch(pagesRow, /<code>onset-verification\.json<\/code>/);
  assert.match(rawRow, /<code>activity_history\.json<\/code>/);
  assert.match(rawRow, /<code>onset_history\.json<\/code>/);
  assert.match(rawRow, /<code>activity-verification\.json<\/code>/);
  assert.match(rawRow, /<code>onset-verification\.json<\/code>/);
  assert.match(rawRow, /<code>validation-live-operational\.json<\/code>/);
  assert.match(rawRow, /substorm-aurora-data/);
  assert.match(rawRow, /eingebauten Datenstand/);
});

test("Datenschutz: alle externen Netzwerk-Hosts der App stehen in der Erklärung", () => {
  const networkSources = [
    "src/lib/live.ts",
    "src/lib/magnetometer.ts",
    "src/lib/ground-substorm.ts",
    "src/lib/ground-ring.ts",
    "src/lib/positive-bay.ts",
    "src/lib/data-links.ts",
    "src/lib/substorm-activity-archive.ts",
    "src/lib/substorm-onset-archive.ts",
    "src/lib/substorm-activity-models.ts",
    "src/components/useLocalConditions.ts",
    "src/components/ActivityHistoryCard.tsx",
    "src/components/OnsetLiveSection.tsx",
    "src/components/PwaUpdateNotice.tsx",
    "src/components/PlaceSearch.tsx",
    "src/components/StormDemos.tsx",
  ];
  const directFetchFiles = sourceFiles("src").filter((file) =>
    /\bfetch\s*\(/.test(read(file)),
  );
  for (const file of directFetchFiles) {
    assert.ok(
      networkSources.includes(file),
      `Neue fetch-Quelle ${file}: Host prüfen und in Datenschutzerklärung + Test aufnehmen`,
    );
  }

  const allowed = new Set([
    "raw.githubusercontent.com",
    "services.swpc.noaa.gov",
    "api.open-meteo.com",
    "opendata.fmi.fi",
    "geomag.usgs.gov",
    "imag-data.bgs.ac.uk",
    "www.earthquakescanada.nrcan.gc.ca",
  ]);
  const found = new Set<string>();
  for (const file of networkSources) {
    // Ignore clickable documentation links (for example the GeoNames link in PlaceSearch).
    const source = read(file).replace(/href="https:\/\/[^"]+"/g, "");
    const urls = source.match(/https:\/\/[^\s"'`<>)]+/g) ?? [];
    for (const url of urls) found.add(new URL(url).hostname);
  }
  assert.deepEqual([...found].sort(), [...allowed].sort());
  for (const host of allowed) {
    assert.ok(notice.includes(host), `Host ${host} fehlt in der Datenschutzerklärung`);
  }
});

test("Datenschutz: Aktivitätshinweise stehen auch in Seitentext und README bei substorm-alert-v1", () => {
  for (const path of ["src/app/page.tsx", "README.md"]) {
    const text = read(path);
    for (const window of windowsAround(text, ALERT_STORAGE_KEY, 600)) {
      assert.match(window, /Aktivitätshinweise/, `${path}: Aktivitätshinweise fehlen am Schlüssel`);
      assert.match(window, /Mindeststufe/, `${path}: Mindeststufe fehlt am Schlüssel`);
    }
  }
});

test("Datenschutz: NOAA/USGS-Transfergrundlage und Magnetometer-Abruf sind kenntlich", () => {
  const start = notice.indexOf("<strong>Drittländer:</strong>");
  assert.ok(start >= 0);
  const end = notice.indexOf("</li>", start);
  const section = notice.slice(start, end);
  assert.match(section, /NOAA/);
  assert.match(section, /USGS/);
  assert.match(section, /kein\s+Angemessenheitsbeschluss/);
  assert.match(section, /keine DPF-Zertifizierung/);
  assert.match(section, /Art\. 49 Abs\. 1 lit\. b DSGVO/);
  assert.match(section, /nicht vollständig gewährleistet/);

  assert.doesNotMatch(notice, /solange\s+der Tab\s+angezeigt wird/);
  assert.equal((notice.match(/auch bei verstecktem Browser-Tab/g) ?? []).length, 4);

  const bgsRow = rowContaining(notice, "<code>imag-data.bgs.ac.uk</code>");
  assert.match(bgsRow, /fünf Stationen des Breitengrad-Rings/);
  assert.match(bgsRow, /fünf\s+INTERMAGNET-Stationen des Breitengrad-Rings/);
  assert.match(bgsRow, /Boden-Ring[\s\S]*nur bei sichtbarem Tab/);
  const nrcanRow = rowContaining(notice, "<code>www.earthquakescanada.nrcan.gc.ca</code>");
  assert.match(nrcanRow, /Natural Resources Canada \(NRCan\)/);
  assert.match(nrcanRow, /SNK/);
  assert.match(nrcanRow, /FCC/);
  assert.match(nrcanRow, /FCC02/);
  assert.match(nrcanRow, /YKC02/);
  assert.match(nrcanRow, /Sanikiluaq/);
  assert.match(nrcanRow, /Fort Churchill/);
  assert.match(nrcanRow, /Reserve/);
  assert.match(nrcanRow, /Yellowknife/);
  assert.match(nrcanRow, /Kanada/);
  assert.match(nrcanRow, /Live-Ring[\s\S]*nur bei sichtbarem Tab/);
  assert.match(notice, /Art\. 49 Abs\. 1 lit\. b DSGVO/);
  assert.match(notice, /NRCan/);
});
