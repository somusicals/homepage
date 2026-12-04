/**
 * Design-Baukasten: Farbschemata, Schriften, Formen.
 * themeCss() erzeugt daraus /theme.css; themeVars() nutzt das Pflege-Portal für die Live-Vorschau.
 */

export type Palette = {
  bg: string;
  surface: string;
  text: string;
  brand: string;
  accent: string;
  gold: string;
  glow1: string;
  glow2: string;
};

export type Mode = 'dark' | 'light';

export type Theme = {
  preset: PresetKey;
  custom: boolean;
  dark: Palette;
  light: Palette;
  defaultMode: Mode;
  allowToggle: boolean;
  fontDisplay: FontKey;
  fontBody: FontKey;
  headingCase: 'upper' | 'normal';
  radius: 'eckig' | 'dezent' | 'rund';
  buttonShape: 'pill' | 'rund' | 'eckig';
  containerWidth: 'schmal' | 'normal' | 'breit';
  heroHeight: 'kompakt' | 'normal' | 'hoch';
  heroOverlay: number;
  glow: boolean;
  animations: boolean;
  logo: string;
  favicon: string;
  headerTitle: string;
  headerSubtitle: string;
  showHeaderTitle: boolean;
};

/* ---------- Farbschemata ---------- */

/** Fein abgestimmte Werte des Standard-Designs (dunkles Bühnen-Design) */
const buehneExact = {
  dark: {
    '--bg-elev': '#110f15',
    '--surface-2': '#211d28',
    '--border': '#2f2a37',
    '--border-strong': '#463f52',
    '--text-muted': '#b9b1c4',
    '--brand-hover': '#b30f23',
    '--placeholder': 'repeating-linear-gradient(135deg, #1b1821 0 14px, #1f1b26 14px 28px)',
  },
  light: {
    '--bg-elev': '#f3eee7',
    '--surface-2': '#f1ebe3',
    '--border': '#e3dad0',
    '--border-strong': '#cbbfb2',
    '--text-muted': '#5a5262',
    '--brand-hover': '#a50c25',
    '--placeholder': 'repeating-linear-gradient(135deg, #f1ebe3 0 14px, #ebe3d9 14px 28px)',
  },
} as const;

export const presets = {
  buehne: {
    label: 'Bühne (Standard)',
    description: 'Tiefes Schwarz-Violett, Rot und Gold – das Standard-Design.',
    dark: { bg: '#0b0a0e', surface: '#17141c', text: '#f5f2f7', brand: '#d4142b', accent: '#ff4b5f', gold: '#f3c969', glow1: '#7c2bd9', glow2: '#d4142b' },
    light: { bg: '#faf7f2', surface: '#ffffff', text: '#18141d', brand: '#c8102e', accent: '#b80f27', gold: '#8a5d00', glow1: '#b993ff', glow2: '#ff8a98' },
  },
  nachtblau: {
    label: 'Nachtblau',
    description: 'Kühles Dunkelblau mit Himbeerrot.',
    dark: { bg: '#070b16', surface: '#0f1729', text: '#eef2fb', brand: '#e11d48', accent: '#fb7185', gold: '#fbbf24', glow1: '#1d4ed8', glow2: '#7c3aed' },
    light: { bg: '#f5f7fc', surface: '#ffffff', text: '#0f172a', brand: '#be123c', accent: '#be123c', gold: '#92400e', glow1: '#93c5fd', glow2: '#c4b5fd' },
  },
  gold: {
    label: 'Goldene Gala',
    description: 'Warmes Schwarz mit Gold – edel und festlich.',
    dark: { bg: '#0c0a08', surface: '#18140f', text: '#f7f1e6', brand: '#c9962f', accent: '#e8bd62', gold: '#f2d589', glow1: '#7a4a12', glow2: '#5c1f10' },
    light: { bg: '#fbf8f2', surface: '#ffffff', text: '#1c160d', brand: '#9a6b12', accent: '#8a5d00', gold: '#8a5d00', glow1: '#f1d58f', glow2: '#f4b28c' },
  },
  smaragd: {
    label: 'Smaragd',
    description: 'Dunkles Grün mit Korallenrot – frisch und lebendig.',
    dark: { bg: '#06100d', surface: '#0e1c18', text: '#ecf6f2', brand: '#e4572e', accent: '#ff8a65', gold: '#ffd166', glow1: '#0f766e', glow2: '#15803d' },
    light: { bg: '#f4f9f7', surface: '#ffffff', text: '#0b1f19', brand: '#c2410c', accent: '#b4380a', gold: '#8a5d00', glow1: '#99f6e4', glow2: '#bbf7d0' },
  },
  klassik: {
    label: 'Klassisch hell',
    description: 'Ruhiges Creme-Weiß mit Bordeaux – ideal mit hellem Standard-Modus.',
    dark: { bg: '#121013', surface: '#1d1a1e', text: '#f4f1f2', brand: '#9f1239', accent: '#f43f5e', gold: '#e9c46a', glow1: '#4c1d95', glow2: '#9f1239' },
    light: { bg: '#fbf9f6', surface: '#ffffff', text: '#1a1517', brand: '#881337', accent: '#9f1239', gold: '#7c5a10', glow1: '#e9d5ff', glow2: '#fecdd3' },
  },
} satisfies Record<string, { label: string; description: string; dark: Palette; light: Palette }>;

