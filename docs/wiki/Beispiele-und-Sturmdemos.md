# Beispiele und Sturmdemos

## Tab „Beispiele“

Drei echte Stürme aus dem Sturmarchiv werden als Karten gezeigt:

| Sturm | Datum | Einstufung | Darstellung |
| --- | --- | --- | --- |
| G3 | 2024-10-06 | G3 | Vier Schritte: Sonnenwind (Bz, Geschwindigkeit), 60-Minuten-Onset-Wahrscheinlichkeit mit Schwelle 50 %, WINDMI-Modell-AL gegen beobachtetes AL, Onset-Bilanz |
| G4 | 2024-10-10 | G4 | Vier Schritte wie G3 |
| G5 | 2024-05-10 | G5 | Kompakte Karte mit zwei Schritten: WINDMI-Grenze und Wahrscheinlichkeit |

- Die Diagramme und Kennzahlen werden zur Laufzeit aus den Archivdateien abgeleitet. Es
  werden keine neuen Modelle gerechnet und nichts interpoliert.
- Die Onset-Bilanz zeigt Trefferquote, Basisrate und Alarmdauer.
- Eine **Orientierungskarte** trennt die Modelle; ein **Glossar** erklärt die Kennzahlen.
- Die Karte **„Wo findest du das in der Live-Ansicht?“** springt direkt in Übersicht,
  Daten & Modelle, Einstellungen, das zweite Modell (v5), die Aktivitätsprognose und den
  Aktivitätsverlauf (`#aktivitaetsverlauf`).
- Aktivitätsprognose und -verlauf werden in den Beispielen nur erklärt und verlinkt. Die
  Beispiele laden keine Aktivitätswerte und enthalten keine historischen
  Aktivitätswerte in den Archivdateien.
- Diagramme sind auf schmalen Bildschirmen (bis 520 px) höher, mit größerer Achsenschrift
  und weniger Zeitachsen-Intervallen.

## Gegenprobe: geomagnetische Stürme G1 bis G5

Eigene Seiten `/sturm` und `/sturm/<slug>`, verlinkt im Kopf der App und im Tab
„Prüfung“:

- 179 Stürme seit 2023 mit Kp ≥ 5− (106 G1, 43 G2, 18 G3, 11 G4, 1 G5). Vier weitere
  G1-Stürme hatten zu wenige ACE-Daten und sind nicht enthalten.
- Beobachtetes AL (WDC Kyoto) gegen WINDMI-Modell-AL, Wahrscheinlichkeit des Modells 3.0.0
  mit Schwelle 0,5, Onsets, ARV, Korrelation, AUC, Brier, Alarmstunden und Fehlalarme pro
  Tag.
- Daten: ACE-1-min-Echtzeitdaten aus dem NOAA-SWPC-Archiv über NASA Solarsoft, auf Erde
  verschoben und zu 5-min-Mitteln gemittelt; GFZ Kp; Kyoto Dst. Die Modelle wurden nicht
  verändert.
- Ergebnis: WINDMI arbeitet bei G2 und G3 am besten und bei G4/G5 unzuverlässig; das
  Wahrscheinlichkeitsmodell erreicht im Median AUC 0,72–0,77 bei G1 bis G4.
- Drei frühere Adressen der alten G4/G5-Seiten bleiben gültig und leiten weiter
  (`/sturm/2023-03-24`, `/sturm/2024-08-12`, `/sturm/2025-04-16`).

Details und Kennzahlen:
[VALIDATION.md](https://github.com/kai1973i/substorm-aurora-app/blob/main/VALIDATION.md).

Weiter: [Live-Vorhersage](Live-Vorhersage.md), [Modelle-und-Validierung](Modelle-und-Validierung.md),
[Aktivitaetsverlauf-und-Prognosearchive](Aktivitaetsverlauf-und-Prognosearchive.md)
