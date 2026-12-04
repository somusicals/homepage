/**
 * SQLite-Datenbank (in Node.js eingebaut, keine Zusatzpakete).
 * Alle Inhalte liegen in DATA_DIR/homepage.db.
 */
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config';
import { migrateLegacyOptions } from '../lib/blocks';

/** Eine Migration ist SQL oder – wenn Inhalte umgeschrieben werden müssen – eine Funktion (läuft in derselben Transaktion) */
type Migration = string | ((db: DatabaseSync) => void);

const migrations: Migration[] = [
  /* 1 */ `
  CREATE TABLE docs (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by INTEGER
  );
  CREATE TABLE pages (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    share_image TEXT NOT NULL DEFAULT '',
    noindex INTEGER NOT NULL DEFAULT 0,
    blocks TEXT NOT NULL DEFAULT '[]',
    draft TEXT,
    draft_rev INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'hidden')),
    system TEXT,
    sort INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    published_at TEXT
  );
  CREATE TABLE page_revisions (
    id INTEGER PRIMARY KEY,
    page_id INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    blocks TEXT NOT NULL,
    created_at TEXT NOT NULL,
    user_id INTEGER
  );
  CREATE INDEX page_revisions_page ON page_revisions(page_id, id);
  CREATE TABLE news (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    date TEXT NOT NULL,
    teaser TEXT NOT NULL DEFAULT '',
    image TEXT NOT NULL DEFAULT '',
    image_alt TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    cta_label TEXT NOT NULL DEFAULT '',
    cta_href TEXT NOT NULL DEFAULT '',
    published INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE media (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('image', 'file')),
    rev INTEGER NOT NULL DEFAULT 1,
    filename TEXT NOT NULL,
    mime TEXT NOT NULL,
    bytes INTEGER NOT NULL,
    width INTEGER,
    height INTEGER,
    alt TEXT NOT NULL DEFAULT '',
    credit TEXT NOT NULL DEFAULT '',
    focal_x REAL NOT NULL DEFAULT 50,
    focal_y REAL NOT NULL DEFAULT 50,
    variants TEXT NOT NULL DEFAULT '[]',
    original TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    uploaded_by INTEGER
  );
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'editor')),
    password_hash TEXT,
    disabled INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    last_login_at TEXT
  );
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    user_agent TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX sessions_user ON sessions(user_id);
  CREATE TABLE tokens (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE TABLE audit (
    id INTEGER PRIMARY KEY,
    at TEXT NOT NULL,
    user_id INTEGER,
    action TEXT NOT NULL,
    target TEXT NOT NULL DEFAULT ''
  );
  `,
  /* 2: Schlagwörter in der Mediathek, SEO-Felder, geplante Stände */ `
  ALTER TABLE media ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE pages ADD COLUMN seo_title TEXT NOT NULL DEFAULT '';
  ALTER TABLE news ADD COLUMN seo_title TEXT NOT NULL DEFAULT '';
  ALTER TABLE news ADD COLUMN seo_description TEXT NOT NULL DEFAULT '';
  CREATE TABLE releases (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'failed')),
    scheduled_at TEXT,
    published_at TEXT,
    error TEXT NOT NULL DEFAULT '',
    auto INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    created_by INTEGER
  );
  CREATE TABLE release_pages (
    release_id INTEGER NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
    page_id INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    blocks TEXT NOT NULL,
    rev INTEGER NOT NULL DEFAULT 0,
    base_published_at TEXT,
    PRIMARY KEY (release_id, page_id)
  );
  CREATE TABLE release_docs (
    release_id INTEGER NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    rev INTEGER NOT NULL DEFAULT 0,
    base_updated_at TEXT,
    PRIMARY KEY (release_id, key)
  );
  `,
  /* 3: Geplante Beiträge, Videos in Beiträgen, Darstellung der Elemente mit globalem Standard */
  (instance) => {
    instance.exec(`
      ALTER TABLE news ADD COLUMN publish_at TEXT NOT NULL DEFAULT '';
      ALTER TABLE news ADD COLUMN video TEXT NOT NULL DEFAULT '';
      ALTER TABLE news ADD COLUMN video_placement TEXT NOT NULL DEFAULT 'replace';
    `);
    const rewrite = (json: string | null) => (json ? JSON.stringify(migrateLegacyOptions(JSON.parse(json))) : json);
    for (const row of instance.prepare('SELECT id, blocks, draft FROM pages').all() as { id: number; blocks: string; draft: string | null }[]) {
      instance.prepare('UPDATE pages SET blocks = ?, draft = ? WHERE id = ?').run(rewrite(row.blocks), rewrite(row.draft), row.id);
    }
    for (const row of instance.prepare('SELECT release_id, page_id, blocks FROM release_pages').all() as { release_id: number; page_id: number; blocks: string }[]) {
      instance.prepare('UPDATE release_pages SET blocks = ? WHERE release_id = ? AND page_id = ?').run(rewrite(row.blocks), row.release_id, row.page_id);
    }
  },
];

