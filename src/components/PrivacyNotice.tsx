/**
 * Privacy notice for the app (GDPR / DSGVO). Content only; the tab panel wrapper lives in
 * page.tsx. Keep this in sync with the network requests and localStorage keys in
 * useLocalConditions.ts, OutdoorControls.tsx, alert-settings.ts, activity-hint.ts, live.ts,
 * magnetometer.ts, ground-substorm.ts, ground-ring.ts, positive-bay.ts,
 * positive-bay-hints.ts,
 * positive-bay-store.ts, ActivityHistoryCard.tsx, OnsetLiveSection.tsx,
 * substorm-activity-archive.ts, substorm-onset-archive.ts, PwaUpdateNotice.tsx and
 * PlaceSearch.tsx. tests/privacy-consistency.test.ts guards this file against drift.
 */
export default function PrivacyNotice() {
  return (
    <div className="grid privacy-grid">
      <div className="alert privacy-intro">
        <strong>Kurz gesagt:</strong> Die App hat keinen eigenen Server, keine Anmeldung, keine
        Cookies und kein Tracking. Einstellungen und Orte bleiben in Ihrem Browser. Für Wetter
        und Live-Messwerte lädt Ihr Browser öffentliche Daten direkt bei den unten genannten
        Anbietern. Dabei werden technisch immer Ihre IP-Adresse und bei Open-Meteo die
        Koordinaten des gewählten Orts übertragen.
      </div>

      <div className="two-col">
        <div className="card">
          <h3>Verantwortlicher</h3>
          <p>
            Verantwortlich für diese Anwendung ist der Betreiber des öffentlichen
            GitHub-Projekts{" "}
            <a
              href="https://github.com/kai1973i/substorm-aurora-app"
              target="_blank"
              rel="noreferrer"
            >
              kai1973i/substorm-aurora-app
            </a>{" "}
            (GitHub-Konto <code>kai1973i</code>). Die App ist eine Forschungs- und
            Demonstrationsanwendung. Name, Postanschrift und E-Mail des Betreibers werden auf
            dieser Seite nicht genannt.
          </p>
          <p>
            Kontakt in Datenschutzfragen:{" "}
            <a
              href="https://github.com/kai1973i/substorm-aurora-app/issues"
              target="_blank"
              rel="noreferrer"
            >
              GitHub-Issue im Repository
            </a>
            . Issues sind öffentlich; bitte schreiben Sie dort keine persönlichen Daten. Ein
            vertraulicher Kontaktweg besteht nicht.
          </p>
        </div>

        <div className="card">
          <h3>Keine Konten, kein Tracking</h3>
          <ul className="tight">
            <li>Keine Anmeldung, keine Benutzerprofile, keine Werbung und keine Analysewerkzeuge.</li>
            <li>
              Die App setzt keine Cookies, kein <code>sessionStorage</code>, kein IndexedDB und
              keinen Service Worker für Caching oder Offline-Nutzung.
            </li>
            <li>
              Keine Social-Media-Plugins, keine externen Schriftarten, keine Zählpixel und keine
              Weitergabe an den Betreiber.
            </li>
            <li>
              Kein Zugriff auf Kamera, Mikrofon oder Kontakte und keine Push-Nachrichten. Der
              Beobachtungsalarm und die Bz-Vorwarnung erzeugen Ton und Vibration nur lokal im
              geöffneten Tab; die Bz-Vorwarnung nutzt dieselben SWPC-Werte wie der Schnellstatus
              und wird nur im Browser ausgewertet. Ein optionaler Systemhinweis wird nur nach
              Browser-Freigabe und nur bei eingeschaltetem Schalter lokal angezeigt; dafür
              registriert die App einen kleinen Service Worker nur zur Anzeige. Es werden keine
              Daten an einen Push-Dienst gesendet.
            </li>
          </ul>
        </div>
      </div>

      <div className="card">
        <h3>Was nur auf Ihrem Gerät gespeichert wird</h3>
        <p>
          Die App speichert vier Einträge im <code>localStorage</code> Ihres Browsers. Die
          Einträge bleiben auf dem Gerät und werden nicht an den Betreiber gesendet. Gespeicherte
          Koordinaten sendet die App nur an Open-Meteo, um Wetterwerte zu laden.
        </p>
        <p className="muted privacy-table-hint">Tabelle seitlich wischen, um alle Spalten zu sehen.</p>
        <div className="table-scroll">
          <table className="privacy-table">
            <thead>
              <tr>
                <th>Schlüssel</th>
                <th>Inhalt</th>
                <th>Zweck</th>
                <th>Dauer</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <code>substorm-places-v1</code>
                </td>
                <td>
                  Bis zu 5 gespeicherte Orte (Name, Kennung, Koordinaten mit 4
                  Nachkommastellen), aktiver Ort und zuletzt gültige Koordinaten. Auch die
                  zuletzt eingegebenen Koordinaten werden gespeichert, ohne dass Sie einen Ort
                  speichern.
                </td>
                <td>Ortsverwaltung, Schnellwechsel, lokale Sichtbarkeit und Schnellstatus</td>
                <td>Bis Sie die Browserdaten löschen; einzelne Orte können Sie vorher entfernen</td>
              </tr>
              <tr>
                <td>
                  <code>substorm-alert-v1</code>
                </td>
                <td>
                  Beobachtungsalarm (an/aus), Bz-Vorwarnung (an/aus), Systemhinweis (an/aus), die
                  gewählte Wahrscheinlichkeitsschwelle (0,2–0,6), die optionale Ortszeit-Anzeige
                  (an/aus) sowie die optionalen Aktivitätshinweise (an/aus) und ihre Mindeststufe
                  (Gelb, Orange oder Rot). Der ausgelöste Zustand und der Zeitpunkt der letzten
                  Auslösung werden nicht gespeichert.
                </td>
                <td>
                  Warn-, Hinweis- und Anzeige-Einstellungen beim nächsten Öffnen wiederherstellen;
                  den Systemhinweis nur, wenn der Browser ihn weiterhin erlaubt
                </td>
                <td>Bis Sie die Browserdaten löschen</td>
              </tr>
              <tr>
                <td>
                  <code>substorm-outdoor-v1</code>
                </td>
                <td>
                  Nachtmodus (an/aus), Dimmung (0–80 %) und Ein-/Ausblendzustand der
                  Outdoor-Leiste (eingeblendet/ausgeblendet)
                </td>
                <td>
                  Anzeige für dunkle Umgebung und Leiste; die Einstellungen werden beim nächsten
                  Öffnen vor dem ersten Bild angewendet
                </td>
                <td>Bis Sie die Browserdaten löschen</td>
              </tr>
              <tr>
                <td>
                  <code>substorm-positive-bay-v1</code>
                </td>
                <td>
                  Positivbucht-Ereignisse der letzten 7 Tage (UTC-Zeit, Spitze in nT, Zahl der
                  Stationen über der Schwelle und im Nachtsektor) sowie der zuletzt gültige Stand
                  der Kachel (Statuswerte und 24-Stunden-Kurve des Index)
                </td>
                <td>
                  Ereignisliste der letzten 7 Tage und sofortige Anzeige des letzten Stands beim
                  Neuladen der Kachel
                </td>
                <td>
                  Ereignisse höchstens 7 Tage; der letzte Stand bis zur nächsten Aktualisierung
                  oder bis Sie die Browserdaten löschen
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="muted">
          Die Einträge stehen im Klartext. Im privaten Modus löscht der Browser sie je nach
          Einstellung beim Schließen. Gespeicherte Orte entfernen Sie in der App einzeln; alle
          Einträge löschen Sie über die Website-Daten-Einstellungen Ihres Browsers.
        </p>
      </div>

      <div className="card">
        <h3>Standort, Kompass und Gerätefunktionen</h3>
        <ul className="tight">
          <li>
            <strong>Standort:</strong> Nur wenn Sie „Meinen Standort verwenden“ anklicken, fragt
            der Browser nach Ihrer Freigabe. Die App rundet die Koordinaten auf drei
            Nachkommastellen (etwa 100 m), speichert sie lokal als aktuelle Koordinaten und sendet
            sie an Open-Meteo. Die Freigabe können Sie in den Browser-Einstellungen widerrufen;
            bereits gespeicherte Koordinaten bleiben bis zur Änderung oder Löschung.
          </li>
          <li>
            <strong>Kompass:</strong> Der Kompass startet nur per Knopfdruck; auf Apple-Geräten
            fragt der Browser zusätzlich nach der Bewegungs-Freigabe. Die Messwerte werden nur im
            Browser verarbeitet, nicht gespeichert und nicht übertragen. „Kompass aus“ oder das
            Verlassen der Seite beendet die Nutzung.
          </li>
          <li>
            <strong>Beobachtungsalarm und Bz-Vorwarnung:</strong> Beide Funktionen werden nur per
            Knopfdruck eingeschaltet. Die Bz-Vorwarnung ist unabhängig vom Beobachtungsalarm und
            wertet die aktuellen Bz- und Sonnenwindwerte (NOAA SWPC) nur im Browser aus. Ton (Web
            Audio) und Vibration werden lokal erzeugt. Der optionale Systemhinweis wird
            erst nach ausdrücklicher Browser-Freigabe per Knopfdruck aktiviert und nur lokal auf
            dem Gerät angezeigt. Dafür registriert die App nur bei Bedarf den Service Worker{" "}
            <code>sw.js</code> (Scope der App). Er zeigt lokale Hinweise an und holt den Tab bei
            einem Klick in den Vordergrund; er cached keine Seiten, speichert nichts und nutzt
            keinen Push-Dienst. Die Schalter für Beobachtungsalarm, Bz-Vorwarnung und
            Systemhinweis werden lokal im Browser gespeichert; der ausgelöste Zustand und der
            Zeitpunkt der letzten Auslösung enden beim Neuladen oder Schließen der Seite. Nach
            dem Neuladen gibt der Browser Ton erst nach der ersten Berührung frei. Der
            Systemhinweis wird nur wieder eingeschaltet, wenn der Browser ihn weiterhin erlaubt.
          </li>
          <li>
            <strong>Aktivitätshinweise (Opt-in):</strong> Die optionalen experimentellen
            Aktivitätshinweise sind standardmäßig aus; Schalter und Mindeststufe (Gelb, Orange
            oder Rot) werden lokal in <code>substorm-alert-v1</code> gespeichert. Die App wertet
            dafür nur das H=60-Mittel der Aktivitätsprognose im Browser aus und zeigt einen
            Hinweis nur bei geöffnetem, sichtbarem Browser-Tab an: kein Push, kein externer
            Dienst und kein amtlicher Alarm. Bei verstecktem Browser-Tab wird kein Hinweis
            ausgelöst; beim Zurückkehren wird die Bedingung neu geprüft. Ein ausgelöster Hinweis
            und sein Zeitpunkt bleiben im Arbeitsspeicher und enden mit dem Neuladen oder
            Schließen der Seite. Die
            Modelldateien der Aktivitätsprognose (ca. 7,8 MB) lädt die App von der eigenen Seite
            (GitHub Pages), sobald die Übersicht oder „Daten &amp; Modelle“ geöffnet wird oder
            Sie die Aktivitätshinweise einschalten.
          </li>
          <li>
            <strong>Ortszeit-Anzeige:</strong> Optional und standardmäßig aus. Ist der Schalter
            eingeschaltet, liest der Browser seine Zeitzone, um die aktuelle Uhrzeit und
            Stand-Zeiten zusätzlich zur UTC-Zeit in Ortszeit anzuzeigen. Die Zeitzone bleibt im
            Browser, wird nicht gespeichert und nicht übertragen; nur der Schalter (an/aus)
            steht in <code>substorm-alert-v1</code>. Diagramme, Berechnungen und Datensätze
            bleiben in UTC.
          </li>
          <li>
            <strong>Bildschirm wach halten:</strong> Nutzt die Wake-Lock-Funktion des Browsers.
            Die Einstellung gilt nur für die geöffnete Seite, wird nicht gespeichert und nicht
            übertragen.
          </li>
          <li>
            <strong>Ortssuche:</strong> Die Ortsliste ist als JSON in der App enthalten und wird
            beim ersten Suchen von der eigenen Seite geladen. Suchbegriffe werden nur im Browser
            ausgewertet und nicht an GeoNames oder andere Anbieter gesendet. Erst die Auswahl
            setzt die Koordinaten; diese werden lokal gespeichert und an Open-Meteo gesendet.
          </li>
          <li>
            <strong>Berechnungen:</strong> Modelle, Verlauf und Himmelsrichtung rechnet Ihr
            Browser selbst (auch im Web Worker). Ergebnisse bleiben auf dem Gerät.
          </li>
          <li>
            <strong>Update-Hinweis:</strong> Die App prüft in jedem Tab und in der installierten
            App beim Start, beim Zurückkehren in den Vordergrund, bei Fokus- oder Seitenwechsel,
            nach „online“ und danach alle 15 Minuten die statische Datei{" "}
            <code>version.json</code> der eigenen Seite (GitHub Pages); Rückkehr-Prüfungen
            laufen höchstens einmal pro Minute. Dabei werden nur die üblichen Verbindungsdaten
            übertragen; es gibt keine Abfrage bei einem weiteren Dienst und keine Speicherung.
          </li>
        </ul>
      </div>

      <div className="card">
        <h3>Externe Datenabrufe</h3>
        <p>
          Alle Anfragen gehen direkt von Ihrem Browser an den jeweiligen Anbieter. Der Betreiber
          der App hat keinen eigenen Server und erhält keine Kopie. Die Anbieter verarbeiten die
          Verbindungsdaten in eigener Verantwortung; Einzelheiten stehen in den verlinkten
          Datenschutzerklärungen.
        </p>
        <p className="muted privacy-table-hint">Tabelle seitlich wischen, um alle Spalten zu sehen.</p>
        <div className="table-scroll">
          <table className="privacy-table">
            <thead>
              <tr>
                <th>Anbieter</th>
                <th>Wann die App anfragt</th>
                <th>Übertragen wird</th>
                <th>Sitz und Datenschutz</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <strong>GitHub Pages</strong>
                  <br />
                  GitHub, Inc.
                  <br />
                  <code>kai1973i.github.io</code>
                </td>
                <td>
                  Beim Aufruf der Seite und jeder weiteren Datei (Skripte, Modelle, Ortsliste,
                  Beispieldaten). Die Aktivitätsmodelle (ca. 7,8 MB) lädt die App
                  beim Öffnen der Übersicht oder von „Daten &amp; Modelle“ sowie beim Einschalten
                  der Aktivitätshinweise; die v5-Modelle (ca. 16,8 MB) beim Öffnen der
                  v5-Details. Die täglichen Prüfdateien kommen vom Daten-Repo (GitHub Raw,
                  siehe unten); bei Ausfall nutzt die App den eingebauten Datenstand.
                </td>
                <td>
                  IP-Adresse, Zeitpunkt, angeforderte Datei, Browser- und Systemangaben, ggf.
                  Herkunftsseite. Laut GitHub wird die IP-Adresse jedes Besuchers zu
                  Sicherheitszwecken protokolliert und gespeichert, auch ohne GitHub-Anmeldung.
                </td>
                <td>
                  USA
                  <br />
                  <a
                    href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement"
                    target="_blank"
                    rel="noreferrer"
                  >
                    GitHub Privacy Statement
                  </a>
                  <br />
                  <a
                    href="https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages#data-collection"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Datenerhebung (GitHub Docs)
                  </a>
                </td>
              </tr>
              <tr>
                <td>
                  <strong>GitHub Raw-Inhalte</strong>
                  <br />
                  GitHub, Inc.
                  <br />
                  <code>raw.githubusercontent.com</code>
                </td>
                <td>
                  Nur wenn Sie in „Daten &amp; Modelle“ die Details „Zweites Modell (v5)“
                  öffnen; danach bei jeder Aktualisierung (ca. alle 5 Minuten), solange die
                  Details offen sind: dann lädt die App das öffentliche Onset-Archiv{" "}
                  <code>onset_history.json</code>. Die Positivbucht-Kachel in „Daten &amp; Modelle“
                  lädt dasselbe Onset-Archiv zusätzlich, sobald heute ein Positivbucht-Ereignis
                  vorliegt; dann ruft sie es bei Bedarf erneut ab (höchstens alle 5 Minuten).
                  Außerdem beim Öffnen von „Daten &amp; Modelle“
                  (Aktivitätskachel und Aktivitätsverlauf): dann lädt die App das öffentliche
                  Aktivitätsarchiv                   <code>activity_history.json</code>. Beim Öffnen der Prüfansicht sowie beim
                  Öffnen der v5-Details lädt die App die täglichen Prüfdateien{" "}
                  <code>onset-verification.json</code>,{" "}
                  <code>activity-verification.json</code> und{" "}
                  <code>validation-live-operational.json</code> aus dem öffentlichen Daten-Repo{" "}
                  <code>kai1973i/substorm-aurora-data</code> (GitHub Raw). Ist das Daten-Repo
                  nicht erreichbar, nutzt die App den eingebauten Datenstand.
                </td>
                <td>
                  Öffentliches Prognosearchiv und Prüfdateien (abgeleitete Modellwerte; im
                  Onset-Archiv zusätzlich fünf kompakte Solarwind-Eingabewerte, keine
                  personenbezogenen Daten); Verbindungsdaten wie IP-Adresse, Zeit und
                  Browserangaben
                </td>
                <td>
                  USA
                  <br />
                  <a
                    href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement"
                    target="_blank"
                    rel="noreferrer"
                  >
                    GitHub Privacy Statement
                  </a>
                </td>
              </tr>
              <tr>
                <td>
                  <strong>NOAA SWPC</strong>
                  <br />
                  National Weather Service
                  <br />
                  <code>services.swpc.noaa.gov</code>
                </td>
                <td>
                  Beim Öffnen der App und danach alle 5 Minuten, solange der Browser-Tab sichtbar
                  ist (auch wenn ein anderer Haupt-Tab gewählt ist)
                </td>
                <td>
                  Zwei öffentliche Solarwind-Dateien; technisch: IP-Adresse, Zeit und
                  Browserangaben. Keine Standortdaten aus der App.
                </td>
                <td>
                  USA
                  <br />
                  <a
                    href="https://www.weather.gov/privacy"
                    target="_blank"
                    rel="noreferrer"
                  >
                    NWS Privacy Policy
                  </a>
                </td>
              </tr>
              <tr>
                <td>
                  <strong>Open-Meteo</strong>
                  <br />
                  OpenMeteo GmbH
                  <br />
                  <code>api.open-meteo.com</code>
                </td>
                <td>
                  Beim Öffnen der App, bei jeder gültigen Änderung der Koordinaten (Eingabe,
                  Ortsauswahl, gespeicherter Ort oder Standortfreigabe) und danach alle 10
                  Minuten, solange der Browser-Tab sichtbar ist (beim Zurückkehren nachgeholt)
                </td>
                <td>
                  Koordinaten des Orts (Standard 60,17° N / 24,94° O, gespeicherter, eingegebener
                  oder per Standortfreigabe ermittelter Ort), dazu IP-Adresse und Browserangaben.
                  Laut Open-Meteo können Koordinaten in Server-Logs stehen; die Logdateien werden
                  nach 90 Tagen gelöscht.
                </td>
                <td>
                  Schweiz
                  <br />
                  <a
                    href="https://open-meteo.com/en/terms#privacy"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open-Meteo Privacy
                  </a>
                </td>
              </tr>
              <tr>
                <td>
                  <strong>FMI Open Data</strong>
                  <br />
                  Finnish Meteorological Institute
                  <br />
                  <code>opendata.fmi.fi</code>
                </td>
                <td>
                  Nur im Untertab „Live-Magnetometer“; beim Öffnen und danach alle 2 Minuten,
                  solange der Untertab gewählt ist (auch bei verstecktem Browser-Tab)
                </td>
                <td>
                  Messwerte fester Stationen in Nordeuropa und Zeitraum; technisch: IP-Adresse,
                  Zeit und Browserangaben. Keine Nutzerkoordinaten.
                </td>
                <td>
                  Finnland (EU)
                  <br />
                  <a
                    href="https://en.ilmatieteenlaitos.fi/data-protection"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Data protection (FMI)
                  </a>
                </td>
              </tr>
              <tr>
                <td>
                  <strong>USGS Geomagnetism</strong>
                  <br />
                  U.S. Geological Survey
                  <br />
                  <code>geomag.usgs.gov</code>
                </td>
                <td>
                  Nur im Untertab „Live-Magnetometer“; beim Öffnen und danach alle 2 Minuten,
                  solange der Untertab gewählt ist (auch bei verstecktem Browser-Tab)
                </td>
                <td>
                  Messwerte fester Stationen in Alaska und Zeitraum; technisch: IP-Adresse, Zeit
                  und Browserangaben. Keine Nutzerkoordinaten.
                </td>
                <td>
                  USA
                  <br />
                  <a href="https://www.usgs.gov/privacy" target="_blank" rel="noreferrer">
                    USGS Privacy Policy
                  </a>
                </td>
              </tr>
              <tr>
                <td>
                  <strong>INTERMAGNET über BGS</strong>
                  <br />
                  British Geological Survey
                  <br />
                  <code>imag-data.bgs.ac.uk</code>
                </td>
                <td>
                  Im Untertab „Live-Magnetometer“ (fünf Stationen des Breitengrad-Rings und
                  Stationen in Nordeuropa/Svalbard) sowie im Bereich „Daten &amp; Modelle“
                  (Positivbucht-Index, sieben Stationen in Europa, Nordamerika, Japan, Australien
                  und Honolulu; bei Positivbucht-Ereignissen zusätzlich die fünf
                  INTERMAGNET-Stationen des Breitengrad-Rings für den Boden-Hinweis); beim Öffnen
                  und danach alle 2 Minuten, solange der Bereich gewählt ist
                  (auch bei verstecktem Browser-Tab; der Boden-Ring im Untertab
                  „Live-Magnetometer“ lädt nur bei sichtbarem Tab)
                </td>
                <td>
                  Messwerte fester Stationen und Zeitraum; technisch: IP-Adresse, Zeit und
                  Browserangaben. Keine Nutzerkoordinaten.
                </td>
                <td>
                  Vereinigtes Königreich
                  <br />
                  <a
                    href="https://www.bgs.ac.uk/legal-and-policy/privacy"
                    target="_blank"
                    rel="noreferrer"
                  >
                    BGS Privacy Policy
                  </a>
                </td>
              </tr>
              <tr>
                <td>
                  <strong>Natural Resources Canada (NRCan)</strong>
                  <br />
                  Geomagnetism Canada / FDSN
                  <br />
                  <code>www.earthquakescanada.nrcan.gc.ca</code>
                </td>
                <td>
                  Im Untertab „Live-Magnetometer“ für die Stationen SNK, FCC, FCC02 und YKC02 des
                  Breitengrad-Rings und im Bereich „Daten &amp; Modelle“ für den Boden-Hinweis der
                  Positivbucht; beim Öffnen und danach alle 2 Minuten, solange der Bereich gewählt
                  ist (auch bei verstecktem Browser-Tab für den Boden-Hinweis; der Live-Ring im
                  Untertab „Live-Magnetometer“ lädt nur bei sichtbarem Tab)
                </td>
                <td>
                  Messwerte der Stationen Sanikiluaq (SNK), Fort Churchill (FCC und FCC02 als
                  Reserve) und Yellowknife (YKC02) (1-Minuten-X-Werte als miniSEED) und Zeitraum;
                  technisch: IP-Adresse, Zeit und Browserangaben. Keine Nutzerkoordinaten.
                </td>
                <td>
                  Kanada
                  <br />
                  <a
                    href="https://www.canada.ca/en/transparency/privacy.html"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Government of Canada Privacy
                  </a>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="muted">
          Die übrigen in „Quellen“ genannten Institutionen (z. B. NASA OMNI, GFZ, WDC Kyoto,
          SuperMAG, UK Polar Data Centre) werden beim Öffnen der App nicht kontaktiert. Ihre
          Daten stammen aus vorab gespeicherten Dateien oder aus den geplanten
          GitHub-Actions-Läufen, die nur öffentliche Messdaten und Modellwerte verarbeiten.
          Externe Links (z. B. DOI, GeoNames, Behörden) öffnen eine andere Seite erst nach Ihrem
          Klick; dort gelten die Datenschutzbestimmungen des jeweiligen Anbieters.
        </p>
      </div>

      <div className="card">
        <h3>Rechtsgrundlagen</h3>
        <ul className="tight">
          <li>
            <strong>Seite und Live-Abrufe (Art. 6 Abs. 1 lit. f DSGVO):</strong> Berechtigtes
            Interesse am sicheren und funktionsfähigen Betrieb der Forschungs- und
            Demonstrationsanwendung. Es werden nur technisch nötige Verbindungsdaten verarbeitet;
            kein Tracking.
          </li>
          <li>
            <strong>
              Ortsbezogene Funktionen (Art. 6 Abs. 1 lit. b DSGVO, hilfsweise lit. f):
            </strong>{" "}
            Wetter, lokale Sichtbarkeit, Fotografie-Fenster, Schnellstatus und gespeicherte Orte,
            soweit Sie diese Funktionen nutzen.
          </li>
          <li>
            <strong>Standortabfrage und Kompass (Art. 6 Abs. 1 lit. a DSGVO, § 25 Abs. 1 TDDDG):</strong>{" "}
            nur nach Klick und Browser-Freigabe. Die Einwilligung können Sie jederzeit widerrufen.
          </li>
          <li>
            <strong>Lokale Speicherung (§ 25 Abs. 2 Nr. 2 TDDDG):</strong> Nachtmodus, Dimmung,
            Ein-/Ausblendzustand der Outdoor-Leiste, Warn-, Hinweis- und Anzeige-Einstellungen
            (Alarm, Vorwarnung, Systemhinweis, Schwelle, Ortszeit-Anzeige,
            Aktivitätshinweise mit Mindeststufe), Orte und letzte Koordinaten sind für den von
            Ihnen gewünschten Dienst unbedingt erforderlich.
            Deshalb gibt es kein Einwilligungsbanner. Rechtsgrundlage der Verarbeitung ist
            Art. 6 Abs. 1 lit. b bzw. lit. f DSGVO.
          </li>
          <li>
            <strong>Drittländer:</strong> Daten gehen an Anbieter in den USA (GitHub, NOAA, USGS),
            in die Schweiz (Open-Meteo), ins Vereinigte Königreich (BGS) und nach Kanada (NRCan).
            Für die Schweiz und das Vereinigte Königreich bestehen Angemessenheitsbeschlüsse der
            EU-Kommission. Der Angemessenheitsbeschluss für Kanada gilt für Organisationen unter
            PIPEDA, nicht ohne Weiteres für die Behörde NRCan; die Übermittlung an NRCan stützt
            sich daher auf Art. 49 Abs. 1 lit. b DSGVO (Abruf der von Ihnen angeforderten
            öffentlichen Messwerte). GitHub ist nach dem EU-US Data Privacy Framework zertifiziert
            und nennt ergänzend Standardvertragsklauseln. Für NOAA (NWS) und USGS besteht kein
            Angemessenheitsbeschluss der EU-Kommission und keine DPF-Zertifizierung. Die
            Übermittlung an NOAA und USGS stützt sich auf Art. 49 Abs. 1 lit. b DSGVO (Abruf der
            von Ihnen angeforderten öffentlichen Messwerte). Dabei können US-Behörden technisch auf
            Verbindungsdaten zugreifen; EU-Datenschutzrechte und Rechtsbehelfe sind insoweit
            nicht vollständig gewährleistet. Die weiteren Einzelheiten und Aufbewahrungsfristen
            stehen in den verlinkten Datenschutzerklärungen der Anbieter.
          </li>
          <li>
            Keine besonderen Kategorien personenbezogener Daten (Art. 9 DSGVO), keine
            automatisierte Einzelentscheidung und kein Profiling (Art. 22 DSGVO). Die Vorhersagen
            sind Wetter- und Weltraumwetter-Informationen, keine Entscheidungen über Sie.
          </li>
        </ul>
      </div>

      <div className="two-col">
        <div className="card">
          <h3>Speicherdauer und Löschung</h3>
          <ul className="tight">
            <li>
              <strong>Im Browser:</strong> bis Sie die Einträge löschen. Es gibt keine
              automatische Ablauffrist.
            </li>
            <li>
              <strong>Im Arbeitsspeicher:</strong> Ausgelöster Warn- und Hinweiszustand,
              Wachhalten und geladene Daten enden mit dem Schließen oder Neuladen der Seite.
            </li>
            <li>
              <strong>Service Worker und Freigaben:</strong> Die Registrierung des Service
              Workers und eine erteilte Benachrichtigungsfreigabe bleiben im Browser, bis Sie
              sie über die Browser-Einstellungen oder die Website-Daten löschen.
            </li>
            <li>
              <strong>Bei den Anbietern:</strong> Die Fristen richten sich nach deren
              Datenschutzerklärungen. Open-Meteo löscht die Logdateien des kostenlosen
              API-Dienstes nach 90 Tagen; GitHub protokolliert IP-Adressen von Pages-Besuchern
              zu Sicherheitszwecken.
            </li>
          </ul>
        </div>

        <div className="card">
          <h3>Ihre Rechte</h3>
          <ul className="tight">
            <li>
              Auskunft (Art. 15), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung
              (Art. 18), Datenübertragbarkeit (Art. 20) und Widerspruch gegen die Verarbeitung
              auf Grundlage berechtigter Interessen (Art. 21 DSGVO).
            </li>
            <li>
              Eine erteilte Einwilligung (Standort, Kompass) können Sie jederzeit mit Wirkung für
              die Zukunft widerrufen: Standort über die Browser-Einstellungen, Kompass über
              „Kompass aus“ oder die Browser-Einstellungen.
            </li>
            <li>
              Beschwerde bei einer Datenschutz-Aufsichtsbehörde (Art. 77 DSGVO), zum Beispiel an
              Ihrem Wohn- oder Arbeitsort in der EU.
            </li>
          </ul>
          <p className="muted">
            Der Betreiber speichert selbst keine Daten auf einem Server. Gespeicherte Orte können
            Sie direkt in der App löschen. Alle übrigen Einträge im lokalen Speicher
            (Einstellungen und zuletzt gültige Koordinaten) löschen Sie über die
            Website-Daten-Einstellungen Ihres Browsers. Für Daten, die bei den genannten Anbietern
            anfallen, können Sie sich an diese oder an eine Aufsichtsbehörde wenden.
          </p>
        </div>
      </div>

      <p className="muted privacy-stand">
        Stand: 30.12.2026. Diese Hinweise beschreiben die aktuelle Version der App. Sie können
        die Seite ohne Standortfreigabe mit dem Standardort Helsinki oder einem selbst gewählten
        Ort nutzen; blockieren Sie
        Speicherung oder Live-Abrufe im Browser, fehlen die entsprechenden Komfort- oder
        Live-Funktionen.
      </p>
    </div>
  );
}
