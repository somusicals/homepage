import type { APIRoute } from 'astro';
import { renderContext } from '../server/render';
import { getDoc } from '../server/store';
import { themeColors } from '../lib/theme';

export const GET: APIRoute = () => {
  const site = getDoc('site');
  const theme = getDoc('theme');
  const colors = themeColors(theme);
  const manifest = {
    name: site.club.legalName,
    short_name: site.club.name,
    description: renderContext().t(getDoc('seo').defaults.description),
    lang: 'de',
    start_url: '/',
    display: 'browser',
    background_color: colors[theme.defaultMode],
    theme_color: colors[theme.defaultMode],
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
  return new Response(JSON.stringify(manifest, null, 2), {
    headers: { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
};
