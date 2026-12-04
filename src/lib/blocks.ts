/**
 * Seiten-Baukasten.
 * Eine Seite besteht aus Abschnitten („Blöcken“): Titelbild oder Abschnitt.
 * Ein Abschnitt enthält Inhaltselemente (Text, Bild, Termine, Galerie …) in einer oder zwei Spalten.
 */
import type { FieldDef, Obj } from './fields';
import { defaultsFor, newId } from './fields';

export type Element = Obj & { _id: string; type: string };
export type Block = Obj & { _id: string; type: string; hidden?: boolean };

const buttonFields: FieldDef[] = [
  { type: 'text', name: 'label', label: 'Beschriftung', required: true, max: 60, half: true, tokens: true },
  { type: 'link', name: 'href', label: 'Ziel', required: true, half: true },
  {
    type: 'select',
    name: 'style',
    label: 'Darstellung',
    half: true,
    options: [
      { value: 'primary', label: 'Hauptbutton (farbig)' },
      { value: 'secondary', label: 'Zweitbutton (Rahmen)' },
      { value: 'link', label: 'Textlink mit Pfeil' },
    ],
  },
  { type: 'icon', name: 'icon', label: 'Symbol', half: true },
];

const buttons = (name = 'buttons', label = 'Buttons', max = 4): FieldDef => ({
  type: 'list',
  name,
  label,
  itemLabel: 'Button',
  summary: 'label',
  max,
  fields: buttonFields,
});

/* ---------- Darstellung der Elemente (global unter „Element-Einstellungen“, je Element abweichend) ---------- */

type ToggleOption = { name: string; label: string; kind: 'toggle'; default: boolean; help?: string };
type ChoiceOption = { name: string; label: string; kind: 'choice'; options: { value: string; label: string }[]; default: string; help?: string };
export type ElementOption = ToggleOption | ChoiceOption;

const lightboxOption = (fallback: boolean, help?: string): ToggleOption => ({
  name: 'lightbox',
  label: 'Großansicht beim Anklicken',
  kind: 'toggle',
  default: fallback,
  help,
});
const galleryLayout: ChoiceOption = {
  name: 'layout',
  label: 'Anordnung',
  kind: 'choice',
  default: 'featured',
  options: [
    { value: 'featured', label: 'Erstes Foto groß' },
    { value: 'grid', label: 'Alle gleich groß' },
  ],
};

/** Einstellbare Darstellung je Elementtyp. Der Standard gilt, bis er global oder im einzelnen Element geändert wird. */
export const elementOptions: Record<string, ElementOption[]> = {
  image: [lightboxOption(false), { name: 'framed', label: 'Mit Rahmen und Schatten', kind: 'toggle', default: true }],
  poster: [lightboxOption(true)],
  portraits: [
    lightboxOption(true, 'Öffnet das Foto groß – mit Blättern durch alle Porträts.'),
    {
      name: 'shape',
      label: 'Form der Fotos',
      kind: 'choice',
      default: 'portrait',
      options: [
        { value: 'portrait', label: 'Hochformat' },
        { value: 'square', label: 'Quadratisch' },
        { value: 'round', label: 'Rund' },
      ],
    },
    {
      name: 'size',
      label: 'Größe',
      kind: 'choice',
      default: 'normal',
      options: [
        { value: 'small', label: 'Klein' },
        { value: 'normal', label: 'Normal' },
        { value: 'large', label: 'Groß' },
      ],
    },
    { name: 'captions', label: 'Bildbeschreibung als Name unter dem Foto', kind: 'toggle', default: false, help: 'Die Bildbeschreibung kommt aus der Mediathek.' },
  ],
  galleryTeaser: [
    {
      name: 'click',
      label: 'Klick auf ein Foto',
      kind: 'choice',
      default: 'link',
      options: [
        { value: 'link', label: 'Öffnet das Ziel (z. B. die Galerie)' },
        { value: 'lightbox', label: 'Großansicht mit Blättern' },
        { value: 'none', label: 'Nichts' },
      ],
    },
    galleryLayout,
  ],
  gallery: [galleryLayout],
  cards: [
    {
      name: 'ratio',
      label: 'Bildformat',
      kind: 'choice',
      default: 'landscape',
      options: [
        { value: 'landscape', label: 'Querformat' },
        { value: 'square', label: 'Quadratisch' },
        { value: 'portrait', label: 'Hochformat' },
      ],
    },
  ],
  news: [
    {
      name: 'layout',
      label: 'Darstellung',
      kind: 'choice',
      default: 'cards',
      options: [
        { value: 'cards', label: 'Karten' },
        { value: 'list', label: 'Kompakte Liste' },
      ],
    },
    { name: 'images', label: 'Bilder anzeigen', kind: 'toggle', default: true },
  ],
  people: [lightboxOption(false, 'Gilt für Fotos bei einer eigenen Liste.')],
};

