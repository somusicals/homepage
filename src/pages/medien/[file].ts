import type { APIRoute } from 'astro';
import { publicFile } from '../../server/media';
import { serveFile } from '../../server/files';

/** Bilder und Dateien aus der Mediathek. Dateinamen enthalten die Version → dauerhaft zwischenspeicherbar. */
export const GET: APIRoute = ({ params, request, url }) => {
  const file = publicFile(params.file ?? '');
  if (!file) return new Response('Nicht gefunden', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const name = url.searchParams.get('name') ?? undefined;
  return serveFile(request, file, { cache: 'public, max-age=31536000, immutable', downloadName: name?.slice(0, 120) });
};
