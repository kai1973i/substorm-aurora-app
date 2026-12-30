# Datenquellen und Aktualisierung

Alle Live-Daten holt der Browser direkt von den Anbietern (CORS). Es gibt keinen eigenen
Server. Welche Daten übertragen werden, steht unter [Datenschutz-und-Speicherung](Datenschutz-und-Speicherung.md).

## Live-Daten der App

| Quelle | Zweck | Wann geladen / aktualisiert |
| --- | --- | --- |
| NOAA SWPC (`services.swpc.noaa.gov`) | Solarwind am L1-Punkt (Bz, By, Bt, Geschwindigkeit, Dichte), 1-Minuten-Rohdaten für das v5-Onset-Modell, aktive SWPC-Quelle (SOLAR-1 primär, IMAP-Backup füllt Lücken von SOLAR-1 und ist gekennzeichnet, ACE als letzter Rückfall) | Beim Öffnen der App und danach alle 5 Minuten, solange der Tab sichtbar ist; Pause bei verstecktem Tab |
| GitHub Pages (`kai1973i.github.io`) | App-Seite, Skripte, Modelle, Ortsliste und Beispieldaten | Beim Aufruf und bei Bedarf; Modelle erst beim Öffnen der jeweiligen Ansicht |
| GitHub Raw (`raw.githubusercontent.com`) | Aktivitätsarchiv `activity_history.json` und Onset-Archiv `onset_history.json`; tägliche Prüfdateien `onset-verification.json`, `activity-verification.json` und `validation-live-operational.json` aus dem Daten-Repo `kai1973i/substorm-aurora-data` | Aktivitätsarchiv beim Öffnen von „Daten & Modelle“; Onset-Archiv erst beim Öffnen der v5-Details und danach bei jeder Aktualisierung, solange sie offen sind; Prüfdateien beim Öffnen der Prüfansicht und der v5-Details (bei Ausfall eingebauter Stand) |
| FMI Open Data (`opendata.fmi.fi`) | 1-Minuten-X-Werte finnischer Magnetometerstationen | Im Tab „Live-Magnetometer“ beim Öffnen und danach alle 2 Minuten |
| USGS Geomagnetism (`geomag.usgs.gov`) | 1-Minuten-X-Werte in Alaska | Im Tab „Live-Magnetometer“ beim Öffnen und danach alle 2 Minuten |
| INTERMAGNET über BGS GIN/HAPI (`imag-data.bgs.ac.uk`) | 1-Minuten-X-Werte in Nordeuropa/Svalbard, Positivbucht-Index und fünf Stationen des Breitengrad-Rings | Im Tab „Live-Magnetometer“ und in „Daten & Modelle“ beim Öffnen und danach alle 2 Minuten; der Boden-Ring nur bei sichtbarem Tab |
| Natural Resources Canada (NRCan), FDSN (`www.earthquakescanada.nrcan.gc.ca`) | 1-Minuten-X-Werte (UFX, miniSEED) der Stationen SNK, FCC, FCC02 (Reserve) und YKC02 für den Breitengrad-Ring und den Boden-Hinweis | Im Tab „Live-Magnetometer“ und in „Daten & Modelle“ beim Öffnen und danach alle 2 Minuten; der Live-Ring nur bei sichtbarem Tab |
| Open-Meteo (`api.open-meteo.com`) | Bewölkung (gesamt und tief/mittel/hoch) und stündliche Wetterwerte für den gewählten Ort | Beim Öffnen, bei jeder gültigen Änderung der Koordinaten und danach alle 10 Minuten, solange der Tab sichtbar ist; beim Zurückkehren nachgeholt |
| GitHub Issues (nur als Link) | Öffentlicher Kontaktweg | Nur wenn Sie den Link anklicken; die App kontaktiert GitHub Issues nicht selbst |