/** Ältere Inhalte: An/Aus als true/false. Werte gleich dem alten Standard folgen künftig der globalen Einstellung. */
const LEGACY_TOGGLES: Record<string, Record<string, boolean>> = { image: { lightbox: false, framed: true }, poster: { lightbox: true } };

export function migrateLegacyOptions<T>(blocks: T): T {
  if (!Array.isArray(blocks)) return blocks;
  for (const b of blocks) {
    if (!b || typeof b !== 'object') continue;
    for (const column of ['main', 'aside']) {
      const list = (b as Obj)[column];
      if (!Array.isArray(list)) continue;
      for (const e of list) {
        const legacy = e && typeof e === 'object' ? LEGACY_TOGGLES[String((e as Obj).type)] : undefined;
        if (!legacy) continue;
        for (const [key, old] of Object.entries(legacy)) {
          const v = (e as Obj)[key];
          if (typeof v !== 'boolean') continue;
          if (v === old) delete (e as Obj)[key];
          else (e as Obj)[key] = String(v);
        }
      }
    }
  }
  return blocks;
}

/** Formularfelder für die Darstellung eines einzelnen Elements („Standard“ = globale Einstellung) */
function optionFields(type: string): FieldDef[] {
  return (elementOptions[type] ?? []).map((o) => ({
    type: 'select',
    name: o.name,
    label: o.label,
    help: o.help,
    display: 'buttons',
    inherit: `${type}.${o.name}`,
    options: [
      { value: '', label: 'Standard' },
      ...(o.kind === 'toggle'
        ? [
            { value: 'true', label: 'An' },
            { value: 'false', label: 'Aus' },
          ]
        : o.options),
    ],
  }));
}

/** Wirksamer Wert einer Darstellungs-Option: Element → globale Einstellung → Standard */
export function resolveOption(el: Obj, type: string, name: string, globals: Obj): unknown {
  const def = elementOptions[type]?.find((o) => o.name === name);
  if (!def) return undefined;
  const raw = el[name];
  const global = (globals[type] && typeof globals[type] === 'object' ? (globals[type] as Obj) : {})[name];
  if (def.kind === 'toggle') {
    // Ältere Inhalte speichern An/Aus noch als true/false
    if (raw === true || raw === 'true') return true;
    if (raw === false || raw === 'false') return false;
    return typeof global === 'boolean' ? global : def.default;
  }
  const valid = (v: unknown) => typeof v === 'string' && def.options.some((o) => o.value === v);
  if (valid(raw)) return raw;
  return valid(global) ? global : def.default;
}

