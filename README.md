# Vereins-Homepage mit Pflege-Portal

Eine Homepage für Vereine (zugeschnitten auf Musik- und Theatervereine mit Spielzeit, Terminen und Galerie)
mit eigenem **Pflege-Portal** unter `/admin`. Technisch ist es ein [Astro](https://astro.build)-Server
(Node.js 24) mit SQLite-Datenbank in einem einzigen Docker-Container. Einen Ticketshop verlinkt die Homepage
nur, er läuft getrennt (eigener Container oder externer Anbieter).

Das Repository bringt eine **Demo-Seite** mit (fiktiver Verein „Musicalbühne Musterstadt“, Platzhalterbilder).
Eigene Inhalte werden beim ersten Start aus einem eigenen Ordner eingespielt, siehe
[Eigene Startinhalte](#eigene-startinhalte).

- **Dunkles Design als Standard**, helles Design per Schalter oben rechts (wird im Browser gemerkt).
- **Pflege-Portal:** Seiten aus Abschnitten zusammenbauen (mit Live-Vorschau). Außerdem Aktuelles, Termine,
  Galerie, Mediathek, Menü, Vereinsdaten und Design (Farbschemata, Schriften, Formen). Programmierkenntnisse
  braucht man dafür nicht.
- **Kontaktformular** mit Themenauswahl: Die Anfrage geht per SMTP an die Adresse des gewählten Themas.
  „Antworten“ geht direkt an die anfragende Person, und sie bekommt eine Eingangsbestätigung.
- **Sicherung** im Portal: verschlüsselt, automatisch nach Zeitplan, zum Herunterladen, optional zusätzlich in
  einem S3-Speicher, Wiederherstellen per Klick.
- Keine Cookies für Besucher, kein Tracking, keine externen Schriften oder Skripte.
- Bilder werden beim Hochladen automatisch verkleinert und als AVIF/WebP ausgeliefert.
- Termine gibt es zusätzlich als Kalenderdatei (`/termine.ics`) und als strukturierte Daten für Suchmaschinen.

## Schnellstart

### Mit Docker (empfohlen)

```bash
cp .env.example .env              # für lokale Tests: SITE_URL=http://localhost:8090
docker compose up -d --build      # → http://localhost:8090
docker compose logs homepage      # zeigt den Einrichtungscode für das Pflege-Portal
```

Beim **allerersten Start** spielt der Container die Startinhalte ein (Demo-Seite aus `seed/`) und rechnet
die Bilder um. Das dauert einige Sekunden. Danach im Browser `/admin` öffnen und mit dem Einrichtungscode aus
dem Log den ersten Zugang (Administrator) anlegen. Der Code gilt nur, solange es noch keinen Zugang gibt, und
ist nach jedem Neustart ein anderer.

### Mit fertigem Image

Statt selbst zu bauen, lässt sich das veröffentlichte Image aus der GitHub Container Registry verwenden
(siehe [Releases und Docker-Image](#releases-und-docker-image)). In `.env` eintragen:

```bash
HOMEPAGE_IMAGE=ghcr.io/<konto>/<repository>:1   # Hauptversion 1, bekommt Fehlerbehebungen und Neuerungen
```

```bash
docker compose pull && docker compose up -d      # ohne --build
```

### Ohne Docker (Entwicklung)

Voraussetzungen: Node.js 24 und pnpm (`npm i -g pnpm`).

```bash
pnpm install
pnpm dev        # Entwicklungsserver: http://localhost:4321 (Daten landen in .data/)
pnpm build      # prüft die Typen und baut nach dist/
node dist/server/entry.mjs   # gebauten Server starten (Port über PORT, Standard 4321)
```

## Pflege-Portal

| Bereich             | Inhalt                                                                           | Wer   |
| ------------------- | -------------------------------------------------------------------------------- | ----- |
| Seiten              | Seiten aus Abschnitten und Elementen bauen, Entwurf → Veröffentlichen, Versionen | alle  |
| Aktuelles           | Neuigkeiten mit Bild, YouTube-Video und formatiertem Text, auch zeitgesteuert    | alle  |
| Termine & Spielzeit | Spielzeit, Programm, Vorverkaufsstart, Konzerttermine, Plakat                    | alle  |
| Geplante Stände     | Seiten, Termine und Menü vorbereiten und gemeinsam live schalten (auch zeitgesteuert) | alle¹ |
| Galerie             | Fotoalben pro Jahr                                                               | alle  |
| Mediathek           | Bilder und PDFs hochladen, Bildausschnitt, Bildbeschreibung, Fotograf, Schlagwörter | alle  |
| Design              | Farbschema, eigene Farben, Schriften, Formen, Logo, Standard hell/dunkel         | Admin |
| Element-Einstellungen | Standard-Darstellung der Elemente (Großansicht, Formen, Anordnung), Hinweistext für Videos | Admin |
| Menü & Fußzeile     | Hauptmenü, Tickets-Button, Fußzeilen-Links                                       | Admin |
| Vereinsdaten        | Anschrift, Vorstand, Social Media, Proben, Spielort, Spendenkonto, Hosting       | Admin |
| Suchmaschinen (SEO) | Titel-Zusatz, Startseiten-Titel, Standardbeschreibung, Vorschaubild, Sichtbarkeit, Search-Console-Code | Admin |
| Kontaktformular     | Themen und Empfänger, Texte der Bestätigungsmail                                 | Admin |
| E-Mail-Versand      | SMTP-Zugang (mit Test-Mail)                                                      | Admin |
| Weiterleitungen     | alte Adressen (z. B. der bisherigen Website) auf neue Seiten umleiten            | Admin |
| Benutzer            | Personen einladen (Rolle Redaktion oder Administrator), sperren, löschen         | Admin |
| Sicherung           | Sicherungen erstellen, herunterladen, hochladen, wiederherstellen; Zeitplan, S3  | Admin |

¹ Enthält ein Stand „Menü & Fußzeile“, können ihn nur Administratoren bearbeiten, planen und live schalten.

**Seiten bearbeiten:** Änderungen werden automatisch als Entwurf gespeichert und sofort in der Vorschau
gezeigt. Online gehen sie erst mit „Veröffentlichen“. Ein Klick in der Vorschau öffnet den passenden
Abschnitt im Formular. Bei jedem Veröffentlichen wird der vorherige Stand aufgehoben (die letzten 25) und
lässt sich unter „Versionen“ zurückholen. Texte, auch in Beiträgen, können Platzhalter wie `{{saison}}` oder
`{{spielort}}` enthalten, die aus Vereinsdaten und Spielzeit gefüllt werden.

Die Vorschau lädt dabei nicht neu: Der Server rendert die Seite mit dem aktuellen Stand des Formulars, und
die Vorschau tauscht nur aus, was sich geändert hat. Scroll-Position und Auswahl bleiben erhalten. Auch ein
neuer Bildausschnitt oder eine geänderte Bildbeschreibung aus der Mediathek erscheint sofort.

**Element-Einstellungen:** Hier steht, wie Elemente standardmäßig aussehen und sich verhalten, z. B.
Großansicht mit Blättern bei Bildern, Porträts und Personen, Form und Größe der Porträts, ob die
Galerie-Vorschau zur Galerie führt oder die Fotos groß öffnet, Bildformat der Karten und Beiträge als
Karten oder Liste. Jedes Element hat im Seiten-Editor unter „Darstellung“ dieselben Optionen. „Standard“
übernimmt die globale Einstellung und zeigt sie an, z. B. „Standard (an)“.

**Geplante Stände:** Ein Stand bündelt vorbereitete Fassungen von Seiten, „Termine & Spielzeit“ und „Menü &
Fußzeile“, z. B. „Danke“ nach der letzten Vorstellung und später „Neue Spielzeit“. Die Seiten werden im
gewohnten Editor bearbeitet (mit Vorschau). „Vorschau ansehen“ zeigt die ganze Website mit diesem Stand,
aber nur der angemeldeten Person. Ein Stand geht von Hand oder zu einem festgelegten Zeitpunkt live; der
Server prüft das alle 15 Sekunden und holt nach einem Neustart verpasste Zeitpunkte nach. Beim Planen und
Live-Schalten werden alle Angaben geprüft. Ungültige Inhalte, z. B. ein inzwischen gelöschtes Bild,
verhindern den Wechsel und werden als Fehler angezeigt. Vor jedem Wechsel legt der Server automatisch den
Stand „Zurück zu vorher“ an, mit dem sich der Wechsel rückgängig machen lässt. Die bisherigen Fassungen der
Seiten liegen außerdem unter „Versionen“. Im Seiten-Editor und bei „Termine & Spielzeit“ bzw. „Menü &
Fußzeile“ wählt „Fassung“ direkt einen Stand zum Bearbeiten aus. Fehlt die Seite oder Einstellung im
Stand, wird sie nach Rückfrage übernommen. Dort lässt sich auch gleich ein neuer Stand anlegen.

**Beiträge:** „Erst sichtbar ab“ plant die Veröffentlichung auf Datum und Uhrzeit (deutsche Zeit). Bis dahin
sehen nur angemeldete Personen den Beitrag, mit dem Hinweis „geplant für …“. Ein YouTube-Video kann statt des
Bilds, unter dem Bild oder unter dem Text erscheinen. Dasselbe gibt es als Element „Video (YouTube)“ für
Seiten.

**YouTube und Datenschutz:** Videos sind als Zwei-Klick-Lösung eingebunden. Bis zum Klick auf „Video
abspielen“ lädt die Seite nichts von YouTube. Das Vorschaubild liegt in der eigenen Mediathek, „Bild & Titel
von YouTube holen“ lädt es einmalig über den Server. Erst der Klick lädt den Player von
`youtube-nocookie.com`; nur diese Adresse ist in der Content Security Policy freigegeben. Besucher können
„YouTube-Videos immer erlauben“ wählen. Das wird nur im Browser gespeichert (Local Storage,
`consent-youtube`) und lässt sich mit dem Element „Datenschutz-Einstellungen“ widerrufen. Sobald Videos
eingebunden sind, erinnert die Übersicht daran, die Datenschutzerklärung um einen Abschnitt zu YouTube und
um dieses Element zu ergänzen. Die Startinhalte enthalten beides bereits.

**Mediathek:** Dateien lassen sich mit Schlagwörtern gruppieren (z. B. „Konzert 2026“, „Ensemble“). Ein
Klick auf ein Schlagwort filtert; bei mehreren Schlagwörtern erscheinen alle Dateien, die mindestens eines
davon haben. Über „Mehrere auswählen“ (oder Strg-/Umschalt-Klick auf eine Datei) lassen sich Schlagwörter für
viele Dateien auf einmal setzen oder entfernen. Umschalt-Klick wählt dabei alle Dateien zwischen der zuletzt
angeklickten und der aktuellen aus – das gilt auch beim Auswählen von Bildern für eine Galerie. Ist ein Schlagwort-Filter
aktiv, bekommen neue Uploads diese Schlagwörter gleich mit. Der Filter „Unbenutzt“ zeigt Dateien, die
nirgends vorkommen: nicht auf Seiten, in Beiträgen, Einstellungen, Entwürfen oder geplanten Ständen.

**Suchmaschinen:** Seiten und Beiträge haben eigene Felder für Titel und Beschreibung bei Google, mit
Zeichenzähler und einer Vorschau des Suchergebnisses. Die allgemeinen Werte stehen unter „Suchmaschinen
(SEO)“. Dort lässt sich auch die ganze Website vor Suchmaschinen verbergen, z. B. während des Aufbaus:
Dann tragen alle Seiten `noindex`, und Sitemap sowie Sitemap-Hinweis in `robots.txt` entfallen.

**E-Mails** (Kontaktformular, Einladungen, „Passwort vergessen“) gehen erst, wenn unter „E-Mail-Versand“ ein
SMTP-Zugang eingetragen ist. Bis dahin zeigt die Kontaktseite statt des Formulars die E-Mail-Adresse, und
Einladungslinks werden im Portal angezeigt, um sie selbst weiterzugeben. Das SMTP-Passwort wird
verschlüsselt gespeichert und nie wieder angezeigt.

**Bildrechte:** Nur Fotos verwenden, für die der Verein die Nutzungsrechte hat, und die Fotografen nennen
(Feld „Fotograf / Bildrechte“ in der Mediathek).

## Einstellungen

Umgebungsvariablen (Vorlage: `.env.example`), gelesen beim Start des Containers:

| Variable        | Standard                | Wofür                                                                                            |
| --------------- | ----------------------- | ------------------------------------------------------------------------------------------------ |
| `SITE_URL`      | `http://localhost:8090` | Öffentliche Adresse: Links in E-Mails, Sitemap, Herkunftsprüfung, sichere Cookies bei `https://` |
| `SHOP_URL`      | leer                    | Startwert für die Ticketshop-Adresse (danach in „Vereinsdaten“)                                  |
| `HOMEPAGE_PORT` | `8090`                  | lokaler Port auf dem Server (nur `127.0.0.1`)                                                    |
| `TRUST_PROXY`   | `private`               | wann `X-Forwarded-For` vertraut wird (`private`, `none`, `all`)                                  |
| `APP_SECRET`    | leer                    | optionaler fester Schlüssel, sonst wird einer in `/data` erzeugt (siehe [Sicherung](#sicherung)) |

Im Container fest eingestellt: `PORT=8080`, `DATA_DIR=/data` (Volume), `SEED_DIR=/app/seed` (Demo-Seite).
Über eine ergänzende Compose-Datei lassen sich außerdem `SEED_DIR` (eigene Startinhalte) und `BACKUP_DIR`
(lokale Sicherungen, Standard `/data/backups`) ändern.

## Eigene Startinhalte

Beim allerersten Start (leere Datenbank) liest der Server `SEED_DIR/content.json` und spielt Seiten,
Beiträge, Einstellungen, Bilder und PDFs ein. Danach wird der Ordner nicht mehr gelesen. Alles Weitere
passiert im Pflege-Portal. Das Format zeigt `seed/content.json` (Demo-Seite):

```jsonc
{
  "media": {
    // Schlüssel → Datei relativ zu SEED_DIR (JPEG, PNG, WebP, AVIF, SVG oder PDF)
    "hero": { "file": "media/seiten/hero.jpg", "alt": "…", "credit": "Foto: …", "focal": [50, 40], "tags": ["Seitenbilder"] }
  },
  "docs": {
    // Einstellungen wie im Portal: site, season, navigation, theme, seo, contact, smtp, gallery, redirects
    // Fehlende Felder bekommen die Standardwerte.
    "theme": { "logo": "@media:logo" }
  },
  "pages": [{ "slug": "", "title": "Startseite", "system": "home", "blocks": [] }],
  "news": [{ "slug": "willkommen", "title": "…", "date": "2026-12-01", "teaser": "…", "body": "<p>…</p>", "image": "@media:hero", "published": true }]
}
```

- `"@media:schluessel"` wird in allen Texten durch die eingespielte Datei ersetzt, z. B. in `image`,
  `poster` oder in Links (`"media:@media:satzung"` verlinkt eine PDF).
- Optional: `SEED_DIR/icons/` mit fertigen Icons (`favicon.ico`, `apple-touch-icon.png`, `icon-192.png`,
  `icon-512.png`, `icon-maskable-512.png`). Fehlen sie, werden sie aus Logo bzw. Favicon erzeugt.

Damit eigene Inhalte und Fotos nicht im Repository landen, liegen sie am besten im Ordner `private/`. Er
steht in `.gitignore` und `.dockerignore`. Dort eine ergänzende Compose-Datei anlegen:

```yaml
# private/docker-compose.yml
name: mein-verein
services:
  homepage:
    environment:
      SEED_DIR: /seed
    volumes:
      - ./private/seed:/seed:ro
```

…und sie in `.env` einbinden (Pfade sind relativ zum Projektordner):

```bash
COMPOSE_FILE=docker-compose.yml:private/docker-compose.yml
COMPOSE_PATH_SEPARATOR=:
```

Startinhalte erneut einspielen geht nur mit leerer Datenbank: `docker compose down`, das Daten-Volume löschen
(`docker volume rm <projekt>_homepage-data`) und neu starten. Dabei gehen alle Änderungen aus dem Portal
verloren.

## Sicherung

Alles, was im Pflege-Portal entsteht, liegt im Docker-Volume `vereins-homepage_homepage-data` (im Container
`/data`): Datenbank, hochgeladene Dateien, erzeugte Icons und ggf. `secret.key`.

Die Seite **Sicherung** im Portal (nur Administratoren) bietet:

- **Automatische Sicherung** täglich oder wöchentlich zu einer festen Uhrzeit (deutsche Zeit). Die letzten
  N automatischen Sicherungen bleiben erhalten.
- **Jetzt sichern**, **Herunterladen** und **Hochladen** (auch große Dateien, in Teilen). Eine hochgeladene
  Datei wird vollständig geprüft, bevor sie in der Liste erscheint.
- **Externer Speicher (S3):** jede neue Sicherung wird zusätzlich in einen S3-kompatiblen Speicher
  hochgeladen (AWS, Hetzner, IONOS, Cloudflare R2, MinIO …), mit Verbindungstest. Sicherungen, die nur noch
  extern liegen, lassen sich zurück auf den Server holen.
- **Wiederherstellen** mit Passwortabfrage. Vorher wird automatisch eine Sicherheitskopie des aktuellen
  Stands angelegt. Die Website ist dabei nur wenige Sekunden nicht erreichbar.

Eine Sicherung (`.hpbak`) enthält Datenbank, Mediathek und Icons. Sie ist mit AES-256-GCM verschlüsselt,
mit dem **Schlüssel der Installation** (`APP_SECRET` bzw. `/data/secret.key`). Den Wiederherstellungsschlüssel
zeigt das Portal nach Passwortabfrage an. **Diesen getrennt von den Sicherungen aufbewahren**: Ohne ihn
lässt sich keine Sicherung öffnen. Auf einem neuen Server wird er als `APP_SECRET` eingetragen, dann die
Sicherung hochladen und wiederherstellen. Details in
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#sicherung-und-wiederherstellung).

## Vor dem Livegang

- [ ] Pflege-Portal einrichten, eine zweite Person als Administrator einladen.
- [ ] „E-Mail-Versand“: SMTP-Zugang eintragen und Test-Mail schicken; „Kontaktformular“: Empfänger prüfen.
- [ ] „Vereinsdaten“: Hosting-Anbieter (Name und Anschrift) eintragen. Er erscheint in der
      Datenschutzerklärung.
- [ ] Impressum und Datenschutzerklärung prüfen lassen (Vorstand, Vertretungsberechtigte, inhaltlich
      Verantwortliche nach § 18 Abs. 2 MStV).
- [ ] Ticketshop-Adresse in „Vereinsdaten“ prüfen.
- [ ] Werden YouTube-Videos gezeigt: Abschnitt „YouTube-Videos“ und das Element „Datenschutz-Einstellungen“
      auf der Datenschutz-Seite prüfen (die Übersicht erinnert daran).
- [ ] Alte Adressen der bisherigen Website testen und unter „Weiterleitungen“ ergänzen.
- [ ] „Suchmaschinen (SEO)“: Standardbeschreibung und Vorschaubild prüfen. Die Website in der Google
      Search Console anmelden und den Bestätigungscode dort eintragen. „Ganze Website verbergen“ muss
      ausgeschaltet sein.
- [ ] „Sicherung“: Zeitplan prüfen, externen Speicher einrichten, Wiederherstellungsschlüssel sicher
      ablegen und eine Wiederherstellung einmal ausprobieren.

## Releases und Docker-Image

Der Workflow [.github/workflows/release.yml](.github/workflows/release.yml) läuft auf GitHub Actions:

- **Bei jedem Push auf `main` und jedem Pull-Request** baut er das Docker-Image zur Probe. Dabei laufen auch
  die Typprüfung (`astro check`) und der Build. Veröffentlicht wird dabei nichts.
- **Bei einem Versions-Tag** (`v1.2.0`) baut er das Image für `linux/amd64` und `linux/arm64` und
  veröffentlicht es als `ghcr.io/<konto>/<repository>` mit den Tags `1.2.0`, `1.2`, `1` und `latest`.
  Außerdem legt er ein GitHub-Release mit automatisch erzeugten Änderungsnotizen an. Vorabversionen
  (`v1.3.0-rc.1`) bekommen nur ihre eigene Nummer und gelten nicht als `latest`.
- **Solange das Repository privat ist,** werden alle Jobs übersprungen. Es fallen also keine Actions-Minuten
  an.

Neue Version veröffentlichen:

```bash
git tag -a v1.2.0 -m "Version 1.2.0"
git push origin v1.2.0
```

Versionsnummern nach [Semantic Versioning](https://semver.org/lang/de/): Die erste Zahl erhöhen, wenn ein
Update Handarbeit beim Betreiben erfordert (z. B. neue Pflicht-Einstellung). Die zweite Zahl erhöhen bei neuen
Funktionen, die dritte bei Fehlerbehebungen. Datenbank-Migrationen laufen beim Start automatisch; ein Update
braucht deshalb keine zusätzlichen Schritte. Vorher trotzdem eine Sicherung anlegen.

Einmalig nach dem ersten Release: Ein neues Paket in der GitHub Container Registry ist zunächst privat. Unter
**Packages → (Paket) → Package settings → Change visibility** auf „Public“ stellen. Erst dann können andere
das Image ohne Anmeldung laden.

Das Image enthält nur den Code und die Demo-Seite aus `seed/`. Eigene Startinhalte werden wie unter
[Eigene Startinhalte](#eigene-startinhalte) beschrieben per Volume eingebunden. Sie landen weder im Image
noch im Repository. Wer das veröffentlichte Image für die eigene Installation nutzt, trägt es in der
eigenen Compose-Ergänzung als `image:` ein.

## Projektaufbau

```text
.github/       GitHub Actions: Prüfung bei jedem Push, Image und Release bei Versions-Tags
src/
  admin/       Pflege-Portal (Preact): Seiten-Editor, Formularfelder, Mediathek, Design, Benutzer, Sicherung
  components/  Bausteine der Website: Kopf, Fuß, Abschnitte, Elemente (Termine, Galerie, Kontaktformular …)
  layouts/     Grundgerüste: Website, Pflege-Portal, Anmeldung
  lib/         gemeinsam genutzt: Abschnitts-/Elementtypen, Felder, Design-Voreinstellungen, Platzhalter
  middleware.ts  Anmeldung, Herkunftsprüfung, Weiterleitungen, Sicherheits-Header
  pages/       Routen: [...slug].astro (alle Seiten aus der Datenbank), /admin, /api, /medien, Sitemap, ICS
  scripts/     Browser-Skripte der Website (Design-Umschalter, Menü, Lightbox, Kontaktformular, Vorschau)
  server/      Datenbank, Speicher, Anmeldung, E-Mail, Bildverarbeitung, Prüfung der Eingaben, Startinhalte,
               Sicherung (archive.ts: Dateiformat, s3.ts: S3-Zugriff, backup.ts: Ablauf),
               geplante Stände (releases.ts: Inhalte, Prüfung, Live-Schalten, Zeitsteuerung)
  styles/      global.css (Website), admin.css (Pflege-Portal)
public/        unverändert ausgelieferte Dateien (theme-init.js)
seed/          Demo-Seite: content.json, Platzhalterbilder, Beispiel-PDFs
private/       eigene Inhalte (nicht im Repository)
```

### Technische Hinweise

- **Content Security Policy:** Der Server erlaubt nur Skripte und Styles vom eigenen Server
  (`src/middleware.ts`). Deshalb gibt es kein Inline-JavaScript und keine `style`-Attribute. Das Portal
  setzt dynamische Werte (Bildausschnitt, Vorschau-Farben) per CSSOM. Freigegeben ist nur
  `frame-src https://www.youtube-nocookie.com` für Videos nach dem Klick. Weitere eingebettete Karten oder
  Fremd-Skripte müssten dort ausdrücklich freigeschaltet werden (und in die Datenschutzerklärung).
- **Datenbank-Migrationen** (`src/server/db.ts`) sind SQL oder, wenn Inhalte umgeschrieben werden, eine
  Funktion in derselben Transaktion. Migration 3 überführt ältere An/Aus-Werte der Elemente so, dass
  Werte gleich dem alten Standard künftig der globalen Einstellung folgen.
- **Dunkles Design als Standard:** `public/theme-init.js` liest vor dem ersten Zeichnen, ob jemand vom
  Standard abweicht (`localStorage`), damit nichts aufblitzt. Gespeichert wird nur diese Abweichung.
- **Sicherheit im Portal:** Passwörter mit scrypt, Sitzungen als HttpOnly-Cookie, Herkunftsprüfung bei allen
  ändernden Anfragen. Gegen Durchprobieren gibt es eine Bremse bei Anmeldung, Einrichtung, „Passwort
  vergessen“, Kontaktformular und der Passwortabfrage vor dem Wiederherstellen. Rechte werden serverseitig
  geprüft (Redaktion darf keine Website-Einstellungen ändern).
- **Eingaben** werden serverseitig gegen dieselben Felddefinitionen geprüft wie im Portal. Formatierter Text
  wird zusätzlich bereinigt (nur Absätze, Hervorhebungen, Überschriften, Listen, Zitate und Links).
- **Sicherungsformat:** tar → gzip → AES-256-GCM in Blöcken zu 1 MiB, mit eigenem Schlüssel pro Datei
  (HKDF). Blocknummer und Endkennung sind mitsigniert, deshalb fallen vertauschte, veränderte oder
  abgeschnittene Dateien auf. Der S3-Zugriff (Signatur v4) kommt ohne zusätzliche Bibliothek aus.
  Adressen im Link-Local-Bereich (z. B. Cloud-Metadaten) sind gesperrt.

## Lizenz

[MIT](LICENSE): Nutzen, Ändern und Weitergeben ist erlaubt, auch kommerziell. Der Lizenzhinweis muss dabei
erhalten bleiben. Es gibt keine Gewährleistung.
