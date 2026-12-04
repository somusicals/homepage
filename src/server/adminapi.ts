/**
 * JSON-Schnittstelle des Pflege-Portals (/api/admin/…).
 * Anmeldung und Schutz gegen fremde Seiten prüft die Middleware; hier geht es um Rechte und Inhalte.
 */
import { newBlock, newElement, type Block } from '../lib/blocks';
import { docMeta, isDocKey, newsFields, pageMetaFields } from '../lib/docs';
import type { Obj } from '../lib/fields';
import { paletteFor } from '../lib/theme';
import type { Media, Role, User } from '../lib/types';
import {
  AuthError,
  createToken,
  createUser,
  deleteUser,
  destroyOtherSessions,
  getUser,
  listUsers,
  setPassword,
  updateUser,
  verifyPassword,
} from './auth';
import type { BackupDoc } from '../lib/types';
import {
  appendUpload,
  BackupError,
  backupFile,
  cancelUpload,
  createBackup,
  deleteBackup,
  downloadName,
  externalProblems,
  fetchExternal,
  pushExternal,
  finishUpload,
  listBackups,
  restoreBackup,
  runningTask,
  scheduleState,
  startUpload,
  takeFetchErrors,
  testExternal,
  UPLOAD_CHUNK,
} from './backup';
import { config } from './config';
import { audit, get } from './db';
import { serveFile } from './files';
import { allow, isLimited } from './ratelimit';
import { S3Error } from './s3';
import { keySource, recoveryKey } from './secret';
import { MailError, sendMail, smtpConfigured } from './mail';
import {
  addReleaseDoc,
  addReleasePage,
  checkRelease,
  createRelease,
  deleteRelease,
  duplicateRelease,
  getRelease,
  isStandDoc,
  listReleases,
  publishRelease,
  ReleaseError,
  removeReleaseDoc,
  removeReleasePage,
  saveReleaseDoc,
  saveReleasePage,
  updateRelease,
  type StandDocKey,
} from './releases';
import { youtubeId, youtubeWatchUrl } from '../lib/video';
import { createMedia, deleteMedia, generateIcons, MAX_UPLOAD_BYTES, pickVariant, replaceMedia, updateMediaMeta, UploadError, variantUrl, fileUrl } from './media';
import { BodyTooLargeError, json, readBody, readForm, readJson } from './request';
import {
  checkSlug,
  ConflictError,
  createPage,
  deleteNews,
  deletePage,
  discardDraft,
  docUpdatedAt,
  getDoc,
  getMedia,
  getNewsById,
  getPageById,
  getRevision,
  listNews,
  listPages,
  listRevisions,
  bulkTagMedia,
  cleanTags,
  mediaKinds,
  mediaMap,
  mediaUsage,
  setMediaTags,
  usedMediaIds,
  publishPage,
  saveDoc,
  saveNews,
  savePageDraft,
  updatePageMeta,
} from './store';
import { maskSecrets, slugify, validate, ValidationError } from './validate';

/* ---------- Grundgerüst ---------- */

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public extra: Obj = {},
  ) {
    super(message);
  }
}

const notFound = (what = 'Eintrag') => new ApiError(404, `${what} nicht gefunden.`);
const forbidden = () => new ApiError(403, 'Dafür fehlen dir die Rechte. Bitte wende dich an einen Administrator.');

type Ctx = {
  request: Request;
  url: URL;
  user: User;
  sessionId: string | undefined;
  params: string[];
};

type Handler = (ctx: Ctx) => Promise<unknown> | unknown;
type Route = { method: string; pattern: RegExp; handler: Handler; adminOnly?: boolean };

const routes: Route[] = [];
const route = (method: string, path: string, handler: Handler, adminOnly = false) => {
  const pattern = new RegExp(`^${path.replace(/:num/g, '(\\d+)').replace(/:id/g, '([\\w-]+)')}$`);
  routes.push({ method, pattern, handler, adminOnly });
};

async function body<T = Obj>(request: Request): Promise<T> {
  try {
    const data = await readJson<T>(request);
    if (!data || typeof data !== 'object') throw new Error();
    return data;
  } catch (err) {
    if (err instanceof BodyTooLargeError) throw new ApiError(413, 'Die Daten sind zu groß.');
    throw new ApiError(400, 'Ungültige Anfrage.');
  }
}

