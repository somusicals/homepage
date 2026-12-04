import type { APIRoute } from 'astro';
import { themeStylesheet } from '../server/themecss';

export const GET: APIRoute = ({ url }) => {
  const { css, hash } = themeStylesheet();
  // Mit passender Version in der Adresse darf der Browser lange zwischenspeichern
  const versioned = url.searchParams.get('v') === hash;
  return new Response(css, {
    headers: {
      'Content-Type': 'text/css; charset=utf-8',
      'Cache-Control': versioned ? 'public, max-age=31536000, immutable' : 'no-cache',
      ETag: `"${hash}"`,
    },
  });
};