/** Felder der globalen Element-Einstellungen (Dokument „elements“) */
export function elementSettingsFields(): FieldDef[] {
  const groups: FieldDef[] = Object.entries(elementOptions).map(([type, opts]) => ({
    type: 'group',
    name: type,
    label: elementDefs[type]?.label ?? type,
    fields: opts.map((o): FieldDef =>
      o.kind === 'toggle'
        ? { type: 'toggle', name: o.name, label: o.label, default: o.default, help: o.help }
        : { type: 'select', name: o.name, label: o.label, default: o.default, help: o.help, display: 'buttons', options: o.options },
    ),
  }));
  groups.push({
    type: 'group',
    name: 'video',
    label: 'YouTube-Videos',
    fields: [
      {
        type: 'textarea',
        name: 'notice',
        label: 'Hinweis vor dem Abspielen',
        max: 400,
        rows: 3,
        default: 'Beim Abspielen wird eine Verbindung zu YouTube (Google) hergestellt und Daten wie deine IP-Adresse werden übertragen.',
        help: 'Erscheint auf dem Vorschaubild. Videos laden erst nach einem Klick – vorher werden keine Daten an YouTube übertragen.',
      },
      { type: 'link', name: 'privacyLink', label: 'Link „Mehr erfahren“', default: '/datenschutz#youtube' },
      {
        type: 'toggle',
        name: 'remember',
        label: 'Besucher können YouTube für alle Videos erlauben',
        default: true,
        help: 'Zeigt „YouTube-Videos immer erlauben“. Die Wahl wird nur im Browser gespeichert und lässt sich mit dem Element „Datenschutz-Einstellungen“ widerrufen.',
      },
    ],
  });
  return groups;
}

/* ---------- Inhaltselemente ---------- */

export type ElementDef = { label: string; description: string; icon: string; fields: FieldDef[]; wide?: boolean };

