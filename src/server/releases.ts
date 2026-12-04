/**
 * Geplante Stände: vorbereitete Fassungen von Seiten, „Spielzeit & Termine“ und „Menü & Fußzeile“,
 * die gemeinsam live gehen – von Hand oder automatisch zu einem festgelegten Zeitpunkt
 * (z. B. nach der letzten Vorstellung „Danke“, später die neue Spielzeit).
 *
 * Beim Live-Schalten wird alles in einem Schritt übernommen. Vorher wird automatisch ein Stand
 * „Zurück zu vorher“ mit den bisherigen Inhalten angelegt, damit sich der Wechsel rückgängig machen lässt.
 */
import type { Block } from '../lib/blocks';
import { docMeta } from '../lib/docs';
import type { Obj } from '../lib/fields';
import type { Docs } from '../lib/types';
import { isRestoring } from './backup';
import { all, audit, get, now, run, tx } from './db';
import type { StandView } from './render';
import { ConflictError, contentVersion, docUpdatedAt, getDoc, getPageById, invalidate, mediaKinds, writeDoc } from './store';
import { coerce, normalizeBlocks, validate, ValidationError, type FieldError } from './validate';

/** Einstellungen, die ein Stand enthalten kann */
export const STAND_DOCS = ['season', 'navigation'] as const;
export type StandDocKey = (typeof STAND_DOCS)[number];
export const isStandDoc = (k: string): k is StandDocKey => (STAND_DOCS as readonly string[]).includes(k);

export class ReleaseError extends Error {}

/** Cookie für die Vorschau eines Stands auf der ganzen Website */
export const STAND_COOKIE = 'cms_stand';

type ReleaseRow = {
  id: number;
  name: string;
  note: string;
  status: 'draft' | 'published' | 'failed';
  scheduled_at: string | null;
  published_at: string | null;
  error: string;
  auto: number;
  created_at: string;
  updated_at: string;
};

export type ReleasePageInfo = { pageId: number; title: string; slug: string; hidden: boolean; rev: number; outdated: boolean };
export type ReleaseDocInfo = { key: StandDocKey; title: string; rev: number; outdated: boolean };

export type Release = {
  id: number;
  name: string;
  note: string;
  status: 'draft' | 'published' | 'failed';
  scheduledAt: string | null;
  publishedAt: string | null;
  error: string;
  /** automatisch angelegt („Zurück zu vorher“) */
  auto: boolean;
  createdAt: string;
  updatedAt: string;
  pages: ReleasePageInfo[];
  docs: ReleaseDocInfo[];
};

function releaseFromRow(r: ReleaseRow): Release {
  const pages = all<{ page_id: number; rev: number; base_published_at: string | null }>(
    'SELECT page_id, rev, base_published_at FROM release_pages WHERE release_id = ? ORDER BY page_id',
    r.id,
  ).flatMap((p) => {
    const page = getPageById(p.page_id);
    if (!page) return [];
    return [{ pageId: page.id, title: page.title, slug: page.slug, hidden: page.status === 'hidden', rev: p.rev, outdated: (page.publishedAt ?? null) !== p.base_published_at }];
  });
  const docs = all<{ key: string; rev: number; base_updated_at: string | null }>('SELECT key, rev, base_updated_at FROM release_docs WHERE release_id = ? ORDER BY key DESC', r.id).flatMap((d) =>
    isStandDoc(d.key) ? [{ key: d.key, title: docMeta[d.key].title, rev: d.rev, outdated: docUpdatedAt(d.key) !== d.base_updated_at }] : [],
  );
  return {
    id: r.id,
    name: r.name,
    note: r.note,
    status: r.status,
    scheduledAt: r.scheduled_at,
    publishedAt: r.published_at,
    error: r.error,
    auto: r.auto === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    pages,
    docs,
  };
}

/** Geplante zuerst (nach Zeitpunkt), dann Entwürfe, dann bereits live geschaltete (neueste zuerst) */
export function listReleases(): Release[] {
  return all<ReleaseRow>(
    `SELECT * FROM releases ORDER BY
       CASE WHEN status = 'published' THEN 2 WHEN scheduled_at IS NULL THEN 1 ELSE 0 END,
       scheduled_at, COALESCE(published_at, '') DESC, id DESC`,
  ).map(releaseFromRow);
}

