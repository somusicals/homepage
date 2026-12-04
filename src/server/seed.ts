/**
 * Startinhalte: Beim allerersten Start (leere Datenbank) werden Seiten, Neuigkeiten, Einstellungen und Dateien
 * aus SEED_DIR eingespielt. Danach wird hier nichts mehr verändert.
 *
 * SEED_DIR/content.json:
 *   media  { "schluessel": { "file": "media/bild.jpg", "alt": "…", "credit": "…", "focal": [50, 30], "tags": ["Ensemble"] } }
 *          Dateien liegen relativ zu SEED_DIR (Bilder, SVG oder PDF)
 *   docs   Einstellungen: site, season, navigation, theme, seo, contact, smtp, gallery, redirects
 *          (fehlende Felder bekommen die Standardwerte)
 *   pages  [{ slug, title, description?, system?, shareImage?, noindex?, blocks }]
 *   news   [{ slug, title, date, teaser, image, imageAlt, body, ctaLabel, ctaHref, published }]
 * In allen Texten wird "@media:schluessel" durch die ID der eingespielten Datei ersetzt.
 * Optional: SEED_DIR/icons/ mit fertigen Favicons, sonst werden sie aus dem Logo erzeugt.
 */
import fs from 'node:fs';
import path from 'node:path';
import { migrateLegacyOptions } from '../lib/blocks';
import { docMeta, isDocKey, newsFields } from '../lib/docs';
import type { Obj } from '../lib/fields';
import { defaultTheme, paletteFor, type Theme } from '../lib/theme';
import { config } from './config';
import { get, run, tx } from './db';
import { createMedia, dirs, ensureMediaDirs, generateIcons, iconFiles } from './media';
import { createPage, getDoc, invalidate, mediaKinds, saveNews, setMediaTags, writeDoc } from './store';
import { coerce } from './validate';

type MediaSeed = { file: string; alt?: string; credit?: string; focal?: [number, number]; tags?: string[] };
type PageSeed = { slug: string; title: string; description?: string; system?: string; shareImage?: string; noindex?: boolean; blocks?: unknown[] };
type SeedContent = { media?: Record<string, MediaSeed>; docs?: Record<string, Obj>; pages?: PageSeed[]; news?: Obj[] };

const MEDIA_REF = /@media:([A-Za-z0-9_-]+)/g;

/** Ersetzt "@media:schluessel" in allen Zeichenketten (auch verschachtelt) durch die Medien-ID */
function resolveMedia<T>(value: T, ids: Record<string, string>): T {
  if (typeof value === 'string') return value.replace(MEDIA_REF, (_, key: string) => ids[key] ?? '') as T;
  if (Array.isArray(value)) return value.map((v) => resolveMedia(v, ids)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveMedia(v, ids)])) as T;
  }
  return value;
}

function readContent(): SeedContent | null {
  const file = path.join(config.seedDir, 'content.json');
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8')) as SeedContent;
}

export function needsSeed(): boolean {
  return (get<{ n: number }>('SELECT COUNT(*) AS n FROM pages')?.n ?? 0) === 0;
}

/** Fertige Icons aus SEED_DIR/icons übernehmen; true, wenn alle vorhanden waren */
function copyIcons(): boolean {
  const src = path.join(config.seedDir, 'icons');
  let all = true;
  for (const name of iconFiles) {
    const from = path.join(src, name);
    const to = path.join(dirs.icons, name);
    if (fs.existsSync(from)) fs.copyFileSync(from, to);
    else all = false;
  }
  return all;
}

export async function seed(log: (msg: string) => void = console.log): Promise<void> {
  if (!needsSeed()) return;
  const content = readContent();
  if (!content) {
    log(`[seed] Keine Startinhalte gefunden (${path.join(config.seedDir, 'content.json')}) – die Website bleibt leer.`);
    return;
  }
  ensureMediaDirs();
  log(`[seed] Erste Einrichtung: spiele die Startinhalte aus ${config.seedDir} ein …`);

  // Reste eines abgebrochenen Versuchs entfernen (es gibt noch keine Seiten, also auch keine Nutzerinhalte)
  run('DELETE FROM media');
  for (const d of [dirs.public, dirs.originals]) for (const f of fs.readdirSync(d)) fs.rmSync(path.join(d, f), { force: true });

  const ids: Record<string, string> = {};
  const entries = Object.entries(content.media ?? {});
  let i = 0;
  for (const [key, s] of entries) {
    i += 1;
    const file = path.resolve(config.seedDir, s.file);
    if (!file.startsWith(config.seedDir + path.sep) || !fs.existsSync(file)) {
      log(`[seed] fehlt: ${s.file} – übersprungen`);
      continue;
    }
    const media = await createMedia(fs.readFileSync(file), path.basename(file), { alt: s.alt ?? '', credit: s.credit, focalX: s.focal?.[0], focalY: s.focal?.[1] }, null);
    ids[key] = media.id;
    if (s.tags?.length) setMediaTags(media.id, s.tags);
    log(`[seed] ${i}/${entries.length} ${s.file}`);
  }

  const docs = resolveMedia(content.docs ?? {}, ids);
  // SHOP_URL aus der Umgebung hat Vorrang vor dem Startwert aus content.json
  if (config.shopUrlDefault) {
    const site = (docs.site ??= {});
    site.links = { ...((site.links as Obj | undefined) ?? {}), shopUrl: config.shopUrlDefault };
  }
  const pages = resolveMedia(content.pages ?? [], ids);
  const news = resolveMedia(content.news ?? [], ids);
  const kinds = mediaKinds();
  tx(() => {
    for (const [key, value] of Object.entries(docs)) {
      if (!isDocKey(key)) {
        log(`[seed] unbekannte Einstellung „${key}“ – übersprungen`);
        continue;
      }
      const input = key === 'theme' ? { ...(defaultTheme as unknown as Obj), ...value } : value;
      writeDoc(key, coerce(docMeta[key].fields, input, kinds), null);
    }
    for (const p of pages) {
      const page = createPage({ title: p.title, slug: p.slug, description: p.description ?? '', blocks: migrateLegacyOptions(p.blocks ?? []) as never, system: p.system ?? null }, null);
      run('UPDATE pages SET share_image = ?, noindex = ? WHERE id = ?', p.shareImage ?? '', p.noindex ? 1 : 0, page.id);
    }
    for (const n of news) saveNews(null, { ...coerce(newsFields, n, kinds), slug: n.slug ?? '' }, null);
  });
  invalidate();

  if (!copyIcons()) {
    const theme = getDoc('theme') as Theme;
    const source = theme.favicon || theme.logo;
    if (source) await generateIcons(source, paletteFor(theme, theme.defaultMode).bg).catch((err) => log(`[seed] Icons: ${err}`));
  }
  log('[seed] Fertig.');
}
