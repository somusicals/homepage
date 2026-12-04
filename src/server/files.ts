/** Ausliefern von Dateien aus dem Datenverzeichnis (Medien, Symbole) mit ETag und Zwischenspeicher */
import fs from 'node:fs';
import { Readable } from 'node:stream';

const types: Record<string, string> = {
  avif: 'image/avif',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  png: 'image/png',
  ico: 'image/x-icon',
  pdf: 'application/pdf',
};

export function serveFile(request: Request, file: string, opts: { cache: string; downloadName?: string; attachment?: boolean }): Response {
  const stat = fs.statSync(file);
  const etag = `"${stat.size.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}"`;
  const ext = file.split('.').pop()?.toLowerCase() ?? '';
  const headers: Record<string, string> = {
    'Content-Type': types[ext] ?? 'application/octet-stream',
    'Cache-Control': opts.cache,
    ETag: etag,
    'Last-Modified': stat.mtime.toUTCString(),
    'X-Content-Type-Options': 'nosniff',
  };
  if (opts.downloadName) {
    const ascii = opts.downloadName.replace(/[^\w.-]+/g, '_');
    headers['Content-Disposition'] = `${opts.attachment ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(opts.downloadName)}`;
  }
  if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
  if (request.method === 'HEAD') return new Response(null, { headers: { ...headers, 'Content-Length': String(stat.size) } });
  const stream = Readable.toWeb(fs.createReadStream(file)) as ReadableStream;
  return new Response(stream, { headers: { ...headers, 'Content-Length': String(stat.size) } });
}
