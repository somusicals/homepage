/**
 * Mediathek: Hochladen, Umrechnen (AVIF/WebP in mehreren Größen), Ausliefern, Löschen.
 * Originale bleiben privat in DATA_DIR/media/originals, ausgeliefert werden nur die erzeugten Varianten.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { newId } from '../lib/fields';
import type { Media, MediaVariant } from '../lib/types';
import { config } from './config';
import { audit, now, run } from './db';
import { getMedia, getMediaRow, invalidate, mediaUsage } from './store';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const WIDTHS = [480, 960, 1600, 2400];

export const dirs = {
  originals: path.join(config.dataDir, 'media', 'originals'),
  public: path.join(config.dataDir, 'media', 'public'),
  icons: path.join(config.dataDir, 'icons'),
};

export function ensureMediaDirs() {
  for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true });
}

export class UploadError extends Error {}

/* ---------- Warteschlange: immer nur eine Bildumrechnung gleichzeitig ---------- */
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const next = queue.then(job, job);
  queue = next.catch(() => undefined);
  return next;
}

type Detected = { kind: 'image'; format: string; mime: string; ext: string } | { kind: 'file'; mime: string; ext: string };

async function detect(buf: Buffer): Promise<Detected> {
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return { kind: 'file', mime: 'application/pdf', ext: 'pdf' };
  try {
    const meta = await sharp(buf, { failOn: 'none' }).metadata();
    const f = meta.format;
    if (f === 'jpeg') return { kind: 'image', format: 'jpeg', mime: 'image/jpeg', ext: 'jpg' };
    if (f === 'png') return { kind: 'image', format: 'png', mime: 'image/png', ext: 'png' };
    if (f === 'webp') return { kind: 'image', format: 'webp', mime: 'image/webp', ext: 'webp' };
    if (f === 'gif') return { kind: 'image', format: 'gif', mime: 'image/gif', ext: 'gif' };
    if (f === 'svg') return { kind: 'image', format: 'svg', mime: 'image/svg+xml', ext: 'svg' };
    if (f === 'tiff') return { kind: 'image', format: 'tiff', mime: 'image/tiff', ext: 'tif' };
    if (f === 'heif' && meta.compression === 'av1') return { kind: 'image', format: 'avif', mime: 'image/avif', ext: 'avif' };
    if (f === 'heif') throw new UploadError('HEIC-Fotos (iPhone) werden nicht unterstützt. Bitte als JPG exportieren.');
  } catch (err) {
    if (err instanceof UploadError) throw err;
  }
  throw new UploadError('Dateityp wird nicht unterstützt. Erlaubt sind JPG, PNG, WebP, AVIF, GIF, SVG und PDF.');
}

const input = (buf: Buffer, format: string) =>
  sharp(buf, { failOn: 'error', limitInputPixels: 120_000_000, density: format === 'svg' ? 300 : undefined, animated: false }).rotate();

