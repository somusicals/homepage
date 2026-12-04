/**
 * Feld-Schema für alle pflegbaren Inhalte.
 * Aus einer Definition entstehen: das Formular im Pflege-Portal, die Prüfung auf dem Server
 * (src/server/validate.ts) und die Standardwerte.
 */

export type Option = { value: string; label: string };

type Base = {
  name: string;
  label: string;
  help?: string;
  required?: boolean;
  /** Im Formular halbe Breite (zwei Felder nebeneinander) */
  half?: boolean;
  /** Nur anzeigen, wenn ein anderes Feld (gleiche Ebene) einen bestimmten Wert hat */
  showIf?: { field: string; equals: unknown | unknown[] };
  /** Standardwert (sonst typabhängig) */
  default?: unknown;
};

export type TextField = Base & {
  type: 'text';
  max?: number;
  placeholder?: string;
  format?: 'email' | 'url' | 'slug' | 'tel' | 'anchor' | 'path';
  /** Platzhalter wie {{saison}} sind erlaubt (Hinweis im Formular) */
  tokens?: boolean;
  /** Empfohlene Höchstlänge (Zeichenzähler im Formular, z. B. für Suchmaschinen) */
  recommended?: number;
};
export type TextareaField = Base & { type: 'textarea'; max?: number; rows?: number; placeholder?: string; tokens?: boolean; recommended?: number };
export type RichTextField = Base & { type: 'richtext'; max?: number; minimal?: boolean };
export type NumberField = Base & { type: 'number'; min?: number; max?: number; step?: number; unit?: string };
export type ToggleField = Base & { type: 'toggle' };
export type SelectField = Base & {
  type: 'select';
  options: Option[];
  display?: 'select' | 'buttons';
  /** Leerer Wert übernimmt die globale Element-Einstellung an diesem Pfad, z. B. "portraits.lightbox" (Anzeige „Standard (An)“) */
  inherit?: string;
};
/** YouTube-Video: Adresse, optionales Vorschaubild aus der Mediathek und Titel */
export type VideoField = Base & { type: 'video' };
export type VideoValue = { url: string; poster: string; title: string };
export type LinkField = Base & { type: 'link' };
export type ImageField = Base & { type: 'image' };
export type ImagesField = Base & { type: 'images'; max?: number };
export type FileField = Base & { type: 'file' };
export type ColorField = Base & { type: 'color' };
export type IconField = Base & { type: 'icon'; allowNone?: boolean };
export type DateTimeField = Base & { type: 'datetime' };
export type DateField = Base & { type: 'date' };
export type SecretField = Base & { type: 'secret' };
export type ListField = Base & {
  type: 'list';
  fields: FieldDef[];
  max?: number;
  /** Bezeichnung eines Eintrags, z. B. „Termin“ */
  itemLabel: string;
  /** Feld, dessen Wert als Titel eines Eintrags angezeigt wird */
  summary?: string;
  /** Einträge zunächst eingeklappt anzeigen */
  collapsed?: boolean;
};
export type GroupField = Base & {
  type: 'group';
  fields: FieldDef[];
  collapsible?: boolean;
  /** Nur Darstellung: die Felder liegen direkt im übergeordneten Objekt (kein eigener Unterpunkt) */
  flat?: boolean;
};
/** Liste verschiedener Inhaltselemente (z. B. Text, Bild, Termine) innerhalb eines Abschnitts */
export type ElementsField = Base & { type: 'elements'; allowed?: string[] };

export type FieldDef =
  | TextField
  | TextareaField
  | RichTextField
  | NumberField
  | ToggleField
  | SelectField
  | LinkField
  | ImageField
  | ImagesField
  | FileField
  | ColorField
  | IconField
  | DateTimeField
  | DateField
  | SecretField
  | VideoField
  | ListField
  | GroupField
  | ElementsField;

export type Obj = Record<string, unknown>;

/** Eindeutige ID für Listeneinträge (stabil beim Umsortieren) */
export function newId(prefix = 'i'): string {
  const rnd = globalThis.crypto?.getRandomValues
    ? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, '0')).join('')
    : Math.random().toString(36).slice(2, 14);
  return `${prefix}${rnd.slice(0, 10)}`;
}

export function defaultValue(field: FieldDef): unknown {
  if (field.default !== undefined) return structuredClone(field.default);
  switch (field.type) {
    case 'toggle':
      return false;
    case 'number':
      return field.min ?? 0;
    case 'select':
      return field.options[0]?.value ?? '';
    case 'images':
    case 'list':
    case 'elements':
      return [];
    case 'group':
      return defaultsFor(field.fields);
    case 'icon':
      return field.allowNone === false ? 'star' : '';
    case 'video':
      return { url: '', poster: '', title: '' };
    default:
      return '';
  }
}

export function defaultsFor(fields: FieldDef[]): Obj {
  const out: Obj = {};
  for (const f of fields) {
    if (f.type === 'group' && f.flat) Object.assign(out, defaultsFor(f.fields));
    else out[f.name] = defaultValue(f);
  }
  return out;
}

export function isVisible(field: FieldDef, values: Obj): boolean {
  if (!field.showIf) return true;
  const actual = values[field.showIf.field];
  const expected = field.showIf.equals;
  return Array.isArray(expected) ? expected.includes(actual) : actual === expected;
}

export const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
export const arr = <T = Obj>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
export const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
export const bool = (v: unknown): boolean => v === true;
export const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
