/**
 * Einstellungs-Dokumente (je ein Formular im Pflege-Portal).
 */
import type { FieldDef, Option } from './fields';
import { elementSettingsFields } from './blocks';
import { contentIcons } from './icons';
import { bodyFontOptions, displayFontOptions, presets } from './theme';

const iconOptions: Option[] = contentIcons;

/* ---------- Vereinsdaten ---------- */

export const siteFields: FieldDef[] = [
  {
    type: 'group',
    name: 'club',
    label: 'Verein',
    fields: [
      { type: 'text', name: 'name', label: 'Name (kurz)', required: true, max: 80, half: true, default: 'Mein Verein' },
      { type: 'text', name: 'legalName', label: 'Vollständiger Name', required: true, max: 120, half: true, default: 'Mein Verein e.V.' },
      { type: 'text', name: 'email', label: 'Haupt-E-Mail-Adresse', format: 'email', required: true, half: true, help: 'Erscheint in Impressum, Datenschutz und Fußzeile.' },
      { type: 'text', name: 'foundingYear', label: 'Gründungsjahr', max: 4, half: true },
    ],
  },
  {
    type: 'group',
    name: 'address',
    label: 'Anschrift',
    fields: [
      { type: 'text', name: 'street', label: 'Straße und Hausnummer', max: 120 },
      { type: 'text', name: 'zip', label: 'PLZ', max: 10, half: true },
      { type: 'text', name: 'city', label: 'Ort', max: 80, half: true },
    ],
  },
  {
    type: 'list',
    name: 'board',
    label: 'Vorstand',
    itemLabel: 'Person',
    summary: 'name',
    max: 12,
    help: 'Erscheint im Impressum (Platzhalter {{vorstand}}) und im Element „Personen“.',
    fields: [
      { type: 'text', name: 'name', label: 'Name', required: true, max: 80, half: true },
      { type: 'text', name: 'role', label: 'Funktion', max: 80, half: true },
    ],
  },
  {
    type: 'group',
    name: 'register',
    label: 'Vereinsregister',
    fields: [
      { type: 'text', name: 'court', label: 'Registergericht', max: 80, half: true },
      { type: 'text', name: 'number', label: 'Registernummer', max: 40, half: true },
    ],
  },
  {
    type: 'group',
    name: 'links',
    label: 'Ticketshop',
    fields: [
      { type: 'text', name: 'shopUrl', label: 'Adresse des Ticketshops', format: 'url', help: 'Ziel aller „Tickets“-Buttons (Link-Ziel „Ticketshop“).' },
    ],
  },
  {
    type: 'list',
    name: 'social',
    label: 'Social Media',
    itemLabel: 'Profil',
    summary: 'label',
    max: 8,
    fields: [
      { type: 'text', name: 'label', label: 'Name', required: true, max: 40, half: true, placeholder: 'Instagram' },
      { type: 'icon', name: 'icon', label: 'Symbol', half: true, allowNone: false, default: 'instagram' },
      { type: 'text', name: 'url', label: 'Adresse', format: 'url', required: true },
    ],
  },
  {
    type: 'group',
    name: 'rehearsal',
    label: 'Proben',
    fields: [
      { type: 'text', name: 'weekday', label: 'Wochentag', max: 40, half: true },
      { type: 'text', name: 'time', label: 'Uhrzeit', max: 40, half: true },
      { type: 'text', name: 'place', label: 'Ort', max: 120 },
      { type: 'text', name: 'address', label: 'Anschrift', max: 160 },
    ],
  },
  {
    type: 'group',
    name: 'venue',
    label: 'Spielort der Konzerte',
    fields: [
      { type: 'text', name: 'name', label: 'Name', max: 120 },
      { type: 'text', name: 'street', label: 'Straße und Hausnummer', max: 120 },
      { type: 'text', name: 'zip', label: 'PLZ', max: 10, half: true },
      { type: 'text', name: 'city', label: 'Ort', max: 80, half: true },
      {
        type: 'text',
        name: 'mapsUrl',
        label: 'Link zur Karte',
        format: 'url',
        help: 'Leer lassen = automatisch Google Maps mit Name und Anschrift. Der Spielort ist auf der Website überall mit der Karte verlinkt.',
      },
    ],
  },
  {
    type: 'group',
    name: 'charity',
    label: 'Spendenaktion',
    fields: [
      { type: 'text', name: 'campaign', label: 'Name der Aktion', max: 120 },
      { type: 'text', name: 'partner', label: 'Unterstützter Verein', max: 120 },
      { type: 'text', name: 'raised', label: 'Bisher gesammelt', max: 40, help: 'Platzhalter {{spendensumme}}' },
      { type: 'text', name: 'holder', label: 'Kontoinhaber', max: 120 },
      { type: 'text', name: 'bank', label: 'Bank', max: 120, half: true },
      { type: 'text', name: 'bic', label: 'BIC', max: 20, half: true },
      { type: 'text', name: 'iban', label: 'IBAN', max: 40 },
    ],
  },
  {
    type: 'group',
    name: 'privacy',
    label: 'Angaben für die Datenschutzerklärung',
    fields: [
      { type: 'textarea', name: 'hostingProvider', label: 'Hosting-Anbieter (Name und Anschrift)', max: 300, rows: 2, help: 'Platzhalter {{hosting}}' },
      { type: 'number', name: 'logRetentionDays', label: 'Speicherdauer Server-Logs', min: 1, max: 365, unit: 'Tage', default: 14, help: 'Platzhalter {{logdauer}}' },
    ],
  },
];