async function uploadedFile(request: Request): Promise<{ buf: Buffer; name: string; form: FormData }> {
  let form: FormData;
  try {
    form = await readForm(request, MAX_UPLOAD_BYTES + 512 * 1024);
  } catch (err) {
    if (err instanceof BodyTooLargeError) throw new ApiError(413, 'Die Datei ist zu groß (höchstens 25 MB).');
    throw new ApiError(400, 'Die Datei konnte nicht gelesen werden.');
  }
  const file = form.get('file');
  if (!file || typeof file === 'string') throw new ApiError(400, 'Keine Datei ausgewählt.');
  return { buf: Buffer.from(await file.arrayBuffer()), name: file.name, form };
}

const formString = (form: FormData, name: string) => {
  const v = form.get(name);
  return typeof v === 'string' ? v : '';
};

const isAdmin = (u: User) => u.role === 'admin';

export async function handleAdminApi(request: Request, path: string, user: User, sessionId: string | undefined): Promise<Response> {
  const url = new URL(request.url);
  const method = request.method === 'HEAD' ? 'GET' : request.method;
  let methodMismatch = false;
  for (const r of routes) {
    const m = r.pattern.exec(path);
    if (!m) continue;
    if (r.method !== method) {
      methodMismatch = true;
      continue;
    }
    try {
      if (r.adminOnly && !isAdmin(user)) throw forbidden();
      const result = await r.handler({ request, url, user, sessionId, params: m.slice(1) });
      if (result instanceof Response) return result;
      return json({ ok: true, ...(result as Obj) });
    } catch (err) {
      return errorResponse(err);
    }
  }
  return json({ ok: false, message: methodMismatch ? 'Methode nicht erlaubt.' : 'Unbekannte Adresse.' }, methodMismatch ? 405 : 404);
}

function errorResponse(err: unknown): Response {
  if (err instanceof ApiError) return json({ ok: false, message: err.message, ...err.extra }, err.status);
  if (err instanceof ValidationError) {
    return json({ ok: false, message: 'Bitte prüfe die markierten Angaben.', errors: err.errors }, 422);
  }
  if (err instanceof ConflictError) return json({ ok: false, message: err.message, conflict: true }, 409);
  if (err instanceof AuthError || err instanceof UploadError || err instanceof MailError || err instanceof ReleaseError) return json({ ok: false, message: err.message }, 400);
  if (err instanceof BodyTooLargeError) return json({ ok: false, message: 'Die Daten sind zu groß.' }, 413);
  if (err instanceof BackupError) return json({ ok: false, message: err.message }, err.status);
  if (err instanceof S3Error) return json({ ok: false, message: err.message }, 502);
  console.error('[admin-api]', err);
  return json({ ok: false, message: 'Unerwarteter Fehler auf dem Server. Bitte versuche es noch einmal.' }, 500);
}

/* ---------- Einstellungen ---------- */

function docAccess(key: string, user: User) {
  if (!isDocKey(key)) throw notFound('Einstellung');
  if (docMeta[key].adminOnly && !isAdmin(user)) throw forbidden();
  return key;
}

route('GET', 'docs/:id', ({ params, user }) => {
  const key = docAccess(params[0], user);
  return { value: maskSecrets(docMeta[key].fields, getDoc(key) as unknown as Obj), updatedAt: docUpdatedAt(key) };
});

route('PUT', 'docs/:id', async ({ params, user, request }) => {
  const key = docAccess(params[0], user);
  const input = await body<{ value: unknown }>(request);
  if (key === 'backup') {
    const problems = externalProblems(validate(docMeta.backup.fields, input.value, mediaKinds(), getDoc('backup') as unknown as Obj) as unknown as BackupDoc);
    if (problems.length) throw new ValidationError(problems);
  }
  const before = key === 'theme' ? getDoc('theme') : undefined;
  const saved = saveDoc(key, input.value, user.id);
  if (key === 'theme' && before) {
    const theme = getDoc('theme');
    const source = theme.favicon || theme.logo;
    if (source && source !== (before.favicon || before.logo)) {
      await generateIcons(source, paletteFor(theme, theme.defaultMode).bg).catch((err) => console.error('[icons]', err));
    }
  }
  return { value: maskSecrets(docMeta[key].fields, saved as unknown as Obj), updatedAt: docUpdatedAt(key) };
});

