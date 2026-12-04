import type { APIRoute } from 'astro';
import { config } from '../server/config';
import { getDoc } from '../server/store';

export const GET: APIRoute = () => {
  // „Ganze Website verbergen“: Seiten tragen zusätzlich noindex; ohne Sitemap-Hinweis
  const hidden = getDoc('seo').indexing.noindex;
  const body = hidden
    ? 'User-agent: *\nDisallow: /admin\nDisallow: /api/\n'
    : `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${config.siteUrl}/sitemap.xml\n`;
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
};