/* ---------- Spielzeit & Termine ---------- */

export const seasonFields: FieldDef[] = [
  { type: 'text', name: 'title', label: 'Titel der Spielzeit', required: true, max: 120, half: true, placeholder: 'Konzerte 2027' },
  { type: 'text', name: 'year', label: 'Jahr', max: 4, half: true },
  { type: 'text', name: 'tagline', label: 'Motto / Untertitel', max: 160 },
  { type: 'textarea', name: 'intro', label: 'Einleitung zum Programm', max: 600, rows: 3 },
  { type: 'datetime', name: 'saleStart', label: 'Beginn des Vorverkaufs', half: true, help: 'Steuert den Hinweis „Vorverkauf ab …“ / „Vorverkauf läuft“.' },
  { type: 'number', name: 'durationMinutes', label: 'Dauer einer Vorstellung', min: 30, max: 600, step: 15, unit: 'Minuten', half: true, default: 180 },
  { type: 'image', name: 'poster', label: 'Plakat', half: true },
  { type: 'text', name: 'posterAlt', label: 'Bildbeschreibung des Plakats', max: 240, half: true },
  {
    type: 'list',
    name: 'program',
    label: 'Programm',
    itemLabel: 'Programmpunkt',
    summary: 'title',
    max: 8,
    fields: [
      { type: 'text', name: 'part', label: 'Teil', max: 60, half: true, placeholder: '1. Halbzeit' },
      { type: 'text', name: 'title', label: 'Titel', max: 120, half: true },
      { type: 'textarea', name: 'text', label: 'Beschreibung', max: 600, rows: 2 },
    ],
  },
  {
    type: 'list',
    name: 'shows',
    label: 'Termine',
    itemLabel: 'Termin',
    summary: 'start',
    max: 40,
    help: 'Vergangene Termine werden auf der Website automatisch ausgegraut.',
    fields: [
      { type: 'datetime', name: 'start', label: 'Beginn', required: true, half: true },
      { type: 'toggle', name: 'soldOut', label: 'Ausverkauft', half: true },
      { type: 'link', name: 'ticketUrl', label: 'Eigener Ticket-Link (optional)', help: 'Leer = Ticketshop' },
      { type: 'text', name: 'note', label: 'Hinweis (optional)', max: 120, placeholder: 'z. B. Restkarten' },
    ],
  },
];

/* ---------- Navigation & Fußzeile ---------- */

const linkItem: FieldDef[] = [
  { type: 'text', name: 'label', label: 'Beschriftung', required: true, max: 60, half: true, tokens: true },
  { type: 'link', name: 'href', label: 'Ziel', required: true, half: true },
];