let db: DatabaseSync | undefined;

/** Datenbankdatei (dazu gehören im Betrieb -wal und -shm) */
export const dbFile = () => path.join(config.dataDir, 'homepage.db');
/** Stand des Datenbankschemas dieser Programmversion */
export const schemaVersion = migrations.length;

/** Während eine Wiederherstellung die Dateien austauscht, darf niemand die Datenbank öffnen */
let blocked = false;

export function getDb(): DatabaseSync {
  if (db) return db;
  if (blocked) throw new Error('Die Datenbank wird gerade ausgetauscht.');
  fs.mkdirSync(config.dataDir, { recursive: true });
  const instance = new DatabaseSync(dbFile());
  instance.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');
  migrate(instance);
  db = instance;
  return db;
}

/** Schließt die Datenbank und sperrt sie (für die Wiederherstellung), bis reopenDb() aufgerufen wird */
export function closeDb() {
  blocked = true;
  if (!db) return;
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } finally {
    db.close();
    db = undefined;
  }
}

export function reopenDb(): DatabaseSync {
  blocked = false;
  return getDb();
}

/** Konsistente Kopie der laufenden Datenbank (auch während geschrieben wird) */
export function snapshotDb(target: string) {
  getDb().exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
}

function migrate(instance: DatabaseSync) {
  const row = instance.prepare('PRAGMA user_version').get() as { user_version: number };
  let version = row.user_version;
  while (version < migrations.length) {
    instance.exec('BEGIN');
    try {
      const step = migrations[version];
      if (typeof step === 'string') instance.exec(step);
      else step(instance);
      version += 1;
      instance.exec(`PRAGMA user_version = ${version}`);
      instance.exec('COMMIT');
    } catch (err) {
      instance.exec('ROLLBACK');
      throw err;
    }
  }
}

export function now(): string {
  return new Date().toISOString();
}

export function tx<T>(fn: () => T): T {
  const d = getDb();
  d.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    d.exec('COMMIT');
    return result;
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }
}

export function all<T>(sql: string, ...params: SQLInputValue[]): T[] {
  return getDb()
    .prepare(sql)
    .all(...params) as T[];
}

export function get<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
  return getDb()
    .prepare(sql)
    .get(...params) as T | undefined;
}

export function run(sql: string, ...params: SQLInputValue[]) {
  return getDb()
    .prepare(sql)
    .run(...params);
}

export function audit(userId: number | null, action: string, target = '') {
  run('INSERT INTO audit (at, user_id, action, target) VALUES (?, ?, ?, ?)', now(), userId, action, target);
  // nur die letzten 2000 Einträge behalten
  run('DELETE FROM audit WHERE id <= (SELECT id FROM audit ORDER BY id DESC LIMIT 1 OFFSET 2000)');
}
