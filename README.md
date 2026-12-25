# 🚗 Pendler-Assistent

> **Kein Navi, sondern ein Berater vor der Abfahrt.**
> Ein n8n-Workflow, der für eine beliebige Strecke in Deutschland Verkehr, Wetter, Raststätten und Spritpreise zusammenträgt.

Google Maps leitet dich *während* der Fahrt. Der Pendler-Assistent beantwortet die Frage davor: **Wie und wann sollte ich heute losfahren?** Er zeigt auch, wie viel CO₂ die Fahrt mit dem Auto und mit Bahn und Bus verursacht. Das Ziel ist eine tägliche Empfehlung, ob Auto oder Bahn sinnvoller ist.

**Zur Webseite:** <https://cgd16.github.io/Pendler_Assistent/>

## Stand

| Funktion | Status |
| :--- | :--- |
| Autoroute mit Orten, Straßen und Ausfahrten | ✅ |
| Sperrungen, Staus und Baustellen auf Autobahnen, nur in Fahrtrichtung | ✅ |
| Hochrechnung bei wachsendem Stau (höchstens das Doppelte der gemeldeten Zeit) | ✅ |
| Wetter an Start und Ziel, Warnungen unterwegs zur jeweiligen Durchfahrtszeit | ✅ |
| Raststätten und Autohöfe mit Tankstelle oder Ladesäule, auf der Webseite mit Preis für die Tankmenge | ✅ |
| Günstige Tankstellen bis 5 km neben der Route, Umweg eingerechnet | ✅ |
| Spritpreis-Logger für die Preishistorie | ✅ |
| Tägliche Nachricht per Telegram | ⏳ geplant |
| CO₂ für die Strecke je Automodell (Webseite) | ✅ |
| Bahn und Bus mit CO₂-Vergleich, Verspätungen und Haltestellen (Webseite) | ✅ |
| Abfahrt oder Ankunft zur Wunschzeit für Auto, Bahn und Bus (Webseite) | ✅ |
| Entscheidung Auto oder ÖPNV per Punktesystem (Wetter, Pünktlichkeit, Kosten, CO₂) | ⏳ geplant |
| Webseite für beliebige Strecken | ✅ |
| Kalender | ⏳ geplant |

### Ideen für die nächsten Schritte

Noch nicht eingebaut, sortiert nach Nutzen für den Zweck des Projekts:

| Funktion | Nutzen | Aufwand |
| :--- | :--- | :--- |
| **1. Kosten pro Fahrt** | Neben dem CO₂ steht, was der Sprit für die Strecke kostet. Verbrauch und Preise sind schon da. | klein |
| **2. Fahrrad bei kurzen Strecken** | Bis etwa 10 km erscheint „Fahrrad: 25 min, 0 kg CO₂ unterwegs“ als dritter Balken. Gerade kurze Autofahrten lassen sich so ersetzen. | klein bis mittel |
| **3. Klare Empfehlung** | Ein Satz ganz oben, zum Beispiel: „Heute lieber mit der Bahn: 20 min länger, aber 30 kg CO₂ weniger.“ | mittel |
| **4. Park and Ride** | Mit dem Auto zum Bahnhof, dann mit dem Zug weiter. Hilft auf dem Land, wo der Bus selten fährt. | mittel bis groß |
| **5. Tägliche Nachricht per Telegram** | Morgens kommen Stau, Verspätungen und Empfehlung aufs Handy. Dafür ist n8n gut geeignet, der Rechner muss dann aber laufen. | mittel |

## Webseite

Die Seite in `docs/` läuft komplett im Browser, ohne n8n und ohne eigenen Server. Nur die Spritpreise laufen über einen kleinen Zwischendienst. Sie zeigt Karte, CO₂-Vergleich, Bahn und Bus, Verkehr, Wetter mit aufklappbarer Ortsliste, Raststätten und Spritpreise.

