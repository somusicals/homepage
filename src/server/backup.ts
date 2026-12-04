/**
 * Sicherung und Wiederherstellung: Datenbank (konsistente Kopie), Mediathek und Icons in einer verschlüsselten
 * Datei (siehe archive.ts). Lokal in BACKUP_DIR, auf Wunsch zusätzlich in einem S3-Speicher.
 * Nicht enthalten ist der Schlüssel (secret.key / APP_SECRET) – ohne ihn lässt sich eine Sicherung nicht öffnen.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { BackupDoc, User } from '../lib/types';
import { ArchiveError, readArchive, readManifest, safeArchivePath, writeArchive, type ArchiveEntry } from './archive';
import { config } from './config';
import { audit, closeDb, dbFile, reopenDb, schemaVersion, snapshotDb } from './db';
import { dirs, ensureMediaDirs } from './media';
import { decrypt } from './secret';
import * as s3 from './s3';
import { getDoc, invalidate } from './store';

export type BackupKind = 'manual' | 'scheduled' | 'safety';
type Source = 'local' | 'upload' | 'external';

type Manifest = {
  format: 1;
  app: 'vereins-homepage';
  createdAt: string;
  kind: BackupKind;
  note: string;
  schema: number;
  files: number;
  bytes: number;
};

export type BackupMeta = {
  id: string;
  kind: BackupKind;
  createdAt: string;
  /** wann die Datei auf diesen Server kam (für das automatische Aufräumen) */
  addedAt: string;
  size: number;
  note: string;
  by: string;
  source: Source;
  external?: { state: 'pending' | 'ok' | 'error'; at?: string; error?: string };
};

export type BackupItem = BackupMeta & { local: boolean; remote: boolean; job?: string };

export class BackupError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const EXT = '.hpbak';
const ID_RE = /^(\d{8}T\d{6}Z)-(manual|scheduled|safety)(?:-(\d{1,3}))?$/;
const kindLabels: Record<BackupKind, string> = { manual: 'Manuell', scheduled: 'Automatisch', safety: 'Vor Wiederherstellung' };

const root = () => config.backupDir;
const tmpRoot = () => path.join(root(), '.tmp');
const localFile = (id: string) => path.join(root(), `${id}${EXT}`);
const metaFile = (id: string) => path.join(root(), `${id}.json`);
const stateFile = () => path.join(root(), 'state.json');

function ensureDirs() {
  fs.mkdirSync(tmpRoot(), { recursive: true });
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const fromStamp = (s: string) => new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(9, 11)}:${s.slice(11, 13)}:${s.slice(13, 15)}Z`).toISOString();

export function isBackupId(id: string): boolean {
  return ID_RE.test(id);
}

function uniqueId(createdAt: string, kind: BackupKind, taken: (id: string) => boolean): string {
  const base = `${stamp(new Date(createdAt))}-${kind}`;
  if (!taken(base)) return base;
  for (let i = 2; i < 1000; i++) if (!taken(`${base}-${i}`)) return `${base}-${i}`;
  throw new BackupError('Zu viele Sicherungen mit demselben Zeitpunkt.');
}

/* ---------- Sperre: immer nur ein Vorgang ---------- */

let running: string | null = null;
let restoring = false;

/** Während einer Wiederherstellung antwortet die Website mit „Wartung“ */
export const isRestoring = () => restoring;
export const runningTask = () => running;

async function exclusive<T>(label: string, fn: () => Promise<T>): Promise<T> {
  if (running) throw new BackupError(`Bitte warten: ${running}.`, 409);
  running = label;
  try {
    return await fn();
  } finally {
    running = null;
  }
}

/* ---------- Katalog ---------- */

function readMeta(id: string): BackupMeta | null {
  try {
    const m = JSON.parse(fs.readFileSync(metaFile(id), 'utf8')) as BackupMeta;
    return m.id === id ? m : null;
  } catch {
    return null;
  }
}

function writeMeta(m: BackupMeta) {
  const tmp = `${metaFile(m.id)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(m, null, 2));
  fs.renameSync(tmp, metaFile(m.id));
}