export const elementDefs: Record<string, ElementDef> = {
  text: {
    label: 'Text',
    description: 'Formatierter Text mit Überschriften, Listen und Links.',
    icon: 'edit',
    fields: [
      { type: 'richtext', name: 'body', label: 'Text' },
      {
        type: 'select',
        name: 'size',
        label: 'Textgröße',
        display: 'buttons',
        options: [
          { value: 'normal', label: 'Normal' },
          { value: 'lead', label: 'Groß (Einleitung)' },
          { value: 'small', label: 'Klein & dezent' },
        ],
      },
    ],
  },
  image: {
    label: 'Bild',
    description: 'Ein einzelnes Foto, optional mit Bildunterschrift.',
    icon: 'image',
    fields: [
      { type: 'image', name: 'image', label: 'Bild', required: true },
      { type: 'text', name: 'alt', label: 'Bildbeschreibung (leer = aus der Mediathek)', max: 240 },
      { type: 'text', name: 'caption', label: 'Bildunterschrift', max: 200 },
      { type: 'text', name: 'credit', label: 'Fotograf (leer = aus der Mediathek)', max: 120 },
    ],
  },
  video: {
    label: 'Video (YouTube)',
    description: 'Ein YouTube-Video – lädt erst nach einem Klick (datenschutzfreundlich).',
    icon: 'play',
    fields: [
      { type: 'video', name: 'video', label: 'Video', required: true },
      { type: 'text', name: 'caption', label: 'Bildunterschrift', max: 200 },
    ],
  },
  buttons: {
    label: 'Buttons',
    description: 'Eine Reihe von Buttons oder Links.',
    icon: 'link',
    fields: [buttons('items', 'Buttons', 6)],
  },
  facts: {
    label: 'Zahlen & Fakten',
    description: 'Große Zahlen mit kurzer Beschriftung, z. B. „2001 – gegründet“.',
    icon: 'star',
    fields: [
      {
        type: 'list',
        name: 'items',
        label: 'Fakten',
        itemLabel: 'Fakt',
        summary: 'value',
        max: 8,
        fields: [
          { type: 'text', name: 'value', label: 'Zahl / Wert', required: true, max: 20, half: true, tokens: true },
          { type: 'text', name: 'label', label: 'Beschriftung', max: 60, half: true },
        ],
      },
    ],
  },
  checklist: {
    label: 'Checkliste',
    description: 'Aufzählung mit Haken, optional als Box mit Überschrift.',
    icon: 'check',
    fields: [
      { type: 'text', name: 'title', label: 'Überschrift (optional)', max: 120 },
      { type: 'toggle', name: 'boxed', label: 'Als Box darstellen' },
      {
        type: 'list',
        name: 'items',
        label: 'Punkte',
        itemLabel: 'Punkt',
        summary: 'text',
        max: 20,
        fields: [{ type: 'textarea', name: 'text', label: 'Text', required: true, max: 400, rows: 2, tokens: true }],
      },
    ],
  },
  infoBoxes: {
    label: 'Info-Boxen',
    description: 'Kacheln mit Symbol, Überschrift, Text und Link.',
    icon: 'info',
    wide: true,
    fields: [
      {
        type: 'select',
        name: 'size',
        label: 'Kachelgröße',
        display: 'buttons',
        options: [
          { value: 'normal', label: 'Normal' },
          { value: 'small', label: 'Klein (mehr pro Zeile)' },
        ],
      },
      {
        type: 'list',
        name: 'items',
        label: 'Boxen',
        itemLabel: 'Box',
        summary: 'title',
        max: 12,
        fields: [
          { type: 'icon', name: 'icon', label: 'Symbol', half: true },
          { type: 'text', name: 'title', label: 'Überschrift', max: 80, half: true },
          { type: 'richtext', name: 'text', label: 'Text', minimal: true, max: 2000 },
          { type: 'text', name: 'linkLabel', label: 'Link-Text', max: 80, half: true, tokens: true },
          { type: 'link', name: 'linkHref', label: 'Link-Ziel', half: true },
        ],
      },
    ],
  },
  cards: {
    label: 'Karten mit Bild',
    description: 'Klickbare Karten mit Bild, Überschrift und Text – z. B. als Wegweiser.',
    icon: 'layout',
    wide: true,
    fields: [
      {
        type: 'list',
        name: 'items',
        label: 'Karten',
        itemLabel: 'Karte',
        summary: 'title',
        max: 9,
        fields: [
          { type: 'image', name: 'image', label: 'Bild' },
          { type: 'text', name: 'eyebrow', label: 'Kleine Überzeile', max: 60, half: true },
          { type: 'text', name: 'title', label: 'Überschrift', required: true, max: 120, half: true, tokens: true },
          { type: 'textarea', name: 'text', label: 'Text', max: 400, rows: 3, tokens: true },
          { type: 'link', name: 'href', label: 'Ziel', half: true },
          { type: 'text', name: 'linkLabel', label: 'Link-Text', max: 40, half: true, default: 'Mehr erfahren' },
        ],
      },
    ],
  },
  steps: {
    label: 'Schritte',
    description: 'Nummerierte Schritte, z. B. „So wirst du Mitglied“.',
    icon: 'list-ordered',
    wide: true,
    fields: [
      {
        type: 'list',
        name: 'items',
        label: 'Schritte',
        itemLabel: 'Schritt',
        summary: 'title',
        max: 8,
        fields: [
          { type: 'text', name: 'title', label: 'Überschrift', required: true, max: 80 },
          { type: 'textarea', name: 'text', label: 'Text', max: 400, rows: 2 },
        ],
      },
    ],
  },
  dates: {
    label: 'Konzerttermine',
    description: 'Alle Termine der Spielzeit mit Ticket-Buttons (aus „Spielzeit & Termine“).',
    icon: 'calendar',
    wide: true,
    fields: [{ type: 'textarea', name: 'note', label: 'Hinweis unter den Terminen', max: 300, rows: 2, tokens: true }],
  },
  program: {
    label: 'Programm',
    description: 'Die Programmpunkte der Spielzeit (aus „Spielzeit & Termine“).',
    icon: 'music',
    fields: [{ type: 'toggle', name: 'showIntro', label: 'Einleitung der Spielzeit darüber anzeigen', default: true }],
  },
  poster: {
    label: 'Plakat',
    description: 'Das Plakat der Spielzeit (aus „Spielzeit & Termine“).',
    icon: 'image',
    fields: [],
  },
  saleStatus: {
    label: 'Vorverkaufs-Status',
    description: 'Hinweis „Vorverkauf ab …“ bzw. „Vorverkauf läuft“.',
    icon: 'ticket',
    fields: [],
  },
  bigNumber: {
    label: 'Große Zahl',
    description: 'Eine besonders große Zahl mit Text, z. B. Spendensumme.',
    icon: 'euro',
    fields: [
      { type: 'text', name: 'value', label: 'Zahl / Wert', required: true, max: 30, tokens: true },
      { type: 'richtext', name: 'text', label: 'Text darunter', minimal: true, max: 1000 },
    ],
  },
  bank: {
    label: 'Bankverbindung',
    description: 'Kontodaten mit Button „IBAN kopieren“.',
    icon: 'euro',
    fields: [
      {
        type: 'select',
        name: 'source',
        label: 'Konto',
        options: [
          { value: 'charity', label: 'Spendenkonto der Spendenaktion (aus den Vereinsdaten)' },
          { value: 'custom', label: 'Eigene Angaben' },
        ],
      },
      { type: 'text', name: 'holder', label: 'Kontoinhaber', max: 120, showIf: { field: 'source', equals: 'custom' } },
      { type: 'text', name: 'bankName', label: 'Bank', max: 120, half: true, showIf: { field: 'source', equals: 'custom' } },
      { type: 'text', name: 'bic', label: 'BIC', max: 20, half: true, showIf: { field: 'source', equals: 'custom' } },
      { type: 'text', name: 'iban', label: 'IBAN', max: 40, showIf: { field: 'source', equals: 'custom' } },
      { type: 'text', name: 'reference', label: 'Verwendungszweck (optional)', max: 120 },
      { type: 'text', name: 'thanks', label: 'Dankeszeile', max: 120, default: 'Vielen Dank für deine Unterstützung!' },
    ],
  },
  people: {
    label: 'Personen',
    description: 'Personen mit Funktion, z. B. der Vorstand.',
    icon: 'users',
    wide: true,
    fields: [
      {
        type: 'select',
        name: 'source',
        label: 'Personen',
        options: [
          { value: 'board', label: 'Vorstand (aus den Vereinsdaten)' },
          { value: 'custom', label: 'Eigene Liste' },
        ],
      },
      {
        type: 'list',
        name: 'items',
        label: 'Personen',
        itemLabel: 'Person',
        summary: 'name',
        max: 24,
        showIf: { field: 'source', equals: 'custom' },
        fields: [
          { type: 'text', name: 'name', label: 'Name', required: true, max: 80, half: true },
          { type: 'text', name: 'role', label: 'Funktion', max: 80, half: true },
          { type: 'image', name: 'image', label: 'Foto (optional)', half: true },
          { type: 'text', name: 'email', label: 'E-Mail (optional)', format: 'email', half: true },
        ],
      },
      { type: 'toggle', name: 'showContact', label: 'Kachel mit der Haupt-E-Mail-Adresse anhängen', default: true },
    ],
  },
  portraits: {
    label: 'Porträts',
    description: 'Raster mit Porträtfotos, optional mit Platzhaltern.',
    icon: 'user',
    wide: true,
    fields: [
      { type: 'images', name: 'images', label: 'Fotos', max: 60 },
      { type: 'number', name: 'placeholders', label: 'Platzhalter „Porträt folgt“', min: 0, max: 24, half: true },
      { type: 'text', name: 'credit', label: 'Fotograf', max: 120, half: true },
    ],
  },
  news: {
    label: 'Neuigkeiten',
    description: 'Die neuesten Beiträge aus „Aktuelles“.',
    icon: 'newspaper',
    wide: true,
    fields: [{ type: 'number', name: 'limit', label: 'Anzahl', min: 0, max: 24, default: 3, help: '0 = alle Beiträge' }],
  },
  galleryTeaser: {
    label: 'Galerie-Vorschau',
    description: 'Eine Auswahl von Fotos aus der Galerie.',
    icon: 'camera',
    wide: true,
    fields: [
      { type: 'images', name: 'images', label: 'Fotos (leer = automatisch die ersten Fotos der Alben)', max: 9 },
      { type: 'number', name: 'count', label: 'Anzahl bei automatischer Auswahl', min: 1, max: 9, default: 5 },
      { type: 'link', name: 'href', label: 'Ziel beim Anklicken', default: '/galerie' },
    ],
  },
  gallery: {
    label: 'Galerie (alle Alben)',
    description: 'Alle Fotoalben aus „Galerie“ mit Großansicht.',
    icon: 'camera',
    wide: true,
    fields: [],
  },
  social: {
    label: 'Social-Media-Links',
    description: 'Links zu euren Profilen (aus den Vereinsdaten).',
    icon: 'instagram',
    fields: [
      {
        type: 'select',
        name: 'style',
        label: 'Darstellung',
        display: 'buttons',
        options: [
          { value: 'buttons', label: 'Buttons' },
          { value: 'links', label: 'Textlinks' },
        ],
      },
    ],
  },
  contactForm: {
    label: 'Kontaktformular',
    description: 'Das Kontaktformular (Einstellungen unter „Kontaktformular“).',
    icon: 'mail',
    fields: [],
  },
  privacySettings: {
    label: 'Datenschutz-Einstellungen',
    description: 'Besucher sehen und widerrufen hier ihre Erlaubnis für YouTube-Videos – gehört auf die Datenschutz-Seite.',
    icon: 'shield',
    fields: [],
  },
};

