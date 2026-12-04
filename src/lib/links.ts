/**
 * Link-Werte in Inhalten:
 *  - "/seite", "/seite#anker", "#anker"     interne Links
 *  - "https://…", "mailto:…", "tel:…"       externe Ziele
 *  - Kurzwörter wie "shop" oder "karte"     werden aus den Vereinsdaten aufgelöst (siehe linkKeywords)
 *  - "media:<id>"                           Datei aus der Mediathek (z. B. PDF)
 */

const MEDIA_RE = /^media:(m[a-z0-9]{6,24})$/;

/** Kurzwörter, die immer auf die aktuellen Vereinsdaten zeigen */
export const linkKeywords = {
  shop: 'Ticketshop',
  karte: 'Karte zum Spielort',
  email: 'E-Mail an die Haupt-Adresse',
  kalender: 'Kalenderdatei mit allen Terminen',
} as const;

export type LinkKeyword = keyof typeof linkKeywords;

export const isLinkKeyword = (v: string): v is LinkKeyword => Object.prototype.hasOwnProperty.call(linkKeywords, v);

export function isSafeLink(value: string): boolean {
  if (value === '' || isLinkKeyword(value)) return true;
  if (MEDIA_RE.test(value)) return true;
  if (/^#[A-Za-z][\w-]*$/.test(value)) return true;
  if (/^\/(?!\/)[^\s<>"'\\]*$/.test(value)) return true;
  if (/^mailto:[^\s<>"'\\]+@[^\s<>"'\\]+$/i.test(value)) return true;
  if (/^tel:\+?[\d\s/()-]{3,}$/i.test(value)) return true;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !/[\s<>"'\\]/.test(value);
  } catch {
    return false;
  }
}

export function mediaIdFromLink(value: string): string | null {
  return MEDIA_RE.exec(value)?.[1] ?? null;
}

export function isExternal(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

/** Kurzbeschreibung eines Link-Werts für das Pflege-Portal */
export function describeLink(value: string): string {
  if (!value) return '–';
  if (isLinkKeyword(value)) return linkKeywords[value];
  if (MEDIA_RE.test(value)) return 'Datei aus der Mediathek';
  return value;
}