export const navigationFields: FieldDef[] = [
  { type: 'list', name: 'main', label: 'Hauptmenü', itemLabel: 'Menüpunkt', summary: 'label', max: 12, fields: linkItem },
  {
    type: 'group',
    name: 'cta',
    label: 'Button oben rechts',
    fields: [
      { type: 'toggle', name: 'show', label: 'Anzeigen', default: true },
      { type: 'text', name: 'label', label: 'Beschriftung', max: 30, half: true, default: 'Tickets' },
      { type: 'link', name: 'href', label: 'Ziel', half: true, default: 'shop' },
      { type: 'text', name: 'menuLabel', label: 'Beschriftung im Handy-Menü', max: 40, default: 'Tickets kaufen' },
    ],
  },
  {
    type: 'list',
    name: 'footerColumns',
    label: 'Spalten in der Fußzeile',
    itemLabel: 'Spalte',
    summary: 'title',
    max: 4,
    fields: [
      { type: 'text', name: 'title', label: 'Überschrift', max: 40, half: true },
      { type: 'toggle', name: 'useMainNav', label: 'Hauptmenü als Links verwenden', half: true },
      {
        type: 'list',
        name: 'links',
        label: 'Links',
        itemLabel: 'Link',
        summary: 'label',
        max: 10,
        fields: linkItem,
        showIf: { field: 'useMainNav', equals: false },
      },
      { type: 'text', name: 'subTitle', label: 'Zweite Überschrift (optional)', max: 40 },
      { type: 'textarea', name: 'subText', label: 'Text darunter (optional)', max: 300, rows: 2, tokens: true },
    ],
  },
  { type: 'list', name: 'legal', label: 'Links ganz unten', itemLabel: 'Link', summary: 'label', max: 6, fields: linkItem },
  { type: 'toggle', name: 'footerAddress', label: 'Anschrift in der Fußzeile zeigen', default: true, half: true },
  { type: 'toggle', name: 'footerSocial', label: 'Social-Media-Symbole in der Fußzeile', default: true, half: true },
];

/* ---------- Design ---------- */

const presetOptions: Option[] = Object.entries(presets).map(([value, p]) => ({ value, label: p.label }));

const paletteFields = (mode: 'dark' | 'light'): FieldDef[] => [
  { type: 'color', name: 'bg', label: 'Hintergrund', half: true },
  { type: 'color', name: 'surface', label: 'Flächen (Karten, Boxen)', half: true },
  { type: 'color', name: 'text', label: 'Text', half: true },
  { type: 'color', name: 'brand', label: 'Buttons', half: true },
  { type: 'color', name: 'accent', label: 'Links & Akzente', half: true },
  { type: 'color', name: 'gold', label: 'Hervorhebung (z. B. „25 Jahre“)', half: true },
  { type: 'color', name: 'glow1', label: mode === 'dark' ? 'Lichtschein links' : 'Farbschein links', half: true },
  { type: 'color', name: 'glow2', label: mode === 'dark' ? 'Lichtschein rechts' : 'Farbschein rechts', half: true },
];