async function renderVariants(buf: Buffer, format: string, id: string, rev: number) {
  // Einmal dekodieren (gedreht nach EXIF, höchstens 2400 px breit), dann alle Größen daraus rechnen
  const decoded = await input(buf, format)
    .resize({ width: WIDTHS[WIDTHS.length - 1], height: 4000, fit: 'inside', withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = decoded.info;
  const source = () => sharp(decoded.data, { raw: { width, height, channels } });
  const widths = [...WIDTHS.filter((w) => w < width), width].filter((w, i, a) => a.indexOf(w) === i);
  const variants: MediaVariant[] = [];
  for (const w of widths) {
    for (const fmt of ['avif', 'webp'] as const) {
      const pipeline = source().resize({ width: w, withoutEnlargement: true });
      const out = await (fmt === 'avif' ? pipeline.avif({ quality: 55, effort: 3 }) : pipeline.webp({ quality: 80, effort: 4 })).toBuffer({
        resolveWithObject: true,
      });
      const file = `${id}-${rev}-${w}.${fmt}`;
      fs.writeFileSync(path.join(dirs.public, file), out.data);
      variants.push({ w: out.info.width, h: out.info.height, fmt, file, bytes: out.data.length });
    }
  }
  // JPEG für Vorschaubilder in sozialen Netzwerken (unterstützen nicht überall WebP/AVIF)
  const og = await source()
    .resize({ width: Math.min(1200, width), withoutEnlargement: true })
    .flatten({ background: '#0b0a0e' })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  const ogFile = `${id}-${rev}-og.jpg`;
  fs.writeFileSync(path.join(dirs.public, ogFile), og.data);
  variants.push({ w: og.info.width, h: og.info.height, fmt: 'jpeg', file: ogFile, bytes: og.data.length });
  return { width, height, variants };
}

function cleanFilename(name: string): string {
  const base = path.basename(name || 'datei').replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '_').trim();
  return base.slice(0, 120) || 'datei';
}

function removeFiles(names: string[]) {
  for (const f of names) {
    try {
      fs.unlinkSync(path.join(dirs.public, f));
    } catch {
      /* schon weg */
    }
  }
}

export async function createMedia(buf: Buffer, filename: string, meta: { alt?: string; credit?: string; focalX?: number; focalY?: number }, userId: number | null): Promise<Media> {
  if (buf.length === 0) throw new UploadError('Die Datei ist leer.');
  if (buf.length > MAX_UPLOAD_BYTES) throw new UploadError('Die Datei ist zu groß (höchstens 25 MB).');
  ensureMediaDirs();
  const type = await detect(buf);
  const id = newId('m');
  const rev = 1;
  const original = `${id}-${rev}.${type.ext}`;
  fs.writeFileSync(path.join(dirs.originals, original), buf);
  const name = cleanFilename(filename);
  const ts = now();
  try {
    if (type.kind === 'image') {
      const r = await enqueue(() => renderVariants(buf, type.format, id, rev));
      run(
        `INSERT INTO media (id, kind, rev, filename, mime, bytes, width, height, alt, credit, focal_x, focal_y, variants, original, created_at, updated_at, uploaded_by)
         VALUES (?, 'image', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        rev,
        name,
        type.mime,
        buf.length,
        r.width,
        r.height,
        (meta.alt ?? '').slice(0, 300),
        (meta.credit ?? '').slice(0, 200),
        meta.focalX ?? 50,
        meta.focalY ?? 50,
        JSON.stringify(r.variants),
        original,
        ts,
        ts,
        userId,
      );
    } else {
      const file = `${id}-${rev}.${type.ext}`;
      fs.copyFileSync(path.join(dirs.originals, original), path.join(dirs.public, file));
      run(
        `INSERT INTO media (id, kind, rev, filename, mime, bytes, alt, credit, variants, original, created_at, updated_at, uploaded_by)
         VALUES (?, 'file', ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?)`,
        id,
        rev,
        name,
        type.mime,
        buf.length,
        (meta.alt ?? '').slice(0, 300),
        JSON.stringify([{ w: 0, h: 0, fmt: 'pdf', file, bytes: buf.length }]),
        original,
        ts,
        ts,
        userId,
      );
    }
  } catch (err) {
    try {
      fs.unlinkSync(path.join(dirs.originals, original));
    } catch {
      /* egal */
    }
    if (err instanceof UploadError) throw err;
    throw new UploadError('Die Datei konnte nicht verarbeitet werden. Ist sie beschädigt?');
  }
  invalidate();
  audit(userId, 'media.upload', `${id} ${name}`);
  return getMedia(id)!;
}

/** Datei ersetzen – alle Verwendungen zeigen danach die neue Datei */
export async function replaceMedia(id: string, buf: Buffer, filename: string, userId: number | null): Promise<Media> {
  const row = getMediaRow(id);
  if (!row) throw new UploadError('Datei nicht gefunden.');
  if (buf.length > MAX_UPLOAD_BYTES) throw new UploadError('Die Datei ist zu groß (höchstens 25 MB).');
  const type = await detect(buf);
  if (type.kind !== row.kind) throw new UploadError(row.kind === 'image' ? 'Bitte ein Bild hochladen.' : 'Bitte eine PDF-Datei hochladen.');
  const rev = row.rev + 1;
  const original = `${id}-${rev}.${type.ext}`;
  fs.writeFileSync(path.join(dirs.originals, original), buf);
  const oldVariants = (JSON.parse(row.variants) as MediaVariant[]).map((v) => v.file);
  const ts = now();
  if (type.kind === 'image') {
    const r = await enqueue(() => renderVariants(buf, type.format, id, rev));
    run(
      'UPDATE media SET rev = ?, filename = ?, mime = ?, bytes = ?, width = ?, height = ?, variants = ?, original = ?, updated_at = ? WHERE id = ?',
      rev,
      cleanFilename(filename),
      type.mime,
      buf.length,
      r.width,
      r.height,
      JSON.stringify(r.variants),
      original,
      ts,
      id,
    );
  } else {
    const file = `${id}-${rev}.${type.ext}`;
    fs.copyFileSync(path.join(dirs.originals, original), path.join(dirs.public, file));
    run(
      'UPDATE media SET rev = ?, filename = ?, mime = ?, bytes = ?, variants = ?, original = ?, updated_at = ? WHERE id = ?',
      rev,
      cleanFilename(filename),
      type.mime,
      buf.length,
      JSON.stringify([{ w: 0, h: 0, fmt: 'pdf', file, bytes: buf.length }]),
      original,
      ts,
      id,
    );
  }
  removeFiles(oldVariants);
  try {
    fs.unlinkSync(path.join(dirs.originals, row.original));
  } catch {
    /* egal */
  }
  invalidate();
  audit(userId, 'media.replace', id);
  return getMedia(id)!;
}

export function updateMediaMeta(id: string, meta: { alt: string; credit: string; focalX: number; focalY: number; filename: string }, userId: number | null) {
  const clamp = (n: number) => Math.min(100, Math.max(0, Math.round(n * 10) / 10));
  run(
    'UPDATE media SET alt = ?, credit = ?, focal_x = ?, focal_y = ?, filename = ?, updated_at = ? WHERE id = ?',
    meta.alt.trim().slice(0, 300),
    meta.credit.trim().slice(0, 200),
    clamp(meta.focalX),
    clamp(meta.focalY),
    cleanFilename(meta.filename),
    now(),
    id,
  );
  invalidate();
  audit(userId, 'media.meta', id);
}

export function deleteMedia(id: string, userId: number | null, force = false) {
  const row = getMediaRow(id);
  if (!row) return;
  const usage = mediaUsage(id);
  if (usage.length && !force) throw new UploadError(`Die Datei wird noch verwendet: ${usage.join(', ')}`);
  run('DELETE FROM media WHERE id = ?', id);
  removeFiles((JSON.parse(row.variants) as MediaVariant[]).map((v) => v.file));
  try {
    fs.unlinkSync(path.join(dirs.originals, row.original));
  } catch {
    /* egal */
  }
  invalidate();
  audit(userId, 'media.delete', `${id} ${row.filename}`);
}

/* ---------- URLs ---------- */

export const variantUrl = (file: string) => `/medien/${file}`;

export function fileUrl(m: Media): string {
  const v = m.variants[0];
  const name = encodeURIComponent(m.filename.replace(/\s+/g, '-'));
  return v ? `/medien/${v.file}?name=${name}` : '#';
}

export function srcset(m: Media, fmt: 'avif' | 'webp'): string {
  return m.variants
    .filter((v) => v.fmt === fmt)
    .map((v) => `${variantUrl(v.file)} ${v.w}w`)
    .join(', ');
}

export function pickVariant(m: Media, width: number, fmt: 'avif' | 'webp' | 'jpeg' = 'webp'): MediaVariant | undefined {
  const list = m.variants.filter((v) => v.fmt === fmt).sort((a, b) => a.w - b.w);
  return list.find((v) => v.w >= width) ?? list[list.length - 1];
}

export function ogImageUrl(m: Media | undefined): { url: string; width: number; height: number } | undefined {
  if (!m) return undefined;
  const v = m.variants.find((x) => x.fmt === 'jpeg') ?? pickVariant(m, 1200, 'webp');
  return v ? { url: variantUrl(v.file), width: v.w, height: v.h } : undefined;
}

/** Sicherer Pfad einer ausgelieferten Variante (oder null) */
export function publicFile(name: string): string | null {
  if (!/^m[a-z0-9]{6,24}-\d+(-(\d+|og))?\.(avif|webp|jpg|pdf)$/.test(name)) return null;
  const p = path.join(dirs.public, name);
  return fs.existsSync(p) ? p : null;
}

/* ---------- Favicon & App-Symbole ---------- */

const ico = (images: { size: number; data: Buffer }[]) => {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + images.length * 16;
  const entries = images.map(({ size, data }) => {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += data.length;
    return entry;
  });
  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
};

export const iconFiles = ['favicon.ico', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'] as const;

/** Erzeugt Favicon und App-Symbole aus einem Bild der Mediathek */
export async function generateIcons(mediaId: string, background: string): Promise<void> {
  const row = getMediaRow(mediaId);
  if (!row || row.kind !== 'image') return;
  ensureMediaDirs();
  const src = fs.readFileSync(path.join(dirs.originals, row.original));
  const isSvg = row.mime === 'image/svg+xml';
  await enqueue(async () => {
    const base = await sharp(src, { density: isSvg ? 300 : undefined })
      .rotate()
      .trim({ threshold: 12 })
      .resize({ width: 1024, height: 1024, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    const transparent = (size: number) => sharp(base).resize(size, size).png().toBuffer();
    const onBackground = async (size: number, scale: number) => {
      const inner = Math.round(size * scale);
      const logo = await sharp(base).resize(inner, inner).png().toBuffer();
      return sharp({ create: { width: size, height: size, channels: 4, background } })
        .composite([{ input: logo, gravity: 'centre' }])
        .png()
        .toBuffer();
    };
    const icoImages = await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await transparent(size) })));
    const files: Record<(typeof iconFiles)[number], Buffer> = {
      'favicon.ico': ico(icoImages),
      'icon-192.png': await transparent(192),
      'icon-512.png': await transparent(512),
      'icon-maskable-512.png': await onBackground(512, 0.78),
      'apple-touch-icon.png': await onBackground(180, 0.9),
    };
    for (const [name, data] of Object.entries(files)) fs.writeFileSync(path.join(dirs.icons, name), data);
  });
  invalidate();
}

export function iconPath(name: string): string | null {
  if (!(iconFiles as readonly string[]).includes(name)) return null;
  const p = path.join(dirs.icons, name);
  return fs.existsSync(p) ? p : null;
}