route(
  'POST',
  'smtp/test',
  async ({ user }) => {
    if (!smtpConfigured()) throw new ApiError(400, 'Bitte zuerst SMTP-Server und Absenderadresse speichern.');
    const club = getDoc('site').club;
    await sendMail({
      to: user.email,
      subject: `Test-E-Mail vom Pflege-Portal (${club.name})`,
      text: `Hallo ${user.name},\n\ndiese Test-E-Mail zeigt: Der E-Mail-Versand der Homepage funktioniert.\n\nViele Grüße\nDein Pflege-Portal`,
    });
    return { message: `Test-E-Mail an ${user.email} gesendet.` };
  },
  true,
);

/* ---------- Seiten ---------- */

const pageSummary = (p: ReturnType<typeof listPages>[number]) => ({
  id: p.id,
  slug: p.slug,
  title: p.title,
  status: p.status,
  system: p.system,
  hasDraft: p.draft !== null,
  updatedAt: p.updatedAt,
  publishedAt: p.publishedAt,
});

route('GET', 'pages', () => ({ pages: listPages().map(pageSummary) }));

route('GET', 'pages/:num', ({ params }) => {
  const page = getPageById(Number(params[0]));
  if (!page) throw notFound('Seite');
  return { page };
});

function starterBlocks(title: string): Block[] {
  const hero = { ...newBlock('hero'), variant: 'page', title };
  const section = { ...newBlock('section'), main: [{ ...newElement('text'), body: '<p>Hier steht bald etwas.</p>' }] };
  return [hero, section] as Block[];
}

route('POST', 'pages', async ({ request, user }) => {
  const input = await body<{ title?: unknown; slug?: unknown; copyFrom?: unknown }>(request);
  const title = String(input.title ?? '').trim().slice(0, 120);
  if (!title) throw new ApiError(422, 'Bitte gib einen Seitentitel ein.', { errors: [{ path: 'title', label: 'Seitentitel', message: 'darf nicht leer sein' }] });
  const slug = slugify(String(input.slug ?? '') || title);
  if (!slug) throw new ApiError(422, 'Bitte gib eine Adresse ein.', { errors: [{ path: 'slug', label: 'Adresse', message: 'darf nicht leer sein' }] });
  const problem = checkSlug(slug);
  if (problem) throw new ApiError(422, problem, { errors: [{ path: 'slug', label: 'Adresse', message: problem }] });
  const source = input.copyFrom ? getPageById(Number(input.copyFrom)) : undefined;
  const blocks = source ? (source.draft ?? source.blocks) : starterBlocks(title);
  const page = createPage({ title, slug, blocks, status: 'hidden' }, user.id);
  return { page: pageSummary(page) };
});

route('PUT', 'pages/:num/meta', async ({ params, request, user }) => {
  const page = getPageById(Number(params[0]));
  if (!page) throw notFound('Seite');
  const input = await body<{ value: Obj }>(request);
  const value = validate(pageMetaFields, input.value, mediaKinds(), page as unknown as Obj);
  const slug = page.system ? page.slug : String(value.slug);
  if (!page.system) {
    if (!slug) throw new ApiError(422, 'Bitte gib eine Adresse ein.', { errors: [{ path: 'slug', label: 'Adresse', message: 'darf nicht leer sein' }] });
    const problem = checkSlug(slug, page.id);
    if (problem) throw new ApiError(422, problem, { errors: [{ path: 'slug', label: 'Adresse', message: problem }] });
  }
  let status: 'published' | 'hidden' = input.value?.status === 'hidden' ? 'hidden' : 'published';
  if (page.system === 'home' || page.system === 'notfound') status = 'published';
  updatePageMeta(
    page.id,
    {
      title: String(value.title),
      slug,
      seoTitle: String(value.seoTitle),
      description: String(value.description),
      shareImage: String(value.shareImage),
      noindex: value.noindex === true,
      status,
    },
    user.id,
  );
  return { page: getPageById(page.id) };
});

route('PUT', 'pages/:num/draft', async ({ params, request, user }) => {
  const input = await body<{ blocks: unknown; baseRev: unknown }>(request);
  if (!getPageById(Number(params[0]))) throw notFound('Seite');
  return savePageDraft(Number(params[0]), input.blocks, Number(input.baseRev), user.id);
});

route('POST', 'pages/:num/publish', ({ params, user }) => {
  if (!getPageById(Number(params[0]))) throw notFound('Seite');
  return { page: publishPage(Number(params[0]), user.id) };
});

