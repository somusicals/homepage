/**
 * Zugriff auf Inhalte mit Zwischenspeicher im Arbeitsspeicher.
 * Jede Änderung erhöht die Version und leert den Zwischenspeicher.
 */
import type { Block } from '../lib/blocks';
import { docMeta, type DocKey } from '../lib/docs';
import { defaultsFor, type Obj } from '../lib/fields';
import { defaultTheme } from '../lib/theme';
import type { Docs, Media, MediaVariant, News, Page } from '../lib/types';
import { config } from './config';
import { all, audit, get, getDb, now, run, tx } from './db';
import { coerce, normalizeBlocks, slugify, validate, type MediaKinds } from './validate';

let version = Date.now();
const cache = new Map<string, unknown>();

export function contentVersion(): number {
  return version;
}

export function invalidate() {
  version = Math.max(Date.now(), version + 1);
  cache.clear();
}

function cached<T>(key: string, load: () => T): T {
  if (cache.has(key)) return cache.get(key) as T;
  const value = load();
  cache.set(key, value);
  return value;
}

/* ---------- Medien ---------- */

type MediaRow = {
  id: string;
  kind: 'image' | 'file';
  rev: number;
  filename: string;
  mime: string;
  bytes: number;
  width: number | null;
  height: number | null;
  alt: string;
  credit: string;
  focal_x: number;
  focal_y: number;
  tags: string;
  variants: string;
  original: string;
  created_at: string;
  updated_at: string;
};