export type PresetKey = keyof typeof presets;

/* ---------- Schriften (alle lokal gebündelt) ---------- */

export const fonts = {
  oswald: { label: 'Oswald – schmal & kräftig', family: "'Oswald Variable', 'Oswald', 'Arial Narrow', sans-serif", headingWeight: 600, body: false },
  'bebas-neue': { label: 'Bebas Neue – Plakatschrift', family: "'Bebas Neue', 'Oswald Variable', Impact, sans-serif", headingWeight: 400, body: false },
  anton: { label: 'Anton – sehr kräftig', family: "'Anton', 'Oswald Variable', Impact, sans-serif", headingWeight: 400, body: false },
  'roboto-condensed': { label: 'Roboto Condensed – sachlich', family: "'Roboto Condensed Variable', 'Arial Narrow', sans-serif", headingWeight: 700, body: false },
  'playfair-display': { label: 'Playfair Display – elegant (Serifen)', family: "'Playfair Display Variable', Georgia, serif", headingWeight: 700, body: false },
  montserrat: { label: 'Montserrat – modern & rund', family: "'Montserrat Variable', ui-sans-serif, system-ui, sans-serif", headingWeight: 700, body: true },
  inter: { label: 'Inter – neutral & gut lesbar', family: "'Inter Variable', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif", headingWeight: 700, body: true },
  'source-sans-3': { label: 'Source Sans 3 – freundlich', family: "'Source Sans 3 Variable', ui-sans-serif, system-ui, sans-serif", headingWeight: 700, body: true },
  'nunito-sans': { label: 'Nunito Sans – weich', family: "'Nunito Sans Variable', ui-sans-serif, system-ui, sans-serif", headingWeight: 800, body: true },
  'open-sans': { label: 'Open Sans – klassisch', family: "'Open Sans Variable', ui-sans-serif, system-ui, sans-serif", headingWeight: 700, body: true },
  lora: { label: 'Lora – Buchschrift (Serifen)', family: "'Lora Variable', Georgia, serif", headingWeight: 700, body: true },
} as const;

export type FontKey = keyof typeof fonts;

export const displayFontOptions = Object.entries(fonts).map(([value, f]) => ({ value, label: f.label }));
export const bodyFontOptions = Object.entries(fonts)
  .filter(([, f]) => f.body)
  .map(([value, f]) => ({ value, label: f.label }));

/* ---------- Standardwerte ---------- */

export const defaultTheme: Theme = {
  preset: 'buehne',
  custom: false,
  dark: { ...presets.buehne.dark },
  light: { ...presets.buehne.light },
  defaultMode: 'dark',
  allowToggle: true,
  fontDisplay: 'oswald',
  fontBody: 'inter',
  headingCase: 'upper',
  radius: 'rund',
  buttonShape: 'pill',
  containerWidth: 'normal',
  heroHeight: 'normal',
  heroOverlay: 100,
  glow: true,
  animations: true,
  logo: '',
  favicon: '',
  headerTitle: '',
  headerSubtitle: '',
  showHeaderTitle: true,
};

/* ---------- Farb-Helfer ---------- */

const HEX = /^#([0-9a-f]{6})$/i;