route('POST', 'pages/:num/discard', ({ params, user }) => {
  if (!getPageById(Number(params[0]))) throw notFound('Seite');
  discardDraft(Number(params[0]), user.id);
  return { page: getPageById(Number(params[0])) };
});

route('DELETE', 'pages/:num', ({ params, user }) => {
  const page = getPageById(Number(params[0]));
  if (!page) throw notFound('Seite');
  if (page.system) throw new ApiError(400, 'Diese Seite wird vom System benötigt und kann nicht gelöscht werden.');
  deletePage(page.id, user.id);
  return {};
});

route('GET', 'pages/:num/revisions', ({ params }) => ({
  revisions: listRevisions(Number(params[0])).map((r) => ({ id: r.id, createdAt: r.created_at, by: r.name })),
}));

route('POST', 'pages/:num/restore', async ({ params, request, user }) => {
  const id = Number(params[0]);
  const input = await body<{ revisionId: unknown; baseRev: unknown }>(request);
  const blocks = getRevision(id, Number(input.revisionId));
  if (!blocks) throw notFound('Version');
  const result = savePageDraft(id, blocks, Number(input.baseRev), user.id);
  return { ...result, page: getPageById(id) };
});

/* ---------- Neuigkeiten ---------- */

const newsSummary = (n: ReturnType<typeof listNews>[number]) => ({
  id: n.id,
  slug: n.slug,
  title: n.title,
  date: n.date,
  image: n.image,
  published: n.published,
  publishAt: n.publishAt,
  updatedAt: n.updatedAt,
});

route('GET', 'news', () => ({ news: listNews(true).map(newsSummary) }));

route('GET', 'news/:num', ({ params }) => {
  const item = getNewsById(Number(params[0]));
  if (!item) throw notFound('Beitrag');
  return { news: item };
});

route('POST', 'news', async ({ request, user }) => {
  const input = await body<{ value: unknown }>(request);
  const value = validate(newsFields, input.value, mediaKinds());
  return { news: saveNews(null, value, user.id) };
});

route('PUT', 'news/:num', async ({ params, request, user }) => {
  const existing = getNewsById(Number(params[0]));
  if (!existing) throw notFound('Beitrag');
  const input = await body<{ value: unknown }>(request);
  const value = validate(newsFields, input.value, mediaKinds(), existing as unknown as Obj);
  return { news: saveNews(existing.id, value, user.id) };
});

route('DELETE', 'news/:num', ({ params, user }) => {
  if (!getNewsById(Number(params[0]))) throw notFound('Beitrag');
  deleteNews(Number(params[0]), user.id);
  return {};
});

/* ---------- Geplante Stände ---------- */

function releaseFor(id: string, user: User, opts: { publish?: boolean } = {}) {
  const r = getRelease(Number(id));
  if (!r) throw notFound('Stand');
  // „Menü & Fußzeile“ dürfen nur Administratoren ändern – auch über einen Stand
  if (opts.publish && r.docs.some((d) => docMeta[d.key].adminOnly) && !isAdmin(user)) throw forbidden();
  return r;
}

function standDoc(key: string, user: User): StandDocKey {
  if (!isStandDoc(key)) throw notFound('Einstellung');
  if (docMeta[key].adminOnly && !isAdmin(user)) throw forbidden();
  return key;
}

route('GET', 'releases', () => ({ releases: listReleases() }));

route('POST', 'releases', async ({ request, user }) => {
  const input = await body<{ name?: unknown; note?: unknown; copyFrom?: unknown }>(request);
  if (input.copyFrom) return { release: duplicateRelease(releaseFor(String(input.copyFrom), user).id, user.id) };
  return { release: createRelease({ name: input.name, note: input.note }, user.id) };
});

route('PUT', 'releases/:num', async ({ params, request, user }) => {
  const r = releaseFor(params[0], user);
  const input = await body<{ name?: unknown; note?: unknown; scheduledAt?: unknown }>(request);
  if (input.scheduledAt && r.docs.some((d) => docMeta[d.key].adminOnly) && !isAdmin(user)) throw forbidden();
  return { release: updateRelease(r.id, { name: input.name, note: input.note, scheduledAt: input.scheduledAt }, user.id) };
});

route('DELETE', 'releases/:num', ({ params, user }) => {
  deleteRelease(releaseFor(params[0], user).id, user.id);
  return {};
});

