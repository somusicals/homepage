/**
 * Kleiner S3-Client (Signatur V4) für externe Sicherungen: hochladen, herunterladen, auflisten, löschen.
 * Funktioniert mit AWS S3 und S3-kompatiblen Speichern (z. B. Hetzner, IONOS, Cloudflare R2, MinIO, Wasabi).
 * Ohne Zusatzpakete; große Dateien werden gestreamt.
 */
import crypto from 'node:crypto';
import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { pipeline } from 'node:stream/promises';

export type S3Config = {
  endpoint: string;
  bucket: string;
  region: string;
  prefix: string;
  forcePathStyle: boolean;
  accessKeyId: string;
  secretAccessKey: string;
};

export type S3Object = { key: string; size: number; lastModified: string };

export class S3Error extends Error {
  constructor(
    message: string,
    readonly status = 0,
    readonly code = '',
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 60_000;

const sha256Hex = (data: string | Buffer) => crypto.createHash('sha256').update(data).digest('hex');
const hmac = (key: Buffer | string, data: string) => crypto.createHmac('sha256', key).update(data).digest();
/** URI-Kodierung nach RFC 3986 (wie von S3 verlangt) */
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/* ---------- Ziel-Adressen prüfen ---------- */

/** Link-Local- und Metadaten-Adressen (Cloud-Metadaten-Dienste) sind als Ziel gesperrt */
function blockedAddress(address: string): boolean {
  const v4 = address.startsWith('::ffff:') ? address.slice(7) : address;
  if (net.isIPv4(v4)) {
    const [a, b] = v4.split('.').map(Number);
    return a === 0 || (a === 169 && b === 254);
  }
  const lower = address.toLowerCase();
  return lower === '::' || /^fe[89ab]/.test(lower);
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void;

function guardedLookup(hostname: string, options: dns.LookupOptions, callback: LookupCallback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '');
    const list = addresses as dns.LookupAddress[];
    if (!list.length || list.some((a) => blockedAddress(a.address))) {
      return callback(Object.assign(new Error('Diese Adresse ist als Speicherziel nicht erlaubt.'), { code: 'EBLOCKED' }), '');
    }
    if (options.all) callback(null, list);
    else callback(null, list[0].address, list[0].family);
  });
}

export function checkEndpoint(endpoint: string): string | null {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return 'Die Adresse des Speichers ist ungültig (Beispiel: https://s3.eu-central-1.amazonaws.com).';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'Die Adresse des Speichers muss mit https:// beginnen.';
  if (url.username || url.password || url.search || url.hash) return 'Die Adresse des Speichers darf keine Zugangsdaten oder Parameter enthalten.';
  if (net.isIP(url.hostname.replace(/^\[|\]$/g, '')) && blockedAddress(url.hostname.replace(/^\[|\]$/g, ''))) return 'Diese Adresse ist als Speicherziel nicht erlaubt.';
  return null;
}

/* ---------- Signieren und Senden ---------- */

type Target = { url: URL; host: string; canonicalUri: string; canonicalQuery: string };

function target(cfg: S3Config, key: string, query: Record<string, string>): Target {
  const base = new URL(cfg.endpoint);
  const basePath = base.pathname.replace(/\/+$/, '');
  const keyPath = key ? `/${key.split('/').map(enc).join('/')}` : '';
  const virtual = !cfg.forcePathStyle;
  const host = virtual ? `${cfg.bucket}.${base.host}` : base.host;
  const canonicalUri = virtual ? `${basePath}${keyPath || '/'}` : `${basePath}/${enc(cfg.bucket)}${keyPath}`;
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((k) => `${enc(k)}=${enc(query[k])}`)
    .join('&');
  const url = new URL(`${base.protocol}//${host}${canonicalUri}${canonicalQuery ? `?${canonicalQuery}` : ''}`);
  return { url, host, canonicalUri, canonicalQuery };
}