Die Analyse des Boden-Rings steht im gemeinsamen Kern `src/lib/ground-substorm.ts` (Daten-Repo,
mit FCC und YKC im historischen Testjahr 2016); er enthält weder Stationen noch Live-Abruf.
Der Stationskatalog liegt im Daten-Repo als `public/data/ground-ring-stations.json`
(sieben historische Stationen 2016, neun Live-Stationen, FCC02 als Reserve) und wird über den
Snapshot übernommen. Die Live-Anbindung mit den NRCan-Stationen SNK, FCC, FCC02 und YKC02
liegt in der PWA-eigenen `src/lib/ground-ring.ts`, der miniSEED-Parser in
`src/lib/miniseed.ts`; beide Dateien stehen nicht im `data-snapshot.json` und bleiben bei einem
Daten-Update erhalten. Die BGS-Info-Abfrage wird 10 min zwischengespeichert; Abrufe werden bei
HTTP 429/5xx, Netzwerk- oder Timeout-Fehlern bis zu zweimal (800 ms, 1,6 s) wiederholt.
Stationen mit Datenende älter als 60 min werden als „Datenende“ ohne Datenabruf geführt.

## Aktualisierung und Pause

- Die Aktualisierungsleiste zeigt „Stand“, Datenalter, Countdown und „Jetzt aktualisieren“.
- Automatische Aktualisierung der Live-Vorhersage: alle 5 Minuten, solange der Browser-Tab
  sichtbar ist. Bei verstecktem Tab wird nicht abgerufen; beim Zurückkehren wird
  nachgeholt, falls die Zeit abgelaufen ist.
- Die Verlaufsberechnung des zweiten Modells läuft in einem Web Worker, der die bereits
  geladenen Modelle übernimmt; es gibt einen Main-Thread-Fallback.
- Fehlende oder veraltete Daten werden gekennzeichnet. Das v5-Modell zeigt keine Zahl,
  wenn Rohabdeckung, gültige IMF-/Plasma-Minuten oder gefüllte Lücken unter 50 % liegen
  oder die jüngste aktive Beobachtung älter als 15 Minuten ist.
- Das lokale Wetter wird bei sichtbarem Tab alle 10 Minuten neu geladen und beim Zurückkehren
  nachgeholt, falls das Intervall abgelaufen ist. Ein fehlgeschlagener Abruf lässt die letzten
  Werte stehen und kennzeichnet sie; Wetter älter als 60 Minuten gilt im Schnellstatus als
  veraltet und nicht mehr als freie Sicht.

## Mitgelieferte Daten

- **GEM-Reproduktion 3.–7. Oktober 2000:** OMNI-Daten, clientseitig mit WINDMI gerechnet.
- **Ortsliste `places.json`:** GeoNames-Auszug (CC BY 4.0), wird erst beim ersten Suchen
  geladen und nur im Browser durchsucht. Koordinaten gehen erst bei der Ortsnutzung an
  Open-Meteo.
- **Sturmarchiv:** 179 geomagnetische Stürme G1–G5 seit 2023 für die Gegenprobe unter
  `/sturm`; Beispieldateien für G3, G4 und G5.
- **Modelle:** sechs Booster und Manifest des v5-Onset-Modells (ca. 16,8 MB) unter
  `public/models/substorm-onset/`; vier Aktivitätsmodelle und Manifest (ca. 7,8 MB) unter
  `public/models/activity/`. Beide werden erst bei Bedarf geladen.

## Archive und Prüfdateien

Die Workflows im Daten-Repo `kai1973i/substorm-aurora-data` schreiben Prognosearchive in
eigene Branches und Auswertungen auf `main`:

- `live-log`: Live-Vorhersagen, tägliche Auswertung gegen AL-Onsets.
- `onset-log`: Onset-Prognosen, ca. 32 Tage Aufbewahrung.
- `activity-log`: Aktivitätsprognosen, ca. 32 Tage Aufbewahrung, verzögerte AL/AE-Prüfung.

Die PWA lädt die drei täglichen Prüfdateien zur Laufzeit aus dem Daten-Repo. Ist es nicht
erreichbar, nutzt sie den eingebauten Stand; die Archiv-Kacheln zeigen ihren
Ladefehler-Zustand. Mehr dazu unter [Aktivitaetsverlauf-und-Prognosearchive](Aktivitaetsverlauf-und-Prognosearchive.md).

Quellen und Lizenzen in der App: Tab **Quellen**. Details zu Prüfungen:
[VALIDATION.md](https://github.com/kai1973i/substorm-aurora-app/blob/main/VALIDATION.md).

Weiter: [Live-Vorhersage](Live-Vorhersage.md), [Modelle-und-Validierung](Modelle-und-Validierung.md),
[Datenschutz-und-Speicherung](Datenschutz-und-Speicherung.md)