export const themeFields: FieldDef[] = [
  { type: 'select', name: 'preset', label: 'Farbschema', options: presetOptions, default: 'buehne' },
  { type: 'toggle', name: 'custom', label: 'Eigene Farben verwenden', help: 'Übernimmt das gewählte Farbschema als Ausgangspunkt.' },
  { type: 'group', name: 'dark', label: 'Dunkles Design', fields: paletteFields('dark'), showIf: { field: 'custom', equals: true } },
  { type: 'group', name: 'light', label: 'Helles Design', fields: paletteFields('light'), showIf: { field: 'custom', equals: true } },
  {
    type: 'select',
    name: 'defaultMode',
    label: 'Standard für Besucher',
    display: 'buttons',
    options: [
      { value: 'dark', label: 'Dunkel' },
      { value: 'light', label: 'Hell' },
    ],
    half: true,
  },
  { type: 'toggle', name: 'allowToggle', label: 'Besucher dürfen umschalten', default: true, half: true },
  { type: 'toggle', name: 'glow', label: 'Farbiger Lichtschein im Hintergrund', default: true, half: true },
  { type: 'toggle', name: 'animations', label: 'Einblend-Animationen beim Scrollen', default: true, half: true },
  { type: 'select', name: 'fontDisplay', label: 'Schrift für Überschriften & Buttons', options: displayFontOptions, half: true },
  { type: 'select', name: 'fontBody', label: 'Schrift für Fließtext', options: bodyFontOptions, half: true },
  {
    type: 'select',
    name: 'headingCase',
    label: 'Überschriften',
    display: 'buttons',
    options: [
      { value: 'upper', label: 'GROSSBUCHSTABEN' },
      { value: 'normal', label: 'Normal' },
    ],
    half: true,
  },
  {
    type: 'select',
    name: 'radius',
    label: 'Ecken von Karten & Bildern',
    display: 'buttons',
    options: [
      { value: 'eckig', label: 'Eckig' },
      { value: 'dezent', label: 'Dezent' },
      { value: 'rund', label: 'Rund' },
    ],
    half: true,
  },
  {
    type: 'select',
    name: 'buttonShape',
    label: 'Form der Buttons',
    display: 'buttons',
    options: [
      { value: 'pill', label: 'Pille' },
      { value: 'rund', label: 'Abgerundet' },
      { value: 'eckig', label: 'Eckig' },
    ],
    half: true,
  },
  {
    type: 'select',
    name: 'containerWidth',
    label: 'Inhaltsbreite',
    display: 'buttons',
    options: [
      { value: 'schmal', label: 'Schmal' },
      { value: 'normal', label: 'Normal' },
      { value: 'breit', label: 'Breit' },
    ],
    half: true,
  },
  {
    type: 'select',
    name: 'heroHeight',
    label: 'Höhe der Titelbilder',
    display: 'buttons',
    options: [
      { value: 'kompakt', label: 'Kompakt' },
      { value: 'normal', label: 'Normal' },
      { value: 'hoch', label: 'Bildschirmfüllend' },
    ],
    half: true,
  },
  { type: 'number', name: 'heroOverlay', label: 'Abdunklung der Titelbilder', min: 0, max: 100, step: 5, unit: '%', default: 100, half: true, help: 'Weniger = hellere Bilder, aber schlechter lesbarer Text.' },
  { type: 'image', name: 'logo', label: 'Logo', half: true, help: 'Quadratisch, mind. 512 × 512 px. Daraus entstehen auch Favicon und App-Symbole.' },
  { type: 'image', name: 'favicon', label: 'Eigenes Favicon (optional)', half: true, help: 'Nur nötig, wenn es vom Logo abweichen soll.' },
  { type: 'toggle', name: 'showHeaderTitle', label: 'Vereinsname neben dem Logo', default: true },
  { type: 'text', name: 'headerTitle', label: 'Name im Kopf', max: 40, half: true, showIf: { field: 'showHeaderTitle', equals: true } },
  { type: 'text', name: 'headerSubtitle', label: 'Zusatz darunter', max: 40, half: true, showIf: { field: 'showHeaderTitle', equals: true } },
];

/* ---------- Kontaktformular ---------- */

export const contactFields: FieldDef[] = [
  { type: 'toggle', name: 'enabled', label: 'Kontaktformular aktiv', default: true, help: 'Voraussetzung: E-Mail-Versand ist eingerichtet.' },
  {
    type: 'list',
    name: 'recipients',
    label: 'Themen und Empfänger',
    itemLabel: 'Thema',
    summary: 'label',
    max: 10,
    help: 'Besucher wählen ein Thema; die Nachricht geht an die zugehörige Adresse. Antworten gehen direkt an den Absender.',
    fields: [
      { type: 'text', name: 'label', label: 'Thema (sichtbar)', required: true, max: 80, half: true, placeholder: 'Allgemeine Anfrage' },
      { type: 'text', name: 'email', label: 'Empfänger-Adresse (nicht sichtbar)', format: 'email', required: true, half: true },
      {
        type: 'text',
        name: 'key',
        label: 'Kürzel (optional)',
        format: 'anchor',
        max: 30,
        help: 'Für Links mit vorausgewähltem Thema, z. B. „aktiv“ → /kontakt?thema=aktiv',
      },
    ],
  },
  { type: 'text', name: 'subjectPrefix', label: 'Betreff-Präfix für eingehende Nachrichten', max: 40, default: '[Kontaktformular]' },
  { type: 'textarea', name: 'successMessage', label: 'Meldung nach dem Absenden', max: 300, rows: 2, default: 'Danke für deine Nachricht! Wir melden uns so schnell wie möglich.' },
  { type: 'richtext', name: 'privacyNote', label: 'Datenschutzhinweis unter dem Formular', minimal: true, max: 1000 },
  {
    type: 'group',
    name: 'confirmation',
    label: 'Eingangsbestätigung an den Absender',
    fields: [
      { type: 'toggle', name: 'enabled', label: 'Bestätigung senden', default: true },
      { type: 'text', name: 'subject', label: 'Betreff', max: 120, default: 'Deine Nachricht an uns' },
      {
        type: 'textarea',
        name: 'text',
        label: 'Text',
        max: 2000,
        rows: 6,
        help: 'Platzhalter: {{name}} (Name des Absenders), {{thema}} (gewähltes Thema), {{verein}}.',
      },
      {
        type: 'toggle',
        name: 'includeCopy',
        label: 'Kopie der Nachricht anhängen',
        help: 'Vorsicht: Spammer können das Formular sonst nutzen, um über euren Absender beliebige Texte an fremde Adressen zu schicken. Empfehlung: aus.',
      },
    ],
  },
];