/** Geplante Stände zur Auswahl in einem Editor – und ob die Seite bzw. Einstellung schon darin ist */
export function standOptions(target: { pageId: number } | { key: StandDocKey }) {
  return listReleases()
    .filter((r) => r.status !== 'published' && !r.auto)
    .sort((a, b) => (a.scheduledAt ?? '9999').localeCompare(b.scheduledAt ?? '9999') || a.id - b.id)
    .map((r) => ({
      id: r.id,
      name: r.name,
      scheduledAt: r.scheduledAt,
      status: r.status as 'draft' | 'failed',
      included: 'pageId' in target ? r.pages.some((p) => p.pageId === target.pageId) : r.docs.some((d) => d.key === target.key),
    }));
}

export function getRelease(id: number): Release | undefined {
  const row = get<ReleaseRow>('SELECT * FROM releases WHERE id = ?', id);
  return row ? releaseFromRow(row) : undefined;
}

function editable(id: number): Release {
  const r = getRelease(id);
  if (!r) throw new ReleaseError('Stand nicht gefunden.');
  if (r.status === 'published') throw new ReleaseError('Dieser Stand ist bereits live geschaltet und kann nicht mehr geändert werden. Lege bei Bedarf eine Kopie an.');
  return r;
}

const touch = (id: number) => run('UPDATE releases SET updated_at = ? WHERE id = ?', now(), id);

const cleanName = (s: unknown) =>
  String(s ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 80);

export function createRelease(input: { name: unknown; note?: unknown }, userId: number | null, auto = false): Release {
  const name = cleanName(input.name);
  if (!name) throw new ReleaseError('Bitte gib dem Stand einen Namen.');
  const ts = now();
  const res = run('INSERT INTO releases (name, note, auto, created_at, updated_at, created_by) VALUES (?, ?, ?, ?, ?, ?)', name, cleanName(input.note), auto ? 1 : 0, ts, ts, userId);
  const id = Number(res.lastInsertRowid);
  if (!auto) audit(userId, 'release.create', name);
  return getRelease(id)!;
}

/** Name, Notiz und Zeitpunkt ändern. Ein Zeitpunkt wird nur angenommen, wenn alle Inhalte gültig sind. */
export function updateRelease(id: number, input: { name: unknown; note?: unknown; scheduledAt?: unknown }, userId: number | null): Release {
  const r = editable(id);
  const name = cleanName(input.name);
  if (!name) throw new ReleaseError('Bitte gib dem Stand einen Namen.');
  let scheduledAt: string | null = null;
  if (input.scheduledAt) {
    const t = Date.parse(String(input.scheduledAt));
    if (Number.isNaN(t)) throw new ReleaseError('Der Zeitpunkt ist ungültig.');
    if (t < Date.now() - 60_000) throw new ReleaseError('Der Zeitpunkt liegt in der Vergangenheit. Zum sofortigen Wechsel nimm „Jetzt live schalten“.');
    if (!r.pages.length && !r.docs.length) throw new ReleaseError('Der Stand enthält noch nichts. Füge zuerst Seiten oder Einstellungen hinzu.');
    const errors = checkRelease(id);
    if (errors.length) throw new ValidationError(errors);
    scheduledAt = new Date(t).toISOString();
  }
  run("UPDATE releases SET name = ?, note = ?, scheduled_at = ?, status = 'draft', error = '', updated_at = ? WHERE id = ?", name, cleanName(input.note), scheduledAt, now(), id);
  invalidate();
  audit(userId, scheduledAt ? 'release.schedule' : 'release.save', `${name}${scheduledAt ? ` @ ${scheduledAt}` : ''}`);
  return getRelease(id)!;
}

export function deleteRelease(id: number, userId: number | null) {
  const r = getRelease(id);
  if (!r) return;
  run('DELETE FROM releases WHERE id = ?', id);
  invalidate();
  audit(userId, 'release.delete', r.name);
}

