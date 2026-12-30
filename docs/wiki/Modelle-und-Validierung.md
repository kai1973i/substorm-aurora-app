# Modelle und Validierung

Die App nutzt mehrere getrennte Modelle. Sie werden nicht gemischt und nicht als amtliche
Warnung ausgegeben.

## Hauptmodell: 60-Minuten-Modell 3.0.0

- Kombination aus **WINDMI** und **logistischer Regression**.
- Gibt eine Wahrscheinlichkeit für einen Substurm im **60-Minuten-Fenster nach Ankunft**
  des aktuellen Sonnenwinds an der Erde an.
- Einstufung im Schnellstatus gegen die gewählte Schwelle (0,2–0,6; Standard 0,5). Die
  Schwelle ändert nur die Alarm-Einstufung, nicht die Wahrscheinlichkeit.
- Trainings- und Validierungszeitraum: Training 2001–2019, Validierung 2020–2021; Test
  2022–2024. Kennzahlen und Betriebspunkte im Tab **Prüfung** und in
  [VALIDATION.md](https://github.com/kai1973i/substorm-aurora-app/blob/main/VALIDATION.md).
- Die Live-Vorhersage wird im Branch `live-log` des Daten-Repos protokolliert und täglich
  gegen AL-Onsets ausgewertet.

## Zweites Modell: v5-Onset-Prognose (15 / 30 / 60 min)

- Eingefrorenes Modell mit **LightGBM + XGBoost**, 99 Features aus 1-Minuten-Rohdaten.
- Kalibrierte Wahrscheinlichkeiten für die nächsten 15, 30 und 60 Minuten.
- L1-Werte werden kausal auf Erdzeit verschoben (`floor_minute(obs + 1.410.000 km / speed)`,
  150–2200 km/s, Lag ≤ 180 min).
- Aktive SWPC-Quelle: SOLAR-1 primär, IMAP-Backup füllt Lücken von SOLAR-1 und ist
  gekennzeichnet, ACE als letzter Rückfall; DSCOVR wird nicht verwendet, je Minute genau eine
  Quelle.
- Kalibrierfenster: 2025-11 bis 2026-10. Das **Testfenster 2026-11 bis 2027-10 ist
  gesperrt** und wird nicht geladen oder ausgewertet.
- Holdout- und Kalibrierfenster-Kennzahlen (TSS, PR-AUC, Brier, ECE) stehen in
  `public/data/onset-holdout.json` und im Tab **Prüfung**. Sie sind eingefroren übernommen
  und keine operative Alarmgrenze.

## Experimentelle Aktivitätsprognose |AL| (30 / 60 min)

- Vier LightGBM-Modelle: `tweedie15` (Mittel, `max(0, exp(raw))`) und `quantile75_full`
  (oberes Quartil, `max(0, raw)`) für H=30 und H=60 Minuten.
- Ausgabe in nT für das stündliche Mittel |AL|. Die Kachel ist bis zur Absicherung gegen den
  Live-Betrieb als **experimentell** gekennzeichnet.
- Qualitätsgrenzen wie bei v5: mindestens 50 % Rohabdeckung, gültige IMF-/Plasma-Minuten
  und gefüllte kurze Lücken im 120-Minuten-Fenster; Datenalter ≤ 15 min; Ausgabezeit ist die
  jüngste aktive Beobachtungsminute + 1 min, nie die Browseruhr.
- Die H=60-Ampelstufen (200 / 300 / 500 nT) gelten nur für Hinweise und die
  Aktivitätsampel. Die Hinweise sind Opt-in, lokal und kein amtlicher Alarm; es gibt keine
  Aussage zu Sichtbarkeit, Dunkelheit oder Wolken.
- Manifeste und Modell-READMEs: `public/models/activity/README.md` und
  `public/models/substorm-onset/README.md`.

## Polarlicht-Oval und weitere Rechnungen

- **Oval:** statistisches Oval nach Feldstein-Starkov aus der aktuellen Modell-Aktivität,
  Nordhalbkugel, korrigierte geomagnetische Breite (MLAT) über magnetischer Ortszeit (MLT).
- **Standort:** CGM-Näherung (Bezugsjahr 2025, 110 km), unter 20° N und auf der Südhalbkugel
  Dipol-Fallback.
- **Blickrichtung und Horizont:** grobe Geometrie entlang der geraden Peilung zum CGM-Pol mit
  Unterkante bei 120 km und möglichen roten Beamern bis rund 250 km. Die Horizont-Schwelle
  sucht im Feldstein-Starkov-Oval bei der jetzigen MLT, ab welchem |Modell-AL| (18–650 nT)
  die jeweilige Höhe über den Horizont steigt; Ausgabe auf 5 nT gerundet. Keine
  Sichtvorhersage, keine Lichtbrechung, kein Gelände.
- **Wolken und Mond vor Ort:** Open-Meteo liefert Bewölkung gesamt und nach Schicht (tief,
  mittel, hoch) sowie Stundenwerte für einen 6-Stunden-Verlauf. Für die Blockierung zählen
  tiefe Wolken ab 80 %, sonst die Gesamtwolke. Ein heller Mond ergänzt nur einen
  Kontrast-Hinweis und sperrt nie. Wetter älter als 60 Minuten gilt als veraltet.
- **WINDMI:** deterministisches Physikmodell für Modell-AL; für den Vorlauf werden bis zu
  48 h Solarwinddaten genutzt.
- **GEM-Reproduktion:** WINDMI mit nominellen Parametern für 3.–7. Oktober 2000 aus
  mitgelieferten OMNI-Daten.

## Kennzahlen und Prüfung

- Im Tab **Prüfung**: ROC-AUC, Brier-Score, Trefferquote, Fehlalarm-Episoden pro Tag, TSS,
  PR-AUC, ECE, Schwellentabelle, Kalibrierfenster-Kennzahlen und die Aktivitätsprüfung.
- **Aktivitätsverlauf-Prüfung:** verzögerte AL/AE-Auswertung getrennt von der
  Prognosekachel; Aufzeichnungen im gesperrten Testfenster werden vor jedem OMNI-Abruf
  ausgeschlossen (Status `test_locked`).
- **Sturm-Gegenprobe G1–G5:** 179 Stürme seit 2023 unter `/sturm`; Details unter
  [Beispiele-und-Sturmdemos](Beispiele-und-Sturmdemos.md).

## KI-Transparenz

Teile der Prognose nutzen Methoden des maschinellen Lernens: das 60-Minuten-Modell 3.0.0
(logistische Regression), das eingefrorene Onset-Modell v5 (LightGBM + XGBoost) und die
experimentelle Aktivitätsprognose |AL| (LightGBM). WINDMI, das Polarlicht-Oval und die
lokalen Näherungen sind Physik- oder Erfahrungsmodelle, keine gelernten Modelle.

Die App ist kein Chatbot und erzeugt keine Texte oder Bilder. Es gibt kein Training mit
Nutzerdaten, kein Profiling und keine automatische Entscheidung über Personen; die Modelle
werden nach dem Laden der öffentlichen Dateien im Browser ausgewertet. Alle Hinweise sind
Modellwerte, kein amtlicher Alarm und keine Sichtgarantie.

**Entwicklung mit KI-Unterstützung:** Teile dieses Projekts wurden mit Hilfe eines
Code-Agenten erstellt und überarbeitet. Auswahl, Prüfung, Tests und Verantwortung für die
veröffentlichte Anwendung liegen beim Betreiber. Zur Laufzeit der App wird kein KI-Dienst
aufgerufen.

Weiter: [Live-Vorhersage](Live-Vorhersage.md), [Datenquellen-und-Aktualisierung](Datenquellen-und-Aktualisierung.md),
[Aktivitaetsverlauf-und-Prognosearchive](Aktivitaetsverlauf-und-Prognosearchive.md)