function hexToRgb(hex: string): [number, number, number] {
  const m = HEX.exec(hex);
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Schriftfarbe auf einer Farbfläche (Weiß oder fast Schwarz – je nachdem, was besser lesbar ist) */
export function onColor(bg: string): string {
  return contrastRatio(bg, '#ffffff') >= contrastRatio(bg, '#141016') ? '#ffffff' : '#141016';
}

const rgbTriple = (hex: string) => hexToRgb(hex).join(' ');

/* ---------- CSS-Variablen ---------- */

export function paletteFor(theme: Theme, mode: Mode): Palette {
  if (theme.custom) return theme[mode];
  return (presets[theme.preset] ?? presets.buehne)[mode];
}

/** Farb-Variablen eines Modus (hell oder dunkel) */
export function colorVars(theme: Theme, mode: Mode): Record<string, string> {
  const p = paletteFor(theme, mode);
  const vars: Record<string, string> = {
    '--bg': p.bg,
    '--surface': p.surface,
    '--text': p.text,
    '--brand': p.brand,
    '--brand-contrast': onColor(p.brand),
    '--accent': p.accent,
    '--gold': p.gold,
    '--glow-1': p.glow1,
    '--glow-2': p.glow2,
    '--bg-elev': `color-mix(in oklab, ${p.bg} 95%, ${p.text})`,
    '--surface-2': `color-mix(in oklab, ${p.surface} 90%, ${p.text})`,
    '--border': `color-mix(in oklab, ${p.surface} 84%, ${p.text})`,
    '--border-strong': `color-mix(in oklab, ${p.surface} 72%, ${p.text})`,
    '--text-muted': `color-mix(in oklab, ${p.text} 74%, ${p.bg})`,
    '--brand-hover': `color-mix(in oklab, ${p.brand} 84%, black)`,
    '--placeholder': `repeating-linear-gradient(135deg, color-mix(in oklab, ${p.surface} 94%, ${p.text}) 0 14px, color-mix(in oklab, ${p.surface} 88%, ${p.text}) 14px 28px)`,
  };
  if (!theme.custom && theme.preset === 'buehne') Object.assign(vars, buehneExact[mode]);
  if (!theme.glow) vars['--glow-strength'] = '0%';
  return vars;
}

const radiusScale = {
  eckig: ['2px', '4px', '6px'],
  dezent: ['6px', '10px', '16px'],
  rund: ['10px', '16px', '26px'],
} as const;

const buttonRadius = { pill: '999px', rund: '12px', eckig: '3px' } as const;
const containerWidths = { schmal: '68rem', normal: '76rem', breit: '88rem' } as const;
const heroHeights = {
  kompakt: ['min(calc(72 * var(--vh, 1svh)), 44rem)', 'clamp(16rem, calc(40 * var(--vh, 1svh)), 26rem)'],
  normal: ['min(calc(94 * var(--vh, 1svh)), 58rem)', 'clamp(20rem, calc(52 * var(--vh, 1svh)), 34rem)'],
  hoch: ['calc(100 * var(--vh, 1svh))', 'clamp(24rem, calc(66 * var(--vh, 1svh)), 44rem)'],
} as const;

/** Variablen, die nicht vom Modus abhängen */
export function baseVars(theme: Theme): Record<string, string> {
  const display = fonts[theme.fontDisplay] ?? fonts.oswald;
  const body = fonts[theme.fontBody] ?? fonts.inter;
  const r = radiusScale[theme.radius] ?? radiusScale.rund;
  const hero = heroHeights[theme.heroHeight] ?? heroHeights.normal;
  const darkPalette = paletteFor(theme, 'dark');
  const overlay = Math.min(100, Math.max(0, theme.heroOverlay)) / 100;
  return {
    '--font-display': display.family,
    '--font-body': body.family,
    '--heading-weight': String(display.headingWeight),
    '--heading-transform': theme.headingCase === 'upper' ? 'uppercase' : 'none',
    '--heading-tracking': theme.headingCase === 'upper' ? '0.01em' : '-0.005em',
    '--radius-s': r[0],
    '--radius': r[1],
    '--radius-l': r[2],
    '--btn-radius': buttonRadius[theme.buttonShape] ?? buttonRadius.pill,
    '--container': containerWidths[theme.containerWidth] ?? containerWidths.normal,
    '--hero-min': hero[0],
    '--page-hero-min': hero[1],
    '--hero-shade': rgbTriple(darkPalette.bg),
    '--hero-overlay': overlay.toFixed(2),
    '--on-image-accent': darkPalette.accent,
    '--on-image-gold': darkPalette.gold,
  };
}

/** Alle Variablen für einen Modus – für die Live-Vorschau im Pflege-Portal */
export function themeVars(theme: Theme, mode: Mode): Record<string, string> {
  return { ...baseVars(theme), ...colorVars(theme, mode) };
}

const block = (selector: string, vars: Record<string, string>) =>
  `${selector} {\n${Object.entries(vars)
    .map(([k, v]) => `  ${k}: ${v};`)
    .join('\n')}\n}`;

/** Inhalt von /theme.css */
export function themeCss(theme: Theme, extra = ''): string {
  const lightSelector = ":root:has(> head > meta[name='color-scheme'][content='light'])";
  const parts = [
    '/* Automatisch erzeugt aus den Design-Einstellungen im Pflege-Portal */',
    block(':root', { ...baseVars(theme), ...colorVars(theme, 'dark') }),
    block(lightSelector, colorVars(theme, 'light')),
  ];
  if (!theme.animations) {
    parts.push('.reveal { animation: none !important; }', '@view-transition { navigation: none; }');
  }
  if (extra) parts.push(extra);
  return parts.join('\n\n') + '\n';
}

export function themeColors(theme: Theme) {
  return { dark: paletteFor(theme, 'dark').bg, light: paletteFor(theme, 'light').bg };
}
