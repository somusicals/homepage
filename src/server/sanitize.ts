/**
 * Bereinigt HTML aus dem Text-Editor: nur einfache Formatierungen und sichere Links bleiben erhalten.
 */
import sanitizeHtml from 'sanitize-html';
import { isSafeLink } from '../lib/links';

const FULL_TAGS = ['p', 'br', 'strong', 'b', 'em', 'i', 's', 'a', 'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'blockquote', 'hr', 'code'];
const MINIMAL_TAGS = ['p', 'br', 'strong', 'b', 'em', 'i', 'a', 'ul', 'ol', 'li'];

export function sanitizeRichText(html: string, minimal = false): string {
  const clean = sanitizeHtml(html, {
    allowedTags: minimal ? MINIMAL_TAGS : FULL_TAGS,
    allowedAttributes: { a: ['href', 'target', 'rel'] },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesAppliedToAttributes: ['href'],
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    transformTags: {
      b: 'strong',
      i: 'em',
      a: (tagName, attribs) => {
        const href = (attribs.href ?? '').trim();
        const attrs: Record<string, string> = {};
        if (href && isSafeLink(href) && !href.startsWith('media:')) attrs.href = href;
        if (attribs.target === '_blank') {
          attrs.target = '_blank';
          attrs.rel = 'noopener noreferrer';
        }
        return { tagName, attribs: attrs };
      },
    },
    exclusiveFilter: (frame) => frame.tag === 'a' && !frame.attribs.href && !frame.text.trim(),
  });
  // Leere Absätze am Ende entfernen
  return clean.replace(/(<p>(\s|&nbsp;|<br\s*\/?>)*<\/p>\s*)+$/g, '').trim();
}

/** Reiner Text aus HTML (z. B. für E-Mails oder Beschreibungen) */
export function htmlToText(html: string): string {
  return sanitizeHtml(html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|h\d)>/gi, '\n'), {
    allowedTags: [],
    allowedAttributes: {},
  })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
