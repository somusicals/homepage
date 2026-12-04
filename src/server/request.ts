/**
 * Hilfen rund um Anfragen: Client-IP hinter dem Reverse-Proxy, Origin-Prüfung, Body-Limits.
 */
import net from 'node:net';
import { config } from './config';

function isPrivate(ip: string): boolean {
  const addr = ip.replace(/^::ffff:/, '');
  if (net.isIPv4(addr)) {
    const [a, b] = addr.split('.').map(Number);
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  if (net.isIPv6(addr)) {
    const lower = addr.toLowerCase();
    return lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80');
  }
  return false;
}

/** Besucher-IP: hinter einem vertrauenswürdigen Proxy der letzte Eintrag in X-Forwarded-For */
export function clientIp(request: Request, socketAddress: string | undefined): string {
  const socket = socketAddress ?? 'unbekannt';
  const trust = config.trustProxy === 'all' || (config.trustProxy === 'private' && isPrivate(socket));
  if (!trust) return socket;
  const forwarded = request.headers.get('x-forwarded-for');
  if (!forwarded) return socket;
  const parts = forwarded
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  return parts[parts.length - 1] ?? socket;
}

/** Stammt die Anfrage von unserer eigenen Seite? (Schutz gegen Cross-Site-Request-Forgery) */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  if (!origin) return site === 'same-origin' || site === 'none';
  if (origin === config.siteOrigin) return true;
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  const proto = request.headers.get('x-forwarded-proto') ?? new URL(request.url).protocol.replace(':', '');
  return Boolean(host) && origin === `${proto}://${host}`;
}

export class BodyTooLargeError extends Error {}

/** Liest den Body mit Größenlimit */
export async function readBody(request: Request, maxBytes: number): Promise<Buffer> {
  const length = Number(request.headers.get('content-length') ?? '0');
  if (length > maxBytes) throw new BodyTooLargeError();
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new BodyTooLargeError();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export async function readForm(request: Request, maxBytes: number): Promise<FormData> {
  const body = await readBody(request, maxBytes);
  return new Response(new Uint8Array(body), { headers: { 'content-type': request.headers.get('content-type') ?? '' } }).formData();
}

export async function readJson<T = unknown>(request: Request, maxBytes = 2 * 1024 * 1024): Promise<T> {
  const body = await readBody(request, maxBytes);
  return JSON.parse(body.toString('utf8')) as T;
}

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
}
