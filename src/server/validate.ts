/**
 * Prüft und bereinigt Eingaben anhand der Feld-Definitionen (src/lib/fields.ts).
 * Unbekannte Felder werden verworfen, fehlende mit Standardwerten ergänzt.
 */
import { blockDefs, elementDefs, type Block } from '../lib/blocks';
import { defaultValue, newId, type FieldDef, type Obj } from '../lib/fields';
import { isIconName } from '../lib/icons';
import { isSafeLink, mediaIdFromLink } from '../lib/links';
import { youtubeId } from '../lib/video';
import { encrypt, isEncrypted } from './secret';
import { sanitizeRichText } from './sanitize';

export type FieldError = { path: string; label: string; message: string };

export class ValidationError extends Error {
  constructor(public errors: FieldError[]) {
    super(errors.map((e) => `${e.label}: ${e.message}`).join('\n'));
  }
}

export type MediaKinds = Map<string, 'image' | 'file'>;

/** Platzhalter für gespeicherte Geheimnisse (das Pflege-Portal bekommt sie nie zu sehen) */
export const SECRET_SET = '__set__';

/** Ersetzt gespeicherte Geheimnisse durch SECRET_SET */
export function maskSecrets(fields: FieldDef[], value: Obj): Obj {
  const out: Obj = { ...value };
  for (const f of fields) {
    if (f.type === 'secret') out[f.name] = value[f.name] ? SECRET_SET : '';
    else if (f.type === 'group' && f.flat) Object.assign(out, maskSecrets(f.fields, value));
    else if (f.type === 'group' && value[f.name] && typeof value[f.name] === 'object') out[f.name] = maskSecrets(f.fields, value[f.name] as Obj);
  }
  return out;
}

type Ctx = { media: MediaKinds; errors: FieldError[] };

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;
const URL_RE = /^https?:\/\/[^\s<>"'\\]+$/i;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/;
const ANCHOR_RE = /^[a-z][a-z0-9-]*$/;
const PATH_RE = /^\/[^\s<>"'\\]*$/;
const TEL_RE = /^\+?[\d\s/()-]{3,30}$/;
const ID_RE = /^[a-z][a-z0-9]{3,24}$/;
const MEDIA_ID_RE = /^m[a-z0-9]{6,24}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COLOR_RE = /^#[0-9a-f]{6}$/i;

// Steuerzeichen außer Tab/Zeilenumbruch entfernen
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9/]+/g, '-')
    .replace(/\/+/g, '/')
    .replace(/(^[-/]+|[-/]+$)/g, '')
    .replace(/-+\//g, '/')
    .replace(/\/-+/g, '/')
    .slice(0, 80);
}

