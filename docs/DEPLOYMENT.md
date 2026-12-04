# Betrieb: Homepage (und Ticketshop) auf einem Server

Ziel: Die Homepage läuft als eigenes Docker-Projekt, optional neben einem Ticketshop o. Ä. auf demselben
Server. Ein gemeinsamer Reverse-Proxy (Caddy) nimmt alle Anfragen auf Port 80/443 an, kümmert sich um die
HTTPS-Zertifikate und verteilt nach Domain. In den Beispielen steht `example.org` für die Domain des Vereins:

```text
                       ┌──────────────────────────────┐
Internet ── 80/443 ──▶ │ Caddy (Projekt „proxy“)      │
                       │  www.example.org ────────────┼──▶ vereins-homepage:8080 (Homepage + Pflege-Portal)
                       │  example.org → www           │
                       │  tickets.example.org ────────┼──▶ shop:8080             (Ticketshop, optional)
                       └──────────────────────────────┘
                  alle drei hängen im Docker-Netz „web“
```

So kann jedes Projekt für sich aktualisiert oder neu gestartet werden; fällt der Shop aus, bleibt die
Homepage erreichbar (und umgekehrt).

## 1. DNS vorbereiten

Lege beim Domain-Anbieter **A**-Einträge (und **AAAA**, falls der Server IPv6 hat) für diese Namen auf die
IP-Adresse des Servers an:

- `example.org`
- `www.example.org`
- `tickets.example.org` (nur mit Ticketshop)

> **Achtung beim Umzug von einem Baukasten-Anbieter** (z. B. Wix, Jimdo): Ist die Domain dort registriert
> oder zeigen ihre Nameserver dorthin, müssen Domain bzw. DNS zuerst zu einem anderen Anbieter umziehen.
> Dabei unbedingt die **E-Mail-Einträge (MX, SPF/TXT, DKIM)** übernehmen, sonst kommen keine Mails an
> `…@example.org` mehr an. Vorher alle bestehenden DNS-Einträge notieren.

Prüfen (vom Server aus): `getent hosts www.example.org` zeigt die IP des Servers.

## 2. Gemeinsames Netz anlegen (einmalig)

```bash
docker network create web
```

## 3. Reverse-Proxy (Caddy)

Eigener Ordner auf dem Server, z. B. `~/docker/proxy`, mit zwei Dateien:

`docker-compose.yml`

```yaml
name: proxy

services:
  caddy:
    image: caddy:2-alpine
    restart: unless-stopped
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    cap_add:
      - NET_BIND_SERVICE
    ports:
      - 80:80
      - 443:443
      - 443:443/udp
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
      - caddy-config:/config
    networks:
      - web

networks:
  web:
    external: true

volumes:
  caddy-data:
  caddy-config:
```

`Caddyfile`

```caddyfile
# Homepage
www.example.org {
	encode zstd gzip
	header Strict-Transport-Security "max-age=31536000"
	# Uploads im Pflege-Portal: bis 25 MB pro Datei, Sicherungen in Teilen zu 8 MB
	request_body {
		max_size 30MB
	}
	reverse_proxy vereins-homepage:8080
}

example.org {
	redir https://www.example.org{uri} permanent
}

# Optional: Ticketshop o. Ä. in eigenem Container (Name und Port je nach Projekt)
# tickets.example.org {
# 	encode zstd gzip
# 	reverse_proxy shop:8080
# }
```

