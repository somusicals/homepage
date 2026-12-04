import type { APIRoute } from 'astro';
import { contactErrors, handleContact, type ContactResult } from '../../server/contact';
import { clientIp, isSameOrigin, json, readForm } from '../../server/request';

/** Kontaktformular absenden (mit JavaScript als JSON-Antwort, ohne als Weiterleitung zurück zur Seite) */
export const POST: APIRoute = async ({ request, clientAddress }) => {
  const wantsJson = (request.headers.get('accept') ?? '').includes('application/json');
  let back = '/kontakt';

  const respond = (result: ContactResult) => {
    if (wantsJson) return json(result, result.ok ? 200 : result.code === 'limit' ? 429 : 400);
    const url = new URL(back, 'http://x');
    url.searchParams.delete('gesendet');
    url.searchParams.delete('fehler');
    url.searchParams.set(result.ok ? 'gesendet' : 'fehler', result.ok ? '1' : result.code);
    return new Response(null, { status: 303, headers: { Location: `${url.pathname}${url.search}#kontaktformular`, 'Cache-Control': 'no-store' } });
  };

  if (!isSameOrigin(request)) return json({ ok: false, code: 'invalid', message: contactErrors.invalid }, 403);

  let form: FormData;
  try {
    form = await readForm(request, 64 * 1024);
  } catch {
    return respond({ ok: false, code: 'invalid', message: contactErrors.invalid });
  }
  const field = (name: string) => {
    const v = form.get(name);
    return typeof v === 'string' ? v : '';
  };
  const zurueck = field('zurueck');
  if (/^\/(?!\/)[\w\-/]*$/.test(zurueck)) back = zurueck;

  const result = await handleContact(
    { thema: field('thema'), name: field('name'), email: field('email'), nachricht: field('nachricht'), website: field('website'), t: field('t') },
    clientIp(request, clientAddress),
  );
  return respond(result);
};
