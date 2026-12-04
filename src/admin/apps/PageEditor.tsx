/**
 * Seiten-Editor: links die Abschnitte als Formular, rechts die Live-Vorschau.
 * Änderungen werden automatisch als Entwurf gespeichert; „Veröffentlichen“ bringt sie online.
 * Klick in die Vorschau wählt den Abschnitt bzw. das Element im Formular aus.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { blockDefs, blockSummary, newBlock, newElement, type Block, type Element } from '../../lib/blocks';
import { pageMetaFields } from '../../lib/docs';
import { newId, type Obj } from '../../lib/fields';
import type { SeoInfo } from '../../lib/seo';
import type { Page } from '../../lib/types';
import { api, ApiError, errorMap, errorMessage, type FieldError } from '../api';
import { ElementSettingsContext, Fields, ItemTools, SelectionContext } from '../fields';
import { PreviewFrame, type Device } from '../preview';
import { SnippetPreview } from '../seo';
import { StandSwitch, type StandOption } from '../standswitch';
import { confirmDialog, ErrorList, formatDateTime, Icon, Modal, Spinner, toast, useLeaveGuard } from '../ui';

type SaveState = 'saved' | 'pending' | 'saving' | 'error' | 'conflict';
type Selection = { block: string | null; element: string | null };

/* ---------- Vorlagen für neue Abschnitte ---------- */

const el = (type: string, values: Obj = {}) => ({ ...newElement(type), ...values }) as Element;
function section(values: Obj, main: Element[], aside: Element[] = []): Block {
  const b = newBlock('section');
  return { ...b, ...values, main, aside, look: { ...(b.look as Obj), ...((values.look as Obj) ?? {}) } } as Block;
}

const templates: { key: string; label: string; description: string; icon: string; make: () => Block }[] = [
  { key: 'hero', label: 'Titelbild', description: 'Großes Bild mit Überschrift – für den Seitenanfang.', icon: 'image', make: () => ({ ...newBlock('hero'), variant: 'page', title: 'Überschrift' }) as Block },
  { key: 'text', label: 'Text', description: 'Überschrift und Text in einer Spalte.', icon: 'edit', make: () => section({ title: 'Neue Überschrift', look: { width: 'narrow' } }, [el('text', { body: '<p>Hier steht dein Text.</p>' })]) },
  {
    key: 'text-image',
    label: 'Text & Bild',
    description: 'Text links, Foto rechts.',
    icon: 'layout',
    make: () => section({ layout: 'two', title: 'Neue Überschrift' }, [el('text', { body: '<p>Hier steht dein Text.</p>' })], [el('image')]),
  },
  {
    key: 'image-text',
    label: 'Bild & Text',
    description: 'Foto links, Text rechts.',
    icon: 'layout',
    make: () => section({ layout: 'two-reverse', title: 'Neue Überschrift' }, [el('text', { body: '<p>Hier steht dein Text.</p>' })], [el('image')]),
  },
  {
    key: 'boxes',
    label: 'Info-Boxen',
    description: 'Kacheln mit Symbol, Überschrift und Text.',
    icon: 'info',
    make: () =>
      section({ title: 'Gut zu wissen' }, [
        el('infoBoxes', {
          items: [
            { _id: newId('i'), icon: 'calendar', title: 'Erste Box', text: '<p>Text</p>', linkLabel: '', linkHref: '' },
            { _id: newId('i'), icon: 'pin', title: 'Zweite Box', text: '<p>Text</p>', linkLabel: '', linkHref: '' },
            { _id: newId('i'), icon: 'ticket', title: 'Dritte Box', text: '<p>Text</p>', linkLabel: '', linkHref: '' },
          ],
        }),
      ]),
  },
  { key: 'cards', label: 'Karten mit Bild', description: 'Wegweiser zu anderen Seiten.', icon: 'layout', make: () => section({ title: 'Entdecke mehr' }, [el('cards')]) },
  {
    key: 'facts',
    label: 'Zahlen & Fakten',
    description: 'Text mit großen Zahlen daneben.',
    icon: 'star',
    make: () =>
      section({ layout: 'two', title: 'In Zahlen' }, [el('text', { body: '<p>Hier steht dein Text.</p>' })], [
        el('facts', {
          items: [
            { _id: newId('i'), value: '2001', label: 'gegründet' },
            { _id: newId('i'), value: '30', label: 'Sängerinnen & Sänger' },
          ],
        }),
      ]),
  },
  { key: 'steps', label: 'Schritte', description: 'Nummerierte Schritte, z. B. „So machst du mit“.', icon: 'list-ordered', make: () => section({ title: 'So geht’s' }, [el('steps')]) },
  { key: 'dates', label: 'Konzerttermine', description: 'Alle Termine mit Ticket-Buttons.', icon: 'calendar', make: () => section({ eyebrow: '{{saison}}', title: 'Termine', look: { anchor: 'termine' } }, [el('dates')]) },
  { key: 'gallery', label: 'Galerie-Vorschau', description: 'Eine Auswahl an Fotos.', icon: 'camera', make: () => section({ title: 'Galerie' }, [el('galleryTeaser')]) },
  { key: 'news', label: 'Neuigkeiten', description: 'Die neuesten Beiträge aus „Aktuelles“.', icon: 'newspaper', make: () => section({ title: 'Aktuelles' }, [el('news')]) },
  {
    key: 'callout',
    label: 'Hervorgehobene Box',
    description: 'Farbig abgesetzt – z. B. ein Aufruf zum Mitmachen.',
    icon: 'heart',
    make: () =>
      section({ title: 'Mach mit!', look: { style: 'callout' } }, [
        el('text', { body: '<p>Kurzer Text.</p>' }),
        el('buttons', { items: [{ _id: newId('i'), label: 'Mehr erfahren', href: '/kontakt', style: 'primary', icon: '' }] }),
      ]),
  },
  { key: 'contact', label: 'Kontaktformular', description: 'Das Formular mit Themenauswahl.', icon: 'mail', make: () => section({ title: 'Schreib uns' }, [el('contactForm')]) },
  { key: 'empty', label: 'Leerer Abschnitt', description: 'Ohne Inhalt – du fügst die Elemente selbst hinzu.', icon: 'plus', make: () => section({}, []) },
];

