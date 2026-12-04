/** Beendet die Vorschau eines geplanten Stands und führt zur Seite zurück (jetzt wieder mit den veröffentlichten Inhalten) */
import type { APIRoute } from 'astro';
import { STAND_COOKIE } from '../../../server/releases';

export const GET: APIRoute = ({ cookies, redirect, url }) => {
  cookies.delete(STAND_COOKIE, { path: '/' });
  const back = url.searchParams.get('weiter') ?? '';
  // Nur eigene Adressen (kein „//andere-seite.de“ oder „/\andere-seite.de“)
  return redirect(/^\/(?![/\\])/.test(back) ? back : '/admin/staende', 302);
};
