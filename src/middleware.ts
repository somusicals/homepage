/**
 * Läuft vor jeder Anfrage: Ersteinrichtung, Anmeldung, Zugriffsschutz, Weiterleitungen und Sicherheits-Header.
 */
import { defineMiddleware } from 'astro:middleware';
import { currentSetupCode, SESSION_COOKIE, sessionUser, userCount } from './server/auth';
import { isRestoring, startBackupScheduler } from './server/backup';
import { config } from './server/config';
import { getDb } from './server/db';
import { serveFile } from './server/files';
import { ensureMediaDirs, iconPath } from './server/media';
import { isSameOrigin, json } from './server/request';
import { STAND_COOKIE, standView, startReleaseScheduler } from './server/releases';
import { seed } from './server/seed';
import { ensureSeoDoc, getDoc } from './server/store';

/* ---------- Ersteinrichtung (einmalig beim Start) ---------- */

let ready: Promise<void> | undefined;
export function ensureReady(): Promise<void> {
  ready ??= (async () => {
    getDb();
    ensureMediaDirs();
    await seed();
    ensureSeoDoc();
    if (userCount() === 0) currentSetupCode();
    startBackupScheduler();
    startReleaseScheduler();
  })().catch((err) => {
    ready = undefined;
    throw err;
  });
  return ready;
}

/* ---------- Sicherheits-Header ---------- */

const csp = (admin: boolean) =>
  [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    `img-src 'self' data:${admin ? ' blob:' : ''}`,
    "font-src 'self'",
    "connect-src 'self'",
    "manifest-src 'self'",
    // YouTube-Videos laden erst nach einem Klick (Zwei-Klick-Lösung), dann über die Domain ohne Cookies
    `frame-src 'self'${admin ? '' : ' https://www.youtube-nocookie.com'}`,
    "frame-ancestors 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    ...(config.secureCookies ? ['upgrade-insecure-requests'] : []),
  ].join('; ');

function withHeaders(response: Response, opts: { admin: boolean; private: boolean }): Response {
  // Antworten mit unveränderlichen Headern (z. B. Weiterleitungen von fetch) kopieren
  let res = response;
  try {
    res.headers.set('X-Content-Type-Options', 'nosniff');
  } catch {
    res = new Response(response.body, response);
    res.headers.set('X-Content-Type-Options', 'nosniff');
  }
  const h = res.headers;
  const type = h.get('content-type') ?? '';
  if (type.includes('text/html')) {
    h.set('Content-Security-Policy', csp(opts.admin));
    h.set('X-Frame-Options', 'SAMEORIGIN');
    h.set('Cross-Origin-Opener-Policy', 'same-origin');
    if (!h.has('Cache-Control')) h.set('Cache-Control', opts.private ? 'private, no-store' : 'no-cache');
  }
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  if (opts.admin) {
    h.set('Cache-Control', 'no-store');
    h.set('X-Robots-Tag', 'noindex, nofollow');
  }
  return res;
}

/* ---------- Zugriffsschutz ---------- */

const PUBLIC_ADMIN_PAGES = /^\/admin\/(anmelden|einrichtung|passwort-vergessen|passwort)$/;

function cookieValue(request: Request, name: string): string | undefined {
  const raw = request.headers.get('cookie');
  if (!raw) return undefined;
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

const redirect = (location: string, status = 302) => new Response(null, { status, headers: { Location: location, 'Cache-Control': 'no-store' } });

function findRedirect(path: string): string | null {
  const lower = path.toLowerCase();
  const hit = getDoc('redirects').items.find((r) => r.from.toLowerCase().replace(/\/+$/, '') === lower);
  if (!hit) return null;
  if (hit.to === 'shop') return getDoc('site').links.shopUrl || config.shopUrlDefault;
  return hit.to;
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { request, url, locals } = context;
  const path = url.pathname;

  // Statische Bundles brauchen nichts davon
  if (path.startsWith('/_astro/')) return next();

  await ensureReady();

  // Während einer Wiederherstellung (wenige Sekunden) ist die Datenbank geschlossen
  if (isRestoring() && path !== '/healthz') {
    const res = path.startsWith('/api/')
      ? json({ ok: false, message: 'Die Website wird gerade wiederhergestellt. Bitte gleich noch einmal versuchen.' }, 503, { 'Retry-After': '10' })
      : new Response('Die Website wird gerade gewartet. Bitte versuche es in ein paar Sekunden noch einmal.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '10', 'Cache-Control': 'no-store' },
        });
    return withHeaders(res, { admin: false, private: true });
  }

  // Adressen vereinheitlichen
  if (request.method === 'GET' || request.method === 'HEAD') {
    if (path.length > 1 && path.endsWith('/')) return redirect(path.replace(/\/+$/, '') + url.search, 301);
    if (path.endsWith('.html')) return redirect(path.replace(/(\/index)?\.html$/, '') + url.search || '/', 301);
    // Nur für Seiten – Medien und Schnittstelle (z. B. Sicherungs-IDs mit „T“ und „Z“) bleiben, wie sie sind
    if (/[A-Z]/.test(path) && !path.startsWith('/medien/') && !path.startsWith('/api/')) return redirect(path.toLowerCase() + url.search, 301);
    const icon = iconPath(path.slice(1));
    if (icon) return withHeaders(serveFile(request, icon, { cache: 'public, max-age=86400' }), { admin: false, private: false });
  }

  const token = cookieValue(request, SESSION_COOKIE);
  const user = token ? sessionUser(token) : null;
  if (user) {
    locals.user = user;
    locals.sessionId = token;
    // Vorschau eines geplanten Stands auf der ganzen Website (Cookie aus /admin/staende/<id>/ansehen)
    const standId = Number(cookieValue(request, STAND_COOKIE));
    if (standId && !path.startsWith('/admin') && !path.startsWith('/api/')) locals.stand = standView(standId);
  }

  const isAdminPage = path === '/admin' || path.startsWith('/admin/');
  const isApi = path.startsWith('/api/');
  const isAdminApi = path.startsWith('/api/admin/');
  const admin = isAdminPage || isAdminApi;

  // Schutz gegen Cross-Site-Request-Forgery für alle ändernden Anfragen (API und Formulare des Pflege-Portals)
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && !isSameOrigin(request)) {
    const res = isApi ? json({ ok: false, message: 'Anfrage von fremder Seite abgelehnt.' }, 403) : new Response('Anfrage von fremder Seite abgelehnt.', { status: 403 });
    return withHeaders(res, { admin, private: true });
  }

  if (isAdminPage && !user && !PUBLIC_ADMIN_PAGES.test(path)) {
    const target = userCount() === 0 ? '/admin/einrichtung' : `/admin/anmelden?weiter=${encodeURIComponent(path + url.search)}`;
    return withHeaders(redirect(target), { admin: true, private: true });
  }
  if (isAdminApi && !user) {
    return withHeaders(json({ ok: false, message: 'Bitte melde dich an.' }, 401), { admin: true, private: true });
  }

  let response = await next();

  // Weiterleitungen (nur, wenn es die Adresse sonst nicht gibt)
  if (response.status === 404 && (request.method === 'GET' || request.method === 'HEAD') && !admin && !isApi) {
    const target = findRedirect(path);
    if (target) response = redirect(target, 301);
  }

  return withHeaders(response, { admin, private: Boolean(user) });
});