route('POST', 'releases/:num/check', ({ params, user }) => ({ errors: checkRelease(releaseFor(params[0], user).id) }));

route('POST', 'releases/:num/publish', ({ params, user }) => {
  const r = releaseFor(params[0], user, { publish: true });
  return publishRelease(r.id, user.id);
});

route('POST', 'releases/:num/pages', async ({ params, request, user }) => {
  const r = releaseFor(params[0], user);
  const input = await body<{ pageId?: unknown; from?: unknown }>(request);
  if (!getPageById(Number(input.pageId))) throw notFound('Seite');
  addReleasePage(r.id, Number(input.pageId), input.from === 'draft' ? 'draft' : 'live');
  return { release: getRelease(r.id) };
});

route('PUT', 'releases/:num/pages/:num', async ({ params, request, user }) => {
  const r = releaseFor(params[0], user);
  const input = await body<{ blocks: unknown; baseRev: unknown }>(request);
  return saveReleasePage(r.id, Number(params[1]), input.blocks, Number(input.baseRev));
});

route('DELETE', 'releases/:num/pages/:num', ({ params, user }) => {
  const r = releaseFor(params[0], user);
  removeReleasePage(r.id, Number(params[1]));
  return { release: getRelease(r.id) };
});

route('POST', 'releases/:num/docs', async ({ params, request, user }) => {
  const r = releaseFor(params[0], user);
  const input = await body<{ key?: unknown }>(request);
  addReleaseDoc(r.id, standDoc(String(input.key ?? ''), user));
  return { release: getRelease(r.id) };
});

route('PUT', 'releases/:num/docs/:id', async ({ params, request, user }) => {
  const r = releaseFor(params[0], user);
  const key = standDoc(params[1], user);
  const input = await body<{ value: unknown; baseRev?: unknown }>(request);
  const saved = saveReleaseDoc(r.id, key, input.value, typeof input.baseRev === 'number' ? input.baseRev : null);
  return { value: saved.value, rev: saved.rev, updatedAt: new Date().toISOString() };
});

route('DELETE', 'releases/:num/docs/:id', ({ params, user }) => {
  const r = releaseFor(params[0], user);
  removeReleaseDoc(r.id, standDoc(params[1], user));
  return { release: getRelease(r.id) };
});

/* ---------- Mediathek ---------- */

export type MediaItem = Media & { thumb: string; preview: string; url: string; used: boolean };

export function mediaItem(m: Media, used = usedMediaIds()): MediaItem {
  const thumb = m.kind === 'image' ? pickVariant(m, 480, 'webp') : undefined;
  const preview = m.kind === 'image' ? pickVariant(m, 1600, 'webp') : undefined;
  return {
    ...m,
    thumb: thumb ? variantUrl(thumb.file) : '',
    preview: preview ? variantUrl(preview.file) : '',
    url: m.kind === 'image' ? (preview ? variantUrl(preview.file) : '') : fileUrl(m),
    used: used.has(m.id),
  };
}

export function mediaList(): MediaItem[] {
  const used = usedMediaIds();
  return [...mediaMap().values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.filename.localeCompare(b.filename)).map((m) => mediaItem(m, used));
}

route('GET', 'media', () => ({ media: mediaList() }));

route('POST', 'media', async ({ request, user }) => {
  const { buf, name, form } = await uploadedFile(request);
  const media = await createMedia(buf, name, { alt: formString(form, 'alt'), credit: formString(form, 'credit') }, user.id);
  return { media: mediaItem(media) };
});

