/**
 * YouTube-Videos: Adresse prüfen und die Video-ID herauslesen.
 * Eingebunden wird immer über youtube-nocookie.com und erst nach einem Klick (Zwei-Klick-Lösung).
 */

const ID = /^[\w-]{11}$/;

/** Video-ID aus einer YouTube-Adresse (watch, youtu.be, shorts, embed, live) oder der ID selbst; sonst null */
export function youtubeId(input: string): string | null {
  const value = input.trim();
  if (!value) return null;
  if (ID.test(value)) return value;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = url.pathname.split('/')[1] ?? null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') id = url.searchParams.get('v');
    else {
      const m = /^\/(?:embed|shorts|live|v)\/([^/?#]+)/.exec(url.pathname);
      id = m?.[1] ?? null;
    }
  }
  return id && ID.test(id) ? id : null;
}

/** Startzeit in Sekunden aus ?t=1m30s / ?t=90 / ?start=90 */
export function youtubeStart(input: string): number {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  } catch {
    return 0;
  }
  const raw = url.searchParams.get('t') ?? url.searchParams.get('start') ?? '';
  if (/^\d+$/.test(raw)) return Number(raw);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(raw);
  if (!m || !raw) return 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

/** Adresse des eingebetteten Players (ohne Cookies, startet direkt nach dem Klick) */
export function youtubeEmbedUrl(id: string, start = 0): string {
  const params = new URLSearchParams({ autoplay: '1', rel: '0', modestbranding: '1', playsinline: '1' });
  if (start > 0) params.set('start', String(start));
  return `https://www.youtube-nocookie.com/embed/${id}?${params}`;
}

/** Normale Adresse zum Ansehen auf YouTube (Link für Besucher ohne Einwilligung) */
export function youtubeWatchUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`;
}
