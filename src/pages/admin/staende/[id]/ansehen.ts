/** Startet die Vorschau eines geplanten Stands auf der ganzen Website (bis „Vorschau beenden“) */
import type { APIRoute } from 'astro';
import { config } from '../../../../server/config';
import { getRelease, STAND_COOKIE } from '../../../../server/releases';

export const GET: APIRoute = ({ params, cookies, redirect }) => {
  const release = getRelease(Number(params.id));
  if (!release || release.status === 'published') return redirect('/admin/staende', 302);
  cookies.set(STAND_COOKIE, String(release.id), { path: '/', httpOnly: true, sameSite: 'lax', secure: config.secureCookies });
  const first = release.pages[0];
  return redirect(first ? `/${first.slug}` : '/', 302);
};
