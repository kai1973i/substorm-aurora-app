# Datenschutz und Speicherung

Die vollständige Datenschutzerklärung steht in der App im Tab **Datenschutz** und im
Quellcode unter `src/components/PrivacyNotice.tsx`. Diese Seite fasst die wichtigsten
Punkte zusammen.

## Grundsätze

- Kein eigener Server, keine Anmeldung, keine Benutzerprofile, keine Werbung, keine
  Analysewerkzeuge, keine Cookies, kein `sessionStorage`, kein IndexedDB.
- Keine Social-Media-Plugins, keine externen Schriftarten, keine Zählpixel, keine
  Weitergabe an den Betreiber.
- Der Service Worker (`sw.js`) wird nur bei Bedarf für den optionalen Systemhinweis
  registriert. Er cached keine Seiten, speichert nichts und nutzt keinen Push-Dienst.
- Kein Zugriff auf Kamera, Mikrofon oder Kontakte und keine Push-Nachrichten.

## Lokale Speicherung (`localStorage`)

Drei Einträge bleiben im Browser, bis Sie die Browserdaten löschen:

| Schlüssel | Inhalt | Zweck |
| --- | --- | --- |
| `substorm-places-v1` | Bis zu 5 gespeicherte Orte (Name, Kennung, Koordinaten mit 4 Nachkommastellen), aktiver Ort, zuletzt gültige Koordinaten | Ortsverwaltung, Schnellwechsel, lokale Sichtbarkeit, Schnellstatus |
| `substorm-alert-v1` | Beobachtungsalarm (an/aus), Bz-Vorwarnung (an/aus), Systemhinweis (an/aus), Wahrscheinlichkeitsschwelle (0,2–0,6), optionale Ortszeit-Anzeige (an/aus), optionale Aktivitätshinweise (an/aus) und Mindeststufe (Gelb, Orange oder Rot) | Warn-, Hinweis- und Anzeige-Einstellungen wiederherstellen |
| `substorm-outdoor-v1` | Nachtmodus (an/aus), Dimmung (0–80 %), Ein-/Ausblendzustand der Outdoor-Leiste | Anzeige für dunkle Umgebung und Leiste |

Nicht gespeichert werden der ausgelöste Alarmzustand, der Zeitpunkt der letzten Auslösung
und die Zeitzone des Geräts. Versteckte Tabs ändern den Hinweiszustand nicht und lösen nie
aus.

## Ortszeit-Anzeige

Die optionale Ortszeit-Anzeige ist standardmäßig aus. Ist sie eingeschaltet, liest der
Browser seine Zeitzone, um die aktuelle Uhrzeit und Stand-Zeiten zusätzlich zu UTC
anzuzeigen. Die Zeitzone bleibt im Browser, wird nicht gespeichert und nicht übertragen;
nur der Schalter (an/aus) steht in `substorm-alert-v1`. Diagramme, Berechnungen und
Datensätze bleiben UTC.

## Standort, Kompass und Gerätefunktionen

- **Standort:** Nur nach Klick auf „Meinen Standort verwenden“ und Browser-Freigabe. Die
  App rundet auf drei Nachkommastellen (etwa 100 m), speichert lokal und sendet die
  Koordinaten an Open-Meteo. Die Freigabe ist in den Browser-Einstellungen widerrufbar.
- **Kompass:** startet nur per Knopfdruck, auf Apple-Geräten mit zusätzlicher
  Bewegungs-Freigabe. Messwerte werden nur im Browser verarbeitet, nicht gespeichert und
  nicht übertragen.
- **Beobachtungsalarm und Bz-Vorwarnung:** nur per Knopfdruck, Ton und Vibration lokal,
  Systemhinweis nur nach Browser-Freigabe und lokal auf dem Gerät.
- **Aktivitätshinweise (Opt-in):** ausgewertet nur im Browser und nur bei geöffnetem,
  sichtbarem Tab; kein Push, kein externer Dienst, kein amtlicher Alarm.
- **Bildschirm wach halten:** Wake Lock nur für die geöffnete Seite, keine Speicherung,
  keine Übertragung.
- **Ortssuche:** Ortsliste ist in der App enthalten und wird von der eigenen Seite geladen;
  Suchbegriffe werden nur im Browser ausgewertet und nicht an GeoNames gesendet.

## Externe Datenabrufe und Drittländer