function signedHeaders(cfg: S3Config, method: string, t: Target, payloadHash: string, extra: Record<string, string>): Record<string, string> {
  const amzDate = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const day = amzDate.slice(0, 8);
  const headers: Record<string, string> = { host: t.host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate };
  for (const [k, v] of Object.entries(extra)) headers[k.toLowerCase()] = v;
  const names = Object.keys(headers).sort();
  const canonical = [method, t.canonicalUri, t.canonicalQuery, names.map((n) => `${n}:${headers[n].trim()}\n`).join(''), names.join(';'), payloadHash].join('\n');
  const region = cfg.region || 'us-east-1';
  const scope = `${day}/${region}/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonical)].join('\n');
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${cfg.secretAccessKey}`, day), region), 's3'), 'aws4_request');
  const signature = crypto.createHmac('sha256', signingKey).update(toSign).digest('hex');
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`;
  return headers;
}

type Body = { data: Buffer } | { file: string; size: number; sha256: string };
type Result = { status: number; headers: http.IncomingHttpHeaders; body: Buffer };

const tag = (xml: string, name: string) => xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1] ?? '';
const xmlText = (s: string) =>
  s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e: string) => {
    const map: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
    if (map[e.toLowerCase()]) return map[e.toLowerCase()];
    const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : m;
  });

function friendlyError(status: number, code: string, message: string): S3Error {
  const known: Record<string, string> = {
    AccessDenied: 'Zugriff verweigert – bitte Zugangsschlüssel und Berechtigungen prüfen.',
    InvalidAccessKeyId: 'Der Zugangsschlüssel (Access Key) ist unbekannt.',
    SignatureDoesNotMatch: 'Der geheime Schlüssel (Secret Key) passt nicht – oder die Region stimmt nicht.',
    NoSuchBucket: 'Den Bucket gibt es nicht – bitte den Namen prüfen.',
    AuthorizationHeaderMalformed: 'Die Region passt nicht zu diesem Speicher.',
    PermanentRedirect: 'Der Bucket liegt unter einer anderen Adresse oder Region.',
    NoSuchKey: 'Die Datei gibt es im externen Speicher nicht (mehr).',
  };
  const text = known[code] ?? (message ? `Der Speicher meldet: ${message}` : `Der Speicher antwortet mit Fehler ${status}.`);
  return new S3Error(text, status, code);
}

function networkError(err: NodeJS.ErrnoException): S3Error {
  const map: Record<string, string> = {
    ENOTFOUND: 'Der Speicher-Server wurde nicht gefunden – bitte die Adresse prüfen.',
    EAI_AGAIN: 'Der Speicher-Server wurde nicht gefunden – bitte die Adresse prüfen.',
    ECONNREFUSED: 'Der Speicher-Server lehnt die Verbindung ab.',
    ETIMEDOUT: 'Der Speicher-Server antwortet nicht.',
    ECONNRESET: 'Die Verbindung zum Speicher wurde unterbrochen.',
    EBLOCKED: 'Diese Adresse ist als Speicherziel nicht erlaubt.',
    CERT_HAS_EXPIRED: 'Das Zertifikat des Speicher-Servers ist abgelaufen.',
    DEPTH_ZERO_SELF_SIGNED_CERT: 'Der Speicher-Server hat kein gültiges Zertifikat.',
    ERR_TLS_CERT_ALTNAME_INVALID: 'Das Zertifikat passt nicht zur Adresse – bei Pfad-Adressierung „Bucket im Pfad“ einschalten.',
  };
  return new S3Error(map[err.code ?? ''] ?? `Verbindung zum Speicher fehlgeschlagen (${err.code ?? err.message}).`, 0, err.code ?? '');
}

function send(cfg: S3Config, method: string, key: string, opts: { query?: Record<string, string>; body?: Body; toFile?: string; headers?: Record<string, string> } = {}): Promise<Result> {
  const problem = checkEndpoint(cfg.endpoint);
  if (problem) return Promise.reject(new S3Error(problem));
  const t = target(cfg, key, opts.query ?? {});
  const body = opts.body;
  const payloadHash = !body ? sha256Hex('') : 'data' in body ? sha256Hex(body.data) : body.sha256;
  const extra: Record<string, string> = { ...(opts.headers ?? {}) };
  if (body) extra['content-length'] = String('data' in body ? body.data.length : body.size);
  const headers = signedHeaders(cfg, method, t, payloadHash, extra);
  const mod = t.url.protocol === 'https:' ? https : http;

  return new Promise<Result>((resolve, reject) => {
    const req = mod.request(t.url, { method, headers, lookup: guardedLookup as never, timeout: TIMEOUT_MS }, (res) => {
      const status = res.statusCode ?? 0;
      if (opts.toFile && status >= 200 && status < 300) {
        pipeline(res, fs.createWriteStream(opts.toFile))
          .then(() => resolve({ status, headers: res.headers, body: Buffer.alloc(0) }))
          .catch((err: NodeJS.ErrnoException) => reject(networkError(err)));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (c: Buffer) => {
        size += c.length;
        if (size <= 4 * 1024 * 1024) chunks.push(c);
      });
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        if (status >= 300) {
          const xml = buf.toString('utf8');
          return reject(friendlyError(status, tag(xml, 'Code'), xmlText(tag(xml, 'Message'))));
        }
        resolve({ status, headers: res.headers, body: buf });
      });
      res.on('error', (err: NodeJS.ErrnoException) => reject(networkError(err)));
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    req.on('error', (err: NodeJS.ErrnoException) => reject(networkError(err)));
    if (!body) req.end();
    else if ('data' in body) req.end(body.data);
    else pipeline(fs.createReadStream(body.file), req).catch((err: NodeJS.ErrnoException) => reject(networkError(err)));
  });
}

/* ---------- Operationen ---------- */

async function fileSha256(file: string): Promise<string> {
  const h = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) h.update(chunk as Buffer);
  return h.digest('hex');
}

export async function putFile(cfg: S3Config, key: string, file: string): Promise<void> {
  const size = fs.statSync(file).size;
  await send(cfg, 'PUT', key, { body: { file, size, sha256: await fileSha256(file) }, headers: { 'content-type': 'application/octet-stream' } });
}

export async function getFile(cfg: S3Config, key: string, toFile: string): Promise<void> {
  await send(cfg, 'GET', key, { toFile });
}

export async function deleteObject(cfg: S3Config, key: string): Promise<void> {
  await send(cfg, 'DELETE', key);
}

export async function listObjects(cfg: S3Config, prefix: string, max = 10_000): Promise<S3Object[]> {
  const out: S3Object[] = [];
  let token = '';
  do {
    const query: Record<string, string> = { 'list-type': '2', prefix };
    if (token) query['continuation-token'] = token;
    const { body } = await send(cfg, 'GET', '', { query });
    const xml = body.toString('utf8');
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      out.push({ key: xmlText(tag(m[1], 'Key')), size: Number(tag(m[1], 'Size')) || 0, lastModified: tag(m[1], 'LastModified') });
    }
    token = tag(xml, 'IsTruncated') === 'true' ? xmlText(tag(xml, 'NextContinuationToken')) : '';
  } while (token && out.length < max);
  return out;
}

/** Prüft Lesen, Schreiben und Löschen mit einer kleinen Testdatei */
export async function testConnection(cfg: S3Config): Promise<void> {
  await listObjects(cfg, cfg.prefix, 1);
  const key = `${cfg.prefix}.verbindungstest-${crypto.randomBytes(4).toString('hex')}`;
  await send(cfg, 'PUT', key, { body: { data: Buffer.from('ok') }, headers: { 'content-type': 'text/plain' } });
  await deleteObject(cfg, key);
}
