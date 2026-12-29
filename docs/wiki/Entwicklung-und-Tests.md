# Entwicklung und Tests

## Starten

Voraussetzungen: Node.js mit npm.

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # statische Seite bauen
```

GitHub-Pages-Build mit Repository-Basispfad:

```bash
GITHUB_PAGES=true NEXT_PUBLIC_BASE_PATH=/substorm-aurora-app npm run build
```

Die App nutzt Next.js mit statischem Export (`output: "export"`). Die gebaute Seite kann
ohne Server auf GitHub Pages ausgeliefert werden.

## Tests und Prüfungen

```bash
node --experimental-strip-types --test tests/*.test.ts
npx tsc --noEmit
node --experimental-strip-types scripts/gem-metrics.mts
```

Weitere Skripte und Trainingsschritte stehen im Projekt-README:
https://github.com/kai1973i/substorm-aurora-app/blob/main/README.md

Der gemeinsame Kern, die Daten, Modelle, Trainings- und Betriebsskripte sowie die
Daten-Workflows liegen im Daten-Repo https://github.com/kai1973i/substorm-aurora-data.

Die Tests prüfen unter anderem:

- Parität der Modelle gegen Referenzwerte (v5-Onset, Aktivitätsmodelle, WINDMI),
- Testfenster-Sperre und Qualitätsgates,
- Parser und Formate der Archive und Prüfdateien,
- Datenschutz-Konsistenz: Speicherfelder, Hosts, Dateizuordnung und Texte,
- lokale Ortszeit-Anzeige und Einstellungs-Persistenz,
- Diagramme, Beispiele, Sturmdemos, Ortszeit und Darstellung auf schmalen Bildschirmen.

## Workflows

| Workflow | Aufgabe |
| --- | --- |
| `.github/workflows/verify.yml` (PWA-Repo) | Prüft bei PR und Push den Datenstand, die Tests, die Typprüfung, die GEM-Reproduktion und den Build |
| `.github/workflows/deploy.yml` (PWA-Repo) | Baut die App nach erfolgreichem Verify auf `main` als GitHub-Pages-Seite, erhöht vorher die Version nach Aufwand des Pushs und committet Version/Changelog zurück auf `main`; manuelle Starts nutzen die vorhandene Version |
| `.github/workflows/data-snapshot.yml` (PWA-Repo) | Übernimmt einen Daten-Tag aus dem Daten-Repo, prüft den Datenstand und öffnet oder aktualisiert einen PR |
| `live-check.yml`, `onset-check.yml`, `activity-check.yml` (Daten-Repo) | Protokollieren Live-, Onset- und Aktivitätsprognosen in den Branches `live-log`, `onset-log`, `activity-log` und schreiben die täglichen Prüfdateien auf `main` des Daten-Repos |

Die Datenworkflows im Daten-Repo `kai1973i/substorm-aurora-data` brauchen Schreibrechte
für `GITHUB_TOKEN` (Actions → General → Workflow permissions: Read and write). Die
Branches `live-log`, `onset-log` und `activity-log` liegen im Daten-Repo und dürfen nicht
gelöscht werden; sie enthalten die Archive. Details unter
[Aktivitaetsverlauf-und-Prognosearchive](Aktivitaetsverlauf-und-Prognosearchive.md).

## Versionierung und PWA

- Der Deploy-Workflow erhöht die Version automatisch nach dem Aufwand des Pushs (Patch bis
  99 Zeilen, Minor ab 100, Major ab 1000 oder bei Breaking-Marker) und erzeugt die
  Versionshinweise in `src/lib/generated-changelog.json`.
- Manuelle Einträge in `src/lib/changelog.ts` haben Vorrang; Deep-Links öffnen die
  passenden Tabs oder Abschnitte.
- `public/version.json` bzw. `src/app/version.json/route.ts` dient jedem Browser-Tab und der
  installierten PWA als rein lokale Update-Prüfung; der Service Worker cached keine Seiten.
  Die Deploy-Sequenz aus dem Workflow ordnet Builds; lokale Builds fallen auf Bauzeit und
  SemVer zurück. Rückkehr-Prüfungen sind auf eine pro Minute gedrosselt, der reguläre
  Abstand beträgt 15 Minuten.
- Die PWA-Meldung lässt sich einklappen und mit „Später“ für die Sitzung ausblenden (keine
  Speicherung, kein Push).

## KI-Unterstützung bei der Entwicklung

Teile dieses Projekts wurden mit Hilfe eines Code-Agenten erstellt und überarbeitet.
Auswahl, Prüfung, Tests und Verantwortung für die veröffentlichte Anwendung liegen beim
Betreiber. Zur Laufzeit der App wird kein KI-Dienst aufgerufen. Welche Prognosemodelle
maschinelles Lernen nutzen, steht unter [Modelle-und-Validierung](Modelle-und-Validierung.md) im Abschnitt
KI-Transparenz.

## Dokumentation

- **Projekt-README:** Aufbau, Funktionen, Rechenkern, Training, Datenquellen und Skripte.
- **VALIDATION.md:** Rücktests, Kalibrierung, Holdout-Kennzahlen, Quellenprüfung und
  Sturm-Gegenprobe (PWA-Repo und Daten-Repo).
- **Modell-READMEs:** `public/models/substorm-onset/README.md` und
  `public/models/activity/README.md` mit Feature-Vertrag und Prüfsummen.
- **Datenschutz:** `src/components/PrivacyNotice.tsx`, abgesichert durch
  `tests/privacy-consistency.test.ts`.

Weiter: [Home](Home.md), [Modelle-und-Validierung](Modelle-und-Validierung.md), [Datenschutz-und-Speicherung](Datenschutz-und-Speicherung.md)
