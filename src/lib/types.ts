/** Typen der Einstellungs-Dokumente (entsprechen den Feldern in docs.ts) */
import type { Theme } from './theme';

export type LinkItem = { _id?: string; label: string; href: string };

export type SiteDoc = {
  club: { name: string; legalName: string; email: string; foundingYear: string };
  address: { street: string; zip: string; city: string };
  board: { _id?: string; name: string; role: string }[];
  register: { court: string; number: string };
  links: { shopUrl: string };
  social: { _id?: string; label: string; icon: string; url: string }[];
  rehearsal: { weekday: string; time: string; place: string; address: string };
  venue: { name: string; street: string; zip: string; city: string; mapsUrl: string };
  charity: { campaign: string; partner: string; raised: string; holder: string; bank: string; bic: string; iban: string };
  privacy: { hostingProvider: string; logRetentionDays: number };
};

export type Show = { _id?: string; start: string; soldOut: boolean; ticketUrl: string; note: string };

export type SeasonDoc = {
  title: string;
  year: string;
  tagline: string;
  intro: string;
  saleStart: string;
  durationMinutes: number;
  poster: string;
  posterAlt: string;
  program: { _id?: string; part: string; title: string; text: string }[];
  shows: Show[];
};

export type NavigationDoc = {
  main: LinkItem[];
  cta: { show: boolean; label: string; href: string; menuLabel: string };
  footerColumns: { _id?: string; title: string; useMainNav: boolean; links: LinkItem[]; subTitle: string; subText: string }[];
  legal: LinkItem[];
  footerAddress: boolean;
  footerSocial: boolean;
};

export type ContactDoc = {
  enabled: boolean;
  recipients: { _id?: string; label: string; email: string; key: string }[];
  subjectPrefix: string;
  successMessage: string;
  privacyNote: string;
  confirmation: { enabled: boolean; subject: string; text: string; includeCopy: boolean };
};

export type SmtpDoc = {
  host: string;
  port: number;
  security: 'starttls' | 'tls' | 'none';
  user: string;
  password: string;
  fromName: string;
  fromEmail: string;
};

export type Album = {
  _id: string;
  title: string;
  navLabel: string;
  credits: string;
  subtitle: string;
  images: string[];
  placeholders: number;
};

export type GalleryDoc = { showYearNav: boolean; albums: Album[] };

export type RedirectsDoc = { items: { _id?: string; from: string; to: string }[] };

export type BackupDoc = {
  schedule: { enabled: boolean; frequency: 'daily' | 'weekly'; weekday: string; time: string; keep: number };
  retention: { manualMaxAgeDays: number; maxUploadMb: number };
  external: {
    enabled: boolean;
    endpoint: string;
    bucket: string;
    region: string;
    prefix: string;
    pathStyle: boolean;
    accessKeyId: string;
    /** verschlüsselt gespeichert (siehe secret.ts) */
    secretAccessKey: string;
  };
};

export type SeoDoc = {
  titles: { home: string; suffix: string; separator: '|' | '–' | '·' | 'none' };
  defaults: { description: string; shareImage: string };
  indexing: { noindex: boolean; organization: boolean; events: boolean };
  verification: { google: string; bing: string };
};

export type Docs = {
  site: SiteDoc;
  season: SeasonDoc;
  navigation: NavigationDoc;
  theme: Theme;
  /** Globale Darstellung der Elemente, je Elementtyp (siehe elementOptions in blocks.ts) */
  elements: Record<string, Record<string, unknown>>;
  seo: SeoDoc;
  contact: ContactDoc;
  smtp: SmtpDoc;
  gallery: GalleryDoc;
  redirects: RedirectsDoc;
  backup: BackupDoc;
};

export type MediaVariant = { w: number; h: number; fmt: 'avif' | 'webp' | 'jpeg' | 'png'; file: string; bytes: number };

export type Media = {
  id: string;
  kind: 'image' | 'file';
  rev: number;
  filename: string;
  mime: string;
  bytes: number;
  width: number | null;
  height: number | null;
  alt: string;
  credit: string;
  focalX: number;
  focalY: number;
  /** Schlagwörter zum Gruppieren und Filtern in der Mediathek */
  tags: string[];
  variants: MediaVariant[];
  createdAt: string;
  updatedAt: string;
};

export type Page = {
  id: number;
  slug: string;
  title: string;
  /** Abweichender Titel für Suchmaschinen (leer = Seitentitel) */
  seoTitle: string;
  description: string;
  shareImage: string;
  noindex: boolean;
  blocks: import('./blocks').Block[];
  draft: import('./blocks').Block[] | null;
  draftRev: number;
  status: 'published' | 'hidden';
  system: string | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
};

export type News = {
  id: number;
  slug: string;
  title: string;
  date: string;
  teaser: string;
  image: string;
  imageAlt: string;
  body: string;
  ctaLabel: string;
  ctaHref: string;
  /** YouTube-Video (leer = keins) und wo es erscheint */
  video: { url: string; poster: string; title: string };
  videoPlacement: 'replace' | 'below-image' | 'below-text';
  /** Geplante Veröffentlichung (ISO-Zeitpunkt) – vorher ist der Beitrag nur im Pflege-Portal sichtbar */
  publishAt: string;
  /** Abweichender Titel und Beschreibung für Suchmaschinen (leer = Titel bzw. Anreißer) */
  seoTitle: string;
  seoDescription: string;
  published: boolean;
  createdAt: string;
  updatedAt: string;
};

export type Role = 'admin' | 'editor';

export type User = {
  id: number;
  email: string;
  name: string;
  role: Role;
  disabled: boolean;
  createdAt: string;
  lastLoginAt: string | null;
};