route('PUT', 'media/:id', async ({ params, request, user }) => {
  const m = getMedia(params[0]);
  if (!m) throw notFound('Datei');
  const input = await body<{ alt?: unknown; credit?: unknown; focalX?: unknown; focalY?: unknown; filename?: unknown; tags?: unknown }>(request);
  const num = (v: unknown, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
  updateMediaMeta(
    m.id,
    {
      alt: String(input.alt ?? m.alt),
      credit: String(input.credit ?? m.credit),
      focalX: num(input.focalX, m.focalX),
      focalY: num(input.focalY, m.focalY),
      filename: String(input.filename ?? m.filename) || m.filename,
    },
    user.id,
  );
  if (input.tags !== undefined) setMediaTags(m.id, cleanTags(input.tags));
  return { media: mediaItem(getMedia(m.id)!) };
});

/**
 * Vorschaubild eines YouTube-Videos in die Mediathek übernehmen (der Server lädt es einmalig –
 * Besucher laden später nur das Bild vom eigenen Server, nichts von YouTube). Liefert auch den Titel des Videos.
 */
route('POST', 'media/youtube', async ({ request, user }) => {
  const input = await body<{ url?: unknown }>(request);
  const id = youtubeId(String(input.url ?? ''));
  if (!id) throw new ApiError(400, 'Das ist keine YouTube-Adresse.');
  let title = '';
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(youtubeWatchUrl(id))}`, { signal: AbortSignal.timeout(8000) });
    if (res.status === 401 || res.status === 403) throw new ApiError(400, 'Dieses Video ist privat oder darf nicht auf anderen Websites eingebettet werden.');
    if (res.status === 404 || res.status === 400) throw new ApiError(400, 'Dieses Video gibt es auf YouTube nicht (mehr).');
    if (res.ok) title = String(((await res.json()) as { title?: unknown }).title ?? '').slice(0, 200);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    // Titel ist nur eine Hilfe – ohne ihn geht es weiter
  }
  let buf: Buffer | null = null;
  for (const name of ['maxresdefault.jpg', 'sddefault.jpg', 'hqdefault.jpg']) {
    try {
      const res = await fetch(`https://i.ytimg.com/vi/${id}/${name}`, { signal: AbortSignal.timeout(10000) });
      const size = Number(res.headers.get('content-length') ?? 0);
      if (!res.ok || size > 8 * 1024 * 1024) continue;
      const data = Buffer.from(await res.arrayBuffer());
      if (data.length > 2000) {
        buf = data;
        break;
      }
    } catch {
      /* nächste Größe versuchen */
    }
  }
  if (!buf) throw new ApiError(502, 'Das Vorschaubild konnte nicht von YouTube geladen werden. Wähle stattdessen ein eigenes Bild.');
  const media = await createMedia(buf, `youtube-${id}.jpg`, { alt: title ? `Vorschaubild zum Video „${title}“` : '' }, user.id);
  setMediaTags(media.id, ['YouTube']);
  return { media: mediaItem(getMedia(media.id)!), title };
});

/** Schlagwörter für mehrere Dateien auf einmal setzen bzw. entfernen */
route('POST', 'media/tags', async ({ request, user }) => {
  const input = await body<{ ids?: unknown; add?: unknown; remove?: unknown }>(request);
  const ids = Array.isArray(input.ids) ? input.ids.map(String).slice(0, 2000) : [];
  if (!ids.length) throw new ApiError(400, 'Keine Dateien ausgewählt.');
  const changed = bulkTagMedia(ids, cleanTags(input.add), cleanTags(input.remove), user.id);
  return { changed, media: ids.flatMap((id) => (getMedia(id) ? [mediaItem(getMedia(id)!)] : [])) };
});

route('POST', 'media/:id/replace', async ({ params, request, user }) => {
  if (!getMedia(params[0])) throw notFound('Datei');
  const { buf, name } = await uploadedFile(request);
  return { media: mediaItem(await replaceMedia(params[0], buf, name, user.id)) };
});

route('GET', 'media/:id/usage', ({ params }) => {
  if (!getMedia(params[0])) throw notFound('Datei');
  return { usage: mediaUsage(params[0]) };
});

route('DELETE', 'media/:id', ({ params, url, user }) => {
  if (!getMedia(params[0])) throw notFound('Datei');
  const force = url.searchParams.get('trotzdem') === '1';
  const usage = mediaUsage(params[0]);
  if (usage.length && !force) {
    throw new ApiError(409, `Die Datei wird noch verwendet: ${usage.join(', ')}.`, { usage });
  }
  deleteMedia(params[0], user.id, true);
  return {};
});

/* ---------- Benutzer ---------- */

const ROLES: Role[] = ['admin', 'editor'];
const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

function userInput(input: Obj) {
  const name = String(input.name ?? '').trim().slice(0, 80);
  const email = String(input.email ?? '').trim().toLowerCase().slice(0, 200);
  const errors = [];
  if (!name) errors.push({ path: 'name', label: 'Name', message: 'darf nicht leer sein' });
  if (!EMAIL_RE.test(email)) errors.push({ path: 'email', label: 'E-Mail-Adresse', message: 'ist keine gültige E-Mail-Adresse' });
  if (errors.length) throw new ValidationError(errors);
  const role: Role = ROLES.includes(input.role as Role) ? (input.role as Role) : 'editor';
  return { name, email, role };
}

