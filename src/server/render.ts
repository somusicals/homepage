/**
 * Alles, was die öffentlichen Seiten zum Darstellen brauchen – einmal pro Inhaltsstand berechnet.
 */
import { describeDate } from '../lib/dates';
import { isExternal, isLinkKeyword, mediaIdFromLink } from '../lib/links';
import { applyTokensHtml, applyTokensText, buildTokenContext, venueMapUrl, type TokenContext } from '../lib/tokens';
import { resolveOption, type Block } from '../lib/blocks';
import type { Docs, Media, Show } from '../lib/types';
import { seoInfo, type SeoInfo } from '../lib/seo';
import { config } from './config';
import { fileUrl } from './media';
import { contentVersion, getDoc, getMedia, mediaMap, shopUrl } from './store';

export type ShowInfo = Show & ReturnType<typeof describeDate> & { href: string };

export type Link = { href: string; external: boolean; download?: string };

export type RenderCtx = {
  site: Docs['site'];
  season: Docs['season'];
  nav: Docs['navigation'];
  theme: Docs['theme'];
  gallery: Docs['gallery'];
  contact: Docs['contact'];
  seo: Docs['seo'];
  /** Globale Element-Einstellungen */
  elements: Docs['elements'];
  /** Wirksame Darstellungs-Option eines Elements (Element → global → Standard) */
  opt: <T = unknown>(el: Record<string, unknown>, type: string, name: string) => T;
  /** Vorschau eines geplanten Stands (sonst leer) */
  stand?: StandView;
  shopUrl: string;
  /** Karte zum Spielort (eigener Link oder Google Maps) */
  venueMap: string;
  tokens: TokenContext;
  shows: ShowInfo[];
  premiere?: ShowInfo;
  lastShow?: ShowInfo;
  /** Ende der letzten Vorstellung (für „Vorverkauf läuft“) */
  seasonEnd?: string;
  /** Beginn der letzten Vorstellung, für die es noch Karten gibt (leer = alle ausverkauft) */
  lastOpenShow?: string;
  media: (id: string | undefined | null) => Media | undefined;
  link: (value: string | undefined | null) => Link | null;
  t: (text: string | undefined | null) => string;
  html: (html: string | undefined | null) => string;
};

/** Inhalte eines geplanten Stands für die Vorschau (ersetzen die veröffentlichten) */
export type StandView = {
  id: number;
  name: string;
  scheduledAt: string | null;
  season?: Docs['season'];
  navigation?: Docs['navigation'];
  pages: Map<number, Block[]>;
};

/** Was die Seiten über die Anfrage wissen müssen (Astro.locals) */
type Locals = { stand?: StandView };

let cache: { version: number; ctx: Map<number, RenderCtx> } | undefined;

/** Darstellungs-Kontext; mit Astro.locals auch für die Vorschau eines geplanten Stands */
export function renderContext(locals?: Locals): RenderCtx {
  const version = contentVersion();
  if (cache?.version !== version) cache = { version, ctx: new Map() };
  const stand = locals?.stand;
  const key = stand?.id ?? 0;
  const hit = cache.ctx.get(key);
  if (hit) return hit;
  const ctx = buildContext(stand);
  cache.ctx.set(key, ctx);
  return ctx;
}

function buildContext(stand: StandView | undefined): RenderCtx {
  const site = getDoc('site');
  const season = stand?.season ?? getDoc('season');
  const shop = shopUrl();
  const tokens = buildTokenContext(site, season, shop);
  mediaMap();

  const link = (value: string | undefined | null): Link | null => {
    const v = (value ?? '').trim();
    if (!v) return null;
    if (isLinkKeyword(v)) {
      switch (v) {
        case 'shop':
          return { href: shop, external: false };
        case 'karte':
          return venueMapUrl(site) ? { href: venueMapUrl(site), external: true } : null;
        case 'email':
          return site.club.email ? { href: `mailto:${site.club.email}`, external: false } : null;
        case 'kalender':
          return { href: '/termine.ics', external: false };
      }
    }
    const mediaId = mediaIdFromLink(v);
    if (mediaId) {
      const m = getMedia(mediaId);
      return m ? { href: fileUrl(m), external: false, download: m.filename } : null;
    }
    // „external“ = öffnet in neuem Tab; der eigene Ticketshop öffnet im selben Fenster
    return { href: v, external: isExternal(v) && !v.startsWith(shop) };
  };

  const shows: ShowInfo[] = [...season.shows]
    .filter((s) => s.start)
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((s) => ({ ...s, ...describeDate(s.start), href: link(s.ticketUrl)?.href ?? shop }));
  const lastShow = shows[shows.length - 1];
  const seasonEnd = lastShow ? new Date(Date.parse(lastShow.start) + season.durationMinutes * 60_000).toISOString() : undefined;
  const lastOpenShow = shows.filter((s) => !s.soldOut).at(-1)?.start;

  const elements = getDoc('elements');
  const ctx: RenderCtx = {
    site,
    elements,
    opt: <T,>(el: Record<string, unknown>, type: string, name: string) => resolveOption(el, type, name, elements) as T,
    season,
    nav: stand?.navigation ?? getDoc('navigation'),
    theme: getDoc('theme'),
    gallery: getDoc('gallery'),
    contact: getDoc('contact'),
    seo: getDoc('seo'),
    stand,
    shopUrl: shop,
    venueMap: venueMapUrl(site),
    tokens,
    shows,
    premiere: shows[0],
    lastShow,
    seasonEnd,
    lastOpenShow,
    media: (id) => getMedia(id),
    link,
    t: (text) => applyTokensText(text ?? '', tokens),
    html: (html) => applyTokensHtml(html ?? '', tokens),
  };
  return ctx;
}

/** Angaben für die Google-Vorschau im Pflege-Portal */
export function adminSeoInfo(): SeoInfo {
  const ctx = renderContext();
  const tokens = Object.fromEntries(Object.entries(ctx.tokens).map(([k, v]) => [k, v.text]));
  return seoInfo(ctx.seo, ctx.site, config.siteUrl, tokens);
}

export const soldOutLabel = 'Alle Vorstellungen ausverkauft';

/** Zustand des Vorverkaufs zu einem Zeitpunkt */
export function saleState(ctx: RenderCtx, now = Date.now()): { state: 'upcoming' | 'on-sale' | 'sold-out' | 'over' | 'none'; label: string } {
  const start = Date.parse(ctx.season.saleStart);
  const end = ctx.seasonEnd ? Date.parse(ctx.seasonEnd) : NaN;
  if (Number.isNaN(end)) return { state: 'none', label: '' };
  if (!Number.isNaN(start) && now < start) return { state: 'upcoming', label: `Vorverkauf ab ${ctx.tokens.vorverkauf.text}` };
  // Ausverkauft, wenn es für keine kommende Vorstellung mehr Karten gibt
  const lastOpen = ctx.lastOpenShow ? Date.parse(ctx.lastOpenShow) : NaN;
  if (now < end && (Number.isNaN(lastOpen) || now >= lastOpen)) return { state: 'sold-out', label: soldOutLabel };
  if (now < end) return { state: 'on-sale', label: 'Vorverkauf läuft' };
  return { state: 'over', label: 'Danke für eine tolle Saison!' };
}

/** Initialen für Personen ohne Foto */
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 3)
    .join('')
    .toUpperCase();
