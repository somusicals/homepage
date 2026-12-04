/**
 * Sicherungsdateien: tar-Archiv → gzip → verschlüsselt (AES-256-GCM in Blöcken).
 *
 *   Kopf    "HPBAK1\n" | salt (16) | nonce-präfix (4)
 *   Block   u32be(final-bit | länge) | geheimtext | tag (16)        je höchstens 1 MiB Klartext
 *   nonce   präfix | u64be(blocknummer)
 *   AAD     kopf | u64be(blocknummer) | final (1 Byte)
 *
 * Der Dateischlüssel wird pro Datei aus dem Anwendungsschlüssel abgeleitet (HKDF, eigenes Salz). Blocknummer
 * und Final-Kennung sind mitsigniert: vertauschte, fehlende oder abgeschnittene Blöcke fallen auf.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable, Transform, type TransformCallback } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import { backupFileKey } from './secret';

const MAGIC = Buffer.from('HPBAK1\n', 'latin1');
const SALT = 16;
const PREFIX = 4;
const HEADER = MAGIC.length + SALT + PREFIX;
const TAG = 16;
const CHUNK = 1024 * 1024;
const FINAL = 0x8000_0000;

export class ArchiveError extends Error {
  constructor(
    readonly code: 'NOT_A_BACKUP' | 'WRONG_KEY' | 'CORRUPT' | 'TRUNCATED' | 'BAD_CONTENT',
    message: string,
  ) {
    super(message);
  }
}

const u64 = (n: number) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n));
  return b;
};
const nonce = (prefix: Buffer, index: number) => Buffer.concat([prefix, u64(index)]);
const aad = (header: Buffer, index: number, final: boolean) => Buffer.concat([header, u64(index), Buffer.from([final ? 1 : 0])]);

/* ---------- Verschlüsseln ---------- */

class EncryptStream extends Transform {
  private header: Buffer;
  private key: Buffer;
  private prefix: Buffer;
  private pending: Buffer[] = [];
  private pendingBytes = 0;
  private index = 0;

  constructor() {
    super();
    const salt = crypto.randomBytes(SALT);
    this.prefix = crypto.randomBytes(PREFIX);
    this.header = Buffer.concat([MAGIC, salt, this.prefix]);
    this.key = backupFileKey(salt);
    this.push(this.header);
  }

  private frame(data: Buffer, final: boolean): Buffer {
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, nonce(this.prefix, this.index));
    cipher.setAAD(aad(this.header, this.index, final));
    const body = Buffer.concat([cipher.update(data), cipher.final()]);
    const len = Buffer.alloc(4);
    // ">>> 0": das Bit-Oder liefert in JS eine vorzeichenbehaftete Zahl, writeUInt32BE braucht sie vorzeichenlos
    len.writeUInt32BE(((final ? FINAL : 0) | body.length) >>> 0);
    this.index += 1;
    return Buffer.concat([len, body, cipher.getAuthTag()]);
  }

  override _transform(chunk: Buffer, _enc: BufferEncoding, cb: TransformCallback) {
    this.pending.push(chunk);
    this.pendingBytes += chunk.length;
    // Ein Block wird erst geschrieben, wenn danach noch Daten kommen – der letzte trägt die Final-Kennung
    if (this.pendingBytes > CHUNK) {
      let all = Buffer.concat(this.pending);
      while (all.length > CHUNK) {
        this.push(this.frame(all.subarray(0, CHUNK), false));
        all = all.subarray(CHUNK);
      }
      this.pending = [all];
      this.pendingBytes = all.length;
    }
    cb();
  }

  override _flush(cb: TransformCallback) {
    this.push(this.frame(Buffer.concat(this.pending), true));
    cb();
  }
}

/* ---------- Entschlüsseln ---------- */

class DecryptStream extends Transform {
  private buf: Buffer = Buffer.alloc(0);
  private header?: Buffer;
  private key?: Buffer;
  private prefix?: Buffer;
  private index = 0;
  private done = false;