export function mediaFromRow(r: MediaRow): Media {
  return {
    id: r.id,
    kind: r.kind,
    rev: r.rev,
    filename: r.filename,
    mime: r.mime,
    bytes: r.bytes,
    width: r.width,
    height: r.height,
    alt: r.alt,
    credit: r.credit,
    focalX: r.focal_x,
    focalY: r.focal_y,
    tags: JSON.parse(r.tags || '[]') as string[],
    variants: JSON.parse(r.variants) as MediaVariant[],
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function mediaMap(): Map<string, Media> {
  return cached('media', () => new Map(all<MediaRow>('SELECT * FROM media').map((r) => [r.id, mediaFromRow(r)])));
}

export function mediaKinds(): MediaKinds {
  return cached('mediaKinds', () => new Map([...mediaMap().values()].map((m) => [m.id, m.kind])));
}

export function getMedia(id: string | undefined | null): Media | undefined {
  return id ? mediaMap().get(id) : undefined;
}

export function getMediaRow(id: string): MediaRow | undefined {
  return get<MediaRow>('SELECT * FROM media WHERE id = ?', id);
}

/* ---------- Einstellungs-Dokumente ---------- */

const docFallbacks: Partial<Record<DocKey, Obj>> = {
  theme: defaultTheme as unknown as Obj,
};

export function getDoc<K extends DocKey>(key: K): Docs[K] {
  return cached(`doc:${key}`, () => {
    const row = get<{ value: string }>('SELECT value FROM docs WHERE key = ?', key);
    const raw = row ? (JSON.parse(row.value) as Obj) : {};
    const fields = docMeta[key].fields;
    const fallback = docFallbacks[key] ?? defaultsFor(fields);
    return coerce(fields, raw, mediaKinds(), { ...fallback, ...raw }) as unknown as Docs[K];
  });
}

/** Speichert ein Dokument nach strenger Prüfung und gibt den gespeicherten Wert zurück. */
export function saveDoc<K extends DocKey>(key: K, input: unknown, userId: number | null): Docs[K] {
  const fields = docMeta[key].fields;
  const previous = getDoc(key) as unknown as Obj;
  const value = validate(fields, input, mediaKinds(), previous);
  writeDoc(key, value, userId);
  audit(userId, 'doc.save', key);
  return getDoc(key);
}

export function writeDoc(key: DocKey, value: unknown, userId: number | null) {
  run(
    `INSERT INTO docs (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    key,
    JSON.stringify(value),
    now(),
    userId,
  );
  invalidate();
}

/**
 * Ältere Datenbanken hatten Beschreibung und Vorschaubild in den Vereinsdaten.
 * Beim ersten Start mit SEO-Einstellungen werden sie einmalig übernommen.
 */
export function ensureSeoDoc() {
  if (get<{ key: string }>("SELECT key FROM docs WHERE key = 'seo'")) return;
  const raw = get<{ value: string }>("SELECT value FROM docs WHERE key = 'site'");
  const club = raw ? ((JSON.parse(raw.value) as { club?: { description?: unknown; shareImage?: unknown } }).club ?? {}) : {};
  const base = defaultsFor(docMeta.seo.fields);
  const value = coerce(docMeta.seo.fields, { ...base, defaults: { description: String(club.description ?? ''), shareImage: String(club.shareImage ?? '') } }, mediaKinds(), base);
  writeDoc('seo', value, null);
}

export function docUpdatedAt(key: DocKey): string | null {
  return get<{ updated_at: string }>('SELECT updated_at FROM docs WHERE key = ?', key)?.updated_at ?? null;
}

export function shopUrl(): string {
  return (getDoc('site').links.shopUrl || config.shopUrlDefault).replace(/\/+$/, '');
}

/* ---------- Seiten ---------- */

type PageRow = {
  id: number;
  slug: string;
  title: string;
  seo_title: string;
  description: string;
  share_image: string;
  noindex: number;
  blocks: string;
  draft: string | null;
  draft_rev: number;
  status: 'published' | 'hidden';
  system: string | null;
  sort: number;
  created_at: string;
  updated_at: string;
  published_at: string | null;
};

function pageFromRow(r: PageRow): Page {
  return {
    id: r.id,
    slug: r.slug,
    title: r.title,
    seoTitle: r.seo_title,
    description: r.description,
    shareImage: r.share_image,
    noindex: r.noindex === 1,
    blocks: JSON.parse(r.blocks) as Block[],
    draft: r.draft ? (JSON.parse(r.draft) as Block[]) : null,
    draftRev: r.draft_rev,
    status: r.status,
    system: r.system,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    publishedAt: r.published_at,
  };
}

export function listPages(): Page[] {
  return cached('pages', () =>
    all<PageRow>("SELECT * FROM pages ORDER BY CASE WHEN slug = '' THEN 0 ELSE 1 END, sort, title").map(pageFromRow),
  );
}

export function getPageBySlug(slug: string): Page | undefined {
  return listPages().find((p) => p.slug === slug);
}

export function getPageById(id: number): Page | undefined {
  return listPages().find((p) => p.id === id);
}

/** Reservierte Adressen, die keine Seite haben darf */
const RESERVED = /^(admin|api|medien|_astro|aktuelles\/.+|theme\.css|robots\.txt|sitemap\.xml|healthz|favicon\.ico|site\.webmanifest|termine\.ics|icon-.*|apple-touch-icon.*)$/;

export function checkSlug(slug: string, exceptId?: number): string | null {
  if (slug && RESERVED.test(slug)) return 'Diese Adresse ist für das System reserviert.';
  const existing = listPages().find((p) => p.slug === slug && p.id !== exceptId);
  if (existing) return `Die Adresse wird schon von der Seite „${existing.title}“ verwendet.`;
  return null;
}

export function createPage(
  input: { title: string; slug: string; blocks?: Block[]; system?: string | null; description?: string; status?: 'published' | 'hidden' },
  userId: number | null,
): Page {
  const ts = now();
  const blocks = normalizeBlocks(input.blocks ?? [], mediaKinds(), false);
  const res = run(
    `INSERT INTO pages (slug, title, description, blocks, system, status, created_at, updated_at, published_at, sort)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM pages))`,
    input.slug,
    input.title,
    input.description ?? '',
    JSON.stringify(blocks),
    input.system ?? null,
    input.status ?? 'published',
    ts,
    ts,
    ts,
  );
  invalidate();
  audit(userId, 'page.create', input.slug || '/');
  return getPageById(Number(res.lastInsertRowid))!;
}

export function updatePageMeta(id: number, meta: { title: string; slug: string; seoTitle: string; description: string; shareImage: string; noindex: boolean; status: 'published' | 'hidden' }, userId: number | null) {
  const page = getPageById(id);
  if (!page) throw new Error('Seite nicht gefunden');
  tx(() => {
    run(
      'UPDATE pages SET title = ?, slug = ?, seo_title = ?, description = ?, share_image = ?, noindex = ?, status = ?, updated_at = ? WHERE id = ?',
      meta.title,
      meta.slug,
      meta.seoTitle,
      meta.description,
      meta.shareImage,
      meta.noindex ? 1 : 0,
      meta.status,
      now(),
      id,
    );
    // Alte Adresse automatisch weiterleiten
    if (page.slug !== meta.slug && page.slug !== '' && page.status === 'published') {
      const redirects = getDoc('redirects');
      const from = `/${page.slug}`;
      const items = redirects.items.filter((r) => r.from.toLowerCase() !== from && r.from.toLowerCase() !== `/${meta.slug}`);
      items.push({ from, to: `/${meta.slug}` });
      writeDoc('redirects', { items }, userId);
    }
  });
  invalidate();
  audit(userId, 'page.meta', meta.slug || '/');
}

export function savePageDraft(id: number, blocks: unknown, baseRev: number, userId: number | null): { draftRev: number } {
  const page = getPageById(id);
  if (!page) throw new Error('Seite nicht gefunden');
  if (baseRev !== page.draftRev) throw new ConflictError();
  const normalized = normalizeBlocks(blocks, mediaKinds(), false);
  const rev = page.draftRev + 1;
  run('UPDATE pages SET draft = ?, draft_rev = ?, updated_at = ? WHERE id = ?', JSON.stringify(normalized), rev, now(), id);
  invalidate();
  void userId;
  return { draftRev: rev };
}

export function publishPage(id: number, userId: number | null): Page {
  const page = getPageById(id);
  if (!page) throw new Error('Seite nicht gefunden');
  const source = page.draft ?? page.blocks;
  const blocks = normalizeBlocks(source, mediaKinds(), true);
  const ts = now();
  tx(() => {
    run('INSERT INTO page_revisions (page_id, blocks, created_at, user_id) VALUES (?, ?, ?, ?)', id, JSON.stringify(page.blocks), ts, userId);
    run('DELETE FROM page_revisions WHERE page_id = ? AND id NOT IN (SELECT id FROM page_revisions WHERE page_id = ? ORDER BY id DESC LIMIT 25)', id, id);
    run(
      "UPDATE pages SET blocks = ?, draft = NULL, draft_rev = draft_rev + 1, status = 'published', updated_at = ?, published_at = ? WHERE id = ?",
      JSON.stringify(blocks),
      ts,
      ts,
      id,
    );
  });
  invalidate();
  audit(userId, 'page.publish', page.slug || '/');
  return getPageById(id)!;
}

export function discardDraft(id: number, userId: number | null) {
  run('UPDATE pages SET draft = NULL, draft_rev = draft_rev + 1, updated_at = ? WHERE id = ?', now(), id);
  invalidate();
  audit(userId, 'page.discard', String(id));
}

export function deletePage(id: number, userId: number | null) {
  const page = getPageById(id);
  if (!page) return;
  if (page.system) throw new Error('Diese Seite wird vom System benötigt und kann nicht gelöscht werden.');
  run('DELETE FROM pages WHERE id = ?', id);
  invalidate();
  audit(userId, 'page.delete', page.slug);
}

export function listRevisions(pageId: number) {
  return all<{ id: number; created_at: string; user_id: number | null; name: string | null }>(
    'SELECT r.id, r.created_at, r.user_id, u.name FROM page_revisions r LEFT JOIN users u ON u.id = r.user_id WHERE r.page_id = ? ORDER BY r.id DESC',
    pageId,
  );
}

export function getRevision(pageId: number, revisionId: number): Block[] | undefined {
  const row = get<{ blocks: string }>('SELECT blocks FROM page_revisions WHERE id = ? AND page_id = ?', revisionId, pageId);
  return row ? (JSON.parse(row.blocks) as Block[]) : undefined;
}

export function reorderPages(ids: number[]) {
  tx(() => ids.forEach((id, i) => run('UPDATE pages SET sort = ? WHERE id = ?', i + 1, id)));
  invalidate();
}

export class ConflictError extends Error {
  constructor() {
    super('Die Seite wurde inzwischen an anderer Stelle geändert. Bitte neu laden.');
  }
}

/* ---------- Neuigkeiten ---------- */

type NewsRow = {
  id: number;
  slug: string;
  title: string;
  date: string;
  teaser: string;
  image: string;
  image_alt: string;
  body: string;
  cta_label: string;
  cta_href: string;
  seo_title: string;
  seo_description: string;
  published: number;
  publish_at: string;
  video: string;
  video_placement: string;
  created_at: string;
  updated_at: string;
};

function parseVideo(raw: string): News['video'] {
  try {
    const v = JSON.parse(raw || '{}') as Partial<News['video']>;
    return { url: String(v.url ?? ''), poster: String(v.poster ?? ''), title: String(v.title ?? '') };
  } catch {
    return { url: '', poster: '', title: '' };
  }
}

const newsFromRow = (r: NewsRow): News => ({
  id: r.id,
  slug: r.slug,
  title: r.title,
  date: r.date,
  teaser: r.teaser,
  image: r.image,
  imageAlt: r.image_alt,
  body: r.body,
  ctaLabel: r.cta_label,
  ctaHref: r.cta_href,
  seoTitle: r.seo_title,
  seoDescription: r.seo_description,
  published: r.published === 1,
  publishAt: r.publish_at,
  video: parseVideo(r.video),
  videoPlacement: r.video_placement === 'below-image' || r.video_placement === 'below-text' ? r.video_placement : 'replace',
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/** Für Besucher sichtbar: veröffentlicht und (falls geplant) der Zeitpunkt ist erreicht */
export function isNewsLive(n: News, at = Date.now()): boolean {
  if (!n.published) return false;
  const when = n.publishAt ? Date.parse(n.publishAt) : NaN;
  return Number.isNaN(when) || when <= at;
}

export function listNews(includeDrafts = false): News[] {
  const list = cached('news', () => all<NewsRow>('SELECT * FROM news ORDER BY date DESC, id DESC').map(newsFromRow));
  if (includeDrafts) return list;
  const at = Date.now();
  return list.filter((n) => isNewsLive(n, at));
}

export function getNewsBySlug(slug: string) {
  return listNews(true).find((n) => n.slug === slug);
}

export function getNewsById(id: number) {
  return listNews(true).find((n) => n.id === id);
}

export function uniqueNewsSlug(base: string, exceptId?: number): string {
  const root = slugify(base).replace(/\//g, '-') || 'beitrag';
  let slug = root;
  for (let i = 2; listNews(true).some((n) => n.slug === slug && n.id !== exceptId); i++) slug = `${root}-${i}`;
  return slug;
}

export function saveNews(id: number | null, value: Obj, userId: number | null): News {
  const ts = now();
  const slug = uniqueNewsSlug(String(value.slug || value.title), id ?? undefined);
  const params = [
    slug,
    String(value.title),
    String(value.date),
    String(value.teaser),
    String(value.image),
    String(value.imageAlt),
    String(value.body),
    String(value.ctaLabel),
    String(value.ctaHref),
    String(value.seoTitle ?? ''),
    String(value.seoDescription ?? ''),
    value.published ? 1 : 0,
    value.published ? String(value.publishAt ?? '') : '',
    JSON.stringify(value.video ?? {}),
    String(value.videoPlacement ?? 'replace'),
  ] as const;
  let newId = id;
  if (id) {
    run(
      `UPDATE news SET slug = ?, title = ?, date = ?, teaser = ?, image = ?, image_alt = ?, body = ?, cta_label = ?, cta_href = ?, seo_title = ?, seo_description = ?, published = ?, publish_at = ?, video = ?, video_placement = ?, updated_at = ? WHERE id = ?`,
      ...params,
      ts,
      id,
    );
  } else {
    const res = run(
      `INSERT INTO news (slug, title, date, teaser, image, image_alt, body, cta_label, cta_href, seo_title, seo_description, published, publish_at, video, video_placement, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ...params,
      ts,
      ts,
    );
    newId = Number(res.lastInsertRowid);
  }
  invalidate();
  audit(userId, id ? 'news.save' : 'news.create', slug);
  return getNewsById(newId!)!;
}

