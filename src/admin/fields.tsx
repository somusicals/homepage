/**
 * Formular-Baukasten: rendert Eingabefelder aus den Felddefinitionen (src/lib/fields.ts).
 * Dieselben Definitionen prüft der Server – das Formular kann also nichts speichern, was die Website nicht versteht.
 */
import { createContext, Fragment, type ComponentChildren } from 'preact';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { elementDefs, elementOptions, newElement, resolveOption, type Element } from '../lib/blocks';
import { isoToLocal, localToIso } from '../lib/dates';
import { arr, defaultsFor, isVisible, newId, obj, str, type FieldDef, type ListField, type Obj, type ElementsField } from '../lib/fields';
import { contentIcons } from '../lib/icons';
import { isLinkKeyword, linkKeywords, mediaIdFromLink } from '../lib/links';
import { youtubeId } from '../lib/video';
import { api, errorMessage } from './api';
import { ImageControl, ImagesControl, MediaPicker, upsertMedia, useMedia, type MediaItem } from './media';
import { formatDateTime, Icon, Modal, Spinner, toast } from './ui';

/* Der Texteditor (TipTap) ist groß und wird erst geladen, wenn er gebraucht wird */
type RichTextProps = { id: string; labelId: string; describedBy?: string; minimal?: boolean; value: string; onChange: (html: string) => void };
let richTextModule: typeof import('./richtext') | null = null;

function RichText(props: RichTextProps) {
  const [mod, setMod] = useState(richTextModule);
  useEffect(() => {
    if (mod) return;
    void import('./richtext').then((m) => {
      richTextModule = m;
      setMod(m);
    });
  }, []);
  if (!mod) {
    return (
      <p class="busy-line">
        <Spinner /> Lade Texteditor …
      </p>
    );
  }
  return <mod.default {...props} />;
}

export type Errors = Map<string, string>;

/* ---------- Auswahl im Seiten-Editor (verbindet Vorschau und Formular) ---------- */

export const SelectionContext = createContext<{ element: string | null; select: (id: string | null) => void } | null>(null);

/* ---------- Seiten für Link-Vorschläge ---------- */

type PageLite = { id: number; slug: string; title: string; status: string };
let pagesCache: PageLite[] | null = null;
let pagesLoading: Promise<void> | null = null;
const pageListeners = new Set<() => void>();

export function usePages(): PageLite[] | null {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    pageListeners.add(l);
    pagesLoading ??= api<{ pages: PageLite[] }>('GET', 'pages')
      .then((r) => {
        pagesCache = r.pages;
        pageListeners.forEach((x) => x());
      })
      .catch(() => {
        pagesLoading = null;
      });
    return () => {
      pageListeners.delete(l);
    };
  }, []);
  return pagesCache;
}

/* ---------- Beiträge für Link-Vorschläge ---------- */

type NewsLite = { id: number; slug: string; title: string; published: boolean };
let newsCache: NewsLite[] | null = null;
let newsLoading: Promise<void> | null = null;
const newsListeners = new Set<() => void>();

function useNewsList(): NewsLite[] | null {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    newsListeners.add(l);
    newsLoading ??= api<{ news: NewsLite[] }>('GET', 'news')
      .then((r) => {
        newsCache = r.news;
        newsListeners.forEach((x) => x());
      })
      .catch(() => {
        newsLoading = null;
      });
    return () => {
      newsListeners.delete(l);
    };
  }, []);
  return newsCache;
}

type LinkTarget = { value: string; label: string; group: string };

/** Alle Ziele für Link-Felder: Seiten, feste Ziele (Ticketshop …) und Beiträge */
function useLinkTargets(): LinkTarget[] {
  const pages = usePages() ?? [];
  const news = useNewsList() ?? [];
  return useMemo(
    () => [
      ...pages.map((p) => ({ value: `/${p.slug}`, label: `${p.title}${p.status === 'hidden' ? ' (versteckt)' : ''}`, group: 'Seiten' })),
      ...Object.entries(linkKeywords).map(([k, label]) => ({ value: k, label, group: 'Immer aktuell (aus den Vereinsdaten)' })),
      ...news.map((n) => ({ value: `/aktuelles/${n.slug}`, label: n.title, group: 'Beiträge' })),
    ],
    [pages, news],
  );
}

/* ---------- Ein Formular aus Feldern ---------- */

type FieldsProps = {
  fields: FieldDef[];
  value: Obj;
  onChange: (value: Obj) => void;
  /** Pfad für Fehlermeldungen des Servers, z. B. "shows.2" */
  path?: string;
  errors?: Errors;
  idBase: string;
  omit?: string[];
};