Starten: `docker compose up -d`. Caddy holt die Let's-Encrypt-Zertifikate beim ersten Aufruf selbst und
erneuert sie automatisch. Zeigt das DNS noch nicht auf den Server, schlägt das fehl – dann DNS korrigieren
und Caddy nicht in einer Schleife neu starten (Let's Encrypt begrenzt fehlgeschlagene Versuche).

HSTS für die Homepage bewusst ohne `includeSubDomains` und ohne `preload`; erweitern erst, wenn alle
Subdomains dauerhaft per HTTPS laufen.

## 4. Homepage

Projektordner auf den Server kopieren (oder per Git holen), z. B. nach `~/docker/homepage`.

`.env` (Vorlage `.env.example`):

```bash
SITE_URL=https://www.example.org
SHOP_URL=https://tickets.example.org   # optional
HOMEPAGE_PORT=8090          # nur lokal auf dem Server erreichbar (127.0.0.1), praktisch zum Testen
TRUST_PROXY=private         # Caddy im Docker-Netz liefert die echte Besucher-IP
```

`SITE_URL` muss die Adresse sein, unter der die Seite später öffentlich läuft: Sie steht in E-Mails und in
der Sitemap, und weil sie mit `https://` beginnt, werden Anmelde-Cookies nur verschlüsselt übertragen.

Zusätzlich eine `docker-compose.override.yml` daneben, die den Container ins Netz `web` hängt (Compose
liest sie automatisch mit):

```yaml
services:
  homepage:
    networks:
      - default
      - web

networks:
  web:
    external: true
```

Bauen und starten:

```bash
docker compose up -d --build
docker compose ps                       # Status „healthy“ (der erste Start dauert ca. eine halbe Minute)
curl -I http://127.0.0.1:8090/healthz   # 200
```

Beim ersten Start legt der Container die Datenbank im Volume `vereins-homepage_homepage-data` an und spielt
die Startinhalte ein: ohne weitere Einstellung die Demo-Seite, mit eigenen Startinhalten (README, „Eigene
Startinhalte“) die Inhalte des Vereins. Mit eigener Compose-Ergänzung kann der Projektname anders lauten.
Dann heißt auch das Volume anders (`docker volume ls`).

### Pflege-Portal einrichten

1. Einrichtungscode aus dem Log holen:

   ```bash
   docker compose logs homepage | grep Einrichtungscode
   ```

   Der Code gilt nur, solange es noch keinen Zugang gibt, und ändert sich bei jedem Neustart.
2. `https://www.example.org/admin` öffnen (vor der DNS-Umstellung über den SSH-Tunnel aus Schritt 6:
   `http://localhost:8090/admin`), Code, Name, E-Mail-Adresse und Passwort eingeben. Das ist der erste
   Administrator.
3. **E-Mail-Versand** einrichten (Menü „E-Mail-Versand“): SMTP-Server, Port, Verschlüsselung, Benutzername,
   Passwort und Absenderadresse vom E-Mail-Anbieter des Vereins eintragen, speichern und „Test-E-Mail
   senden“. Die Absenderadresse muss beim Anbieter als Absender erlaubt sein (z. B. `homepage@example.org`);
   sonst landen Mails im Spam oder werden abgelehnt.
4. **Kontaktformular** prüfen: Themen und Empfängeradressen. Das Formular erscheint auf der Website erst,
   wenn der E-Mail-Versand eingerichtet ist.
5. **Vereinsdaten**: Hosting-Anbieter eintragen (erscheint in der Datenschutzerklärung).
6. **Sicherung**: Zeitplan prüfen, externen Speicher einrichten und den Wiederherstellungsschlüssel
   sicher ablegen (siehe unten).
7. Unter **Benutzer** mindestens eine zweite Person als Administrator einladen, damit die Pflege nicht an
   einem Zugang hängt. Wer nur Inhalte pflegt, bekommt die Rolle „Redaktion“.

Passwort vergessen? „Passwort vergessen?“ auf der Anmeldeseite schickt einen Link (sobald der E-Mail-Versand
eingerichtet ist); ansonsten kann ein Administrator unter „Benutzer“ einen neuen Link erzeugen.

## 5. Ticketshop (optional)

Ein Ticketshop o. Ä. in einem eigenen Docker-Projekt wird genauso eingebunden: In seinem Ordner eine
`docker-compose.override.yml`, die den Dienst zusätzlich ins Netz `web` hängt (Dienstname wie im Projekt),
und im Caddyfile den Block für `tickets.example.org` einkommentieren. Damit Rate-Limits die echte
Besucheradresse sehen, muss der Shop dem Proxy vertrauen (Einstellung je nach Shop). Die Adresse des Shops
wird in der Homepage unter „Vereinsdaten“ eingetragen (Startwert: `SHOP_URL`).

## 6. Umstellung von der bisherigen Website

1. Alles aufsetzen und auf dem Server testen, bevor das DNS umgestellt wird: `http://127.0.0.1:8090`
   (Homepage), z. B. per SSH-Tunnel
   `ssh -L 8090:127.0.0.1:8090 server`.
   Alternativ eine Test-Subdomain (z. B. `neu.example.org`) im Caddyfile anlegen und mit
   `basic_auth` schützen, damit sie nicht in Suchmaschinen landet.
2. DNS umstellen (siehe Schritt 1). Bis die Änderung überall angekommen ist, können einige Besucher noch
   die alte Seite sehen. Den bisherigen Anbieter also erst ein paar Tage später kündigen.
3. Prüfen: Startseite, Ticket-Links, Kontaktformular (Testanfrage schicken), `/termine.ics`,
   Impressum/Datenschutz und die wichtigsten alten Adressen. Was nicht mehr passt, im Pflege-Portal unter
   „Weiterleitungen“ auf die neuen Seiten umleiten.
4. In der Google Search Console die Sitemap `https://www.example.org/sitemap.xml` einreichen.

## Alltag

| Aufgabe                         | Befehl (im Ordner der Homepage)                                         |
| ------------------------------- | ----------------------------------------------------------------------- |
| Inhalte ändern                  | im Pflege-Portal (`/admin`) – kein Neubau nötig                         |
| Neue Programmversion einspielen | `git pull` (bzw. Dateien ersetzen), dann `docker compose up -d --build` |
| Status / Logs                   | `docker compose ps` · `docker compose logs -f`                          |
| Alte Images aufräumen           | `docker image prune`                                                    |

Ein Neubau des Images ändert keine Inhalte: Datenbank und Uploads liegen im Volume und bleiben erhalten.
Der Container läuft schreibgeschützt (`read_only`) ohne Root-Rechte; schreiben darf er nur nach `/data`.

## Sicherung und Wiederherstellung

Alles, was im Pflege-Portal entsteht (Datenbank, Uploads, Icons, Schlüssel), liegt im Volume
`vereins-homepage_homepage-data`. Gesichert wird im Pflege-Portal unter **Sicherung** (nur Administratoren).

### Im Portal

- **Automatisch:** standardmäßig täglich um 03:30 Uhr (deutsche Zeit). Die letzten 7 automatischen
  Sicherungen bleiben erhalten, ältere werden gelöscht, auch im externen Speicher. Manuelle, hochgeladene
  Sicherungen und Sicherheitskopien werden nach 90 Tagen gelöscht (einstellbar, 0 = nie).
- **Externer Speicher (S3):** Endpoint, Bucket, Region, Ordner und Zugangsschlüssel eintragen und
  „Verbindung testen“ (prüft Lesen, Schreiben und Löschen). Der Zugang braucht die Rechte `ListBucket`,
  `GetObject`, `PutObject` und `DeleteObject` für den Ordner. Jede neue Sicherung wird danach im Hintergrund
  hochgeladen. Schlägt das fehl, steht das in der Liste, und „Erneut extern speichern“ versucht es noch einmal.
- **Herunterladen** speichert eine Sicherung als `.hpbak`-Datei, **Hochladen** bringt sie zurück (auch
  auf einen anderen Server).
- **Wiederherstellen** ersetzt Seiten, Beiträge, Einstellungen, Zugänge und Mediathek durch den Stand der
  Sicherung. Vorher legt der Server automatisch eine Sicherheitskopie des aktuellen Stands an
  („Vor Wiederherstellung“). Die Website antwortet währenddessen einige Sekunden mit „Wartung“ (503).

Lokale Sicherungen liegen standardmäßig im Daten-Volume unter `/data/backups`. Fällt das Volume aus, sind
sie mit weg. Deshalb **den externen Speicher einrichten** oder die lokalen Sicherungen in ein eigenes
Volume bzw. auf ein anderes Laufwerk legen, z. B. per `docker-compose.override.yml`:

```yaml
services:
  homepage:
    environment:
      BACKUP_DIR: /backups
    volumes:
      - /srv/backup/homepage:/backups   # Ordner muss für UID 1000 (Benutzer „node“) beschreibbar sein
```

### Wiederherstellungsschlüssel

Sicherungen sind mit AES-256-GCM verschlüsselt, mit dem Schlüssel der Installation: `APP_SECRET` aus der
`.env` oder, wenn leer, die beim ersten Start erzeugte Datei `/data/secret.key`. Ohne diesen Schlüssel lässt
sich keine Sicherung öffnen. Das ist gewollt: Wer nur an die Sicherungen kommt (z. B.
im S3-Speicher), kann nichts damit anfangen.

1. Im Portal unter **Sicherung → Schlüssel anzeigen** (Passwortabfrage) den Wiederherstellungsschlüssel
   kopieren. Er beginnt mit `base64:`, wenn er aus `secret.key` stammt.
2. **Getrennt von den Sicherungen aufbewahren**, z. B. im Passwort-Manager des Vorstands.

Mit demselben Schlüssel werden auch gespeicherte Zugangsdaten (SMTP-Passwort, S3-Schlüssel) verschlüsselt.

### Auf einem neuen Server wiederherstellen

1. Projekt wie oben einrichten, in der `.env` `APP_SECRET=` gefolgt vom Wiederherstellungsschlüssel
   eintragen (inklusive `base64:`, falls vorhanden) und starten.
2. Mit dem Einrichtungscode einen vorläufigen Zugang anlegen und unter **Sicherung** die `.hpbak`-Datei
   hochladen. Alternativ den externen Speicher eintragen und die Sicherung „Auf den Server holen“.
3. **Wiederherstellen**. Danach gelten die Zugänge aus der Sicherung, der vorläufige Zugang ist weg.

`APP_SECRET` muss danach so bleiben. Wer ihn ändert, kann die bisherigen Sicherungen nicht mehr öffnen und
muss SMTP-Passwort und S3-Schlüssel neu eintragen.

### Zusätzlich: Volume-Sicherung von außen

Wer den ganzen Server sichert (z. B. per Snapshot) oder das Volume direkt sichern möchte, hält den Container
dafür kurz an:

```bash
mkdir -p ~/backup
docker compose stop homepage
docker run --rm -v vereins-homepage_homepage-data:/data:ro -v ~/backup:/backup alpine \
  tar czf /backup/homepage-$(date +%F).tar.gz -C /data .
docker compose start homepage
```

Zurückspielen: `docker compose down`, Volume löschen und neu anlegen, Archiv mit
`tar xzf … -C /data` hineinentpacken, `docker compose up -d`.

## Datenschutz

- Die Homepage schreibt keine Zugriffsprotokolle; Caddy in dieser Konfiguration auch nicht. Die
  Datenschutzerklärung nennt in Abschnitt 2 vorsorglich Server-Logfiles (z. B. falls der Hosting-Anbieter
  welche führt) – beim Prüfen der Rechtstexte an den tatsächlichen Betrieb anpassen. Wer Zugriffsprotokolle
  einschaltet, muss Speicherdauer und Zweck dort angeben („Vereinsdaten“ → „Speicherdauer Server-Logs“).
- Anfragen über das Kontaktformular werden nicht gespeichert, sondern nur per E-Mail verschickt. Die
  Bremse gegen Massen-Anfragen merkt sich IP-Adressen (höchstens eine Stunde) und E-Mail-Adressen
  (höchstens 24 Stunden) nur im Arbeitsspeicher; nach einem Neustart ist alles vergessen.
- Im Pflege-Portal werden Name und E-Mail-Adresse der Zugänge sowie ein Änderungsprotokoll („wer hat wann
  was geändert“) gespeichert. Zu jeder Anmeldung merkt sich das Portal Zeitpunkt und Browser-Kennung
  (User-Agent), bis die Sitzung abläuft (30 Tage) oder abgemeldet wird.