/** Kopie mit allen Inhalten (z. B. um einen live geschalteten Stand im nächsten Jahr wiederzuverwenden) */
export function duplicateRelease(id: number, userId: number | null): Release {
  const r = getRelease(id);
  if (!r) throw new ReleaseError('Stand nicht gefunden.');
  const copy = createRelease({ name: `${r.name} (Kopie)`.slice(0, 80), note: r.note }, userId);
  tx(() => {
    run('INSERT INTO release_pages (release_id, page_id, blocks, rev, base_published_at) SELECT ?, page_id, blocks, 0, base_published_at FROM release_pages WHERE release_id = ?', copy.id, id);
    run('INSERT INTO release_docs (release_id, key, value, rev, base_updated_at) SELECT ?, key, value, 0, base_updated_at FROM release_docs WHERE release_id = ?', copy.id, id);
  });
  invalidate();
  return getRelease(copy.id)!;
}

/* ---------- Inhalte eines Stands ---------- */

/** Seite aufnehmen bzw. neu übernehmen: aus der veröffentlichten Fassung oder dem aktuellen Entwurf */
export function addReleasePage(id: number, pageId: number, from: 'live' | 'draft' = 'live') {
  editable(id);
  const page = getPageById(pageId);
  if (!page) throw new ReleaseError('Seite nicht gefunden.');
  const blocks = from === 'draft' && page.draft ? page.draft : page.blocks;
  run(
    `INSERT INTO release_pages (release_id, page_id, blocks, rev, base_published_at) VALUES (?, ?, ?, 0, ?)
     ON CONFLICT(release_id, page_id) DO UPDATE SET blocks = excluded.blocks, rev = release_pages.rev + 1, base_published_at = excluded.base_published_at`,
    id,
    pageId,
    JSON.stringify(blocks),
    page.publishedAt,
  );
  touch(id);
  invalidate();
}

export function removeReleasePage(id: number, pageId: number) {
  editable(id);
  run('DELETE FROM release_pages WHERE release_id = ? AND page_id = ?', id, pageId);
  touch(id);
  invalidate();
}

export function getReleasePage(id: number, pageId: number): { blocks: Block[]; rev: number } | undefined {
  const row = get<{ blocks: string; rev: number }>('SELECT blocks, rev FROM release_pages WHERE release_id = ? AND page_id = ?', id, pageId);
  return row ? { blocks: JSON.parse(row.blocks) as Block[], rev: row.rev } : undefined;
}

/** Zwischenspeichern aus dem Seiten-Editor (wie beim Entwurf: unvollständige Angaben sind erlaubt) */
export function saveReleasePage(id: number, pageId: number, blocks: unknown, baseRev: number): { draftRev: number } {
  editable(id);
  const current = getReleasePage(id, pageId);
  if (!current) throw new ReleaseError('Die Seite gehört nicht (mehr) zu diesem Stand.');
  if (current.rev !== baseRev) throw new ConflictError();
  const normalized = normalizeBlocks(blocks, mediaKinds(), false);
  run('UPDATE release_pages SET blocks = ?, rev = rev + 1 WHERE release_id = ? AND page_id = ?', JSON.stringify(normalized), id, pageId);
  touch(id);
  invalidate();
  return { draftRev: current.rev + 1 };
}

export function addReleaseDoc(id: number, key: StandDocKey) {
  editable(id);
  run(
    `INSERT INTO release_docs (release_id, key, value, rev, base_updated_at) VALUES (?, ?, ?, 0, ?)
     ON CONFLICT(release_id, key) DO UPDATE SET value = excluded.value, rev = release_docs.rev + 1, base_updated_at = excluded.base_updated_at`,
    id,
    key,
    JSON.stringify(getDoc(key)),
    docUpdatedAt(key),
  );
  touch(id);
  invalidate();
}

export function removeReleaseDoc(id: number, key: StandDocKey) {
  editable(id);
  run('DELETE FROM release_docs WHERE release_id = ? AND key = ?', id, key);
  touch(id);
  invalidate();
}

export function getReleaseDoc(id: number, key: StandDocKey): { value: Obj; rev: number } | undefined {
  const row = get<{ value: string; rev: number }>('SELECT value, rev FROM release_docs WHERE release_id = ? AND key = ?', id, key);
  if (!row) return undefined;
  return { value: coerce(docMeta[key].fields, JSON.parse(row.value), mediaKinds()), rev: row.rev };
}

