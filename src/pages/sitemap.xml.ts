import type { APIRoute } from 'astro';
import { config } from '../server/config';
import { getDoc, listNews, listPages } from '../server/store';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export const GET: APIRoute = () => {
  const urls: { loc: string; lastmod: string }[] = [];
  const hidden = getDoc('seo').indexing.noindex;
  if (!hidden) for (const p of listPages()) {
    if (p.status !== 'published' || p.noindex || p.slug === '404') continue;
    urls.push({ loc: `${config.siteUrl}/${p.slug}`.replace(/\/$/, '/'), lastmod: (p.publishedAt ?? p.updatedAt).slice(0, 10) });
  }
  if (!hidden) for (const n of listNews()) urls.push({ loc: `${config.siteUrl}/aktuelles/${n.slug}`, lastmod: n.updatedAt.slice(0, 10) });
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${esc(u.loc)}</loc><lastmod>${u.lastmod}</lastmod></url>`).join('\n')}
</urlset>
`;
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=600' } });
};
