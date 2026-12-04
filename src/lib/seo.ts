/**
 * Seitentitel und Beschreibungen für Suchmaschinen – gemeinsam für die Website und die Vorschau im Pflege-Portal.
 */
import type { SeoDoc, SiteDoc } from './types';

/** Was die Titel-Vorschau im Pflege-Portal braucht */
export type SeoInfo = {
  siteUrl: string;
  clubName: string;
  /** Kurzname (Standard-Zusatz hinter Seitentiteln) */
  shortName: string;
  homeTitle: string;
  suffix: string;
  separator: string;
  defaultDescription: string;
  noindex: boolean;
  /** Platzhalter als reiner Text (z. B. saison → „Frühlingskonzert 2027“) */
  tokens: Record<string, string>;
};

export function seoInfo(seo: SeoDoc, site: SiteDoc, siteUrl: string, tokens: Record<string, string>): SeoInfo {
  return {
    siteUrl,
    clubName: site.club.legalName,
    shortName: site.club.name,
    homeTitle: seo.titles.home,
    suffix: seo.titles.suffix || site.club.name,
    separator: seo.titles.separator,
    defaultDescription: seo.defaults.description,
    noindex: seo.indexing.noindex,
    tokens,
  };
}

/** Vollständiger Titel einer Unterseite, z. B. „Termine | Mein Verein“ */
export function composeTitle(title: string, suffix: string, separator: string): string {
  if (!separator || separator === 'none' || !suffix || title === suffix) return title;
  return `${title} ${separator} ${suffix}`;
}

const TOKEN_RE = /\{\{\s*([a-z-]+)\s*\}\}/g;
export const fillTokens = (value: string, tokens: Record<string, string>) => value.replace(TOKEN_RE, (m, k: string) => tokens[k] ?? m);
