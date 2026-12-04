import type { APIRoute } from 'astro';
import { destroySession } from '../../server/auth';
import { clearSessionCookie } from '../../server/session';

export const POST: APIRoute = ({ locals, cookies, redirect }) => {
  destroySession(locals.sessionId);
  clearSessionCookie(cookies);
  return redirect('/admin/anmelden?abgemeldet=1', 303);
};

export const GET: APIRoute = ({ redirect }) => redirect('/admin', 302);
