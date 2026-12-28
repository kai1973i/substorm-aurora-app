# Substurm-Vorhersage für Polarlicht

Dokumentation zur öffentlichen App **Substurm-Vorhersage für Polarlicht**.

- **App:** https://kai1973i.github.io/substorm-aurora-app/
- **Quellcode:** https://github.com/kai1973i/substorm-aurora-app
- **Projekt-README:** https://github.com/kai1973i/substorm-aurora-app/blob/main/README.md
- **Validierung:** https://github.com/kai1973i/substorm-aurora-app/blob/main/VALIDATION.md
- **Daten-Repo:** https://github.com/kai1973i/substorm-aurora-data

> **Kein operationeller Warndienst.** Die App ist eine Forschungs- und
> Demonstrationsanwendung. Aussagen zu Substürmen und Aktivität sind Modellwerte, keine
> amtlichen Warnungen.

## Was die App macht

Die App verbindet mehrere getrennte Modelle und Ansichten:

- **Hauptmodell (60-Minuten-Modell 3.0.0):** Wahrscheinlichkeit für einen Substurm im
  60-Minuten-Fenster nach Ankunft des aktuellen Sonnenwinds an der Erde (WINDMI und
  logistische Regression).
- **Zweites Modell (v5):** eingefrorenes Onset-Modell mit LightGBM und XGBoost für 15, 30
  und 60 Minuten aus 1-Minuten-Solarwinddaten. Die Modelle werden nicht gemischt.
- **Polarlicht-Oval:** statistisches Oval nach Feldstein-Starkov für die aktuelle
  Modell-Aktivität, mit magnetischer Ortszeit (MLT).
- **Experimentelle Aktivitätsprognose |AL|:** 30/60-Minuten-Werte in nT aus vier
  LightGBM-Modellen, als Aktivitätsampel und ausführliche Kachel.
- **Beispiele, Live-Magnetometer, GEM-Reproduktion und Sturm-Gegenprobe:** eigene Tabs
  bzw. Seiten mit nachvollziehbaren Daten.
- **Lokale Sichtbarkeit, Fotografie-Fenster und Einstellungen:** Näherungen für einen
  gewählten Ort, Warnhinweise nur lokal und optional.

Die App ist eine statische Next.js-Seite auf GitHub Pages. Es gibt keinen eigenen Server,
keine Anmeldung, keine Cookies und kein Tracking. Der Quellcode der PWA liegt in
`kai1973i/substorm-aurora-app`; gemeinsamer Kern, Modelle, Daten und die Log-Workflows
liegen im Daten-Repo `kai1973i/substorm-aurora-data`. Die täglichen Prüfdateien lädt die PWA
zur Laufzeit aus dem Daten-Repo; bei Ausfall nutzt sie den eingebauten Stand.

## Seiten

| Seite | Inhalt |
| --- | --- |
| [Live-Vorhersage](Live-Vorhersage.md) | Hauptansicht mit Schnellstatus, Modellen, Oval, Aktivitätsampel, Hinweisen und Ortszeit |
| [Datenquellen-und-Aktualisierung](Datenquellen-und-Aktualisierung.md) | Externe Datenquellen, Abrufintervalle, Caching und Archive |
| [Modelle-und-Validierung](Modelle-und-Validierung.md) | Modelle, Kennzahlen, Kalibrierung und gesperrtes Testfenster |
| [Aktivitaetsverlauf-und-Prognosearchive](Aktivitaetsverlauf-und-Prognosearchive.md) | Archivkachel und Branches `live-log`, `onset-log`, `activity-log` |
| [Beispiele-und-Sturmdemos](Beispiele-und-Sturmdemos.md) | G3-, G4- und G5-Beispiele sowie Sturm-Gegenprobe G1–G5 |
| [Datenschutz-und-Speicherung](Datenschutz-und-Speicherung.md) | Lokale Speicherung, Standort, Dienste und Rechtsgrundlagen |
| [Entwicklung-und-Tests](Entwicklung-und-Tests.md) | Starten, Tests, Build, Workflows und Versionierung |

## Wichtige Hinweise

- Aktivitätsanzeige und Aktivitätshinweise sind **experimentell**, kein amtlicher Alarm und
  keine Wahrscheinlichkeit. Sie treffen keine Aussage zu Polarlichtsichtbarkeit, Dunkelheit
  oder Wolken.
- Zeiten werden in **UTC** angezeigt. Optional lässt sich in den Einstellungen die
  Ortszeit des Geräts zusätzlich in Kopfzeile und Stand-Zeiten einblenden; Diagramme,
  Berechnungen und Datensätze bleiben UTC.
- **KI-Transparenz:** Mehrere Prognosemodelle nutzen maschinelles Lernen; die App ist kein
  Chatbot und ruft zur Laufzeit keinen KI-Dienst auf. Teile des Projekts wurden mit Hilfe
  eines Code-Agenten entwickelt; Verantwortung und Prüfung liegen beim Betreiber. Details
  unter [Modelle-und-Validierung](Modelle-und-Validierung.md).
- Das Testfenster 2026-11 bis 2027-10 ist für die Modelle **gesperrt** und wird nicht
  ausgewertet.
- Den Stand der Seiten im Quellcode prüfen: die Wiki-Seiten fassen README, VALIDATION und
  die Datenschutzerklärung der App zusammen. Bei Abweichungen gilt der Quellcode auf
  `main`.
