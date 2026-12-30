# Live-Vorhersage

Die Live-Vorhersage ist in vier Untertabs gegliedert: **Übersicht**, **Vor Ort**,
**Einstellungen** und **Daten & Modelle**. Die Aktualisierungsleiste bleibt in allen
Untertabs oben.

## Übersicht

- **Schnellstatus „Jetzt beobachten?“:** fasst die 60-Minuten-Wahrscheinlichkeit, die
  gewählte Schwelle, Dunkelheit, Bewölkung, Datenalter und die Oval-Lage am gewählten Ort
  zusammen. Tiefe Wolken ab 80 % sperren; fehlen Schichtwerte, gilt die Gesamtwolke. Wetter
  älter als 60 Minuten gilt als veraltet. Ein heller Mond ergänzt nur einen
  Kontrast-Hinweis, er sperrt nicht. Der kurze Oval-Zusatz nennt die Unterkante (120 km)
  und mögliche rote Beamer (bis rund 250 km). Er ist keine neue Prognose.
- **Hauptmodell 3.0.0:** Prozentzahl für das 60-Minuten-Fenster nach Ankunft des aktuellen
  Sonnenwinds an der Erde, Einstufung und Prognosefenster. Darunter stehen Sonnenwind am
  L1-Punkt, Ankunftszeit und Fenster.
- **Polarlicht-Oval (Breite und MLT):** statistisches Oval nach Feldstein-Starkov für die
  aktuelle Modell-Aktivität, mit Standort-MLT, Standortpunkt und Grenzen nach MLT. Die
  aktuelle Uhrzeit steht hier in UTC; optional zusätzlich in Ortszeit.
- **Aktivitätsampel:** kompakte experimentelle Anzeige der Aktivitätsprognose |AL| mit
  Verweis auf die ausführliche Kachel unter „Daten & Modelle“.

## Vor Ort

- **Lokale Sichtbarkeit:** CGM-Näherung (Bezugsjahr 2025, 110 km) mit Dipol-Fallback unter
  20° N und auf der Südhalbkugel; Sonnenhöhe, Mond, Bewölkung (gesamt und tief/mittel/hoch)
  mit 6-Stunden-Verlauf sowie Wetterstand. Open-Meteo wird bei sichtbarem Tab alle 10 Minuten
  aktualisiert, beim Zurückkehren nachgeholt; älter als 60 Minuten gilt als veraltet. Die
  Oval-Karte zeigt Unterkante (120 km), mögliche rote Beamer (bis rund 250 km) und die
  Horizont-Schwelle in |Modell-AL|.
- **Nachtfenster und Belichtungsrechner:** Fotografie-Fenster aus stündlichen
  Open-Meteo-Werten und Näherungen für Belichtung (NPF- und 500-Regel). Keine
  Sichtgarantie.
- **Gespeicherte Orte:** bis zu 5 Orte, lokal im Browser gespeichert; Standortabfrage nur
  nach Klick und Browser-Freigabe.

## Einstellungen

- **Beobachtungsalarm und Bz-Vorwarnung:** nur bei geöffnetem, sichtbarem Tab, kein Push.
  Der Beobachtungsalarm benötigt zusätzlich Dunkelheit und freie Sicht (frische Wetterwerte,
  tiefe Wolken unter 80 %). Hinweis und Systemhinweis nennen zusätzlich die Oval-Lage und bei
  hellem Mond den Kontrast-Hinweis. Systemhinweis nur nach Browser-Freigabe und lokal über den
  Service Worker.
- **Aktivitätshinweise (Opt-in):** standardmäßig aus. Sie melden das H=60-Mittel der
  experimentellen Aktivitätsprognose, höchstens einmal je Stufe und Episode, zurückgesetzt
  unter 180 nT. Stufen: Grün unter 200 nT, Gelb 200 bis unter 300 nT, Orange 300 bis unter
  500 nT, Rot ab 500 nT. Kein Push, kein neuer Dienst, kein amtlicher Alarm. Bei
  verstecktem Tab wird kein Hinweis ausgelöst; beim Sichtbarwerden wird neu geprüft.
- **Wahrscheinlichkeitsschwelle:** 0,2 bis 0,6, gilt auch im Tab „Prüfung“.
- **Ortszeit:** optional und standardmäßig aus. Zeigt in Kopfzeile und Stand-Zeiten die
  Zeitzone des Geräts zusätzlich zu UTC an (z. B. MEZ oder MESZ). Die Zeitzone wird nur
  lokal gelesen, nicht gespeichert und nicht übertragen. Diagramme, Berechnungen und
  Datensätze bleiben UTC.

## Daten & Modelle

- **WINDMI und Solarwind:** Modell-AL am L1-Punkt, Solarwind-Werte, Laufzeit und Diagramm
  (Bz und Modell-AL in L1-Zeit).
- **Aktivitätsprognose |AL| (30/60 min):** ausführliche experimentelle Kachel mit
  `tweedie15`-Mittel und `quantile75_full`-oberem Quartil, Qualitätsgates und Driftwächter.
  Die H=60-Hinge mit 200/300/500 nT gilt nur für Hinweise und die Aktivitätsampel.
- **Aktivitätsverlauf |AL|:** Archivkachel mit 24 h / 7 / 30 Tage, Deep-Link
  `#aktivitaetsverlauf`; getrennt davon die verzögerte AL/AE-Prüfung. Details unter
  [Aktivitaetsverlauf-und-Prognosearchive](Aktivitaetsverlauf-und-Prognosearchive.md).
- **Zweites Modell (v5):** eingeklappter Bereich für die Onset-Prognose 15/30/60 min. Die
  Modelle werden erst beim Öffnen geladen und nicht mit dem Hauptmodell gemischt.
- **Modellstand:** Quelle, Modellstand und Berechnungszeit; optional zusätzlich Ortszeit.

## Tab „Live-Magnetometer“

Der eigene Tab zeigt 1-Minuten-X-Werte aus Finnland (FMI), Alaska (USGS) und
Nordeuropa/Svalbard (INTERMAGNET über BGS) mit Stationsauswahl, ΔX und
Aktualisierung alle 2 Minuten. Reine Anzeige; die Werte fließen nicht in das
Prognosemodell ein.

Weiter: [Datenquellen-und-Aktualisierung](Datenquellen-und-Aktualisierung.md), [Modelle-und-Validierung](Modelle-und-Validierung.md),
[Datenschutz-und-Speicherung](Datenschutz-und-Speicherung.md)