Alle Anfragen gehen direkt vom Browser an den Anbieter. Dabei werden technisch immer die
IP-Adresse und Browserangaben übertragen; bei Open-Meteo zusätzlich die Koordinaten des
Orts. Anbieter und Zwecke stehen unter [Datenquellen-und-Aktualisierung](Datenquellen-und-Aktualisierung.md).

- **GitHub Pages / GitHub Raw:** USA; GitHub ist nach dem EU-US Data Privacy Framework
  zertifiziert und nennt ergänzend Standardvertragsklauseln.
- **Open-Meteo:** Schweiz; Angemessenheitsbeschluss der EU-Kommission.
- **INTERMAGNET über BGS:** Vereinigtes Königreich; Angemessenheitsbeschluss der
  EU-Kommission.
- **Natural Resources Canada (NRCan):** Kanada; für die Stationen SNK, FCC, FCC02 (Reserve)
  und YKC02 des Boden-Rings. Der Angemessenheitsbeschluss der EU-Kommission für Kanada gilt für Organisationen
  unter PIPEDA, nicht ohne Weiteres für die Behörde NRCan.
  Die Übermittlung stützt sich daher auf Art. 49 Abs. 1 lit. b DSGVO (Abruf der von Ihnen
  angeforderten öffentlichen Messwerte).
- **NOAA (NWS) und USGS:** USA; kein Angemessenheitsbeschluss der EU-Kommission und keine
  DPF-Zertifizierung. Die Übermittlung stützt sich auf Art. 49 Abs. 1 lit. b DSGVO (Abruf
  der von Ihnen angeforderten öffentlichen Messwerte). US-Behörden können technisch auf
  Verbindungsdaten zugreifen; EU-Datenschutzrechte und Rechtsbehelfe sind insoweit nicht
  vollständig gewährleistet.

## Verantwortlicher und Kontakt

Verantwortlich ist der Betreiber des öffentlichen GitHub-Projekts
`kai1973i/substorm-aurora-app` (GitHub-Konto `kai1973i`); Daten und Log-Workflows liegen im
Daten-Repo `kai1973i/substorm-aurora-data`. Name, Postanschrift und
E-Mail werden bewusst nicht genannt. Kontakt in Datenschutzfragen ist nur über ein
öffentliches GitHub-Issue im Repository möglich; ein vertraulicher Kontaktweg besteht
nicht. Bitte schreiben Sie in Issues keine persönlichen Daten.

## Rechtsgrundlagen und Rechte

- Seite und Live-Abrufe: Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse an sicherem
  und funktionsfähigem Betrieb).
- Ortsbezogene Funktionen: Art. 6 Abs. 1 lit. b DSGVO, hilfsweise lit. f.
- Standortabfrage und Kompass: Art. 6 Abs. 1 lit. a DSGVO, § 25 Abs. 1 TDDDG; nur nach
  Klick und Browser-Freigabe, jederzeit widerrufbar.
- Lokale Speicherung: § 25 Abs. 2 Nr. 2 TDDDG, Art. 6 Abs. 1 lit. b bzw. lit. f DSGVO; kein
  Einwilligungsbanner nötig.
- Rechte: Auskunft (Art. 15), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung
  (Art. 18), Datenübertragbarkeit (Art. 20), Widerspruch (Art. 21), Beschwerde bei einer
  Aufsichtsbehörde (Art. 77). Keine besonderen Kategorien personenbezogener Daten, keine
  automatisierte Einzelentscheidung, kein Profiling.

## Speicherdauer

- Im Browser: bis Sie die Einträge löschen; keine automatische Ablauffrist.
- Im Arbeitsspeicher: ausgelöster Warn- und Hinweiszustand, Wachhalten und geladene Daten
  enden mit Schließen oder Neuladen der Seite.
- Service-Worker-Registrierung und Benachrichtigungsfreigabe bleiben bis zum Löschen in den
  Browser-Einstellungen.
- Bei den Anbietern gelten deren Fristen; Open-Meteo löscht Logdateien des kostenlosen
  Dienstes nach 90 Tagen, GitHub protokolliert IP-Adressen von Pages-Besuchern zu
  Sicherheitszwecken.

Weiter: [Datenquellen-und-Aktualisierung](Datenquellen-und-Aktualisierung.md), [Live-Vorhersage](Live-Vorhersage.md)
