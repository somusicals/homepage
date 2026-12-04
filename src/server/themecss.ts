/**
 * /theme.css: Design-Variablen aus den Einstellungen plus Bildausschnitte (Fokuspunkte) der Mediathek.
 * Die Bildausschnitte stehen hier, weil die Content-Security-Policy keine style-Attribute erlaubt.
 */
import crypto from 'node:crypto';
import { themeColors, themeCss } from '../lib/theme';
import { contentVersion, getDoc, mediaMap } from './store';

let cache: { version: number; css: string; hash: string } | undefined;

export function themeStylesheet(): { css: string; hash: string } {
  const version = contentVersion();
  if (cache?.version === version) return cache;
  const focal = [...mediaMap().values()]
    .filter((m) => m.kind === 'image')
    .map((m) => `:root img.f-${m.id} { object-position: ${m.focalX}% ${m.focalY}%; }`)
    .join('\n');
  const css = themeCss(getDoc('theme'), `/* Bildausschnitte */\n${focal}`);
  const hash = crypto.createHash('sha256').update(css).digest('base64url').slice(0, 12);
  cache = { version, css, hash };
  return cache;
}

export function themeMeta() {
  const theme = getDoc('theme');
  return { mode: theme.defaultMode, allowToggle: theme.allowToggle, colors: themeColors(theme) };
}