/* ---------- E-Mail-Versand ---------- */

export const smtpFields: FieldDef[] = [
  { type: 'text', name: 'host', label: 'SMTP-Server', max: 200, half: true, placeholder: 'smtp.beispiel.de' },
  { type: 'number', name: 'port', label: 'Port', min: 1, max: 65535, half: true, default: 587 },
  {
    type: 'select',
    name: 'security',
    label: 'Verschlüsselung',
    options: [
      { value: 'starttls', label: 'STARTTLS (meist Port 587)' },
      { value: 'tls', label: 'SSL/TLS (meist Port 465)' },
      { value: 'none', label: 'Keine (nur im internen Netz)' },
    ],
  },
  { type: 'text', name: 'user', label: 'Benutzername', max: 200, half: true },
  { type: 'secret', name: 'password', label: 'Passwort', half: true },
  { type: 'text', name: 'fromName', label: 'Absendername', max: 80, half: true, default: '' },
  { type: 'text', name: 'fromEmail', label: 'Absenderadresse', format: 'email', half: true, help: 'Muss beim SMTP-Anbieter als Absender erlaubt sein.' },
];

/* ---------- Galerie ---------- */

export const galleryFields: FieldDef[] = [
  { type: 'toggle', name: 'showYearNav', label: 'Sprungleiste zu den Alben anzeigen', default: true },
  {
    type: 'list',
    name: 'albums',
    label: 'Alben',
    itemLabel: 'Album',
    summary: 'title',
    max: 40,
    collapsed: true,
    fields: [
      { type: 'text', name: 'title', label: 'Titel', required: true, max: 80, half: true },
      { type: 'text', name: 'navLabel', label: 'Kurzname in der Sprungleiste', max: 20, half: true, placeholder: '2025' },
      { type: 'text', name: 'credits', label: 'Fotografen', max: 200, help: 'Erscheint über dem Album und in der Großansicht.' },
      { type: 'text', name: 'subtitle', label: 'Untertitel (wenn keine Fotografen angegeben sind)', max: 120 },
      { type: 'images', name: 'images', label: 'Fotos', max: 200 },
      { type: 'number', name: 'placeholders', label: 'Platzhalter „Foto folgt“', min: 0, max: 24, half: true },
    ],
  },
];

/* ---------- Weiterleitungen ---------- */

export const redirectFields: FieldDef[] = [
  {
    type: 'list',
    name: 'items',
    label: 'Weiterleitungen',
    itemLabel: 'Weiterleitung',
    summary: 'from',
    max: 200,
    help: 'Z. B. für alte Adressen der früheren Website. Groß-/Kleinschreibung wird ignoriert.',
    fields: [
      { type: 'text', name: 'from', label: 'Alte Adresse', format: 'path', required: true, half: true, placeholder: '/alte-seite' },
      { type: 'link', name: 'to', label: 'Neues Ziel', required: true, half: true },
    ],
  },
];

/* ---------- Neuigkeiten ---------- */