// Darstellungs-Optionen als aufklappbare Gruppe an jedes Element hängen
for (const type of Object.keys(elementOptions)) {
  elementDefs[type]?.fields.push({
    type: 'group',
    name: 'display',
    label: 'Darstellung',
    flat: true,
    collapsible: true,
    help: '„Standard“ übernimmt die Element-Einstellungen, die für die ganze Website gelten.',
    fields: optionFields(type),
  });
}

export const elementTypes = Object.keys(elementDefs);

/* ---------- Abschnitte ---------- */

export type BlockDef = { label: string; description: string; icon: string; fields: FieldDef[] };

const anchorField: FieldDef = {
  type: 'text',
  name: 'anchor',
  label: 'Anker (optional)',
  format: 'anchor',
  max: 40,
  help: 'Ermöglicht Links direkt zu diesem Abschnitt, z. B. „termine“ → /seite#termine.',
};

export const blockDefs: Record<string, BlockDef> = {
  hero: {
    label: 'Titelbild',
    description: 'Großes Bild mit Überschrift – am Seitenanfang.',
    icon: 'image',
    fields: [
      {
        type: 'select',
        name: 'variant',
        label: 'Größe',
        display: 'buttons',
        options: [
          { value: 'page', label: 'Seitenkopf' },
          { value: 'large', label: 'Groß (Startseite)' },
        ],
      },
      { type: 'image', name: 'image', label: 'Bild', help: 'Ohne Bild erscheint ein schlichter Seitenkopf.' },
      { type: 'text', name: 'alt', label: 'Bildbeschreibung (leer = aus der Mediathek)', max: 240 },
      { type: 'text', name: 'credit', label: 'Fotograf (leer = aus der Mediathek)', max: 120 },
      { type: 'text', name: 'eyebrow', label: 'Kleine Überzeile', max: 120, tokens: true },
      { type: 'text', name: 'accent', label: 'Hervorgehobene Zeile über der Überschrift', max: 60, tokens: true, showIf: { field: 'variant', equals: 'large' } },
      { type: 'text', name: 'title', label: 'Überschrift', required: true, max: 120, tokens: true },
      { type: 'textarea', name: 'lead', label: 'Einleitung', max: 400, rows: 3, tokens: true },
      { type: 'toggle', name: 'saleStatus', label: 'Vorverkaufs-Status anzeigen' },
      buttons(),
      { type: 'toggle', name: 'meta', label: 'Zeile mit Konzertzeitraum, Spielort und Countdown', showIf: { field: 'variant', equals: 'large' } },
      { type: 'toggle', name: 'hidden', label: 'Abschnitt ausblenden' },
    ],
  },
  section: {
    label: 'Abschnitt',
    description: 'Überschrift und Inhalte in einer oder zwei Spalten.',
    icon: 'layout',
    fields: [
      { type: 'text', name: 'eyebrow', label: 'Kleine Überzeile', max: 120, half: true, tokens: true },
      { type: 'text', name: 'title', label: 'Überschrift', max: 160, half: true, tokens: true },
      { type: 'textarea', name: 'lead', label: 'Einleitung', max: 600, rows: 2, tokens: true },
      buttons('actions', 'Buttons neben der Überschrift', 3),
      {
        type: 'select',
        name: 'layout',
        label: 'Aufteilung',
        display: 'buttons',
        options: [
          { value: 'one', label: 'Eine Spalte' },
          { value: 'two', label: 'Zwei Spalten' },
          { value: 'two-reverse', label: 'Zwei Spalten, rechte zuerst' },
        ],
        help: 'Bei zwei Spalten steht die Überschrift in der linken Spalte. „Rechte zuerst“ tauscht die Spalten auf großen Bildschirmen.',
      },
      { type: 'elements', name: 'main', label: 'Inhalt (linke Spalte)' },
      { type: 'elements', name: 'aside', label: 'Rechte Spalte', showIf: { field: 'layout', equals: ['two', 'two-reverse'] } },
      {
        type: 'group',
        name: 'look',
        label: 'Darstellung',
        collapsible: true,
        fields: [
          {
            type: 'select',
            name: 'style',
            label: 'Hintergrund',
            display: 'buttons',
            options: [
              { value: 'plain', label: 'Standard' },
              { value: 'alt', label: 'Abgesetzt' },
              { value: 'callout', label: 'Hervorgehobene Box' },
            ],
          },
          {
            type: 'select',
            name: 'spacing',
            label: 'Abstand',
            display: 'buttons',
            options: [
              { value: 'normal', label: 'Normal' },
              { value: 'tight', label: 'Eng' },
            ],
          },
          {
            type: 'select',
            name: 'width',
            label: 'Breite',
            display: 'buttons',
            options: [
              { value: 'normal', label: 'Normal' },
              { value: 'narrow', label: 'Schmal (gut für lange Texte)' },
            ],
          },
          {
            type: 'select',
            name: 'align',
            label: 'Spalten ausrichten',
            display: 'buttons',
            options: [
              { value: 'center', label: 'Mittig' },
              { value: 'top', label: 'Oben' },
            ],
            showIf: { field: 'layout', equals: ['two', 'two-reverse'] },
          },
          anchorField,
        ],
      },
      { type: 'toggle', name: 'hidden', label: 'Abschnitt ausblenden' },
    ],
  },
};