/* ---------- Editor ---------- */

/** Seite innerhalb eines geplanten Stands (statt des normalen Entwurfs) */
export type StandContext = { id: number; name: string; rev: number; blocks: Block[]; editable: boolean };

export default function PageEditor({
  page: initial,
  seo,
  stand,
  elements,
  stands,
}: {
  page: Page;
  seo: SeoInfo;
  stand?: StandContext;
  elements?: Obj;
  stands?: StandOption[];
}) {
  const [page, setPage] = useState(initial);
  const [blocks, setBlocks] = useState<Block[]>(stand ? stand.blocks : (initial.draft ?? initial.blocks));
  const [hasDraft, setHasDraft] = useState(stand ? true : initial.draft !== null);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [saveError, setSaveError] = useState('');
  const [selected, setSelected] = useState<Selection>({ block: null, element: null });
  const [device, setDevice] = useState<Device>('desktop');
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [adding, setAdding] = useState<number | null>(null);
  const [propsOpen, setPropsOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);

  const blocksRef = useRef(blocks);
  const revRef = useRef(stand ? stand.rev : initial.draftRev);
  const savedJson = useRef(JSON.stringify(blocks));
  const timer = useRef<number | undefined>(undefined);
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));
  const frame = useRef<HTMLIFrameElement>(null);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  useLeaveGuard(saveState === 'pending' || saveState === 'saving');
  const errorsByPath = useMemo(() => errorMap(errors), [errors]);

  const previewUrl = `/${page.slug}?vorschau=${stand ? `stand-${stand.id}` : '1'}`;
  const reloadPreview = () => {
    try {
      frame.current?.contentWindow?.location.reload();
    } catch {
      /* egal */
    }
  };

  /**
   * Vorschau aktualisieren, ohne sie neu zu laden: Die Seite im Rahmen lässt sich den aktuellen (auch noch
   * ungespeicherten) Stand vom Server rendern und tauscht nur aus, was sich geändert hat.
   */
  const renderTimer = useRef<number | undefined>(undefined);
  const lastReload = useRef(0);
  const renderPreview = (delay = 150) => {
    window.clearTimeout(renderTimer.current);
    renderTimer.current = window.setTimeout(() => {
      frame.current?.contentWindow?.postMessage({ source: 'cms-editor', type: 'render', blocks: blocksRef.current }, location.origin);
    }, delay);
  };
  // Bildausschnitt, Bildbeschreibung o. Ä. in der Mediathek geändert
  useEffect(() => {
    const onMedia = () => renderPreview(0);
    window.addEventListener('cms:media-changed', onMedia);
    return () => window.removeEventListener('cms:media-changed', onMedia);
  }, []);

  /* --- Speichern --- */

  const doSave = async (): Promise<boolean> => {
    const json = JSON.stringify(blocksRef.current);
    if (json === savedJson.current) {
      setSaveState((s) => (s === 'pending' ? 'saved' : s));
      return true;
    }
    setSaveState('saving');
    try {
      const r = stand
        ? await api<{ draftRev: number }>('PUT', `releases/${stand.id}/pages/${page.id}`, { blocks: blocksRef.current, baseRev: revRef.current })
        : await api<{ draftRev: number }>('PUT', `pages/${page.id}/draft`, { blocks: blocksRef.current, baseRev: revRef.current });
      revRef.current = r.draftRev;
      savedJson.current = json;
      setHasDraft(true);
      setSaveError('');
      setSaveState(JSON.stringify(blocksRef.current) === json ? 'saved' : 'pending');
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setSaveState('conflict');
      else {
        setSaveState('error');
        setSaveError(errorMessage(err));
      }
      return false;
    }
  };

  const flush = () => {
    window.clearTimeout(timer.current);
    chain.current = chain.current.then(doSave, doSave);
    return chain.current;
  };

  const change = (next: Block[]) => {
    blocksRef.current = next;
    setBlocks(next);
    setSaveState((s) => (s === 'conflict' ? s : 'pending'));
    renderPreview();
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 900);
  };

  // Strg+S speichert sofort
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void flush();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /* --- Vorschau <-> Formular --- */

  const postToPreview = (scroll: boolean) => {
    const s = selectedRef.current;
    frame.current?.contentWindow?.postMessage({ source: 'cms-editor', type: 'highlight', block: s.block, element: s.element, scroll }, location.origin);
  };

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow) return;
      const data = event.data as { source?: string; type?: string; block?: string; element?: string | null };
      if (data?.source !== 'cms-preview') return;
      if (data.type === 'ready') {
        postToPreview(false);
        // Die Seite lädt den gespeicherten Stand – Änderungen seitdem gleich nachreichen
        if (JSON.stringify(blocksRef.current) !== savedJson.current) renderPreview(0);
      }
      if (data.type === 'render-failed' && Date.now() - lastReload.current > 10_000) {
        lastReload.current = Date.now();
        reloadPreview();
      }
      if (data.type === 'select' && data.block) {
        setSelected({ block: data.block, element: data.element ?? null });
        setView('edit');
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => postToPreview(true), [selected.block, selected.element]);

  /* --- Abschnitte bearbeiten --- */

  const updateBlock = (i: number, b: Block) => change(blocksRef.current.map((x, j) => (j === i ? b : x)));
  const moveBlock = (i: number, d: number) => {
    const next = [...blocks];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    change(next);
  };
  const duplicateBlock = (i: number) => {
    const copy = structuredClone(blocks[i]);
    copy._id = newId('b');
    for (const key of ['main', 'aside']) {
      if (Array.isArray(copy[key])) copy[key] = (copy[key] as Element[]).map((e) => ({ ...e, _id: newId('e') }));
    }
    const next = [...blocks];
    next.splice(i + 1, 0, copy);
    change(next);
    setSelected({ block: copy._id, element: null });
  };
  const removeBlock = async (i: number) => {
    const ok = await confirmDialog({
      title: 'Abschnitt löschen?',
      message: <p>„{blockSummary(blocks[i])}“ wird aus dem Entwurf entfernt. Bis zum Veröffentlichen ist die Seite online unverändert.</p>,
      confirmLabel: 'Löschen',
      danger: true,
    });
    if (ok) change(blocks.filter((_, j) => j !== i));
  };
  const insertBlock = (index: number, block: Block) => {
    const next = [...blocks];
    next.splice(index, 0, block);
    change(next);
    setSelected({ block: block._id, element: null });
  };

  /* --- Veröffentlichen, Verwerfen, Versionen --- */

  const publish = async () => {
    setPublishing(true);
    setErrors([]);
    const saved = await flush();
    if (!saved) {
      setPublishing(false);
      toast('Der Entwurf konnte nicht gespeichert werden – daher wurde nichts veröffentlicht.', 'error');
      return;
    }
    try {
      const r = await api<{ page: Page }>('POST', `pages/${page.id}/publish`);
      revRef.current = r.page.draftRev;
      setPage(r.page);
      setHasDraft(false);
      toast(page.status === 'hidden' ? 'Veröffentlicht – die Seite ist jetzt online.' : 'Veröffentlicht – die Änderungen sind jetzt online.');
    } catch (err) {
      if (err instanceof ApiError && err.errors.length) {
        setErrors(err.errors);
        goToError(err.errors[0], false);
      }
      toast(errorMessage(err), 'error');
    } finally {
      setPublishing(false);
    }
  };

  /** Öffnet Abschnitt und Element zu einem Fehler (Pfad „<Abschnitt>.<Spalte>.<Element>.<Feld>“) und springt zum Feld */
  const goToError = (e: FieldError, focus = true) => {
    const [bi, column, ei] = e.path.split('.');
    const block = blocksRef.current[Number(bi)];
    if (!block) return;
    const list = (column === 'main' || column === 'aside') && Array.isArray(block[column]) ? (block[column] as Element[]) : null;
    const element = list && /^\d+$/.test(ei ?? '') ? (list[Number(ei)]?._id ?? null) : null;
    setSelected({ block: block._id, element });
    setView('edit');
    // nach dem Rendern: Feld sichtbar machen und (bei Klick in der Fehlerliste) hineinspringen
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const id = `b-${block._id}-${e.path}`.replace(/[^\w-]/g, '-');
        const field = document.getElementById(`${id}-error`)?.closest<HTMLElement>('.field');
        if (!field) return;
        field.scrollIntoView({ block: 'center', behavior: 'smooth' });
        if (!focus) return;
        const focusable = 'input:not([disabled]), textarea, select, button:not([disabled]), [contenteditable=true]';
        const own = document.getElementById(id);
        const control = own?.matches(focusable) ? own : (own ?? field).querySelector<HTMLElement>(focusable);
        control?.focus({ preventScroll: true });
      }),
    );
  };

  const discard = async () => {
    const ok = await confirmDialog({
      title: 'Änderungen verwerfen?',
      message: <p>Alle Änderungen seit dem letzten Veröffentlichen gehen verloren. Der Editor zeigt danach wieder die Seite, wie sie online ist.</p>,
      confirmLabel: 'Verwerfen',
      danger: true,
    });
    if (!ok) return;
    window.clearTimeout(timer.current);
    try {
      const r = await api<{ page: Page }>('POST', `pages/${page.id}/discard`);
      applyServerPage(r.page);
      toast('Änderungen verworfen.');
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const applyServerPage = (p: Page) => {
    const next = p.draft ?? p.blocks;
    revRef.current = p.draftRev;
    blocksRef.current = next;
    savedJson.current = JSON.stringify(next);
    setPage(p);
    setBlocks(next);
    setHasDraft(p.draft !== null);
    setSaveState('saved');
    setErrors([]);
    renderPreview(0);
  };

  const reloadFromServer = async () => {
    if (stand) {
      window.location.reload();
      return;
    }
    try {
      const r = await api<{ page: Page }>('GET', `pages/${page.id}`);
      applyServerPage(r.page);
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const status =
    saveState === 'saving'
      ? 'Speichert …'
      : saveState === 'pending'
        ? 'Ungespeicherte Änderungen'
        : saveState === 'error'
          ? 'Nicht gespeichert'
          : saveState === 'conflict'
            ? 'Konflikt'
            : stand
              ? 'Im Stand gespeichert'
              : hasDraft
                ? 'Entwurf gespeichert'
                : 'Alles veröffentlicht';

  const canPublish = hasDraft || saveState === 'pending' || page.status === 'hidden';

  return (
    <ElementSettingsContext.Provider value={elements ?? null}>
    <div class={`editor editor--${view}`}>
      <header class="editor-bar">
        <div class="editor-title">
          <a
            href={stand ? `/admin/staende#stand-${stand.id}` : '/admin/seiten'}
            class="btn btn--icon btn--ghost"
            aria-label={stand ? 'Zurück zum geplanten Stand' : 'Zurück zur Seitenübersicht'}
          >
            <Icon name="chevron-left" />
          </a>
          <div>
            <h1>{page.title}</h1>
            <p class="editor-meta">
              <code>/{page.slug}</code>
              {stand ? (
                <span class="chip chip--stand">
                  <Icon name="layers" />
                  Stand „{stand.name}“
                </span>
              ) : page.status === 'hidden' ? (
                <span class="chip chip--muted">Versteckt</span>
              ) : (
                <span class="chip chip--ok">Online</span>
              )}
              <span class={`save-state save-state--${saveState}`} role="status">
                {saveState === 'saving' && <Spinner />}
                {status}
              </span>
            </p>
          </div>
        </div>
        <div class="editor-actions">
          <div class="seg seg--icons view-switch" role="group" aria-label="Ansicht">
            <button type="button" aria-pressed={view === 'edit'} onClick={() => setView('edit')}>
              <Icon name="edit" />
              Bearbeiten
            </button>
            <button type="button" aria-pressed={view === 'preview'} onClick={() => setView('preview')}>
              <Icon name="eye" />
              Vorschau
            </button>
          </div>
          {stands && (
            <StandSwitch
              current={stand?.id ?? null}
              stands={stands}
              baseUrl={`/admin/seiten/${page.id}`}
              target={{ kind: 'page', pageId: page.id, title: page.title, hasDraft }}
              beforeLeave={() => flush()}
            />
          )}
          {stand ? (
            <a class="btn btn--primary" href={`/admin/staende#stand-${stand.id}`} onClick={() => void flush()}>
              <Icon name="check" />
              Fertig
            </a>
          ) : (
            <>
              <button type="button" class="btn btn--ghost" onClick={() => setVersionsOpen(true)}>
                <Icon name="clock" />
                Versionen
              </button>
              <button type="button" class="btn btn--ghost" onClick={() => setPropsOpen(true)}>
                <Icon name="settings" />
                Eigenschaften
              </button>
              {hasDraft && (
                <button type="button" class="btn btn--ghost" onClick={discard}>
                  <Icon name="undo" />
                  Verwerfen
                </button>
              )}
              <button type="button" class="btn btn--primary" disabled={!canPublish || publishing || saveState === 'conflict'} onClick={publish}>
                {publishing ? <Spinner /> : <Icon name="upload" />}
                Veröffentlichen
              </button>
            </>
          )}
        </div>
      </header>

      <div class="editor-side">
        {stand && (
          <p class="notice-box">
            <Icon name="layers" />
            <span class="notice-box-text">
              Du bearbeitest diese Seite im geplanten Stand „{stand.name}“. Online ändert sich nichts, bis der Stand live geschaltet wird – von Hand oder zum geplanten Zeitpunkt.
            </span>
          </p>
        )}
        {saveState === 'conflict' && (
          <div class="error-box" role="alert">
            <p>
              <Icon name="alert" />
              <strong>Die Seite wurde inzwischen an anderer Stelle geändert</strong> (z. B. in einem anderen Tab). Damit nichts überschrieben wird, speichert dieser Editor nicht
              mehr.
            </p>
            <button type="button" class="btn btn--small" onClick={reloadFromServer}>
              Neu laden (deine letzten Änderungen hier gehen verloren)
            </button>
          </div>
        )}
        {saveState === 'error' && (
          <div class="error-box" role="alert">
            <p>
              <Icon name="alert" />
              <strong>Speichern fehlgeschlagen:</strong> {saveError}
            </p>
            <button type="button" class="btn btn--small" onClick={() => void flush()}>
              Erneut versuchen
            </button>
          </div>
        )}
        {errors.length > 0 && <ErrorList message="Bitte prüfe die markierten Angaben – danach kannst du veröffentlichen." errors={errors} onPick={(e) => goToError(e)} />}

        <ol class="blocks">
          {blocks.map((block, i) => {
            const def = blockDefs[block.type];
            if (!def) return null;
            const open = selected.block === block._id;
            const blockHasError = errors.some((e) => e.path === String(i) || e.path.startsWith(`${i}.`));
            return (
              <li key={block._id} class={`block-card${open ? ' is-open' : ''}${block.hidden ? ' is-hidden' : ''}${blockHasError ? ' has-error' : ''}`}>
                <div class="item-head">
                  <button
                    type="button"
                    class="item-toggle"
                    aria-expanded={open}
                    onClick={() => setSelected(open ? { block: null, element: null } : { block: block._id, element: null })}
                  >
                    <span class="el-icon">
                      <Icon name={def.icon} />
                    </span>
                    <span class="item-title">
                      <strong>{blockSummary(block)}</strong>
                      <span class="item-sub">
                        {def.label}
                        {block.hidden ? ' · ausgeblendet' : ''}
                      </span>
                    </span>
                  </button>
                  <ItemTools
                    label={`Abschnitt ${i + 1}`}
                    first={i === 0}
                    last={i === blocks.length - 1}
                    onUp={() => moveBlock(i, -1)}
                    onDown={() => moveBlock(i, 1)}
                    onDuplicate={() => duplicateBlock(i)}
                    onDelete={() => void removeBlock(i)}
                    extra={
                      <button
                        type="button"
                        class="btn btn--icon btn--tiny btn--ghost"
                        aria-pressed={Boolean(block.hidden)}
                        aria-label={`Abschnitt ${i + 1} ausblenden`}
                        title={block.hidden ? 'Wieder einblenden' : 'Ausblenden'}
                        onClick={() => updateBlock(i, { ...block, hidden: !block.hidden })}
                      >
                        <Icon name={block.hidden ? 'eye-off' : 'eye'} />
                      </button>
                    }
                  />
                </div>
                {open && (
                  <div class="item-body">
                    <SelectionContext.Provider value={{ element: selected.element, select: (element) => setSelected({ block: block._id, element }) }}>
                      <Fields fields={def.fields} omit={['hidden']} value={block} onChange={(v) => updateBlock(i, v as Block)} path={String(i)} errors={errorsByPath} idBase={`b-${block._id}`} />
                    </SelectionContext.Provider>
                  </div>
                )}
                <button type="button" class="insert-here" onClick={() => setAdding(i + 1)}>
                  <Icon name="plus" />
                  <span>Abschnitt hier einfügen</span>
                </button>
              </li>
            );
          })}
        </ol>
        {blocks.length === 0 && (
          <button type="button" class="btn btn--primary" onClick={() => setAdding(0)}>
            <Icon name="plus" />
            Ersten Abschnitt hinzufügen
          </button>
        )}
        <details class="help-box">
          <summary>Tipps</summary>
          <ul>
            <li>Klicke in der Vorschau auf einen Bereich, um ihn hier zu bearbeiten.</li>
            <li>
              {stand
                ? 'Alles wird automatisch im Stand gespeichert. Besucher sehen die Änderungen erst, wenn der Stand live geht.'
                : 'Alles wird automatisch als Entwurf gespeichert. Besucher sehen Änderungen erst nach „Veröffentlichen“.'}
            </li>
            <li>
              In Texten kannst du Platzhalter wie <code>{'{{saison}}'}</code>, <code>{'{{vorverkauf}}'}</code> oder <code>{'{{spielort}}'}</code> verwenden – sie zeigen immer die aktuellen
              Angaben aus „Vereinsdaten“ und „Termine & Spielzeit“.
            </li>
          </ul>
        </details>
      </div>

      <div class="editor-preview">
        <div class="preview-bar">
          <div class="seg seg--icons" role="group" aria-label="Bildschirmgröße der Vorschau">
            {(
              [
                ['desktop', 'monitor', 'Computer'],
                ['tablet', 'tablet', 'Tablet'],
                ['mobile', 'smartphone', 'Handy'],
              ] as const
            ).map(([d, icon, label]) => (
              <button key={d} type="button" aria-pressed={device === d} onClick={() => setDevice(d)} title={label}>
                <Icon name={icon} />
                <span class="sr-only">{label}</span>
              </button>
            ))}
          </div>
          <a class="btn btn--small btn--ghost" href={previewUrl} target="_blank" rel="noopener">
            <Icon name="external" />
            Vorschau in neuem Tab
          </a>
        </div>
        <PreviewFrame src={previewUrl} title={`Vorschau: ${page.title}`} device={device} frameRef={frame} />
      </div>

      <BlockChooser open={adding !== null} onClose={() => setAdding(null)} onChoose={(b) => adding !== null && insertBlock(adding, b)} />
      <PageProperties open={propsOpen} page={page} seo={seo} onClose={() => setPropsOpen(false)} onSaved={(p) => setPage({ ...p, draft: page.draft })} />
      <Versions
        open={versionsOpen}
        page={page}
        onClose={() => setVersionsOpen(false)}
        onRestore={async (revisionId) => {
          const ok = await flush();
          if (!ok) return;
          try {
            const r = await api<{ page: Page }>('POST', `pages/${page.id}/restore`, { revisionId, baseRev: revRef.current });
            applyServerPage(r.page);
            setVersionsOpen(false);
            toast('Version als Entwurf geladen. Prüfe sie in der Vorschau und veröffentliche sie, wenn alles passt.');
          } catch (err) {
            toast(errorMessage(err), 'error');
          }
        }}
      />
    </div>
    </ElementSettingsContext.Provider>
  );
}

/* ---------- Abschnitt hinzufügen ---------- */

function BlockChooser({ open, onClose, onChoose }: { open: boolean; onClose: () => void; onChoose: (b: Block) => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Abschnitt hinzufügen" size="l">
      <ul class="chooser">
        {templates.map((t, i) => (
          <li key={t.key}>
            <button
              type="button"
              class="chooser-item"
              autofocus={i === 0}
              onClick={() => {
                onChoose(t.make());
                onClose();
              }}
            >
              <span class="el-icon">
                <Icon name={t.icon} />
              </span>
              <span>
                <strong>{t.label}</strong>
                <span class="item-sub">{t.description}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

/* ---------- Eigenschaften der Seite ---------- */

function PageProperties({ open, page, seo, onClose, onSaved }: { open: boolean; page: Page; seo: SeoInfo; onClose: () => void; onSaved: (p: Page) => void }) {
  const [value, setValue] = useState<Obj>({});
  const [errors, setErrors] = useState<Map<string, string>>(new Map());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setValue({
        title: page.title,
        slug: page.slug,
        seoTitle: page.seoTitle,
        description: page.description,
        shareImage: page.shareImage,
        noindex: page.noindex,
        status: page.status,
      });
      setErrors(new Map());
    }
  }, [open]);

  const locked = Boolean(page.system);
  const canHide = page.system !== 'home' && page.system !== 'notfound';

  const save = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ page: Page }>('PUT', `pages/${page.id}/meta`, { value });
      onSaved(r.page);
      toast(r.page.slug !== page.slug ? `Gespeichert. Die alte Adresse /${page.slug} leitet automatisch weiter.` : 'Gespeichert.');
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.errors.length) setErrors(errorMap(err.errors));
      toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const ok = await confirmDialog({
      title: 'Seite löschen?',
      message: (
        <p>
          „{page.title}“ wird endgültig gelöscht. Links auf <code>/{page.slug}</code> führen danach ins Leere – passe Menü und Verweise an oder lege eine Weiterleitung an.
        </p>
      ),
      confirmLabel: 'Seite löschen',
      danger: true,
    });
    if (!ok) return;
    try {
      await api('DELETE', `pages/${page.id}`);
      window.location.href = '/admin/seiten';
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Eigenschaften der Seite"
      size="m"
      footer={
        <div class="modal-actions modal-actions--split">
          <div>
            {!locked && (
              <button type="button" class="btn btn--danger-ghost" onClick={remove}>
                <Icon name="trash" />
                Seite löschen
              </button>
            )}
          </div>
          <div class="modal-actions">
            <button type="button" class="btn" onClick={onClose}>
              Abbrechen
            </button>
            <button type="submit" form="page-props" class="btn btn--primary" disabled={busy}>
              {busy && <Spinner />}
              Speichern
            </button>
          </div>
        </div>
      }
    >
      <form id="page-props" onSubmit={save}>
        <Fields fields={pageMetaFields} omit={locked ? ['slug'] : []} value={value} onChange={setValue} errors={errors} idBase="pp" />
        <SnippetPreview
          info={seo}
          title={String(value.title ?? '')}
          seoTitle={String(value.seoTitle ?? '')}
          description={String(value.description ?? '')}
          path={`/${String(value.slug ?? '')}`}
          home={page.system === 'home'}
          noindex={value.noindex === true || value.status === 'hidden'}
        />
        {locked && (
          <p class="hint">
            Die Adresse <code>/{page.slug}</code> dieser Seite ist fest, weil andere Teile der Website darauf verweisen.
          </p>
        )}
        {canHide && (
          <fieldset class="field seg-field">
            <legend class="field-label">Sichtbarkeit</legend>
            <div class="seg">
              <label>
                <input type="radio" name="pp-status" checked={value.status !== 'hidden'} onChange={() => setValue({ ...value, status: 'published' })} />
                <span>Online</span>
              </label>
              <label>
                <input type="radio" name="pp-status" checked={value.status === 'hidden'} onChange={() => setValue({ ...value, status: 'hidden' })} />
                <span>Versteckt</span>
              </label>
            </div>
            <p class="field-help">Versteckte Seiten sehen nur angemeldete Personen. „Veröffentlichen“ schaltet eine versteckte Seite wieder online.</p>
          </fieldset>
        )}
      </form>
    </Modal>
  );
}

/* ---------- Versionen ---------- */

type Revision = { id: number; createdAt: string; by: string | null };

function Versions({ open, page, onClose, onRestore }: { open: boolean; page: Page; onClose: () => void; onRestore: (id: number) => void }) {
  const [list, setList] = useState<Revision[] | null>(null);
  useEffect(() => {
    if (!open) return;
    setList(null);
    api<{ revisions: Revision[] }>('GET', `pages/${page.id}/revisions`)
      .then((r) => setList(r.revisions))
      .catch((err) => {
        toast(errorMessage(err), 'error');
        setList([]);
      });
  }, [open]);
  return (
    <Modal open={open} onClose={onClose} title="Frühere Versionen" size="m">
      <p class="hint">Bei jedem Veröffentlichen wird der vorherige Stand aufgehoben (die letzten 25). Du kannst ihn ansehen und als Entwurf zurückholen.</p>
      {list === null ? (
        <p class="busy-line">
          <Spinner /> Lade …
        </p>
      ) : list.length === 0 ? (
        <p class="muted">Noch keine früheren Versionen.</p>
      ) : (
        <ul class="version-list">
          {list.map((r) => (
            <li key={r.id}>
              <span>
                <strong>{formatDateTime(r.createdAt)}</strong>
                {r.by && <span class="muted"> · ersetzt von {r.by}</span>}
              </span>
              <span class="button-row">
                <a class="btn btn--small btn--ghost" href={`/${page.slug}?vorschau=version-${r.id}`} target="_blank" rel="noopener">
                  Ansehen
                </a>
                <button type="button" class="btn btn--small" onClick={() => onRestore(r.id)}>
                  Als Entwurf laden
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