export const newsFields: FieldDef[] = [
  { type: 'text', name: 'title', label: 'Überschrift', required: true, max: 160 },
  { type: 'text', name: 'slug', label: 'Adresse', format: 'slug', max: 80, half: true, help: 'Wird aus der Überschrift erzeugt, wenn leer.' },
  { type: 'date', name: 'date', label: 'Datum', required: true, half: true },
  { type: 'textarea', name: 'teaser', label: 'Kurztext für die Übersicht', max: 400, rows: 3 },
  { type: 'image', name: 'image', label: 'Bild', half: true },
  { type: 'text', name: 'imageAlt', label: 'Bildbeschreibung (leer = aus der Mediathek)', max: 240, half: true },
  {
    type: 'group',
    name: 'media',
    label: 'Video',
    flat: true,
    fields: [
      { type: 'video', name: 'video', label: 'YouTube-Video (optional)', help: 'Statt oder zusätzlich zum Bild. Das Video lädt erst, wenn Besucher auf „Abspielen“ klicken.' },
      {
        type: 'select',
        name: 'videoPlacement',
        label: 'Wo erscheint das Video?',
        display: 'buttons',
        options: [
          { value: 'replace', label: 'Statt des Bilds' },
          { value: 'below-image', label: 'Unter dem Bild' },
          { value: 'below-text', label: 'Unter dem Text' },
        ],
        help: '„Statt des Bilds“: Das Bild dient als Vorschaubild des Videos (wenn das Video kein eigenes hat) und erscheint weiter in der Übersicht.',
      },
    ],
  },
  { type: 'richtext', name: 'body', label: 'Text', max: 60000 },
  { type: 'text', name: 'ctaLabel', label: 'Button unter dem Text (optional)', max: 60, half: true },
  { type: 'link', name: 'ctaHref', label: 'Button-Ziel', half: true },
  {
    type: 'group',
    name: 'seo',
    label: 'Suchmaschinen (SEO)',
    collapsible: true,
    flat: true,
    fields: [
      { type: 'text', name: 'seoTitle', label: 'Titel bei Google', max: 120, recommended: 60, tokens: true, help: 'Leer = Überschrift.' },
      { type: 'textarea', name: 'seoDescription', label: 'Beschreibung bei Google', max: 300, recommended: 160, rows: 3, tokens: true, help: 'Leer = Kurztext für die Übersicht.' },
    ],
  },
  { type: 'toggle', name: 'published', label: 'Veröffentlicht', default: true },
  {
    type: 'datetime',
    name: 'publishAt',
    label: 'Erst sichtbar ab',
    showIf: { field: 'published', equals: true },
    help: 'Optional: Der Beitrag erscheint automatisch zu diesem Zeitpunkt (deutsche Zeit). Leer = sofort.',
  },
];

/* ---------- Seiten-Eigenschaften ---------- */

export const pageMetaFields: FieldDef[] = [
  { type: 'text', name: 'title', label: 'Seitentitel', required: true, max: 120, tokens: true, help: 'Erscheint im Browser-Tab, im Pflege-Portal und bei Suchmaschinen.' },
  { type: 'text', name: 'slug', label: 'Adresse', format: 'slug', max: 80, help: 'z. B. „termine“ → /termine. Bei der Startseite leer.' },
  {
    type: 'group',
    name: 'seo',
    label: 'Suchmaschinen (SEO)',
    flat: true,
    fields: [
      { type: 'text', name: 'seoTitle', label: 'Titel bei Google', max: 120, recommended: 60, tokens: true, help: 'Nur ausfüllen, wenn er vom Seitentitel abweichen soll. Der Zusatz aus den SEO-Einstellungen wird angehängt.' },
      { type: 'textarea', name: 'description', label: 'Beschreibung bei Google', max: 300, recommended: 160, rows: 3, tokens: true, help: 'Ein bis zwei Sätze, die neugierig machen. Leer = Standardbeschreibung aus den SEO-Einstellungen.' },
      { type: 'image', name: 'shareImage', label: 'Vorschaubild beim Teilen', help: 'Leer = Titelbild der Seite bzw. Standardbild.' },
      { type: 'toggle', name: 'noindex', label: 'Nicht in Suchmaschinen anzeigen' },
    ],
  },
];

/* ---------- Suchmaschinen (SEO) ---------- */