export function saveReleaseDoc(id: number, key: StandDocKey, input: unknown, baseRev: number | null): { value: Obj; rev: number } {
  editable(id);
  const current = getReleaseDoc(id, key);
  if (!current) throw new ReleaseError('Diese Einstellung gehört nicht (mehr) zu diesem Stand.');
  if (baseRev !== null && current.rev !== baseRev) throw new ConflictError();
  const value = validate(docMeta[key].fields, input, mediaKinds(), current.value);
  run('UPDATE release_docs SET value = ?, rev = rev + 1 WHERE release_id = ? AND key = ?', JSON.stringify(value), id, key);
  touch(id);
  invalidate();
  return { value, rev: current.rev + 1 };
}

/* ---------- Prüfen und live schalten ---------- */

type Prepared = { pages: { id: number; blocks: Block[] }[]; docs: { key: StandDocKey; value: Obj }[]; errors: FieldError[] };

function prepare(id: number): Prepared {
  const out: Prepared = { pages: [], docs: [], errors: [] };
  const kinds = mediaKinds();
  for (const row of all<{ page_id: number; blocks: string }>('SELECT page_id, blocks FROM release_pages WHERE release_id = ?', id)) {
    const page = getPageById(row.page_id);
    if (!page) continue;
    try {
      out.pages.push({ id: page.id, blocks: normalizeBlocks(JSON.parse(row.blocks), kinds, true) });
    } catch (err) {
      if (!(err instanceof ValidationError)) throw err;
      out.errors.push(...err.errors.map((e) => ({ ...e, path: `page:${page.id}:${e.path}`, label: `Seite „${page.title}“ › ${e.label}` })));
    }
  }
  for (const row of all<{ key: string; value: string }>('SELECT key, value FROM release_docs WHERE release_id = ?', id)) {
    if (!isStandDoc(row.key)) continue;
    const key = row.key;
    try {
      out.docs.push({ key, value: validate(docMeta[key].fields, JSON.parse(row.value), kinds) });
    } catch (err) {
      if (!(err instanceof ValidationError)) throw err;
      out.errors.push(...err.errors.map((e) => ({ ...e, path: `doc:${key}:${e.path}`, label: `${docMeta[key].title} › ${e.label}` })));
    }
  }
  return out;
}

/** Alle Fehler, die das Live-Schalten verhindern würden */
export function checkRelease(id: number): FieldError[] {
  return prepare(id).errors;
}

const formatBerlin = (iso: string) =>
  new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' }).format(new Date(iso));

/**
 * Schaltet einen Stand live. Bei ungültigen Inhalten passiert nichts, der Stand wird als „fehlgeschlagen“ markiert.
 * Gibt den automatisch angelegten Stand „Zurück zu vorher“ zurück.
 */
export function publishRelease(id: number, userId: number | null): { release: Release; undo: Release } {
  const r = editable(id);
  if (!r.pages.length && !r.docs.length) throw new ReleaseError('Der Stand enthält noch nichts.');
  const prepared = prepare(id);
  if (prepared.errors.length) {
    const message = `${prepared.errors.length} Angabe${prepared.errors.length === 1 ? '' : 'n'} ungültig: ${prepared.errors
      .slice(0, 3)
      .map((e) => `${e.label} ${e.message}`)
      .join('; ')}${prepared.errors.length > 3 ? ' …' : ''}`;
    run("UPDATE releases SET status = 'failed', error = ?, updated_at = ? WHERE id = ?", message, now(), id);
    invalidate();
    throw new ValidationError(prepared.errors);
  }

  const ts = now();
  let undoId = 0;
  tx(() => {
    // Bisherigen Stand sichern, damit sich der Wechsel rückgängig machen lässt
    const undo = createRelease({ name: `Zurück zu vorher (vor „${r.name}“)`.slice(0, 80), note: `Automatisch angelegt am ${formatBerlin(ts)}` }, userId, true);
    undoId = undo.id;
    for (const p of prepared.pages) {
      const page = getPageById(p.id)!;
      run('INSERT INTO release_pages (release_id, page_id, blocks, rev, base_published_at) VALUES (?, ?, ?, 0, ?)', undo.id, page.id, JSON.stringify(page.blocks), ts);
      run('INSERT INTO page_revisions (page_id, blocks, created_at, user_id) VALUES (?, ?, ?, ?)', page.id, JSON.stringify(page.blocks), ts, userId);
      // Ein offener Entwurf passt nicht mehr zur neuen Fassung – er bleibt unter „Versionen“ erhalten
      if (page.draft && JSON.stringify(page.draft) !== JSON.stringify(page.blocks)) {
        run('INSERT INTO page_revisions (page_id, blocks, created_at, user_id) VALUES (?, ?, ?, ?)', page.id, JSON.stringify(page.draft), ts, userId);
      }
      run('DELETE FROM page_revisions WHERE page_id = ? AND id NOT IN (SELECT id FROM page_revisions WHERE page_id = ? ORDER BY id DESC LIMIT 25)', page.id, page.id);
      run(
        "UPDATE pages SET blocks = ?, draft = NULL, draft_rev = draft_rev + 1, status = 'published', updated_at = ?, published_at = ? WHERE id = ?",
        JSON.stringify(p.blocks),
        ts,
        ts,
        page.id,
      );
    }
    for (const d of prepared.docs) {
      run('INSERT INTO release_docs (release_id, key, value, rev, base_updated_at) VALUES (?, ?, ?, 0, ?)', undo.id, d.key, JSON.stringify(getDoc(d.key)), ts);
      writeDoc(d.key, d.value, userId);
    }
    run("UPDATE releases SET status = 'published', published_at = ?, error = '', updated_at = ? WHERE id = ?", ts, ts, id);
    // Der Rückweg zeigt auf den neuen Stand als Grundlage
    run('UPDATE release_docs SET base_updated_at = (SELECT updated_at FROM docs WHERE docs.key = release_docs.key) WHERE release_id = ?', undo.id);
  });
  invalidate();
  audit(userId, 'release.publish', r.name);
  return { release: getRelease(id)!, undo: getRelease(undoId)! };
}