function listLocal(): BackupMeta[] {
  if (!fs.existsSync(root())) return [];
  const out: BackupMeta[] = [];
  for (const name of fs.readdirSync(root())) {
    if (!name.endsWith(EXT)) continue;
    const id = name.slice(0, -EXT.length);
    const match = ID_RE.exec(id);
    if (!match) continue;
    const stat = fs.statSync(localFile(id));
    const createdAt = fromStamp(match[1]);
    out.push(
      readMeta(id) ?? { id, kind: match[2] as BackupKind, createdAt, addedAt: stat.mtime.toISOString(), size: stat.size, note: '', by: '', source: 'local' },
    );
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

/* ---------- Externer Speicher ---------- */

const settings = () => getDoc('backup');

function normPrefix(p: string): string {
  const clean = p.trim().replace(/^\/+/, '');
  return clean && !clean.endsWith('/') ? `${clean}/` : clean;
}

export type FieldProblem = { path: string; label: string; message: string };

export function externalProblems(doc: BackupDoc = settings()): FieldProblem[] {
  const e = doc.external;
  if (!e.enabled) return [];
  const out: FieldProblem[] = [];
  const add = (name: string, label: string, message: string) => out.push({ path: `external.${name}`, label, message });
  const endpointProblem = e.endpoint ? s3.checkEndpoint(e.endpoint) : 'fehlt';
  if (endpointProblem) add('endpoint', 'Adresse des Speichers', endpointProblem);
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(e.bucket)) add('bucket', 'Bucket', e.bucket ? 'nur Kleinbuchstaben, Ziffern, Punkt und Bindestrich (3–63 Zeichen)' : 'fehlt');
  if (!e.accessKeyId) add('accessKeyId', 'Zugangsschlüssel', 'fehlt');
  if (!e.secretAccessKey) add('secretAccessKey', 'Geheimer Schlüssel', 'fehlt');
  if (/[^\w./-]/.test(e.prefix)) add('prefix', 'Ordner im Bucket', 'nur Buchstaben, Ziffern, Punkt, Bindestrich und Schrägstrich');
  return out;
}

function s3Config(doc: BackupDoc = settings()): s3.S3Config | null {
  const e = doc.external;
  if (!e.enabled || externalProblems(doc).length) return null;
  return {
    endpoint: e.endpoint.trim(),
    bucket: e.bucket.trim(),
    region: e.region.trim() || 'us-east-1',
    prefix: normPrefix(e.prefix),
    forcePathStyle: e.pathStyle,
    accessKeyId: e.accessKeyId.trim(),
    secretAccessKey: decrypt(e.secretAccessKey),
  };
}

let remoteCache: { at: number; sig: string; items: s3.S3Object[]; error?: string } | null = null;

async function listRemote(force = false): Promise<{ items: s3.S3Object[]; error?: string } | null> {
  const cfg = s3Config();
  if (!cfg) return null;
  // Zwischenspeicher gilt nur für dieselben Zugangsdaten – nach dem Ändern der Einstellungen sofort neu lesen
  const sig = crypto.createHash('sha256').update(JSON.stringify(cfg)).digest('hex');
  if (!force && remoteCache?.sig === sig && Date.now() - remoteCache.at < 30_000) return remoteCache;
  try {
    const items = (await s3.listObjects(cfg, cfg.prefix)).filter((o) => o.key.endsWith(EXT) && ID_RE.test(o.key.slice(cfg.prefix.length, -EXT.length)));
    remoteCache = { at: Date.now(), sig, items };
  } catch (err) {
    remoteCache = { at: Date.now(), sig, items: [], error: err instanceof Error ? err.message : String(err) };
  }
  return remoteCache;
}

/** Laufende Übertragungen (Hochladen in den / Holen aus dem externen Speicher) */
const jobs = new Map<string, string>();

function uploadInBackground(id: string) {
  const cfg = s3Config();
  const meta = readMeta(id);
  if (!cfg || !meta) return;
  meta.external = { state: 'pending' };
  writeMeta(meta);
  jobs.set(id, 'Wird in den externen Speicher hochgeladen …');
  void s3
    .putFile(cfg, `${cfg.prefix}${id}${EXT}`, localFile(id))
    .then(() => {
      const m = readMeta(id);
      if (m) writeMeta({ ...m, external: { state: 'ok', at: new Date().toISOString() } });
    })
    .catch((err: Error) => {
      const m = readMeta(id);
      if (m) writeMeta({ ...m, external: { state: 'error', error: err.message } });
      console.error(`[backup] Hochladen von ${id} fehlgeschlagen: ${err.message}`);
    })
    .finally(() => {
      jobs.delete(id);
      remoteCache = null;
      void applyRetention().catch((err) => console.error('[backup] Aufräumen:', err));
    });
}

/* ---------- Liste ---------- */

export async function listBackups(): Promise<{ items: BackupItem[]; externalError?: string; external: boolean }> {
  const local = listLocal();
  const remote = await listRemote();
  const prefix = s3Config()?.prefix ?? '';
  const byId = new Map<string, BackupItem>(local.map((m) => [m.id, { ...m, local: true, remote: false, job: jobs.get(m.id) }]));
  for (const o of remote?.items ?? []) {
    const id = o.key.slice(prefix.length, -EXT.length);
    const hit = byId.get(id);
    if (hit) {
      hit.remote = true;
      continue;
    }
    const match = ID_RE.exec(id)!;
    byId.set(id, {
      id,
      kind: match[2] as BackupKind,
      createdAt: fromStamp(match[1]),
      addedAt: o.lastModified,
      size: o.size,
      note: '',
      by: '',
      source: 'external',
      local: false,
      remote: true,
      job: jobs.get(id),
    });
  }
  const items = [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  return { items, externalError: remote?.error, external: Boolean(remote) };
}

/* ---------- Erstellen ---------- */

function walk(dir: string, prefix: string, out: ArchiveEntry[]) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const name = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) walk(full, name, out);
    else if (entry.isFile()) {
      const stat = fs.statSync(full);
      out.push({ name, file: full, size: stat.size, mtime: stat.mtime });
    }
  }
}