- **Keine Keys nötig** für Route, Verkehr, Wetter und Raststätten. Spritpreise laufen über den Zwischendienst in `proxy/`, ein eigener Tankerkönig-Key ist freiwillig und bleibt im Browser.
- **Adressvorschläge** beim Tippen, ab 3 Zeichen über Photon. Ohne angeklickten Vorschlag gehört der Ort oder die Postleitzahl zur Adresse.
- **Startpunkt:** Beim Öffnen fragt der Browser nach dem Standort und trägt die nächste Adresse als Start ein. Wer ablehnt, tippt den Start ein.
- **Spritpreise** laden automatisch, wenn Start und Ziel eindeutig gefunden wurden, je Browser höchstens eine Anfrage alle 5 Minuten. Die Ersparnis bezieht sich auf den Durchschnitt der geöffneten Tankstellen bis 5 km neben der Strecke.
- **Farben:** Rot heißt Verspätung oder Stau, Grün pünktlich oder Autobahn frei, Grau keine Livedaten.
- **Lokal ansehen:** `python3 -m http.server 8000 --directory docs`, dann <http://localhost:8000> öffnen.
- **Veröffentlichen:** auf GitHub unter *Settings → Pages* die Quelle *Deploy from a branch*, Branch `main`, Ordner `/docs` wählen.
- **Vor jedem Commit an der Webseite** `python3 scripts/web_version.py` ausführen. Es versieht die Dateien mit einer Versionsnummer, damit Browser nie alte und neue Dateien mischen.
- **Gleicher Code wie n8n:** Nach Änderungen am Routen-Workflow `./scripts/web_build.sh` ausführen, das erzeugt `docs/nodes.js` neu.