/* ---------- Vorschau ---------- */

let viewCache: { version: number; views: Map<number, StandView | null> } = { version: 0, views: new Map() };

/** Inhalte eines Stands für die Vorschau der Website */
export function standView(id: number): StandView | undefined {
  const version = contentVersion();
  if (viewCache.version !== version) viewCache = { version, views: new Map() };
  if (viewCache.views.has(id)) return viewCache.views.get(id) ?? undefined;
  const r = getRelease(id);
  let view: StandView | null = null;
  if (r && r.status !== 'published') {
    const kinds = mediaKinds();
    const pages = new Map<number, Block[]>();
    for (const row of all<{ page_id: number; blocks: string }>('SELECT page_id, blocks FROM release_pages WHERE release_id = ?', id)) {
      pages.set(row.page_id, normalizeBlocks(JSON.parse(row.blocks), kinds, false));
    }
    const doc = <K extends StandDocKey>(key: K) => {
      const d = getReleaseDoc(id, key);
      return d ? (d.value as unknown as Docs[K]) : undefined;
    };
    view = { id, name: r.name, scheduledAt: r.scheduledAt, season: doc('season'), navigation: doc('navigation'), pages };
  }
  viewCache.views.set(id, view);
  return view ?? undefined;
}

/* ---------- Automatischer Wechsel ---------- */

let timer: NodeJS.Timeout | undefined;

/** Fällige Stände der Reihe nach live schalten (auch solche, die fällig wurden, während der Server aus war) */
export function runDueReleases(at = new Date()): number {
  if (isRestoring()) return 0;
  const due = all<{ id: number; name: string }>(
    "SELECT id, name FROM releases WHERE status = 'draft' AND scheduled_at IS NOT NULL AND scheduled_at <= ? ORDER BY scheduled_at, id",
    at.toISOString(),
  );
  let done = 0;
  for (const d of due) {
    try {
      publishRelease(d.id, null);
      done += 1;
      console.log(`[stände] „${d.name}“ ist jetzt live.`);
    } catch (err) {
      console.error(`[stände] „${d.name}“ konnte nicht live geschaltet werden:`, err instanceof Error ? err.message : err);
      if (!(err instanceof ValidationError)) {
        run("UPDATE releases SET status = 'failed', error = ?, updated_at = ? WHERE id = ?", err instanceof Error ? err.message.slice(0, 500) : 'Unbekannter Fehler', now(), d.id);
        invalidate();
      }
    }
  }
  return done;
}

export function startReleaseScheduler() {
  if (timer) return;
  const tick = () => {
    try {
      runDueReleases();
    } catch (err) {
      console.error('[stände]', err);
    }
  };
  timer = setInterval(tick, 15_000);
  timer.unref();
  tick();
}