async function buildBackup(kind: BackupKind, note: string, by: string): Promise<BackupMeta> {
  ensureDirs();
  const work = fs.mkdtempSync(path.join(tmpRoot(), 'new-'));
  try {
    const createdAt = new Date().toISOString();
    const db = path.join(work, 'homepage.db');
    snapshotDb(db);
    const files: ArchiveEntry[] = [{ name: 'homepage.db', file: db, size: fs.statSync(db).size }];
    walk(dirs.originals, 'media/originals', files);
    walk(dirs.public, 'media/public', files);
    walk(dirs.icons, 'icons', files);
    const manifest: Manifest = {
      format: 1,
      app: 'vereins-homepage',
      createdAt,
      kind,
      note,
      schema: schemaVersion,
      files: files.length,
      bytes: files.reduce((s, f) => s + f.size, 0),
    };
    const data = Buffer.from(JSON.stringify(manifest, null, 2));
    const id = uniqueId(createdAt, kind, (x) => fs.existsSync(localFile(x)));
    const part = path.join(work, `${id}${EXT}`);
    await writeArchive(part, [{ name: 'manifest.json', data, size: data.length }, ...files]);
    fs.renameSync(part, localFile(id));
    const meta: BackupMeta = { id, kind, createdAt, addedAt: createdAt, size: fs.statSync(localFile(id)).size, note, by, source: 'local' };
    writeMeta(meta);
    return meta;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

export async function createBackup(kind: BackupKind, note: string, user: User | null): Promise<BackupMeta> {
  const meta = await exclusive('Es wird gerade eine Sicherung erstellt', () => buildBackup(kind, note.trim().slice(0, 200), user?.name ?? ''));
  audit(user?.id ?? null, 'backup.create', meta.id);
  if (s3Config()) uploadInBackground(meta.id);
  else void applyRetention().catch((err) => console.error('[backup] Aufräumen:', err));
  return meta;
}

/* ---------- Löschen, Herunterladen, Holen ---------- */

export async function deleteBackup(id: string, alsoExternal: boolean, user: User | null): Promise<void> {
  if (!isBackupId(id)) throw new BackupError('Unbekannte Sicherung.', 404);
  if (jobs.has(id)) throw new BackupError('Diese Sicherung wird gerade übertragen.', 409);
  fs.rmSync(localFile(id), { force: true });
  fs.rmSync(metaFile(id), { force: true });
  if (alsoExternal) {
    const cfg = s3Config();
    if (cfg) await s3.deleteObject(cfg, `${cfg.prefix}${id}${EXT}`);
    remoteCache = null;
  }
  audit(user?.id ?? null, 'backup.delete', `${id}${alsoExternal ? ' (auch extern)' : ''}`);
}

export function backupFile(id: string): string | null {
  if (!isBackupId(id)) return null;
  const file = localFile(id);
  return fs.existsSync(file) ? file : null;
}

export function downloadName(id: string): string {
  const site = getDoc('site').club.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'homepage';
  return `sicherung-${site}-${id}${EXT}`;
}

/** Lädt eine lokale Sicherung (erneut) in den externen Speicher, z. B. nach einem Fehler */
export function pushExternal(id: string, user: User | null): void {
  if (!s3Config()) throw new BackupError('Der externe Speicher ist nicht eingerichtet.');
  if (!backupFile(id)) throw new BackupError('Unbekannte Sicherung.', 404);
  if (jobs.has(id)) throw new BackupError('Diese Sicherung wird gerade übertragen.', 409);
  uploadInBackground(id);
  audit(user?.id ?? null, 'backup.push', id);
}

/** Holt eine nur extern vorhandene Sicherung auf diesen Server (im Hintergrund) */
export function fetchExternal(id: string, user: User | null): void {
  const cfg = s3Config();
  if (!cfg) throw new BackupError('Der externe Speicher ist nicht eingerichtet.');
  if (!isBackupId(id)) throw new BackupError('Unbekannte Sicherung.', 404);
  if (fs.existsSync(localFile(id))) throw new BackupError('Die Sicherung ist bereits auf diesem Server.');
  if (jobs.has(id)) throw new BackupError('Diese Sicherung wird gerade übertragen.', 409);
  ensureDirs();
  const part = path.join(tmpRoot(), `fetch-${id}-${crypto.randomBytes(4).toString('hex')}`);
  jobs.set(id, 'Wird aus dem externen Speicher geholt …');
  void (async () => {
    try {
      await s3.getFile(cfg, `${cfg.prefix}${id}${EXT}`, part);
      const manifest = await checkArchive(part);
      fs.renameSync(part, localFile(id));
      const now = new Date().toISOString();
      writeMeta({ id, kind: manifest.kind, createdAt: manifest.createdAt, addedAt: now, size: fs.statSync(localFile(id)).size, note: manifest.note, by: '', source: 'external', external: { state: 'ok', at: now } });
      audit(user?.id ?? null, 'backup.fetch', id);
    } catch (err) {
      fetchErrors.set(id, err instanceof Error ? err.message : String(err));
      console.error(`[backup] Holen von ${id} fehlgeschlagen:`, err);
    } finally {
      fs.rmSync(part, { force: true });
      jobs.delete(id);
    }
  })();
}

/** Fehler beim Holen (werden einmal in der Liste gemeldet) */
const fetchErrors = new Map<string, string>();
export function takeFetchErrors(): Record<string, string> {
  const out = Object.fromEntries(fetchErrors);
  fetchErrors.clear();
  return out;
}

/** full: ganze Datei prüfen (beim Hochladen und Holen); beim Wiederherstellen prüft das Entpacken selbst */
async function checkArchive(file: string, full = true): Promise<Manifest> {
  const m = await readManifest<Manifest>(file, { full });
  if (m?.format !== 1 || m.app !== 'vereins-homepage' || !['manual', 'scheduled', 'safety'].includes(m.kind) || Number.isNaN(Date.parse(m.createdAt))) {
    throw new ArchiveError('BAD_CONTENT', 'Die Sicherung hat keine gültige Inhaltsangabe.');
  }
  if (m.schema > schemaVersion) throw new ArchiveError('BAD_CONTENT', 'Die Sicherung stammt aus einer neueren Programmversion. Bitte erst das Programm aktualisieren.');
  return m;
}

/* ---------- Hochladen (in Teilen, damit auch große Dateien durch jeden Proxy passen) ---------- */

export const UPLOAD_CHUNK = 8 * 1024 * 1024;
type Upload = { file: string; size: number; received: number; started: number; userId: number };
const uploads = new Map<string, Upload>();

function dropStaleUploads() {
  for (const [key, u] of uploads) {
    if (Date.now() - u.started > 24 * 3600_000) {
      fs.rmSync(u.file, { force: true });
      uploads.delete(key);
    }
  }
}

export function startUpload(size: number, user: User): string {
  dropStaleUploads();
  const max = settings().retention.maxUploadMb * 1024 * 1024;
  if (!Number.isSafeInteger(size) || size <= 0) throw new BackupError('Die Datei ist leer.');
  if (size > max) throw new BackupError(`Die Datei ist zu groß (höchstens ${settings().retention.maxUploadMb} MB, siehe Einstellungen).`, 413);
  if (uploads.size >= 3) throw new BackupError('Es laufen bereits mehrere Uploads. Bitte später noch einmal versuchen.', 409);
  ensureDirs();
  const key = crypto.randomBytes(12).toString('hex');
  const file = path.join(tmpRoot(), `upload-${key}`);
  fs.writeFileSync(file, '', { flag: 'wx' });
  uploads.set(key, { file, size, received: 0, started: Date.now(), userId: user.id });
  return key;
}

function upload(key: string, user: User): Upload {
  const u = uploads.get(key);
  if (!u || u.userId !== user.id) throw new BackupError('Der Upload ist abgelaufen. Bitte noch einmal starten.', 404);
  return u;
}

export function appendUpload(key: string, offset: number, data: Buffer, user: User): number {
  const u = upload(key, user);
  if (offset !== u.received) throw new BackupError('Teile kamen in falscher Reihenfolge an. Bitte noch einmal hochladen.', 409);
  if (u.received + data.length > u.size) throw new BackupError('Die Datei ist größer als angekündigt.');
  fs.appendFileSync(u.file, data);
  u.received += data.length;
  return u.received;
}

/** Bricht einen Upload ab; schon beendete oder abgelaufene Uploads sind kein Fehler */
export function cancelUpload(key: string, user: User) {
  const u = uploads.get(key);
  if (!u || u.userId !== user.id) return;
  fs.rmSync(u.file, { force: true });
  uploads.delete(key);
}

export async function finishUpload(key: string, user: User): Promise<BackupMeta> {
  const u = upload(key, user);
  uploads.delete(key);
  try {
    if (u.received !== u.size) throw new BackupError('Die Datei kam nicht vollständig an. Bitte noch einmal hochladen.');
    let manifest: Manifest;
    try {
      manifest = await checkArchive(u.file);
    } catch (err) {
      if (err instanceof ArchiveError) throw new BackupError(err.message);
      throw err;
    }
    const id = uniqueId(manifest.createdAt, manifest.kind, (x) => fs.existsSync(localFile(x)));
    fs.renameSync(u.file, localFile(id));
    const meta: BackupMeta = {
      id,
      kind: manifest.kind,
      createdAt: manifest.createdAt,
      addedAt: new Date().toISOString(),
      size: u.size,
      note: manifest.note,
      by: user.name,
      source: 'upload',
    };
    writeMeta(meta);
    audit(user.id, 'backup.upload', id);
    return meta;
  } finally {
    fs.rmSync(u.file, { force: true });
  }
}

/* ---------- Wiederherstellen ---------- */

const ALLOWED = /^(homepage\.db|media\/(originals|public)\/[\w.-]+|icons\/[\w.-]+)$/;

function moveIfExists(from: string, to: string) {
  if (!fs.existsSync(from)) return;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(from, to);
}

export async function restoreBackup(id: string, user: User): Promise<{ safetyId: string }> {
  const file = backupFile(id);
  if (!file) throw new BackupError('Die Sicherung liegt nicht auf diesem Server. Bitte zuerst aus dem externen Speicher holen.', 404);
  return exclusive('Es wird gerade wiederhergestellt', async () => {
    let manifest: Manifest;
    try {
      manifest = await checkArchive(file, false);
    } catch (err) {
      if (err instanceof ArchiveError) throw new BackupError(err.message);
      throw err;
    }

    // 1. Sicherheitskopie des aktuellen Stands
    const when = new Date(manifest.createdAt).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short' });
    const safety = await buildBackup('safety', `ersetzt durch Stand vom ${when}`, user.name);

    // 2. Entpacken – in DATA_DIR, damit am Ende nur umbenannt werden muss
    const work = fs.mkdtempSync(path.join(config.dataDir, '.restore-'));
    const stage = path.join(work, 'neu');
    const before = path.join(work, 'vorher');
    fs.mkdirSync(stage);
    try {
      let hasDb = false;
      try {
        await readArchive(file, {
          entry: async (name) => {
            if (name === 'manifest.json') return null;
            const target = ALLOWED.test(name) ? safeArchivePath(stage, name) : null;
            if (!target) throw new ArchiveError('BAD_CONTENT', `Die Sicherung enthält eine unerwartete Datei (${name}).`);
            if (name === 'homepage.db') hasDb = true;
            fs.mkdirSync(path.dirname(target), { recursive: true });
            return fs.promises.open(target, 'wx');
          },
        });
      } catch (err) {
        if (err instanceof ArchiveError) throw new BackupError(err.message);
        throw err;
      }
      if (!hasDb) throw new BackupError('Die Sicherung enthält keine Datenbank.');

      // 3. Datenbank der Sicherung prüfen
      const check = new DatabaseSync(path.join(stage, 'homepage.db'));
      try {
        const ok = (check.prepare('PRAGMA quick_check').get() as { quick_check: string }).quick_check;
        const version = (check.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
        if (ok !== 'ok') throw new BackupError('Die Datenbank in der Sicherung ist beschädigt.');
        if (version > schemaVersion) throw new BackupError('Die Sicherung stammt aus einer neueren Programmversion.');
      } finally {
        check.close();
      }

      // 4. Austauschen (Website zeigt solange „Wartung“)
      restoring = true;
      closeDb();
      const db = dbFile();
      const live = { media: path.join(config.dataDir, 'media'), icons: dirs.icons };
      for (const suffix of ['', '-wal', '-shm']) moveIfExists(`${db}${suffix}`, path.join(before, `homepage.db${suffix}`));
      moveIfExists(live.media, path.join(before, 'media'));
      moveIfExists(live.icons, path.join(before, 'icons'));
      try {
        moveIfExists(path.join(stage, 'homepage.db'), db);
        moveIfExists(path.join(stage, 'media'), live.media);
        moveIfExists(path.join(stage, 'icons'), live.icons);
        ensureMediaDirs();
        reopenDb();
        invalidate();
      } catch (err) {
        // Zurückrollen auf den vorherigen Stand
        closeDb();
        for (const p of [db, `${db}-wal`, `${db}-shm`, live.media, live.icons]) fs.rmSync(p, { recursive: true, force: true });
        for (const suffix of ['', '-wal', '-shm']) moveIfExists(path.join(before, `homepage.db${suffix}`), `${db}${suffix}`);
        moveIfExists(path.join(before, 'media'), live.media);
        moveIfExists(path.join(before, 'icons'), live.icons);
        ensureMediaDirs();
        reopenDb();
        invalidate();
        throw err;
      }
      audit(null, 'backup.restore', `${id} (durch ${user.email}, Sicherheitskopie ${safety.id})`);
      return { safetyId: safety.id };
    } finally {
      restoring = false;
      fs.rmSync(work, { recursive: true, force: true });
      if (s3Config()) uploadInBackground(safety.id);
    }
  });
}

/* ---------- Aufräumen ---------- */

export async function applyRetention(): Promise<void> {
  const doc = settings();
  const keep = Math.max(1, doc.schedule.keep);
  const maxAgeMs = doc.retention.manualMaxAgeDays > 0 ? doc.retention.manualMaxAgeDays * 86_400_000 : 0;
  const nowMs = Date.now();
  const local = listLocal().filter((m) => !jobs.has(m.id));
  const scheduled = local.filter((m) => m.kind === 'scheduled' && m.source === 'local');
  const drop = new Set(scheduled.slice(keep).map((m) => m.id));
  if (maxAgeMs) for (const m of local) if (!(m.kind === 'scheduled' && m.source === 'local') && nowMs - Date.parse(m.addedAt) > maxAgeMs) drop.add(m.id);
  for (const id of drop) {
    fs.rmSync(localFile(id), { force: true });
    fs.rmSync(metaFile(id), { force: true });
  }

  const cfg = s3Config();
  if (!cfg) return;
  const remote = await listRemote(true);
  if (!remote || remote.error) return;
  const entries = remote.items
    .map((o) => ({ o, id: o.key.slice(cfg.prefix.length, -EXT.length) }))
    .map((x) => ({ ...x, kind: ID_RE.exec(x.id)![2] as BackupKind }))
    .sort((a, b) => b.id.localeCompare(a.id));
  const remoteDrop = [
    ...entries.filter((x) => x.kind === 'scheduled').slice(keep),
    ...(maxAgeMs ? entries.filter((x) => x.kind !== 'scheduled' && nowMs - Date.parse(x.o.lastModified) > maxAgeMs) : []),
  ];
  for (const x of remoteDrop) {
    if (jobs.has(x.id)) continue;
    await s3.deleteObject(cfg, x.o.key).catch((err: Error) => console.error(`[backup] Löschen von ${x.o.key} im externen Speicher: ${err.message}`));
  }
  if (remoteDrop.length) remoteCache = null;
}

/* ---------- Zeitplan ---------- */

type State = { lastSlot?: string; lastRun?: { at: string; ok: boolean; message: string; id?: string } };

function readState(): State {
  try {
    return JSON.parse(fs.readFileSync(stateFile(), 'utf8')) as State;
  } catch {
    return {};
  }
}

function writeState(s: State) {
  ensureDirs();
  fs.writeFileSync(stateFile(), JSON.stringify(s, null, 2));
}

export const scheduleState = () => readState().lastRun ?? null;

function berlinNow(): { date: string; weekday: string; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  const weekday = String(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.weekday) + 1);
  return { date: `${parts.year}-${parts.month}-${parts.day}`, weekday, time: `${parts.hour}:${parts.minute}` };
}

async function tick() {
  if (running || restoring) return;
  const doc = settings();
  const s = doc.schedule;
  if (!s.enabled) return;
  const now = berlinNow();
  if (now.time < s.time) return;
  if (s.frequency === 'weekly' && now.weekday !== s.weekday) return;
  const state = readState();
  if (state.lastSlot === now.date) return;
  writeState({ ...state, lastSlot: now.date });
  try {
    const meta = await createBackup('scheduled', '', null);
    writeState({ ...readState(), lastRun: { at: new Date().toISOString(), ok: true, message: 'Automatische Sicherung erstellt.', id: meta.id } });
    console.log(`[backup] Automatische Sicherung ${meta.id} erstellt.`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    writeState({ ...readState(), lastRun: { at: new Date().toISOString(), ok: false, message } });
    console.error('[backup] Automatische Sicherung fehlgeschlagen:', message);
  }
}

let timer: NodeJS.Timeout | undefined;
export function startBackupScheduler() {
  if (timer) return;
  ensureDirs();
  // Reste abgebrochener Vorgänge entfernen
  for (const name of fs.readdirSync(tmpRoot())) fs.rmSync(path.join(tmpRoot(), name), { recursive: true, force: true });
  for (const name of fs.readdirSync(config.dataDir)) if (name.startsWith('.restore-')) fs.rmSync(path.join(config.dataDir, name), { recursive: true, force: true });
  timer = setInterval(() => void tick(), 60_000);
  timer.unref();
  setTimeout(() => void tick(), 15_000).unref();
}

/* ---------- Verbindung testen ---------- */

export async function testExternal(doc: BackupDoc): Promise<string> {
  const problems = externalProblems({ ...doc, external: { ...doc.external, enabled: true } });
  if (problems.length) throw new BackupError(`Bitte zuerst die Angaben zum externen Speicher prüfen: ${problems.map((p) => `${p.label} ${p.message}`).join('; ')}.`);
  const cfg = s3Config({ ...doc, external: { ...doc.external, enabled: true } })!;
  await s3.testConnection(cfg);
  remoteCache = null;
  return 'Verbindung erfolgreich: Lesen, Schreiben und Löschen funktionieren.';
}

export const kindLabel = (k: BackupKind) => kindLabels[k];