export const seoFields: FieldDef[] = [
  {
    type: 'group',
    name: 'titles',
    label: 'Seitentitel',
    fields: [
      { type: 'text', name: 'home', label: 'Titel der Startseite', max: 120, recommended: 60, tokens: true, help: 'Leer = vollständiger Vereinsname.' },
      { type: 'text', name: 'suffix', label: 'Zusatz hinter jedem Seitentitel', max: 60, tokens: true, half: true, help: 'Leer = Vereinsname (kurz). z. B. „Termine | Mein Verein“' },
      {
        type: 'select',
        name: 'separator',
        label: 'Trennzeichen',
        half: true,
        default: '|',
        options: [
          { value: '|', label: 'Strich  |' },
          { value: '–', label: 'Gedankenstrich  –' },
          { value: '·', label: 'Punkt  ·' },
          { value: 'none', label: 'kein Zusatz' },
        ],
      },
    ],
  },
  {
    type: 'group',
    name: 'defaults',
    label: 'Standardwerte',
    fields: [
      { type: 'textarea', name: 'description', label: 'Standardbeschreibung', max: 300, recommended: 160, rows: 3, tokens: true, help: 'Wird bei Google angezeigt, wenn eine Seite keine eigene Beschreibung hat.' },
      { type: 'image', name: 'shareImage', label: 'Standard-Vorschaubild beim Teilen', help: 'Für Facebook, WhatsApp & Co. (am besten quer, mind. 1200 × 630 Pixel). Leer = Plakat der Spielzeit.' },
    ],
  },
  {
    type: 'group',
    name: 'indexing',
    label: 'Sichtbarkeit',
    fields: [
      { type: 'toggle', name: 'noindex', label: 'Ganze Website vor Suchmaschinen verbergen', help: 'z. B. während des Aufbaus. Besucher können die Seite weiterhin öffnen.' },
      { type: 'toggle', name: 'organization', label: 'Verein für Google beschreiben (strukturierte Daten)', default: true, help: 'Name, Anschrift, Logo und Social-Media-Profile – hilft bei der Anzeige in der Google-Suche.' },
      { type: 'toggle', name: 'events', label: 'Konzerttermine für Google beschreiben', default: true, help: 'Termine können dann direkt in der Google-Suche erscheinen.' },
    ],
  },
  {
    type: 'group',
    name: 'verification',
    label: 'Bestätigung der Website',
    collapsible: true,
    fields: [
      { type: 'text', name: 'google', label: 'Google Search Console', max: 120, half: true, help: 'Nur der Code aus dem HTML-Tag (content="…").' },
      { type: 'text', name: 'bing', label: 'Bing Webmaster Tools', max: 120, half: true, help: 'Nur der Code aus dem HTML-Tag (content="…").' },
    ],
  },
];

/* ---------- Sicherung ---------- */

const halfHours = Array.from({ length: 48 }, (_, i) => {
  const t = `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`;
  return { value: t, label: `${t} Uhr` };
});
const weekdays = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'].map((label, i) => ({ value: String(i + 1), label }));

export const backupFields: FieldDef[] = [
  {
    type: 'group',
    name: 'schedule',
    label: 'Automatische Sicherung',
    fields: [
      { type: 'toggle', name: 'enabled', label: 'Automatisch sichern', default: true },
      {
        type: 'select',
        name: 'frequency',
        label: 'Wie oft',
        half: true,
        default: 'daily',
        options: [
          { value: 'daily', label: 'Täglich' },
          { value: 'weekly', label: 'Wöchentlich' },
        ],
        showIf: { field: 'enabled', equals: true },
      },
      { type: 'select', name: 'weekday', label: 'Wochentag', half: true, default: '1', options: weekdays, showIf: { field: 'frequency', equals: 'weekly' } },
      { type: 'select', name: 'time', label: 'Uhrzeit', half: true, default: '03:30', options: halfHours, showIf: { field: 'enabled', equals: true } },
      {
        type: 'number',
        name: 'keep',
        label: 'Automatische Sicherungen aufbewahren',
        half: true,
        min: 1,
        max: 60,
        default: 7,
        unit: 'Stück',
        help: 'Ältere automatische Sicherungen werden gelöscht – hier und im externen Speicher.',
        showIf: { field: 'enabled', equals: true },
      },
    ],
  },
  {
    type: 'group',
    name: 'retention',
    label: 'Aufräumen und Hochladen',
    fields: [
      {
        type: 'number',
        name: 'manualMaxAgeDays',
        label: 'Manuelle Sicherungen löschen nach',
        half: true,
        min: 0,
        max: 3650,
        default: 90,
        unit: 'Tagen',
        help: '0 = nie automatisch löschen. Gilt auch für hochgeladene Sicherungen und Sicherheitskopien vor einer Wiederherstellung.',
      },
      { type: 'number', name: 'maxUploadMb', label: 'Größte hochladbare Sicherung', half: true, min: 10, max: 20000, default: 2000, unit: 'MB' },
    ],
  },
  {
    type: 'group',
    name: 'external',
    label: 'Externer Speicher (S3)',
    fields: [
      {
        type: 'toggle',
        name: 'enabled',
        label: 'Sicherungen zusätzlich extern speichern',
        help: 'Jede neue Sicherung wird verschlüsselt in einen S3-Speicher hochgeladen (z. B. AWS, Hetzner, IONOS, Cloudflare R2 oder MinIO).',
      },
      {
        type: 'text',
        name: 'endpoint',
        label: 'Adresse des Speichers (Endpoint)',
        max: 300,
        placeholder: 'https://s3.eu-central-1.amazonaws.com',
        showIf: { field: 'enabled', equals: true },
      },
      { type: 'text', name: 'bucket', label: 'Bucket', half: true, max: 63, showIf: { field: 'enabled', equals: true } },
      {
        type: 'text',
        name: 'region',
        label: 'Region',
        half: true,
        max: 40,
        default: 'us-east-1',
        help: 'z. B. eu-central-1 (AWS), fsn1 (Hetzner), auto (Cloudflare R2), us-east-1 (MinIO).',
        showIf: { field: 'enabled', equals: true },
      },
      {
        type: 'text',
        name: 'prefix',
        label: 'Ordner im Bucket',
        half: true,
        max: 100,
        default: 'homepage/',
        help: 'Leer = oberste Ebene.',
        showIf: { field: 'enabled', equals: true },
      },
      {
        type: 'toggle',
        name: 'pathStyle',
        label: 'Bucket im Pfad der Adresse (Path-Style)',
        half: true,
        default: true,
        help: 'Für MinIO und die meisten S3-kompatiblen Anbieter eingeschaltet lassen.',
        showIf: { field: 'enabled', equals: true },
      },
      { type: 'text', name: 'accessKeyId', label: 'Zugangsschlüssel (Access Key)', half: true, max: 200, showIf: { field: 'enabled', equals: true } },
      { type: 'secret', name: 'secretAccessKey', label: 'Geheimer Schlüssel (Secret Key)', half: true, showIf: { field: 'enabled', equals: true } },
    ],
  },
];

