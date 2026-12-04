/**
 * Vorschau, wie eine Seite in den Google-Suchergebnissen ungefähr aussieht.
 */
import { composeTitle, fillTokens, type SeoInfo } from '../lib/seo';

type Props = { info: SeoInfo; title: string; seoTitle?: string; description?: string; fallbackDescription?: string; path: string; home?: boolean; noindex?: boolean };

export function SnippetPreview({ info, title, seoTitle, description, fallbackDescription, path, home = false, noindex = false }: Props) {
  const t = (s: string | undefined) => fillTokens(s ?? '', info.tokens).trim();
  const base = t(seoTitle) || (home ? t(info.homeTitle) || t(title) || info.clubName : t(title));
  const full = home ? base : composeTitle(base, t(info.suffix), info.separator);
  const desc = t(description) || t(fallbackDescription) || t(info.defaultDescription);
  const url = new URL(path || '/', info.siteUrl);
  const crumbs = [url.host, ...url.pathname.split('/').filter(Boolean)].join(' › ');
  return (
    <figure class="snippet">
      <figcaption class="snippet-caption">So ungefähr erscheint die Seite bei Google</figcaption>
      {noindex || info.noindex ? (
        <p class="snippet-hidden">
          {info.noindex ? 'Die ganze Website ist in den SEO-Einstellungen vor Suchmaschinen verborgen.' : 'Diese Seite wird Suchmaschinen nicht angezeigt.'}
        </p>
      ) : (
        <div class="snippet-body">
          <span class="snippet-site">{info.clubName}</span>
          <span class="snippet-url">{crumbs}</span>
          <span class="snippet-title">{full || 'Ohne Titel'}</span>
          <span class="snippet-desc">{desc || 'Ohne Beschreibung wählt Google selbst einen Textausschnitt der Seite.'}</span>
        </div>
      )}
    </figure>
  );
}
