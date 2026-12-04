/**
 * Sitzungs-Cookie des Pflege-Portals und sichere Rücksprung-Adressen.
 */
import type { AstroCookies } from 'astro';
import { SESSION_COOKIE } from './auth';
import { config } from './config';

const MAX_AGE = 30 * 24 * 60 * 60;

export function setSessionCookie(cookies: AstroCookies, token: string) {
  // Pfad "/": die Vorschau (?vorschau=1) auf den öffentlichen Seiten braucht die Anmeldung ebenfalls
  cookies.set(SESSION_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: config.secureCookies, maxAge: MAX_AGE });
}

export function clearSessionCookie(cookies: AstroCookies) {
  cookies.delete(SESSION_COOKIE, { path: '/' });
}

/** Nur Adressen innerhalb des Pflege-Portals sind als Rücksprung erlaubt */
export function safeNext(value: string | null | undefined): string {
  if (!value || !/^\/admin(\/[\w\-/]*)?(\?[\w\-=&%.]*)?$/.test(value)) return '/admin';
  return value;
}