export function Fields({ fields, value, onChange, path = '', errors, idBase, omit }: FieldsProps) {
  return (
    <div class="fields">
      {fields
        .filter((f) => !omit?.includes(f.name) && isVisible(f, value))
        .map((f) =>
          f.type === 'group' && f.flat ? (
            // Felder liegen im selben Objekt – nur optisch gruppiert
            <Field key={f.name} field={f} value={value} onChange={(v) => onChange(obj(v))} path={path} errors={errors} idBase={idBase} />
          ) : (
            <Field
              key={f.name}
              field={f}
              value={value[f.name]}
              onChange={(v) => onChange({ ...value, [f.name]: v })}
              path={path ? `${path}.${f.name}` : f.name}
              errors={errors}
              idBase={idBase}
            />
          ),
        )}
    </div>
  );
}

type FieldProps = { field: FieldDef; value: unknown; onChange: (v: unknown) => void; path: string; errors?: Errors; idBase: string };

const domId = (idBase: string, path: string) => `${idBase}-${path}`.replace(/[^\w-]/g, '-');

function hasNestedError(errors: Errors | undefined, path: string) {
  if (!errors) return false;
  for (const k of errors.keys()) if (k === path || k.startsWith(`${path}.`)) return true;
  return false;
}

function Help({ field, id }: { field: FieldDef; id: string }) {
  const tokens = 'tokens' in field && field.tokens;
  if (!field.help && !tokens) return null;
  return (
    <span class="field-help" id={id}>
      {field.help}
      {field.help && tokens ? ' ' : ''}
      {tokens && <span class="token-hint">Platzhalter wie {'{{saison}}'} möglich.</span>}
    </span>
  );
}

/** Zeichenzähler für Felder mit empfohlener Länge (z. B. Titel und Beschreibung bei Google) */
function Counter({ value, recommended }: { value: unknown; recommended?: number }) {
  if (!recommended) return null;
  const n = str(value).length;
  const over = n > recommended;
  return (
    <span class={`char-count${over ? ' is-over' : ''}`}>
      {n} / {recommended} Zeichen{over ? ' – wird bei Google evtl. gekürzt' : ''}
    </span>
  );
}