export const blockTypes = Object.keys(blockDefs);

export function newElement(type: string): Element {
  const def = elementDefs[type];
  return { _id: newId('e'), type, ...(def ? defaultsFor(def.fields) : {}) };
}

export function newBlock(type: string): Block {
  const def = blockDefs[type];
  return { _id: newId('b'), type, ...(def ? defaultsFor(def.fields) : {}) };
}

/** Alle Elementtypen einer Seite (z. B. um Galerie-Großansicht oder Termin-Daten einzubinden) */
export function usedElementTypes(blocks: Block[]): Set<string> {
  const used = new Set<string>();
  for (const b of blocks) {
    if (b.hidden) continue;
    used.add(`block:${b.type}`);
    for (const key of ['main', 'aside']) {
      const list = b[key];
      if (Array.isArray(list)) for (const e of list) if (e && typeof e === 'object') used.add(String((e as Element).type));
    }
  }
  return used;
}

/** Kurzbeschreibung eines Abschnitts für die Blockliste im Editor */
export function blockSummary(block: Block): string {
  const title = typeof block.title === 'string' && block.title ? block.title : '';
  const eyebrow = typeof block.eyebrow === 'string' && block.eyebrow ? block.eyebrow : '';
  if (title) return title;
  if (eyebrow) return eyebrow;
  const first = Array.isArray(block.main) ? (block.main[0] as Element | undefined) : undefined;
  if (first) return elementDefs[first.type]?.label ?? first.type;
  return blockDefs[block.type]?.label ?? block.type;
}