function hasPassword(id: number): boolean {
  return Boolean(get<{ p: string | null }>('SELECT password_hash AS p FROM users WHERE id = ?', id)?.p);
}

const userSummary = (u: User) => ({ ...u, pending: !hasPassword(u.id) });

async function sendInvite(target: User, inviter: User): Promise<{ link: string; mailed: boolean; mailError?: string }> {
  const token = createToken(target.id, 'invite', 7 * 24);
  const link = `${config.siteUrl}/admin/passwort?token=${encodeURIComponent(token)}`;
  if (!smtpConfigured()) return { link, mailed: false };
  const club = getDoc('site').club;
  try {
    await sendMail({
      to: target.email,
      subject: `Einladung zum Pflege-Portal von ${club.name}`,
      text: `Hallo ${target.name},\n\n${inviter.name} hat dich zum Pflege-Portal der Homepage von ${club.legalName} eingeladen.\n\nÜber diesen Link legst du dein Passwort fest (gültig für 7 Tage):\n${link}\n\nViele Grüße\n${club.name}`,
    });
    return { link, mailed: true };
  } catch (err) {
    return { link, mailed: false, mailError: err instanceof Error ? err.message : String(err) };
  }
}

route('GET', 'users', () => ({ users: listUsers().map(userSummary) }), true);

route(
  'POST',
  'users',
  async ({ request, user }) => {
    const input = userInput(await body(request));
    const created = await createUser(input, user.id);
    return { user: userSummary(created), invite: await sendInvite(created, user) };
  },
  true,
);

route(
  'PUT',
  'users/:num',
  async ({ params, request, user }) => {
    const id = Number(params[0]);
    const raw = await body(request);
    const input = userInput(raw);
    if (id === user.id && (input.role !== 'admin' || raw.disabled === true)) {
      throw new ApiError(400, 'Du kannst dir nicht selbst die Administrator-Rechte entziehen oder dich sperren.');
    }
    updateUser(id, { ...input, disabled: raw.disabled === true }, user.id);
    const updated = getUser(id);
    if (!updated) throw notFound('Zugang');
    return { user: userSummary(updated) };
  },
  true,
);

route(
  'DELETE',
  'users/:num',
  ({ params, user }) => {
    const id = Number(params[0]);
    if (id === user.id) throw new ApiError(400, 'Du kannst deinen eigenen Zugang nicht löschen.');
    deleteUser(id, user.id);
    return {};
  },
  true,
);

route(
  'POST',
  'users/:num/invite',
  async ({ params, user }) => {
    const target = getUser(Number(params[0]));
    if (!target) throw notFound('Zugang');
    return { invite: await sendInvite(target, user) };
  },
  true,
);

/* ---------- Eigenes Konto ---------- */

route('PUT', 'account', async ({ request, user }) => {
  const input = userInput({ ...(await body(request)), role: user.role });
  updateUser(user.id, { ...input, role: user.role, disabled: false }, user.id);
  return { user: getUser(user.id) };
});

route('PUT', 'account/password', async ({ request, user, sessionId }) => {
  const input = await body<{ current?: unknown; password?: unknown }>(request);
  const row = get<{ password_hash: string | null }>('SELECT password_hash FROM users WHERE id = ?', user.id);
  if (!(await verifyPassword(String(input.current ?? ''), row?.password_hash ?? null))) {
    throw new ValidationError([{ path: 'current', label: 'Aktuelles Passwort', message: 'ist nicht korrekt' }]);
  }
  try {
    await setPassword(user.id, String(input.password ?? ''), sessionId);
  } catch (err) {
    if (err instanceof AuthError) throw new ValidationError([{ path: 'password', label: 'Neues Passwort', message: err.message }]);
    throw err;
  }
  return { message: 'Passwort geändert. Andere Geräte wurden abgemeldet.' };
});

route('POST', 'account/logout-others', ({ user, sessionId }) => {
  destroyOtherSessions(user.id, sessionId);
  return { message: 'Alle anderen Geräte wurden abgemeldet.' };
});

/* ---------- Sicherung (nur Administratoren) ---------- */