function ErrorText({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null;
  return (
    <p class="field-error" id={id}>
      <Icon name="alert" />
      {message}
    </p>
  );
}

/** Globale Element-Einstellungen – damit „Standard“ im Seiten-Editor zeigt, was gerade gilt */
export const ElementSettingsContext = createContext<Obj | null>(null);

function inheritedLabel(path: string, globals: Obj | null): string {
  const [type, name] = path.split('.');
  const def = elementOptions[type]?.find((o) => o.name === name);
  if (!def || !globals) return 'Standard';
  const v = resolveOption({}, type, name, globals);
  const text = def.kind === 'toggle' ? (v ? 'an' : 'aus') : (def.options.find((o) => o.value === v)?.label ?? '');
  return text ? `Standard (${text})` : 'Standard';
}

export function Field({ field, value, onChange, path, errors, idBase }: FieldProps) {
  const elementSettings = useContext(ElementSettingsContext);
  const id = domId(idBase, path);
  const error = errors?.get(path);
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const describedBy = [field.help || ('tokens' in field && field.tokens) ? helpId : '', error ? errorId : ''].filter(Boolean).join(' ') || undefined;
  const common = { id, 'aria-describedby': describedBy, 'aria-invalid': error ? ('true' as const) : undefined, 'aria-required': field.required ? ('true' as const) : undefined };
  const cls = `field field--${field.type}${field.half ? ' field--half' : ''}${error ? ' has-error' : ''}`;
  const label = (
    <label class="field-label" for={id}>
      {field.label}
      {field.required && <span aria-hidden="true"> *</span>}
    </label>
  );
  const labelText = (
    <span class="field-label" id={`${id}-label`}>
      {field.label}
      {field.required && <span aria-hidden="true"> *</span>}
    </span>
  );

  switch (field.type) {
    case 'text': {
      const type = field.format === 'email' ? 'email' : field.format === 'url' ? 'url' : field.format === 'tel' ? 'tel' : 'text';
      const technical = field.format && field.format !== 'tel';
      return (
        <div class={cls}>
          {label}
          <Help field={field} id={helpId} />
          <input
            {...common}
            type={type as 'text'}
            value={str(value)}
            maxLength={field.max}
            placeholder={field.placeholder}
            spellcheck={technical ? false : undefined}
            autocapitalize={technical ? 'none' : undefined}
            autocomplete="off"
            onInput={(e) => onChange(e.currentTarget.value)}
          />
          <Counter value={value} recommended={field.recommended} />
          <ErrorText id={errorId} message={error} />
        </div>
      );
    }
    case 'textarea':
      return (
        <div class={cls}>
          {label}
          <Help field={field} id={helpId} />
          <textarea {...common} rows={field.rows ?? 4} maxLength={field.max} placeholder={field.placeholder} value={str(value)} onInput={(e) => onChange(e.currentTarget.value)} />
          <Counter value={value} recommended={field.recommended} />
          <ErrorText id={errorId} message={error} />
        </div>
      );
    case 'richtext':
      return (
        <div class={cls}>
          {labelText}
          <Help field={field} id={helpId} />
          <RichText id={id} labelId={`${id}-label`} describedBy={describedBy} minimal={field.minimal} value={str(value)} onChange={onChange} />
          <ErrorText id={errorId} message={error} />
        </div>
      );
    case 'number':
      return (
        <div class={cls}>
          {label}
          <Help field={field} id={helpId} />
          <div class="with-unit">
            <input
              {...common}
              type="number"
              inputMode={field.step && field.step < 1 ? 'decimal' : 'numeric'}
              min={field.min}
              max={field.max}
              step={field.step ?? 1}
              value={typeof value === 'number' ? String(value) : ''}
              onInput={(e) => {
                const n = e.currentTarget.valueAsNumber;
                if (!Number.isNaN(n)) onChange(n);
              }}
            />
            {field.unit && <span class="unit">{field.unit}</span>}
          </div>
          <ErrorText id={errorId} message={error} />
        </div>
      );
    case 'toggle':
      return (
        <div class={cls}>
          <label class="check">
            <input type="checkbox" id={id} checked={value === true} aria-describedby={describedBy} onChange={(e) => onChange(e.currentTarget.checked)} />
            <span>{field.label}</span>
          </label>
          <Help field={field} id={helpId} />
        </div>
      );
    case 'select': {
      // Ältere Inhalte speichern An/Aus als true/false
      const current = typeof value === 'boolean' ? String(value) : typeof value === 'string' ? value : '';
      const optionLabel = (o: { value: string; label: string }) => (o.value === '' && field.inherit ? inheritedLabel(field.inherit, elementSettings) : o.label);
      if (field.display === 'buttons') {
        return (
          <fieldset class={`${cls} seg-field`} aria-describedby={describedBy}>
            <legend class="field-label">{field.label}</legend>
            <Help field={field} id={helpId} />
            <div class="seg">
              {field.options.map((o) => (
                <label key={o.value}>
                  <input type="radio" name={id} value={o.value} checked={current === o.value} onChange={() => onChange(o.value)} />
                  <span>{optionLabel(o)}</span>
                </label>
              ))}
            </div>
          </fieldset>
        );
      }
      return (
        <div class={cls}>
          {label}
          <Help field={field} id={helpId} />
          <select {...common} value={current} onChange={(e) => onChange(e.currentTarget.value)}>
            {field.options.map((o) => (
              <option key={o.value} value={o.value}>
                {optionLabel(o)}
              </option>
            ))}
          </select>
        </div>
      );
    }
    case 'video':
      return (
        <div class={cls} role="group" aria-labelledby={`${id}-label`}>
          {labelText}
          <Help field={field} id={helpId} />
          <VideoControl id={id} value={obj(value)} onChange={onChange} describedBy={describedBy} />
          <ErrorText id={errorId} message={error} />
        </div>
      );
    case 'link':
      return (
        <div class={cls}>
          {label}
          <Help field={field} id={helpId} />
          <LinkControl {...common} value={str(value)} onChange={onChange} />
          <ErrorText id={errorId} message={error} />
        </div>
      );
    case 'image':
    case 'file':
      return (
        <div class={cls} role="group" aria-labelledby={`${id}-label`}>
          {labelText}
          <Help field={field} id={helpId} />
          <ImageControl id={id} kind={field.type} value={str(value)} onChange={onChange} describedBy={describedBy} />
          <ErrorText id={errorId} message={error} />
        </div>
      );
    case 'images':
      return (
        <div class={cls} role="group" aria-labelledby={`${id}-label`}>
          {labelText}
          <Help field={field} id={helpId} />
          <ImagesControl id={id} value={arr<string>(value)} onChange={onChange} describedBy={describedBy} max={field.max} />
          <ErrorText id={errorId} message={error} />
        </div>
      );
    case 'color': {
      const v = /^#[0-9a-f]{6}$/i.test(str(value)) ? str(value) : '#000000';
      return (
        <div class={cls}>
          {label}
          <div class="color-control">
            <input {...common} type="color" value={v} onInput={(e) => onChange(e.currentTarget.value)} />
            <input
              type="text"
              aria-label={`${field.label} als Farbcode`}
              value={v}
              maxLength={7}
              spellcheck={false}
              onChange={(e) => {
                const s = e.currentTarget.value.trim();
                if (/^#[0-9a-f]{6}$/i.test(s)) onChange(s.toLowerCase());
              }}
            />
          </div>
        </div>
      );
    }
    case 'icon':
      return (
        <div class={cls}>
          {label}
          <div class="icon-control">
            <span class="icon-preview">
              <Icon name={str(value) || 'close'} />
            </span>
            <select {...common} value={str(value)} onChange={(e) => onChange(e.currentTarget.value)}>
              {field.allowNone !== false && <option value="">Kein Symbol</option>}
              {contentIcons.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      );
    case 'datetime':
      return (
        <div class={cls}>
          {label}
          <Help field={field} id={helpId} />
          <input {...common} type="datetime-local" value={value ? isoToLocal(str(value)) : ''} onInput={(e) => onChange(e.currentTarget.value ? localToIso(e.currentTarget.value) : '')} />
          <ErrorText id={errorId} message={error} />
        </div>
      );
    case 'date':
      return (
        <div class={cls}>
          {label}
          <Help field={field} id={helpId} />
          <input {...common} type="date" value={str(value)} onInput={(e) => onChange(e.currentTarget.value)} />
          <ErrorText id={errorId} message={error} />
        </div>
      );
    case 'secret':
      return (
        <div class={cls}>
          {label}
          <Help field={field} id={helpId} />
          <SecretControl {...common} value={str(value)} onChange={onChange} />
        </div>
      );
    case 'group': {
      const body = <Fields fields={field.fields} value={obj(value)} onChange={onChange} path={path} errors={errors} idBase={idBase} />;
      if (field.collapsible) {
        return (
          <details class="group group--collapsible" open={field.flat ? field.fields.some((f) => hasNestedError(errors, path ? `${path}.${f.name}` : f.name)) : hasNestedError(errors, path)}>
            <summary>{field.label}</summary>
            {field.help && <p class="field-help">{field.help}</p>}
            {body}
          </details>
        );
      }
      return (
        <fieldset class="group">
          <legend>{field.label}</legend>
          {field.help && <p class="field-help">{field.help}</p>}
          {body}
        </fieldset>
      );
    }
    case 'list':
      return <ListControl field={field} value={arr<Obj>(value)} onChange={onChange} path={path} errors={errors} idBase={idBase} />;
    case 'elements':
      return <ElementsControl field={field} value={arr<Element>(value)} onChange={onChange} path={path} errors={errors} idBase={idBase} />;
  }
}

/* ---------- Link ---------- */

/**
 * Eingabefeld mit eigener Vorschlagsliste (statt <datalist>: die zeigt nur Treffer zum bereits eingetragenen Wert,
 * ein anderes Ziel ließ sich dann erst nach dem Löschen auswählen). Der Pfeil-Button und „Pfeil runter“ zeigen immer alle Ziele.
 */
function LinkCombo({ id, value, onChange, aria }: { id: string; value: string; onChange: (v: string) => void; aria: Record<string, unknown> }) {
  const targets = useLinkTargets();
  const [open, setOpen] = useState(false);
  /** null = alle Ziele zeigen, sonst nach dem Getippten filtern */
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = `${id}-targets`;

  const q = (query ?? '').trim().toLowerCase();
  const shown = q ? targets.filter((t) => t.label.toLowerCase().includes(q) || t.value.toLowerCase().includes(q)) : targets;

  const show = (all: boolean) => {
    setQuery(all ? null : value);
    const index = all ? targets.findIndex((t) => t.value === value) : -1;
    setActive(index);
    setOpen(true);
  };
  const choose = (t: LinkTarget) => {
    onChange(t.value);
    setOpen(false);
    setActive(-1);
  };

  useEffect(() => {
    if (!open || active < 0) return;
    list.current?.querySelector<HTMLElement>(`#${CSS.escape(`${listId}-${active}`)}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  // Liste fest am Bildschirm ausrichten: auch in schmalen Feldern breit genug und nie vom Bearbeitungsbereich abgeschnitten
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const el = list.current;
      const anchor = input.current?.getBoundingClientRect();
      if (!el || !anchor) return;
      const width = Math.min(Math.max(anchor.width, 352), window.innerWidth - 16);
      const left = Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8));
      const below = window.innerHeight - anchor.bottom - 12;
      const above = anchor.top - 12;
      const up = below < 220 && above > below;
      el.style.left = `${left}px`;
      el.style.width = `${width}px`;
      el.style.maxHeight = `${Math.min(320, up ? above : below)}px`;
      el.style.top = up ? '' : `${anchor.bottom + 4}px`;
      el.style.bottom = up ? `${window.innerHeight - anchor.top + 4}px` : '';
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, shown.length]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        show(true);
        return;
      }
      if (shown.length === 0) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((a) => (a < 0 ? (step > 0 ? 0 : shown.length - 1) : (a + step + shown.length) % shown.length));
    } else if (e.key === 'Enter' && open && active >= 0 && shown[active]) {
      e.preventDefault();
      choose(shown[active]);
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };

  let lastGroup = '';
  return (
    <div class="combo">
      <input
        {...aria}
        ref={input}
        id={id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        value={value}
        placeholder="/seite, https://…, shop, mailto:…"
        spellcheck={false}
        autocapitalize="none"
        autocomplete="off"
        onInput={(e) => {
          const v = e.currentTarget.value.trim();
          onChange(v);
          setQuery(v);
          setActive(-1);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => setOpen(false)}
      />
      <button
        type="button"
        class="combo-toggle"
        tabIndex={-1}
        aria-label="Alle Ziele anzeigen"
        aria-expanded={open}
        aria-controls={listId}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (open) setOpen(false);
          else show(true);
          input.current?.focus();
        }}
      >
        <Icon name="chevron-down" />
      </button>
      <ul class="combo-list" id={listId} role="listbox" aria-label="Ziele" ref={list} hidden={!open} onMouseDown={(e) => e.preventDefault()}>
        {open && shown.length === 0 && <li class="combo-empty">Kein Vorschlag – die eingegebene Adresse wird so übernommen.</li>}
        {open &&
          shown.map((t, i) => {
            const head = t.group !== lastGroup ? t.group : '';
            lastGroup = t.group;
            return (
              <Fragment key={t.value}>
                {head && (
                  <li class="combo-group" role="presentation">
                    {head}
                  </li>
                )}
                <li
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  class={`combo-option${t.value === value ? ' is-current' : ''}`}
                  onClick={() => choose(t)}
                  onMouseMove={() => i !== active && setActive(i)}
                >
                  <span>{t.label}</span>
                  <code>{t.value}</code>
                </li>
              </Fragment>
            );
          })}
      </ul>
    </div>
  );
}

function LinkControl({ id, value, onChange, ...aria }: { id: string; value: string; onChange: (v: string) => void } & Record<string, unknown>) {
  const pages = usePages();
  const { byId } = useMedia();
  const [picking, setPicking] = useState(false);
  const mediaId = mediaIdFromLink(value);
  let hint = '';
  let warn = false;
  if (!value) hint = 'Kein Link';
  else if (isLinkKeyword(value)) hint = `→ ${linkKeywords[value]}`;
  else if (mediaId) {
    const m = byId.get(mediaId);
    hint = m ? `→ Datei: ${m.filename}` : '→ Datei (wird geladen …)';
  } else if (value.startsWith('/')) {
    const [p] = value.split('#');
    const page = pages?.find((x) => `/${x.slug}` === p || (x.slug === '' && p === '/'));
    if (page) hint = `→ Seite „${page.title}“${page.status === 'hidden' ? ' (versteckt)' : ''}`;
    else if (pages && !p.startsWith('/aktuelles/') && !p.startsWith('/medien/') && p !== '/termine.ics') {
      hint = 'Keine Seite mit dieser Adresse – evtl. über eine Weiterleitung erreichbar.';
      warn = true;
    }
  } else if (value.startsWith('#')) hint = '→ Abschnitt auf derselben Seite';
  else if (/^https?:/i.test(value)) hint = '→ Externe Website (öffnet in neuem Tab)';
  else if (value.startsWith('mailto:')) hint = '→ E-Mail';
  else if (value.startsWith('tel:')) hint = '→ Telefonnummer';
  return (
    <div class="link-control">
      <div class="link-row">
        <LinkCombo id={id} value={value} onChange={onChange} aria={aria} />
        <button type="button" class="btn btn--small" onClick={() => setPicking(true)} title="Datei aus der Mediathek verlinken">
          <Icon name="file" />
          Datei
        </button>
      </div>
      <p class={`link-hint${warn ? ' warn-text' : ''}`}>{hint}</p>
      <MediaPicker open={picking} kind="file" onClose={() => setPicking(false)} onPick={(ids) => ids[0] && onChange(`media:${ids[0]}`)} />
    </div>
  );
}

export { LinkControl };

/* ---------- YouTube-Video ---------- */

function VideoControl({ id, value, onChange, describedBy }: { id: string; value: Obj; onChange: (v: unknown) => void; describedBy?: string }) {
  const url = str(value.url);
  const poster = str(value.poster);
  const title = str(value.title);
  const videoId = youtubeId(url);
  const [busy, setBusy] = useState(false);
  const set = (patch: Obj) => onChange({ url, poster, title, ...patch });

  const fetchFromYoutube = async () => {
    setBusy(true);
    try {
      const r = await api<{ media: MediaItem; title: string }>('POST', 'media/youtube', { url });
      upsertMedia(r.media);
      set({ poster: r.media.id, title: title || r.title });
      toast('Vorschaubild übernommen – es liegt jetzt in der Mediathek (Schlagwort „YouTube“).');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="video-control">
      <input
        id={id}
        type="url"
        value={url}
        placeholder="https://www.youtube.com/watch?v=… oder https://youtu.be/…"
        aria-describedby={describedBy}
        spellcheck={false}
        autocapitalize="none"
        autocomplete="off"
        onInput={(e) => set({ url: e.currentTarget.value.trim() })}
      />
      {url && <p class={`link-hint${videoId ? '' : ' warn-text'}`}>{videoId ? '→ YouTube-Video erkannt' : 'Keine YouTube-Adresse erkannt.'}</p>}
      {videoId && (
        <div class="video-control-more">
          <div class="field">
            <label class="field-label" for={`${id}-title`}>
              Titel des Videos
            </label>
            <input id={`${id}-title`} type="text" value={title} maxLength={200} onInput={(e) => set({ title: e.currentTarget.value })} />
          </div>
          <div class="field" role="group" aria-labelledby={`${id}-poster-label`}>
            <span class="field-label" id={`${id}-poster-label`}>
              Vorschaubild (leer = Bild des Beitrags bzw. schlichte Fläche)
            </span>
            <ImageControl id={`${id}-poster`} kind="image" value={poster} onChange={(v: string) => set({ poster: v })} />
          </div>
          <p>
            <button type="button" class="btn btn--small" disabled={busy} onClick={fetchFromYoutube}>
              {busy ? <Spinner /> : <Icon name="youtube" />}
              Bild &amp; Titel von YouTube holen
            </button>
          </p>
          <p class="link-hint">Das Bild wird einmalig in die Mediathek geladen. Besucher laden es von eurem Server – an YouTube geht dabei nichts.</p>
        </div>
      )}
    </div>
  );
}

/* ---------- Geheimnis (Passwort) ---------- */

function SecretControl({ id, value, onChange, ...aria }: { id: string; value: string; onChange: (v: string) => void } & Record<string, unknown>) {
  const stored = value === '__set__';
  const [editing, setEditing] = useState(!stored);
  // Nach dem Speichern meldet der Server „__set__“ zurück → wieder als „gespeichert“ anzeigen
  useEffect(() => {
    if (value === '__set__') setEditing(false);
  }, [value]);
  if (stored && !editing) {
    return (
      <div class="secret-control">
        <span class="chip chip--ok">
          <Icon name="key" /> gespeichert
        </span>
        <button type="button" class="btn btn--small" onClick={() => setEditing(true)}>
          Ändern
        </button>
        <button type="button" class="btn btn--small btn--ghost" onClick={() => onChange('__clear__')}>
          Löschen
        </button>
      </div>
    );
  }
  return (
    <input
      {...aria}
      id={id}
      type="password"
      autocomplete="new-password"
      value={value === '__set__' || value === '__clear__' ? '' : value}
      placeholder={stored ? 'Neues Passwort (leer lassen = unverändert)' : ''}
      onInput={(e) => onChange(e.currentTarget.value)}
    />
  );
}

/* ---------- Listen ---------- */

function summaryOf(field: ListField, item: Obj, i: number): string {
  const def = field.fields.find((f) => f.name === field.summary);
  const raw = def ? item[def.name] : undefined;
  if (def?.type === 'datetime' && typeof raw === 'string' && raw) return formatDateTime(raw);
  if (typeof raw === 'string' && raw.trim()) return raw.replace(/<[^>]*>/g, '').slice(0, 80);
  return `${field.itemLabel} ${i + 1}`;
}

function ListControl({ field, value, onChange, path, errors, idBase }: { field: ListField; value: Obj[]; onChange: (v: unknown) => void; path: string; errors?: Errors; idBase: string }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(field.collapsed || value.length > 3 ? [] : value.map((v) => str(v._id))));
  const id = domId(idBase, path);
  const full = field.max !== undefined && value.length >= field.max;

  // Einträge mit Fehlern aufklappen
  useEffect(() => {
    if (!errors) return;
    const withErrors = value.filter((_, i) => hasNestedError(errors, `${path}.${i}`)).map((v) => str(v._id));
    if (withErrors.length) setOpen((s) => new Set([...s, ...withErrors]));
  }, [errors]);

  const toggle = (key: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  const update = (i: number, item: Obj) => onChange(value.map((v, j) => (j === i ? item : v)));
  const move = (i: number, d: number) => {
    const next = [...value];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    onChange(next);
  };
  const add = () => {
    const item = { _id: newId('i'), ...defaultsFor(field.fields) };
    onChange([...value, item]);
    setOpen((s) => new Set([...s, item._id]));
  };
  const duplicate = (i: number) => {
    const copy = { ...structuredClone(value[i]), _id: newId('i') };
    const next = [...value];
    next.splice(i + 1, 0, copy);
    onChange(next);
    setOpen((s) => new Set([...s, copy._id]));
  };

  return (
    <fieldset class={`field field--list${hasNestedError(errors, path) ? ' has-error' : ''}`}>
      <legend class="field-label">{field.label}</legend>
      {field.help && <p class="field-help">{field.help}</p>}
      {value.length === 0 && <p class="muted">Noch keine Einträge.</p>}
      <ol class="items">
        {value.map((item, i) => {
          const key = str(item._id) || String(i);
          const expanded = open.has(key);
          const bodyId = `${id}-${i}`;
          return (
            <li key={key} class={`item${expanded ? ' is-open' : ''}${hasNestedError(errors, `${path}.${i}`) ? ' has-error' : ''}`}>
              <div class="item-head">
                <button type="button" class="item-toggle" aria-expanded={expanded} aria-controls={bodyId} onClick={() => toggle(key)}>
                  <Icon name={expanded ? 'chevron-down' : 'chevron-right'} />
                  <span class="item-title">{summaryOf(field, item, i)}</span>
                </button>
                <ItemTools
                  label={`${field.itemLabel} ${i + 1}`}
                  first={i === 0}
                  last={i === value.length - 1}
                  onUp={() => move(i, -1)}
                  onDown={() => move(i, 1)}
                  onDuplicate={full ? undefined : () => duplicate(i)}
                  onDelete={() => onChange(value.filter((_, j) => j !== i))}
                />
              </div>
              {expanded && (
                <div class="item-body" id={bodyId}>
                  <Fields fields={field.fields} value={item} onChange={(v) => update(i, v)} path={`${path}.${i}`} errors={errors} idBase={idBase} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <button type="button" class="btn btn--small" disabled={full} onClick={add}>
        <Icon name="plus" />
        {field.itemLabel} hinzufügen
      </button>
    </fieldset>
  );
}

export function ItemTools({
  label,
  first,
  last,
  onUp,
  onDown,
  onDuplicate,
  onDelete,
  extra,
}: {
  label: string;
  first: boolean;
  last: boolean;
  onUp: () => void;
  onDown: () => void;
  onDuplicate?: () => void;
  onDelete: () => void;
  extra?: ComponentChildren;
}) {
  return (
    <div class="item-tools">
      {extra}
      <button type="button" class="btn btn--icon btn--tiny btn--ghost" disabled={first} onClick={onUp} aria-label={`${label} nach oben`} title="Nach oben">
        <Icon name="chevron-up" />
      </button>
      <button type="button" class="btn btn--icon btn--tiny btn--ghost" disabled={last} onClick={onDown} aria-label={`${label} nach unten`} title="Nach unten">
        <Icon name="chevron-down" />
      </button>
      {onDuplicate && (
        <button type="button" class="btn btn--icon btn--tiny btn--ghost" onClick={onDuplicate} aria-label={`${label} duplizieren`} title="Duplizieren">
          <Icon name="copy" />
        </button>
      )}
      <button type="button" class="btn btn--icon btn--tiny btn--ghost btn--danger-ghost" onClick={onDelete} aria-label={`${label} löschen`} title="Löschen">
        <Icon name="trash" />
      </button>
    </div>
  );
}

/* ---------- Inhaltselemente eines Abschnitts ---------- */

function elementSummary(el: Element): string {
  const def = elementDefs[el.type];
  const text = [el.title, el.value, el.caption, el.body]
    .map((v) => (typeof v === 'string' ? v.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : ''))
    .find(Boolean);
  const items = Array.isArray(el.items) ? `${el.items.length} ${el.items.length === 1 ? 'Eintrag' : 'Einträge'}` : '';
  return text ? text.slice(0, 70) : items || def?.description || '';
}

function ElementsControl({ field, value, onChange, path, errors, idBase }: { field: ElementsField; value: Element[]; onChange: (v: unknown) => void; path: string; errors?: Errors; idBase: string }) {
  const selection = useContext(SelectionContext);
  const [localOpen, setLocalOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const openId = selection ? selection.element : localOpen;
  const setOpenId = (id: string | null) => (selection ? selection.select(id) : setLocalOpen(id));

  const update = (i: number, el: Element) => onChange(value.map((v, j) => (j === i ? el : v)));
  const move = (i: number, d: number) => {
    const next = [...value];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    onChange(next);
  };
  const add = (type: string) => {
    const el = newElement(type);
    onChange([...value, el]);
    setOpenId(el._id);
  };
  const duplicate = (i: number) => {
    const copy = { ...structuredClone(value[i]), _id: newId('e') } as Element;
    const next = [...value];
    next.splice(i + 1, 0, copy);
    onChange(next);
    setOpenId(copy._id);
  };

  return (
    <fieldset class={`field field--elements${hasNestedError(errors, path) ? ' has-error' : ''}`}>
      <legend class="field-label">{field.label}</legend>
      {value.length === 0 && <p class="muted">Noch leer – füge ein Element hinzu.</p>}
      <ol class="items items--elements">
        {value.map((el, i) => {
          const def = elementDefs[el.type];
          if (!def) return null;
          const expanded = openId === el._id;
          const bodyId = domId(idBase, `${path}.${i}`);
          return (
            <ElementCard key={el._id} expanded={expanded} hasError={hasNestedError(errors, `${path}.${i}`)}>
              <div class="item-head">
                <button type="button" class="item-toggle" aria-expanded={expanded} aria-controls={bodyId} onClick={() => setOpenId(expanded ? null : el._id)}>
                  <span class="el-icon">
                    <Icon name={def.icon} />
                  </span>
                  <span class="item-title">
                    <strong>{def.label}</strong>
                    <span class="item-sub">{elementSummary(el)}</span>
                  </span>
                </button>
                <ItemTools
                  label={def.label}
                  first={i === 0}
                  last={i === value.length - 1}
                  onUp={() => move(i, -1)}
                  onDown={() => move(i, 1)}
                  onDuplicate={() => duplicate(i)}
                  onDelete={() => onChange(value.filter((_, j) => j !== i))}
                />
              </div>
              {expanded && (
                <div class="item-body" id={bodyId}>
                  {def.fields.length ? (
                    <Fields fields={def.fields} value={el} onChange={(v) => update(i, v as Element)} path={`${path}.${i}`} errors={errors} idBase={idBase} />
                  ) : (
                    <p class="muted">{def.description} Hier gibt es nichts einzustellen.</p>
                  )}
                </div>
              )}
            </ElementCard>
          );
        })}
      </ol>
      <button type="button" class="btn btn--small" onClick={() => setAdding(true)}>
        <Icon name="plus" />
        Element hinzufügen
      </button>
      <ElementChooser open={adding} allowed={field.allowed} onClose={() => setAdding(false)} onChoose={add} />
    </fieldset>
  );
}

function ElementCard({ expanded, hasError, children }: { expanded: boolean; hasError: boolean; children: ComponentChildren }) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (expanded) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [expanded]);
  return (
    <li ref={ref} class={`item item--element${expanded ? ' is-open' : ''}${hasError ? ' has-error' : ''}`}>
      {children}
    </li>
  );
}

export function ElementChooser({ open, onClose, onChoose, allowed }: { open: boolean; onClose: () => void; onChoose: (type: string) => void; allowed?: string[] }) {
  const types = useMemo(() => Object.entries(elementDefs).filter(([t]) => !allowed || allowed.includes(t)), [allowed]);
  return (
    <Modal open={open} onClose={onClose} title="Element hinzufügen" size="l">
      <ul class="chooser">
        {types.map(([type, def], i) => (
          <li key={type}>
            <button
              type="button"
              class="chooser-item"
              autofocus={i === 0}
              onClick={() => {
                onChoose(type);
                onClose();
              }}
            >
              <span class="el-icon">
                <Icon name={def.icon} />
              </span>
              <span>
                <strong>{def.label}</strong>
                <span class="item-sub">{def.description}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
