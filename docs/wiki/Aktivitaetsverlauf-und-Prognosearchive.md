# Aktivitätsverlauf und Prognosearchive

Die App speichert Prognosen in eigenen Git-Branches des Daten-Repos
`kai1973i/substorm-aurora-data` und zeigt einen Teil davon als Verlaufskacheln an. Die Archive enthalten nur abgeleitete Modellwerte, keine Rohdaten.

## Branches

| Branch | Inhalt | Erzeugung | Aufbewahrung |
| --- | --- | --- | --- |
| `activity-log` | Aktivitätsprognosen | Workflow `activity-check.yml`, etwa alle 15 Minuten | ca. 32 Tage |
| `live-log` | Live-Vorhersagen des Hauptmodells | Workflow `live-check.yml`, etwa alle 15 Minuten | fortlaufend, tägliche Auswertung |
| `onset-log` | Onset-Prognosen (v5) | Workflow `onset-check.yml`, etwa alle 15 Minuten | ca. 32 Tage |

Die Datenworkflows im Daten-Repo brauchen Schreibrechte für `GITHUB_TOKEN` (Actions →
General → Workflow permissions: Read and write), damit sie die Branches und Prüfdateien
aktualisieren können.

## Aktivitätsverlauf |AL|

- Eigene Kachel unter der Aktivitätsprognose in „Daten & Modelle“, Deep-Link
  `#aktivitaetsverlauf`.
- Zeiträume: 24 h / 7 / 30 Tage; Serienfilter für H=30/H=60 und Mittel/oberes Quartil.
- Die Ampelstufen 200 / 300 / 500 nT gelten nur für das H=60-Mittel.
- Lücken bleiben als Lücken sichtbar; bei mehreren Tagen gibt es eine
  Tageszusammenfassung.
- IMAP-Backup ist je Ausgabe gekennzeichnet (`imap` im Archiv): Quellenzeile, Tabelle,
  Tooltip und oranger Quellenband; ACE als letzter Rückfall erscheint rot.
- Die Archivkachel rechnet nichts nach. Sie lädt das öffentliche Archiv vom Branch
  `activity-log` sowie die tägliche Prüfdatei aus dem Daten-Repo; bei Ausfall nutzt sie den
  eingebauten Stand.
- Getrennt davon läuft die verzögerte AL/AE-Prüfung gegen OMNI. Sie schreibt
  `public/data/activity-verification.json` im Daten-Repo und zeigt die Ergebnisse im Tab
  „Prüfung“.
- Aufzeichnungen im gesperrten Testfenster 2026-11 bis 2027-10 werden vor jedem OMNI-Abruf
  ausgeschlossen. Liegen nur solche vor, bleibt der Status `test_locked` ohne OMNI-Anfrage.

## Onset-Archiv (v5)

- Branch `onset-log`, Datei `onset_history.json`, ca. 32 Tage Aufbewahrung.
- Enthält nur abgeleitete SWPC-Modellwerte: Status, Quelle, optionale Backup-Kennzeichen
  (`imap`/`ace`), Datenalter, Qualitätsgates, sechs Wahrscheinlichkeiten und fünf kompakte
  Eingabewerte. Keine SuperMAG-Daten, keine SWPC-Rohdaten; SuperMAG wird zur Laufzeit nie abgefragt.
- Im Verlauf sind IMAP-Backup-Ausgaben in der Quellenzeile, der Wertetabelle, im Tooltip und
  als oranger Quellenband gekennzeichnet; ACE-Backup erscheint rot.
- Die App liest das Archiv standardmäßig über GitHub Raw:
  `https://raw.githubusercontent.com/kai1973i/substorm-aurora-data/onset-log/onset_history.json`.
- Tägliche Auswertung gegen AL-Onsets aus OMNI 1-min; Prüfdatei
  `public/data/onset-verification.json` im Daten-Repo, Laufzeitabruf mit eingebautem
  Rückfall.
- Verlaufskachel standardmäßig als Archiv der ausgegebenen Prognosen (24 h / 7 / 30 Tage),
  sonst rückblickender 24-h-Verlauf aus aktuellen Rohdaten (6/12/24 h, Lücken bleiben leer,
  keine Interpolation).

## Live-Archiv

- Branch `live-log`, Datei `live_predictions.jsonl`.
- Protokolliert die Live-Vorhersage und wird täglich gegen AL-Onsets ausgewertet.
- Die aggregierte Auswertung steht unter `public/data/validation-live-operational.json` im
  Daten-Repo; die PWA lädt sie zur Laufzeit mit eingebautem Rückfall.

## Beispiele und Aktivitätswerte

Die Beispiele im Tab „Beispiele“ enthalten keine historischen Aktivitätswerte. Sie
erklären Aktivitätsprognose und -verlauf nur und verlinken auf die zugehörigen Stellen in
der Live-Ansicht, einschließlich `#aktivitaetsverlauf`. Details unter
[Beispiele-und-Sturmdemos](Beispiele-und-Sturmdemos.md).

Weiter: [Datenquellen-und-Aktualisierung](Datenquellen-und-Aktualisierung.md), [Modelle-und-Validierung](Modelle-und-Validierung.md),
[Datenschutz-und-Speicherung](Datenschutz-und-Speicherung.md)