function fieldValue(field: FieldDef, raw: unknown, fallback: unknown, ctx: Ctx, path: string, label: string): unknown {
  const err = (message: string) => ctx.errors.push({ path, label, message });
  const fb = fallback !== undefined ? fallback : defaultValue(field);

  switch (field.type) {
    case 'text':
    case 'textarea': {
      if (raw === undefined || raw === null) return typeof fb === 'string' ? fb : '';
      let s = clean(String(raw)).replace(/\r\n?/g, '\n');
      s = field.type === 'text' ? s.replace(/\s*\n\s*/g, ' ').trim() : s.trim();
      const max = field.max ?? (field.type === 'text' ? 300 : 4000);
      if (s.length > max) err(`ist zu lang (höchstens ${max} Zeichen)`);
      if (field.required && !s) err('darf nicht leer sein');
      if (s && field.type === 'text' && field.format) {
        const f = field.format;
        if (f === 'slug') s = slugify(s);
        if (f === 'anchor') s = slugify(s).replace(/\//g, '-');
        if (f === 'email' && !EMAIL_RE.test(s)) err('ist keine gültige E-Mail-Adresse');
        if (f === 'url' && !URL_RE.test(s)) err('muss mit https:// oder http:// beginnen');
        if (f === 'slug' && s && !SLUG_RE.test(s)) err('darf nur Kleinbuchstaben, Ziffern und Bindestriche enthalten');
        if (f === 'anchor' && s && !ANCHOR_RE.test(s)) err('muss mit einem Buchstaben beginnen');
        if (f === 'path' && !PATH_RE.test(s)) err('muss mit / beginnen');
        if (f === 'tel' && !TEL_RE.test(s)) err('ist keine gültige Telefonnummer');
      }
      return s;
    }
    case 'richtext': {
      if (raw === undefined || raw === null) return typeof fb === 'string' ? fb : '';
      const html = sanitizeRichText(String(raw), field.minimal);
      const max = field.max ?? 100000;
      if (html.length > max) err(`ist zu lang (höchstens ${max} Zeichen inkl. Formatierung)`);
      if (field.required && !html.replace(/<[^>]*>/g, '').trim()) err('darf nicht leer sein');
      return html;
    }
    case 'number': {
      if (raw === undefined || raw === null || raw === '') return typeof fb === 'number' ? fb : 0;
      let n = Number(raw);
      if (!Number.isFinite(n)) return typeof fb === 'number' ? fb : 0;
      if (field.min !== undefined) n = Math.max(field.min, n);
      if (field.max !== undefined) n = Math.min(field.max, n);
      return (field.step ?? 1) >= 1 ? Math.round(n) : n;
    }
    case 'toggle':
      if (raw === undefined || raw === null) return fb === true;
      return raw === true || raw === 'true' || raw === 'on' || raw === 1;
    case 'select': {
      const s = String(raw ?? '');
      if (field.options.some((o) => o.value === s)) return s;
      return field.options.some((o) => o.value === fb) ? fb : field.options[0]?.value ?? '';
    }
    case 'link': {
      if (raw === undefined || raw === null) return typeof fb === 'string' ? fb : '';
      const s = clean(String(raw)).trim();
      if (field.required && !s) err('braucht ein Ziel');
      if (s && !isSafeLink(s)) {
        err('ist kein gültiges Link-Ziel (z. B. /seite, https://…, mailto:…)');
        return '';
      }
      const mediaId = mediaIdFromLink(s);
      if (mediaId && !ctx.media.has(mediaId)) {
        err('verweist auf eine Datei, die es nicht mehr gibt');
        return '';
      }
      return s;
    }
    case 'image':
    case 'file': {
      if (raw === undefined || raw === null) return typeof fb === 'string' ? fb : '';
      const s = String(raw);
      const kind = ctx.media.get(s);
      const ok = MEDIA_ID_RE.test(s) && kind !== undefined && (field.type === 'file' || kind === 'image');
      if (field.required && !ok) err(field.type === 'image' ? 'braucht ein Bild' : 'braucht eine Datei');
      return ok ? s : '';
    }
    case 'images': {
      if (!Array.isArray(raw)) return Array.isArray(fb) ? fb : [];
      const ids = [...new Set(raw.map(String))].filter((id) => ctx.media.get(id) === 'image');
      if (field.max && ids.length > field.max) err(`höchstens ${field.max} Bilder`);
      return ids.slice(0, field.max ?? ids.length);
    }
    case 'color': {
      const s = String(raw ?? '').trim().toLowerCase();
      if (COLOR_RE.test(s)) return s;
      return typeof fb === 'string' && COLOR_RE.test(fb) ? fb : '#000000';
    }
    case 'icon': {
      const s = String(raw ?? '');
      if (isIconName(s)) return s;
      if (s === '' && field.allowNone !== false) return '';
      return typeof fb === 'string' && isIconName(fb) ? fb : field.allowNone === false ? 'star' : '';
    }
    case 'datetime': {
      const s = String(raw ?? '').trim();
      if (!s) {
        if (field.required) err('braucht Datum und Uhrzeit');
        return '';
      }
      if (!DATETIME_RE.test(s) || Number.isNaN(Date.parse(s))) {
        err('ist kein gültiger Zeitpunkt');
        return typeof fb === 'string' ? fb : '';
      }
      return s;
    }
    case 'date': {
      const s = String(raw ?? '').trim();
      if (!s) {
        if (field.required) err('braucht ein Datum');
        return '';
      }
      if (!DATE_RE.test(s) || Number.isNaN(Date.parse(s))) {
        err('ist kein gültiges Datum');
        return typeof fb === 'string' ? fb : '';
      }
      return s;
    }
    case 'secret': {
      // null/undefined/""/"__set__" = unverändert lassen; "__clear__" = löschen
      if (raw === undefined || raw === null || raw === '' || raw === SECRET_SET) return typeof fb === 'string' ? fb : '';
      if (raw === '__clear__') return '';
      // Bereits verschlüsselt (gespeicherter Wert beim Lesen) → unverändert lassen, nicht doppelt verschlüsseln
      if (isEncrypted(String(raw))) return String(raw);
      return encrypt(clean(String(raw)));
    }
    case 'video': {
      const o = raw && typeof raw === 'object' ? (raw as Obj) : fb && typeof fb === 'object' ? (fb as Obj) : {};
      const url = clean(String(o.url ?? '')).trim();
      if (url.length > 300) err('Die Video-Adresse ist zu lang');
      const ok = !url || youtubeId(url) !== null;
      if (!ok) err('ist keine YouTube-Adresse (z. B. https://www.youtube.com/watch?v=… oder https://youtu.be/…)');
      if (field.required && !url) err('braucht eine YouTube-Adresse');
      const poster = String(o.poster ?? '');
      const title = clean(String(o.title ?? '')).replace(/\s+/g, ' ').trim().slice(0, 200);
      return { url: ok ? url.slice(0, 300) : '', poster: MEDIA_ID_RE.test(poster) && ctx.media.get(poster) === 'image' ? poster : '', title };
    }
    case 'group': {
      const fbObj = fb && typeof fb === 'object' ? (fb as Obj) : undefined;
      return normalizeObject(field.fields, raw, ctx, path, label, fbObj);
    }
    case 'list': {
      if (!Array.isArray(raw)) return Array.isArray(fb) ? fb : [];
      const max = field.max ?? 100;
      if (raw.length > max) err(`höchstens ${max} Einträge`);
      return raw.slice(0, max).map((item, i) => {
        const o = item && typeof item === 'object' ? (item as Obj) : {};
        const id = typeof o._id === 'string' && ID_RE.test(o._id) ? o._id : newId('i');
        return {
          _id: id,
          ...normalizeObject(field.fields, o, ctx, `${path}.${i}`, `${label} › ${field.itemLabel} ${i + 1}`),
        };
      });
    }
    case 'elements': {
      if (!Array.isArray(raw)) return [];
      if (raw.length > 40) err('höchstens 40 Elemente');
      return raw.slice(0, 40).flatMap((item, i) => {
        const o = item && typeof item === 'object' ? (item as Obj) : {};
        const type = String(o.type ?? '');
        const def = elementDefs[type];
        if (!def || (field.allowed && !field.allowed.includes(type))) return [];
        const id = typeof o._id === 'string' && ID_RE.test(o._id) ? o._id : newId('e');
        return [{ _id: id, type, ...normalizeObject(def.fields, o, ctx, `${path}.${i}`, `${label} › ${def.label}`) }];
      });
    }
  }
}

export function normalizeObject(fields: FieldDef[], input: unknown, ctx: Ctx, path = '', label = '', fallback?: Obj): Obj {
  const src = input && typeof input === 'object' && !Array.isArray(input) ? (input as Obj) : {};
  const out: Obj = {};
  for (const field of fields) {
    if (field.type === 'group' && field.flat) {
      Object.assign(out, normalizeObject(field.fields, src, ctx, path, label, fallback));
      continue;
    }
    const p = path ? `${path}.${field.name}` : field.name;
    const l = label ? `${label} › ${field.label}` : field.label;
    out[field.name] = fieldValue(field, src[field.name], fallback?.[field.name], ctx, p, l);
  }
  return out;
}

/** Prüft ein Formular. Wirft ValidationError mit allen Fehlern. */
export function validate(fields: FieldDef[], input: unknown, media: MediaKinds, fallback?: Obj): Obj {
  const ctx: Ctx = { media, errors: [] };
  const value = normalizeObject(fields, input, ctx, '', '', fallback);
  if (ctx.errors.length) throw new ValidationError(ctx.errors);
  return value;
}

/** Wie validate, ignoriert aber Fehler (für gespeicherte Daten und Entwürfe). */
export function coerce(fields: FieldDef[], input: unknown, media: MediaKinds, fallback?: Obj): Obj {
  return normalizeObject(fields, input, { media, errors: [] }, '', '', fallback);
}

export function normalizeBlocks(input: unknown, media: MediaKinds, strict: boolean): Block[] {
  const ctx: Ctx = { media, errors: [] };
  if (!Array.isArray(input)) return [];
  if (input.length > 60) ctx.errors.push({ path: '', label: 'Seite', message: 'höchstens 60 Abschnitte' });
  const blocks = input.slice(0, 60).flatMap((item, i) => {
    const o = item && typeof item === 'object' ? (item as Obj) : {};
    const type = String(o.type ?? '');
    const def = blockDefs[type];
    if (!def) return [];
    const id = typeof o._id === 'string' && ID_RE.test(o._id) ? o._id : newId('b');
    const title = typeof o.title === 'string' && o.title ? ` „${o.title.slice(0, 40)}“` : '';
    return [{ _id: id, type, ...normalizeObject(def.fields, o, ctx, `${i}`, `Abschnitt ${i + 1}${title}`) } as Block];
  });
  if (strict && ctx.errors.length) throw new ValidationError(ctx.errors);
  return blocks;
}
