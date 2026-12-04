import type { APIRoute } from 'astro';
import { handleAdminApi } from '../../../server/adminapi';
import { json } from '../../../server/request';

/** Alle Anfragen des Pflege-Portals (Anmeldung prüft die Middleware) */
export const ALL: APIRoute = ({ request, params, locals }) => {
  if (!locals.user) return json({ ok: false, message: 'Bitte melde dich an.' }, 401);
  return handleAdminApi(request, params.path ?? '', locals.user, locals.sessionId);
};
