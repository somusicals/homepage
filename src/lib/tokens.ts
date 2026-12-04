/**
 * Platzhalter in Texten, z. B. {{anschrift}} oder {{saison}}.
 * Sie werden beim Anzeigen durch die aktuellen Vereinsdaten ersetzt – so bleiben Impressum,
 * Datenschutz & Co. automatisch aktuell, wenn sich z. B. der Vorstand ändert.
 */
import type { SeasonDoc, SiteDoc } from './types';
import { formatDate, formatLongDate } from './dates';

/** Link zur Karte des Spielorts: eigener Link oder automatisch Google Maps mit Name und Anschrift */
export function venueMapUrl(site: SiteDoc): string {
  const v = site.venue;
  if (v.mapsUrl.trim()) return v.mapsUrl.trim();
  const query = [v.name, v.street, `${v.zip} ${v.city}`.trim()].filter(Boolean).join(', ');
  return query ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` : '';
}

const mapLink = (site: SiteDoc, text: string) => {
  const href = venueMapUrl(site);
  return text && href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${escapeHtml(text)}</a>` : escapeHtml(text);
};

export const tokenHelp: { token: string; description: string }[] = [
  { token: 'verein', description: 'Vollständiger Vereinsname' },
  { token: 'name', description: 'Kurzname des Vereins' },
  { token: 'anschrift', description: 'Anschrift (mehrzeilig)' },
  { token: 'email', description: 'Haupt-E-Mail-Adresse (als Link)' },
  { token: 'vorstand', description: 'Vorstand mit Funktionen' },
  { token: 'registergericht', description: 'Registergericht' },
  { token: 'registernummer', description: 'Registernummer' },
  { token: 'probentag', description: 'Wochentag der Proben' },
  { token: 'probenzeit', description: 'Uhrzeit der Proben' },
  { token: 'probenort', description: 'Probenort' },
  { token: 'probenadresse', description: 'Anschrift des Probenorts' },
  { token: 'spielort', description: 'Spielort der Konzerte' },
  { token: 'spielortadresse', description: 'Anschrift des Spielorts' },
  { token: 'saison', description: 'Titel der Spielzeit' },
  { token: 'jahr', description: 'Jahr der Spielzeit' },
  { token: 'motto', description: 'Motto der Spielzeit' },
  { token: 'vorverkauf', description: 'Beginn des Vorverkaufs (Datum)' },
  { token: 'premiere', description: 'Datum der Premiere' },
  { token: 'zeitraum', description: 'Konzertzeitraum, z. B. „22.–29. Mai 2027“' },
  { token: 'shop', description: 'Link zum Ticketshop' },
  { token: 'spendensumme', description: 'Bisher gesammelte Spenden' },
  { token: 'spendenaktion', description: 'Name der Spendenaktion' },
  { token: 'spendenpartner', description: 'Unterstützter Verein' },
  { token: 'hosting', description: 'Hosting-Anbieter (Datenschutz)' },
  { token: 'logdauer', description: 'Speicherdauer der Server-Logs in Tagen' },
];

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

type TokenValue = { text: string; html?: string };

export type TokenContext = Record<string, TokenValue>;

export function buildTokenContext(site: SiteDoc, season: SeasonDoc, shopUrl: string): TokenContext {
  const shows = [...season.shows].filter((s) => s.start).sort((a, b) => a.start.localeCompare(b.start));
  const first = shows[0]?.start;
  const last = shows[shows.length - 1]?.start;
  let range = '';
  if (first && last) {
    const f = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Berlin' });
    const a = f.formatToParts(new Date(first));
    const b = f.formatToParts(new Date(last));
    const part = (p: Intl.DateTimeFormatPart[], t: string) => p.find((x) => x.type === t)?.value ?? '';
    if (first === last) range = f.format(new Date(first));
    else if (part(a, 'month') === part(b, 'month') && part(a, 'year') === part(b, 'year'))
      range = `${part(a, 'day')}.–${part(b, 'day')}. ${part(b, 'month')} ${part(b, 'year')}`;
    else range = `${f.format(new Date(first))} – ${f.format(new Date(last))}`;
  }
  const board = site.board.map((p) => (p.role ? `${p.name} (${p.role})` : p.name)).join(', ');
  const addressLines = [site.club.legalName, site.address.street, `${site.address.zip} ${site.address.city}`.trim()].filter(Boolean);
  const hosting = site.privacy.hostingProvider.trim();
  return {
    verein: { text: site.club.legalName },
    name: { text: site.club.name },
    anschrift: {
      text: addressLines.join(', '),
      html: addressLines.map(escapeHtml).join('<br>'),
    },
    email: {
      text: site.club.email,
      html: site.club.email ? `<a href="mailto:${escapeHtml(site.club.email)}">${escapeHtml(site.club.email)}</a>` : '',
    },
    vorstand: { text: board },
    registergericht: { text: site.register.court },
    registernummer: { text: site.register.number },
    probentag: { text: site.rehearsal.weekday },
    probenzeit: { text: site.rehearsal.time },
    probenort: { text: site.rehearsal.place },
    probenadresse: { text: site.rehearsal.address },
    spielort: { text: site.venue.name, html: mapLink(site, site.venue.name) },
    spielortadresse: (() => {
      const text = [site.venue.street, `${site.venue.zip} ${site.venue.city}`.trim()].filter(Boolean).join(', ');
      return { text, html: mapLink(site, text) };
    })(),
    saison: { text: season.title },
    jahr: { text: season.year },
    motto: { text: season.tagline },
    vorverkauf: { text: season.saleStart ? formatDate(season.saleStart) : '' },
    premiere: { text: first ? formatLongDate(first) : '' },
    zeitraum: { text: range },
    shop: {
      text: shopUrl,
      html: `<a href="${escapeHtml(shopUrl)}">${escapeHtml(shopUrl.replace(/^https?:\/\//, ''))}</a>`,
    },
    spendensumme: { text: site.charity.raised },
    spendenaktion: { text: site.charity.campaign },
    spendenpartner: { text: site.charity.partner },
    hosting: { text: hosting || '[Hosting-Anbieter in den Vereinsdaten ergänzen]' },
    logdauer: { text: String(site.privacy.logRetentionDays) },
  };
}

const TOKEN_RE = /\{\{\s*([a-z-]+)\s*\}\}/g;

/** Ersetzt Platzhalter in reinem Text (Ergebnis ist reiner Text, wird von Astro escaped). */
export function applyTokensText(value: string, ctx: TokenContext): string {
  if (!value || !value.includes('{{')) return value;
  return value.replace(TOKEN_RE, (match, key: string) => ctx[key]?.text ?? match);
}

/** Ersetzt Platzhalter in bereits bereinigtem HTML. */
export function applyTokensHtml(html: string, ctx: TokenContext): string {
  if (!html || !html.includes('{{')) return html;
  // Nur in Textknoten ersetzen – nie innerhalb von Tags/Attributen
  let insideLink = false;
  return html
    .split(/(<[^>]*>)/)
    .map((part) => {
      if (part.startsWith('<')) {
        if (/^<a[\s>]/i.test(part)) insideLink = true;
        else if (/^<\/a>/i.test(part)) insideLink = false;
        return part;
      }
      return part.replace(TOKEN_RE, (match, key: string) => {
        const v = ctx[key];
        if (!v) return match;
        // In einem Link keine weiteren Links einsetzen
        return insideLink ? escapeHtml(v.text) : (v.html ?? escapeHtml(v.text));
      });
    })
    .join('');
}

export { escapeHtml };