Adresssuche und Route kommen hier von [Photon](https://photon.komoot.io) und [OSRM](https://project-osrm.org) statt von OpenRouteService. Fahrzeiten können deshalb leicht vom n8n-Workflow abweichen. Beides sind freie Demo-Dienste ohne Verfügbarkeitsgarantie.

## Beispielausgabe

```
🧭 Bahnhofplatz 9, Nürnberg → Bayerstraße 10a, München
🚗 169.5 km, ca. 126 min (davon 28 min Verzögerung)
⚠️ A9 km 30.3–34.3: Räubersried - Hilpoltstein – Im Stillstand (+28 min)
🚧 A9 km 79.7–91.6: Denkendorf - Ingolstadt-Süd (max. 80 km/h)

🌡️ Wetter
🏠 Nürnberg (14:53): ☁️ bedeckt, Regen möglich, 9 °C
✅ Unterwegs nichts Außergewöhnliches
🏁 München (16:35): 🌦️ leichter Regen, 7 °C

⛽ Spritpreise erscheinen, sobald Start und Ziel bestätigt sind

🅿️ Tanken & Laden unterwegs
• km 55.5 Greding West: ⛽ Shell · 🔌 EnBW
```

## Einrichtung

Voraussetzungen: Docker mit Compose, für die Skripte außerdem `bash`, `curl` und `jq`.

1. **Konfiguration anlegen** und Werte eintragen. `N8N_API_KEY` kommt erst in Schritt 3.
   ```bash
   cp .env.example .env
   ```
2. **Starten** und <http://localhost:5679> öffnen. Beim ersten Aufruf legst du ein lokales n8n-Konto an.
   ```bash
   docker compose up -d
   ```
3. **API-Key für die Skripte:** in n8n unter *Settings → n8n API* erzeugen und als `N8N_API_KEY` in `.env` eintragen.
4. **Workflows importieren:** in n8n einen neuen Workflow anlegen, dann *⋯ → Import from File* für jede Datei aus `workflows/`.
5. **Zugangsdaten in n8n anlegen** und in den Nodes auswählen. Sie sind nicht in den Workflow-Dateien enthalten.

   | Name | Typ | Werte |
   | :--- | :--- | :--- |
   | Query Auth account | Query Auth | Name `api_key`, Wert: OpenRouteService-Key |
   | Tankerkönig | Query Auth | Name `apikey`, Wert: Tankerkönig-Key |
   | Pendler Postgres | Postgres | Host `postgres`, Port `5432`, Datenbank, Benutzer und Passwort aus `.env`, SSL aus |

6. **Prüfen:**
   ```bash
   ./scripts/check.sh
   ```

Die Dateien in `sql/` führt Postgres nur beim allerersten Start aus. Bei einer bestehenden Datenbank spielst du neue Dateien von Hand ein. Vorhandene Daten bleiben erhalten:

```bash
docker exec -i pendler-postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' < sql/002_tankstellen.sql
```

## Benutzung

Im Workflow **Route und Verkehrsmeldungen** den Node **Eingabe** öffnen, ausfüllen und den Workflow ausführen:

| Feld | Bedeutung |
| :--- | :--- |
| `start`, `ziel` | Adresse mit Postleitzahl und Ort. Nur der Ortsname geht auch, ist aber ungenauer. |
| `strecke_bestaetigt` | Erst bei `true` werden Spritpreise abgefragt und angezeigt. |

Der fertige Text steht in der Ausgabe von **Günstig tanken**: `text` ist auf 4.000 Zeichen gekürzt (Telegram-Limit), `text_lang` vollständig. Die Einzeldaten liegen unter `verkehr`, `wetter`, `raststaetten`, `sprit` und `abschnitte`.

- Wird eine Adresse nicht gefunden oder sind Start und Ziel gleich, bricht der Workflow mit einer Erklärung ab.
- Ist eine Adresse nur ungefähr gefunden, steht im Text `❗ … bitte prüfen`, und es gibt keine Spritpreise.
- Fällt ein Dienst aus, läuft der Workflow in der Regel weiter und nennt die Lücke. Ohne OpenRouteService gibt es keine Route und damit kein Ergebnis.

Kraftstoff, Verbrauch und Tankmenge stehen in der Datenbanktabelle `config` (`fuel_type`, `consumption_l_per_100km`, `tank_liters`, ohne Eintrag 40 Liter).

## Workflows

**Route und Verkehrsmeldungen** startet von Hand:

`Eingabe → Adresssuche → Route → Straßen und Orte → Raststätten → Verkehrsmeldungen → Wetter → Spritpreise`

**Spritpreis-Logger** läuft aktiviert zweimal pro Stunde. Er fragt bis zu 10 Tankstellen ab, die in `fuel_stations` als `active` markiert sind, und speichert nur Preisänderungen. Welche das sind, legst du selbst in der Datenbank fest.

### Workflows bearbeiten

Die Skripte gleichen n8n und Projektordner ab, ohne etwas zu committen:

```bash
./scripts/n8n_pull.sh                              # n8n -> workflows/
./scripts/n8n_push.sh "workflows/<Name>.json"      # Datei -> n8n, danach im Browser F5
```

Beide brechen ab oder überspringen die Datei, wenn sonst Änderungen verloren gingen. Mit `--force` überschreibst du trotzdem. Bei aktiven Workflows gilt ein Push sofort.

## Datenquellen

| Bereich | Quelle | Hinweis |
| :--- | :--- | :--- |
| Route, Adresssuche | [OpenRouteService](https://openrouteservice.org) | Key nötig, Tageskontingent |
| Orte, Straßen, Raststätten | [OpenStreetMap](https://www.openstreetmap.org/copyright) über Overpass | ODbL, öffentlicher Server ist zeitweise überlastet |
| Verkehr | [Autobahn-API](https://autobahn.api.bund.dev) | nur Autobahnen, keine Bundes- oder Stadtstraßen |
| Wetter | [Open-Meteo](https://open-meteo.com) | Vorhersage, keine amtlichen Unwetterwarnungen |
| Spritpreise | [Tankerkönig](https://www.tankerkoenig.de) | CC BY 4.0, Key nötig |

### CO₂ je Automodell

Die Webseite berechnet den CO₂-Ausstoß für die Strecke. Die Modellliste `docs/autos.json` entsteht aus `data/data_cleaned_cars.csv` (nicht im Repo, Quelle: [Europäische Umweltagentur](https://co2cars.apps.eea.europa.eu), Neuzulassungen in Deutschland, CC BY 4.0). Bisher ist nur der vorläufige Jahrgang 2025 enthalten. Weitere Jahrgänge übernimmt das Skript mit Baujahr, auch aus Zusatzdateien wie `data/data_cleaned_cars_2011.csv`:

```bash
python3 scripts/autos_build.py
```

- **Verbrenner:** Normwert (WLTP) plus Aufschlag für den Alltag laut EU-Kommission, [COM(2024) 122](https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:52024DC0122): Benzin 23,7 %, Diesel 18,1 %, Plug-in-Hybride 100 g/km.
- **Elektro:** Normverbrauch mal deutscher Strommix 2025, 344 g CO₂ je kWh laut Umweltbundesamt.
- **Ältere oder fehlende Modelle:** eigener Verbrauch.

### Bahn und Bus

Verbindungen kommen von [Transitous](https://transitous.org), eine Anfrage pro Strecke und pro geänderter Wunschzeit (Abfahrt um, Ankunft bis). Die Wunschzeit gilt auch für Fahrt und Wetter mit dem Auto. Verspätungen erscheinen, soweit der Verkehrsverbund Livedaten liefert, sonst steht dort „nur Fahrplan“. Fehlt im Namen einer Haltestelle die Stadt, ergänzt die Seite sie bei kreisfreien Städten aus dem amtlichen Kreisschlüssel.

Der Dienst ist frei für nicht kommerzielle Open-Source-Projekte. Die [Nutzungsregeln](https://transitous.org/api/) verlangen unter anderem einen Link auf die Quellen und eine Kontaktmöglichkeit auf der Webseite, und ab 720 Anfragen am Tag eine Absprache.

Der CO₂-Vergleich gilt je Person und enthält die Herstellung von Kraftstoff und Strom ([Umweltbundesamt, 2024](https://www.umweltbundesamt.de/themen/verkehr/emissionsdaten)): Fernzug 26, Fernbus 30, Straßen-, Stadt- und U-Bahn 42, Nahverkehrszug 44 und Linienbus 90 g je Personenkilometer.

### Spritpreise ohne eigenen Key

Auf der Webseite brauchen Besucher einen eigenen Tankerkönig-Key, solange kein Zwischendienst eingerichtet ist. Der Dienst in `proxy/` ist ein Cloudflare Worker und hält den Key geheim. Nötig sind Node.js ab Version 22, ein kostenloses Cloudflare-Konto und `TANKERKOENIG_API_KEY` in `.env`:

```bash
./scripts/proxy_deploy.sh
```

Das Skript überträgt den Key als Geheimnis zu Cloudflare und trägt die Adresse des Dienstes in `docs/` ein. Alle Besucher teilen sich höchstens eine Anfrage pro Minute und 200 pro Tag, Preise werden 5 Minuten zwischengespeichert. Die erlaubte Webseite und das Tageslimit stehen in `proxy/wrangler.toml`.

### Regeln für Tankerkönig

Der Dienst ist kostenlos und soll nicht unnötig belastet werden. Deshalb gilt im Projekt:

- keine Abfrage aus dem Routen-Workflow, bevor Start und Ziel bestätigt sind
- keine Abfrage auf der Webseite, solange Start oder Ziel nicht eindeutig ist
- höchstens eine Anfrage pro Lauf und mindestens 5 Minuten Abstand, gemeinsam für beide Workflows
- der Logger startet zu krummen Zeiten mit zufälliger Verzögerung

Eine Anfrage deckt höchstens 25 km Umkreis ab. Lange Strecken werden daher über mehrere Läufe ergänzt. Der Text nennt, welcher Teil schon geprüft ist.

## Projektstruktur

```
docker-compose.yml   n8n und PostgreSQL
.env.example         Vorlage für die Konfiguration
workflows/           n8n-Workflows als JSON
sql/                 Datenbankschema
scripts/             Prüfung, Abgleich mit n8n, Webseiten-Code erzeugen
datacleaning/        Notebook zur Aufbereitung von EEA-Fahrzeugdaten
docs/                Webseite für GitHub Pages
proxy/               Zwischendienst für Spritpreise (Cloudflare Worker)
```

## Lizenz

Der eigene Code steht unter der [MIT-Lizenz](LICENSE). Leaflet in `docs/vendor/` und die Daten der genannten Quellen haben eigene Lizenzen.

## Datenschutz

Echte Adressen und die Tankstellen deiner Gegend gehören nicht ins Repository. `n8n_pull.sh` übernimmt auch die Werte aus dem Node „Eingabe“. Setze dort vor einem Commit wieder die Beispieladressen ein.
