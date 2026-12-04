/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    /** Angemeldete Person im Pflege-Portal (auch auf öffentlichen Seiten für die Vorschau) */
    user?: import('./lib/types').User;
    sessionId?: string;
    /** Vorschau eines geplanten Stands (nur für angemeldete Personen) */
    stand?: import('./server/render').StandView;
  }
}
