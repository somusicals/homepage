// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import preact from '@astrojs/preact';

/**
 * Die Seite läuft als Node-Server: Inhalte kommen aus der Datenbank (Pflege-Portal unter /admin).
 * Öffentliche Adresse, Ticketshop-Adresse usw. werden erst zur Laufzeit gelesen (siehe src/server/config.ts).
 */
export default defineConfig({
  output: 'server',
  adapter: node({
    mode: 'standalone',
    // Uploads (Bilder/PDFs) sind auf 25 MB begrenzt; etwas Luft für das Formular-Drumherum
    bodySizeLimit: 30 * 1024 * 1024,
  }),
  // Preact nur für das Pflege-Portal (wird dort als normales Modul-Skript gebündelt, ohne Inline-Skripte)
  integrations: [preact({ include: ['src/admin/**'] })],
  trailingSlash: 'never',
  build: {
    inlineStylesheets: 'never',
  },
  security: {
    // Eigene Origin-Prüfung in src/middleware.ts (funktioniert auch hinter einem Reverse-Proxy)
    checkOrigin: false,
  },
  vite: {
    build: {
      // Keine Inline-Assets/Skripte: Die Content-Security-Policy erlaubt nur Dateien vom eigenen Server
      assetsInlineLimit: 0,
    },
  },
});