  override _transform(chunk: Buffer, _enc: BufferEncoding, cb: TransformCallback) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    try {
      this.drain();
      cb();
    } catch (err) {
      cb(err as Error);
    }
  }

  private drain() {
    if (!this.header) {
      if (this.buf.length < HEADER) return;
      const head = this.buf.subarray(0, HEADER);
      if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new ArchiveError('NOT_A_BACKUP', 'Das ist keine Sicherungsdatei dieser Website.');
      this.header = Buffer.from(head);
      this.prefix = this.header.subarray(MAGIC.length + SALT);
      this.key = backupFileKey(this.header.subarray(MAGIC.length, MAGIC.length + SALT));
      this.buf = this.buf.subarray(HEADER);
    }
    while (this.buf.length >= 4) {
      if (this.done) throw new ArchiveError('CORRUPT', 'Die Sicherungsdatei hat unerwartete Daten am Ende.');
      const word = this.buf.readUInt32BE(0);
      const final = (word & FINAL) !== 0;
      const len = word & ~FINAL;
      if (len > CHUNK + 16) throw new ArchiveError('CORRUPT', 'Die Sicherungsdatei ist beschädigt.');
      if (this.buf.length < 4 + len + TAG) return;
      const body = this.buf.subarray(4, 4 + len);
      const tag = this.buf.subarray(4 + len, 4 + len + TAG);
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.key!, nonce(this.prefix!, this.index));
      decipher.setAAD(aad(this.header!, this.index, final));
      decipher.setAuthTag(tag);
      let plain: Buffer;
      try {
        plain = Buffer.concat([decipher.update(body), decipher.final()]);
      } catch {
        throw this.index === 0
          ? new ArchiveError(
              'WRONG_KEY',
              'Die Sicherung lässt sich mit dem Schlüssel dieser Installation nicht öffnen. Stammt sie von einer anderen Installation, muss dieser Server mit deren Wiederherstellungsschlüssel als APP_SECRET laufen (siehe Anleitung).',
            )
          : new ArchiveError('CORRUPT', 'Die Sicherungsdatei ist beschädigt.');
      }
      this.index += 1;
      this.done = final;
      this.buf = this.buf.subarray(4 + len + TAG);
      this.push(plain);
    }
  }

  override _flush(cb: TransformCallback) {
    if (!this.header) return cb(new ArchiveError('NOT_A_BACKUP', 'Das ist keine Sicherungsdatei dieser Website.'));
    if (!this.done || this.buf.length) return cb(new ArchiveError('TRUNCATED', 'Die Sicherungsdatei ist unvollständig.'));
    cb();
  }
}

/* ---------- tar (ustar) ---------- */

export type ArchiveEntry = { name: string; file?: string; data?: Buffer; size: number; mtime?: Date };