/** Bestätigung mit dem eigenen Passwort für folgenschwere Schritte (gebremst gegen Durchprobieren) */
/** Passwort erneut abfragen (Wiederherstellen, Schlüssel anzeigen) – nur Fehlversuche zählen */
async function reauth(user: User, password: unknown) {
  const key = `reauth:${user.id}`;
  const window = 15 * 60_000;
  if (isLimited(key, 5, window)) throw new ApiError(429, 'Zu viele Fehlversuche. Bitte warte ein paar Minuten.');
  const row = get<{ password_hash: string | null }>('SELECT password_hash FROM users WHERE id = ?', user.id);
  if (!(await verifyPassword(String(password ?? ''), row?.password_hash ?? null))) {
    allow(key, Number.POSITIVE_INFINITY, window);
    throw new ValidationError([{ path: 'password', label: 'Passwort', message: 'ist nicht korrekt' }]);
  }
}

route(
  'GET',
  'backups',
  async () => ({ ...(await listBackups()), running: runningTask(), lastRun: scheduleState(), fetchErrors: takeFetchErrors(), keySource: keySource() }),
  true,
);

route(
  'POST',
  'backups',
  async ({ request, user }) => {
    const input = await body<{ note?: unknown }>(request);
    const item = await createBackup('manual', String(input.note ?? ''), user);
    return { item, message: 'Sicherung erstellt.' };
  },
  true,
);

route(
  'DELETE',
  'backups/:id',
  async ({ params, url, user }) => {
    await deleteBackup(params[0], url.searchParams.get('extern') === '1', user);
    return { message: 'Sicherung gelöscht.' };
  },
  true,
);

route(
  'GET',
  'backups/:id/download',
  ({ params, request, user }) => {
    const file = backupFile(params[0]);
    if (!file) throw notFound('Sicherung');
    if (request.method === 'GET') audit(user.id, 'backup.download', params[0]);
    return serveFile(request, file, { cache: 'no-store', downloadName: downloadName(params[0]), attachment: true });
  },
  true,
);

route(
  'POST',
  'backups/:id/push',
  ({ params, user }) => {
    pushExternal(params[0], user);
    return { message: 'Die Sicherung wird in den externen Speicher hochgeladen …' };
  },
  true,
);

route(
  'POST',
  'backups/:id/fetch',
  ({ params, user }) => {
    fetchExternal(params[0], user);
    return { message: 'Die Sicherung wird aus dem externen Speicher geholt …' };
  },
  true,
);

route(
  'POST',
  'backups/:id/restore',
  async ({ params, request, user }) => {
    const input = await body<{ password?: unknown; confirm?: unknown }>(request);
    if (input.confirm !== true) throw new ValidationError([{ path: 'confirm', label: 'Bestätigung', message: 'bitte bestätigen' }]);
    await reauth(user, input.password);
    const result = await restoreBackup(params[0], user);
    return { ...result, message: 'Die Sicherung wurde wiederhergestellt.' };
  },
  true,
);

route(
  'POST',
  'backups/test',
  async ({ request }) => {
    const input = await body<{ value: unknown }>(request);
    const value = validate(docMeta.backup.fields, input.value, mediaKinds(), getDoc('backup') as unknown as Obj) as unknown as BackupDoc;
    return { message: await testExternal(value) };
  },
  true,
);

route(
  'POST',
  'backups/key',
  async ({ request, user }) => {
    const input = await body<{ password?: unknown }>(request);
    await reauth(user, input.password);
    audit(user.id, 'backup.key', '');
    return { key: recoveryKey(), source: keySource() };
  },
  true,
);

route(
  'POST',
  'backups/uploads',
  async ({ request, user }) => {
    const input = await body<{ size?: unknown }>(request);
    return { upload: startUpload(Number(input.size), user), chunk: UPLOAD_CHUNK };
  },
  true,
);

route(
  'PUT',
  'backups/uploads/:id',
  async ({ params, url, request, user }) => {
    const data = await readBody(request, UPLOAD_CHUNK + 1024);
    return { received: appendUpload(params[0], Number(url.searchParams.get('offset')), data, user) };
  },
  true,
);

route(
  'POST',
  'backups/uploads/:id/finish',
  async ({ params, user }) => ({ item: await finishUpload(params[0], user), message: 'Sicherung hochgeladen und geprüft.' }),
  true,
);

route(
  'DELETE',
  'backups/uploads/:id',
  ({ params, user }) => {
    cancelUpload(params[0], user);
    return {};
  },
  true,
);