/* ---------- Registry ---------- */

export type DocKey = 'site' | 'season' | 'navigation' | 'theme' | 'elements' | 'seo' | 'contact' | 'smtp' | 'gallery' | 'redirects' | 'backup';

export const docMeta: Record<DocKey, { title: string; description: string; fields: FieldDef[]; adminOnly?: boolean }> = {
  site: { title: 'Vereinsdaten', description: 'Anschrift, Vorstand, Social Media, Proben, Spielort, Spendenaktion.', fields: siteFields, adminOnly: true },
  season: { title: 'Spielzeit & Termine', description: 'Konzerttermine, Programm, Plakat und Vorverkaufsstart.', fields: seasonFields },
  navigation: { title: 'Menü & Fußzeile', description: 'Hauptmenü, Button oben rechts und die Fußzeile.', fields: navigationFields, adminOnly: true },
  theme: { title: 'Design', description: 'Farben, Schriften, Formen, Logo.', fields: themeFields, adminOnly: true },
  elements: {
    title: 'Element-Einstellungen',
    description: 'Wie Bilder, Porträts, Galerie, Karten, Beiträge und Videos standardmäßig dargestellt werden. Einzelne Elemente können im Seiten-Editor abweichen.',
    fields: elementSettingsFields(),
    adminOnly: true,
  },
  seo: { title: 'Suchmaschinen (SEO)', description: 'Seitentitel, Standardbeschreibung, Vorschaubild, Sichtbarkeit bei Google.', fields: seoFields, adminOnly: true },
  contact: { title: 'Kontaktformular', description: 'Themen, Empfänger und Eingangsbestätigung.', fields: contactFields, adminOnly: true },
  smtp: { title: 'E-Mail-Versand', description: 'SMTP-Zugang für Kontaktformular und Passwort-E-Mails.', fields: smtpFields, adminOnly: true },
  gallery: { title: 'Galerie', description: 'Fotoalben für die Galerie-Seite.', fields: galleryFields },
  redirects: { title: 'Weiterleitungen', description: 'Alte Adressen auf neue Seiten umleiten.', fields: redirectFields, adminOnly: true },
  backup: { title: 'Sicherung', description: 'Zeitplan, Aufbewahrung und externer Speicher für die Sicherungen.', fields: backupFields, adminOnly: true },
};

export const docKeys = Object.keys(docMeta) as DocKey[];
export const isDocKey = (k: string): k is DocKey => Object.prototype.hasOwnProperty.call(docMeta, k);

export { iconOptions };