export function deleteNews(id: number, userId: number | null) {
  const n = getNewsById(id);
  run('DELETE FROM news WHERE id = ?', id);
  invalidate();
  audit(userId, 'news.delete', n?.slug ?? String(id));
}

/* ---------- Verwendung von Medien ---------- */

/** Alle Stellen, an denen Dateien verwendet werden können (Bezeichnung + Inhalt als Text) */
function usageSources(): { label: string; text: string }[] {
  return cached('usageSources', () => {
    const out: { label: string; text: string }[] = [];
    for (const p of listPages()) out.push({ label: `Seite „${p.title}“`, text: JSON.stringify([p.blocks, p.draft, p.shareImage]) });
    for (const n of listNews(true)) out.push({ label: `Beitrag „${n.title}“`, text: JSON.stringify([n.image, n.ctaHref, n.body, n.video.poster]) });
    for (const key of Object.keys(docMeta) as DocKey[]) {
      const row = get<{ value: string }>('SELECT value FROM docs WHERE key = ?', key);
      if (row) out.push({ label: docMeta[key].title, text: row.value });
    }
    // Inhalte geplanter Stände (noch nicht live)
    const rows = all<{ name: string; text: string }>(
      `SELECT r.name, rp.blocks AS text FROM release_pages rp JOIN releases r ON r.id = rp.release_id WHERE r.status != 'published'
       UNION ALL SELECT r.name, rd.value AS text FROM release_docs rd JOIN releases r ON r.id = rd.release_id WHERE r.status != 'published'`,
    );
    for (const r of rows) out.push({ label: `Geplanter Stand „${r.name}“`, text: r.text });
    return out;
  });
}

