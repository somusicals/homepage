import type { APIRoute } from 'astro';
import { config } from '../server/config';
import { renderContext } from '../server/render';

/** Kalenderdatei mit allen Terminen der Spielzeit (RFC 5545). */

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const escape = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');

/** Zeilen über 75 Oktette falten (RFC 5545, Abschnitt 3.1) */
function fold(line: string) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let current = '';
  let size = 0;
  for (const char of line) {
    const len = enc.encode(char).length;
    if (size + len > (out.length === 0 ? 75 : 74)) {
      out.push(current);
      current = '';
      size = 0;
    }
    current += char;
    size += len;
  }
  out.push(current);
  return out.join('\r\n ');
}

export const GET: APIRoute = () => {
  const ctx = renderContext();
  const { site, season } = ctx;
  const host = new URL(config.siteUrl).hostname;
  const now = stamp(new Date());
  const description = [season.tagline, ...season.program.map((p) => `${p.part}: ${p.title}`), `Tickets: ${ctx.shopUrl}`].filter(Boolean).join('\n');
  const location = [site.venue.name, site.venue.street, `${site.venue.zip} ${site.venue.city}`.trim()].filter(Boolean).join(', ');

  const events = ctx.shows.flatMap((show) => {
    const start = new Date(show.start);
    const end = new Date(start.getTime() + season.durationMinutes * 60_000);
    return [
      'BEGIN:VEVENT',
      `UID:${stamp(start)}-konzert@${host}`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(end)}`,
      `SUMMARY:${escape(`${site.club.name}: ${season.title}`)}`,
      `DESCRIPTION:${escape(description)}`,
      `LOCATION:${escape(location)}`,
      `URL:${show.href}`,
      ...(show.soldOut ? ['STATUS:CONFIRMED', 'COMMENT:Ausverkauft'] : []),
      'END:VEVENT',
    ];
  });

  const body = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${site.club.legalName}//Termine//DE`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escape(`${site.club.name} ${season.year}`)}`,
    ...events,
    'END:VCALENDAR',
  ]
    .map(fold)
    .join('\r\n');

  return new Response(body + '\r\n', {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `inline; filename="${(site.club.name || 'termine').replace(/[^\w-]+/g, '-').toLowerCase()}-termine.ics"`,
      'Cache-Control': 'public, max-age=300',
    },
  });
};
