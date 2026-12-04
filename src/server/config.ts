/**
 * Laufzeit-Konfiguration aus Umgebungsvariablen (siehe .env.example).
 */
import path from 'node:path';

const env = (name: string) => {
  const v = process.env[name];
  return v && v.trim() !== '' ? v.trim() : undefined;
};

const dataDir = path.resolve(env('DATA_DIR') ?? '.data');
const siteUrl = (env('SITE_URL') ?? 'http://localhost:4321').replace(/\/+$/, '');

export const config = {
  /** Öffentliche Adresse der Homepage (Canonical-Links, Sitemap, E-Mails) */
  siteUrl,
  siteOrigin: new URL(siteUrl).origin,
  secureCookies: siteUrl.startsWith('https://'),
  /** Datenverzeichnis: Datenbank, hochgeladene Medien, Schlüssel */
  dataDir,
  /** Lokale Sicherungen (Standard: DATA_DIR/backups; besser ein eigenes Laufwerk/Volume) */
  backupDir: path.resolve(env('BACKUP_DIR') ?? path.join(dataDir, 'backups')),
  /** Startinhalte für die Ersteinrichtung (content.json + Bilder/PDFs) */
  seedDir: path.resolve(env('SEED_DIR') ?? 'seed'),
  /** Startwert für die Adresse des Ticketshops (überschreibt den Wert aus den Startinhalten; danach in den Vereinsdaten) */
  shopUrlDefault: (env('SHOP_URL') ?? env('PUBLIC_SHOP_URL') ?? '').replace(/\/+$/, ''),
  /**
   * Wem X-Forwarded-For geglaubt wird: "private" (Standard: Proxy im Docker-Netz/localhost),
   * "none" (nie) oder "all" (immer – nur wenn der Server ausschließlich über den Proxy erreichbar ist).
   */
  trustProxy: (env('TRUST_PROXY') ?? 'private') as 'private' | 'none' | 'all',
  /** Optionaler fester Schlüssel (sonst wird einer in DATA_DIR erzeugt) */
  appSecret: env('APP_SECRET'),
};