/** Wo wird eine Datei verwendet? (für Löschwarnungen) */
export function mediaUsage(id: string): string[] {
  return [...new Set(usageSources().filter((s) => s.text.includes(id)).map((s) => s.label))];
}

/** IDs aller Dateien, die irgendwo verwendet werden (Filter „Unbenutzt“ in der Mediathek) */
export function usedMediaIds(): Set<string> {
  return cached('usedMedia', () => {
    const text = usageSources()
      .map((s) => s.text)
      .join('\n');
    const used = new Set<string>();
    for (const id of mediaMap().keys()) if (text.includes(id)) used.add(id);
    return used;
  });
}

/* ---------- Schlagwörter der Mediathek ---------- */

/** Bereinigt Schlagwörter: getrimmt, ohne Doppelte (Groß/Klein egal), höchstens 20 mit je 40 Zeichen */
export function cleanTags(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const raw of input) {
    const tag = String(raw ?? '')
      .replace(/[\u0000-\u001f\u007f,]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40);
    if (tag && !out.some((t) => t.toLowerCase() === tag.toLowerCase())) out.push(tag);
  }
  return out.slice(0, 20);
}

/** Alle verwendeten Schlagwörter mit Anzahl, alphabetisch */
export function mediaTags(): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const m of mediaMap().values()) for (const t of m.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => a.tag.localeCompare(b.tag, 'de'));
}

export function setMediaTags(id: string, tags: string[]) {
  run('UPDATE media SET tags = ?, updated_at = ? WHERE id = ?', JSON.stringify(cleanTags(tags)), now(), id);
  invalidate();
}

/** Schlagwörter für mehrere Dateien hinzufügen bzw. entfernen */
export function bulkTagMedia(ids: string[], add: string[], remove: string[], userId: number | null): number {
  const plus = cleanTags(add);
  const minus = new Set(cleanTags(remove).map((t) => t.toLowerCase()));
  let changed = 0;
  tx(() => {
    for (const id of ids) {
      const m = getMedia(id);
      if (!m) continue;
      const next = cleanTags([...m.tags.filter((t) => !minus.has(t.toLowerCase())), ...plus]);
      if (JSON.stringify(next) === JSON.stringify(m.tags)) continue;
      run('UPDATE media SET tags = ?, updated_at = ? WHERE id = ?', JSON.stringify(next), now(), id);
      changed += 1;
    }
  });
  invalidate();
  audit(userId, 'media.tags', `${changed} Dateien`);
  return changed;
}

export function ensureDb() {
  getDb();
}