function tarHeader(name: string, size: number, mtime: Date): Buffer {
  const h = Buffer.alloc(512);
  let prefix = '';
  let base = name;
  if (Buffer.byteLength(name) > 100) {
    const cut = name.lastIndexOf('/', name.length - 1);
    prefix = name.slice(0, cut);
    base = name.slice(cut + 1);
    if (cut < 0 || Buffer.byteLength(base) > 100 || Buffer.byteLength(prefix) > 155) throw new Error(`Dateiname zu lang: ${name}`);
  }
  const put = (value: string, offset: number, length: number) => h.write(value, offset, length, 'utf8');
  const octal = (n: number, length: number) => n.toString(8).padStart(length - 1, '0') + '\0';
  put(base, 0, 100);
  put(octal(0o644, 8), 100, 8);
  put(octal(0, 8), 108, 8);
  put(octal(0, 8), 116, 8);
  put(octal(size, 12), 124, 12);
  put(octal(Math.floor(mtime.getTime() / 1000), 12), 136, 12);
  h.fill(0x20, 148, 156);
  put('0', 156, 1);
  put('ustar\0', 257, 6);
  put('00', 263, 2);
  put(prefix, 345, 155);
  let sum = 0;
  for (const b of h) sum += b;
  put(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
  return h;
}

async function* tarStream(entries: ArchiveEntry[]): AsyncGenerator<Buffer> {
  for (const e of entries) {
    yield tarHeader(e.name, e.size, e.mtime ?? new Date());
    if (e.data) yield e.data;
    else if (e.file) {
      let written = 0;
      for await (const chunk of fs.createReadStream(e.file)) {
        written += (chunk as Buffer).length;
        yield chunk as Buffer;
      }
      if (written !== e.size) throw new Error(`Datei hat sich während der Sicherung verändert: ${e.name}`);
    }
    const pad = (512 - (e.size % 512)) % 512;
    if (pad) yield Buffer.alloc(pad);
  }
  yield Buffer.alloc(1024);
}

/** Schreibt eine verschlüsselte Sicherungsdatei */
export async function writeArchive(target: string, entries: ArchiveEntry[]): Promise<void> {
  await pipeline(Readable.from(tarStream(entries)), zlib.createGzip({ level: 6 }), new EncryptStream(), fs.createWriteStream(target, { flags: 'wx' }));
}

/** Ziel für den Inhalt einer Datei aus dem Archiv (z. B. ein fs.promises.FileHandle) */
export type Sink = { write(data: Buffer): Promise<unknown>; close(): Promise<void> };

type TarVisitor = {
  /** Für jede Datei: Ziel zum Schreiben zurückgeben (oder null zum Überspringen) */
  entry(name: string, size: number): Promise<Sink | null> | Sink | null;
  /** true beenden das Lesen vorzeitig (z. B. nach manifest.json) */
  stop?(name: string): boolean;
};

/** Liest eine Sicherungsdatei und gibt jede enthaltene Datei an visitor weiter */
export async function readArchive(file: string, visitor: TarVisitor): Promise<void> {
  const input = fs.createReadStream(file);
  const stopped = new Error('stop');
  try {
    await pipeline(input, new DecryptStream(), zlib.createGunzip(), async (source: AsyncIterable<Buffer>) => {
      let buf: Buffer = Buffer.alloc(0);
      let current: { name: string; remaining: number; pad: number; handle: Sink | null } | null = null;
      let ended = false;
      for await (const chunk of source) {
        buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
        for (;;) {
          if (ended) break;
          if (current) {
            if (current.remaining > 0) {
              if (!buf.length) break;
              const take = Math.min(buf.length, current.remaining);
              if (current.handle) await current.handle.write(buf.subarray(0, take));
              current.remaining -= take;
              buf = buf.subarray(take);
              if (current.remaining > 0) break;
            }
            if (buf.length < current.pad) break;
            buf = buf.subarray(current.pad);
            await current.handle?.close();
            const name = current.name;
            current = null;
            if (visitor.stop?.(name)) throw stopped;
            continue;
          }
          if (buf.length < 512) break;
          const h = buf.subarray(0, 512);
          buf = buf.subarray(512);
          if (h.every((b) => b === 0)) {
            ended = true;
            break;
          }
          const str = (o: number, l: number) => h.toString('utf8', o, o + l).replace(/\0.*$/s, '');
          const size = parseInt(str(124, 12).trim() || '0', 8);
          const type = str(156, 1) || '0';
          const prefix = str(345, 155);
          const name = prefix ? `${prefix}/${str(0, 100)}` : str(0, 100);
          if (!Number.isFinite(size) || size < 0) throw new ArchiveError('BAD_CONTENT', 'Die Sicherung enthält einen ungültigen Eintrag.');
          const handle = type === '0' ? await visitor.entry(name, size) : null;
          current = { name, remaining: size, pad: (512 - (size % 512)) % 512, handle };
        }
      }
      if (current) throw new ArchiveError('TRUNCATED', 'Die Sicherungsdatei ist unvollständig.');
    });
  } catch (err) {
    if (err === stopped) return;
    if (err instanceof ArchiveError) throw err;
    if ((err as NodeJS.ErrnoException).code === 'Z_DATA_ERROR') throw new ArchiveError('CORRUPT', 'Die Sicherungsdatei ist beschädigt.');
    throw err;
  } finally {
    input.destroy();
  }
}

/**
 * Liest manifest.json (erste Datei im Archiv) – prüft dabei auch den Schlüssel. Mit full: true wird die
 * ganze Datei entschlüsselt und entpackt (ohne etwas zu schreiben), damit beschädigte oder abgeschnittene
 * Dateien sofort auffallen und nicht erst beim Wiederherstellen.
 */
export async function readManifest<T>(file: string, { full = false }: { full?: boolean } = {}): Promise<T> {
  const chunks: Buffer[] = [];
  let complete = false;
  let first = true;
  const sink: Sink = {
    write: async (b) => void chunks.push(Buffer.from(b)),
    close: async () => void (complete = true),
  };
  await readArchive(file, {
    entry: (name, size) => {
      if (!first) return null;
      first = false;
      if (name !== 'manifest.json' || size > 1024 * 1024) throw new ArchiveError('BAD_CONTENT', 'Die Sicherung hat keine gültige Inhaltsangabe.');
      return sink;
    },
    stop: () => !full,
  });
  if (!complete) throw new ArchiveError('BAD_CONTENT', 'Die Sicherung hat keine gültige Inhaltsangabe.');
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as T;
  } catch {
    throw new ArchiveError('BAD_CONTENT', 'Die Sicherung hat keine gültige Inhaltsangabe.');
  }
}

/** Erlaubte Pfade im Archiv – alles andere wird beim Wiederherstellen abgelehnt */
export function safeArchivePath(root: string, name: string): string | null {
  if (!/^[\w./-]+$/.test(name) || name.split('/').some((p) => p === '' || p === '.' || p === '..')) return null;
  const target = path.resolve(root, name);
  return target.startsWith(root + path.sep) ? target : null;
}
