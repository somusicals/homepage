/** Datums-Helfer – alle Angaben in deutscher Zeit (Europe/Berlin). */

export const TIME_ZONE = 'Europe/Berlin';

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('de-DE', { timeZone: TIME_ZONE, ...opts });

const weekday = fmt({ weekday: 'long' });
const weekdayShort = fmt({ weekday: 'short' });
const day = fmt({ day: '2-digit' });
const month = fmt({ month: 'long' });
const monthShort = fmt({ month: 'short' });
const year = fmt({ year: 'numeric' });
const time = fmt({ hour: '2-digit', minute: '2-digit' });
const full = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const dateOnly = fmt({ day: '2-digit', month: '2-digit', year: 'numeric' });
const dateTime = fmt({ day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const toDate = (v: string | number | Date) => (v instanceof Date ? v : new Date(v));

export const formatDate = (v: string | number | Date) => dateOnly.format(toDate(v));
export const formatLongDate = (v: string | number | Date) => full.format(toDate(v));
export const formatDateTime = (v: string | number | Date) => `${dateTime.format(toDate(v))} Uhr`;
export const formatTime = (v: string | number | Date) => `${time.format(toDate(v))} Uhr`;

export function describeDate(iso: string) {
  const d = new Date(iso);
  return {
    date: d,
    weekday: weekday.format(d),
    weekdayShort: weekdayShort.format(d).replace('.', ''),
    day: day.format(d),
    month: month.format(d),
    monthShort: monthShort.format(d).replace('.', ''),
    year: year.format(d),
    time: `${time.format(d)} Uhr`,
    long: `${full.format(d)}, ${time.format(d)} Uhr`,
  };
}

/** Versatz von Europe/Berlin zu UTC in Minuten für einen Zeitpunkt (60 im Winter, 120 im Sommer). */
function berlinOffsetMinutes(utcMs: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - utcMs) / 60000);
}

const pad = (n: number) => String(Math.abs(n)).padStart(2, '0');

/** "2030-06-15T19:00" (deutsche Ortszeit) → "2030-06-15T19:00:00+02:00" */
export function localToIso(local: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  if (!m) return '';
  const [, y, mo, d, h, mi] = m.map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let offset = berlinOffsetMinutes(guess - 60 * 60000);
  offset = berlinOffsetMinutes(guess - offset * 60000);
  const sign = offset >= 0 ? '+' : '-';
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00${sign}${pad(Math.trunc(offset / 60))}:${pad(offset % 60)}`;
}

/** ISO-Zeitpunkt → "2030-06-15T19:00" in deutscher Ortszeit (für <input type="datetime-local">) */
export function isoToLocal(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const offset = berlinOffsetMinutes(t);
  const d = new Date(t + offset * 60000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** Heutiges Datum in deutscher Zeit als YYYY-MM-DD */
export function todayLocal(): string {
  return isoToLocal(new Date().toISOString()).slice(0, 10);
}
