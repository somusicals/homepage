/**
 * Mediathek im Pflege-Portal: gemeinsamer Speicher, Hochladen, Auswahl-Dialog, Detail-Dialog
 * (Bildbeschreibung, Fotograf, Bildausschnitt) und die Formularfelder für Bilder und Dateien.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api, errorMessage, type ApiError } from './api';
import { confirmDialog, Empty, formatBytes, formatDateTime, Icon, Modal, Spinner, toast } from './ui';

export type MediaItem = {
  id: string;
  kind: 'image' | 'file';
  filename: string;
  mime: string;
  bytes: number;
  width: number | null;
  height: number | null;
  alt: string;
  credit: string;
  focalX: number;
  focalY: number;
  /** Schlagwörter zum Gruppieren und Filtern */
  tags: string[];
  /** irgendwo auf der Website, in Entwürfen oder geplanten Ständen verwendet */
  used: boolean;
  createdAt: string;
  updatedAt: string;
  thumb: string;
  preview: string;
  url: string;
};

export const ACCEPT = 'image/jpeg,image/png,image/webp,image/avif,image/gif,image/svg+xml,application/pdf';
export const ACCEPT_IMAGES = 'image/jpeg,image/png,image/webp,image/avif,image/gif,image/svg+xml';

/* ---------- Gemeinsamer Speicher ---------- */

let items: MediaItem[] | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function setMediaList(list: MediaItem[]) {
  items = list;
  notify();
}

function load() {
  loading ??= api<{ media: MediaItem[] }>('GET', 'media')
    .then((r) => setMediaList(r.media))
    .catch((err) => {
      loading = null;
      toast(`Mediathek konnte nicht geladen werden: ${errorMessage(err)}`, 'error');
    });
  return loading;
}

export function useMedia(): { list: MediaItem[] | null; byId: Map<string, MediaItem> } {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    if (!items) void load();
    return () => {
      listeners.delete(l);
    };
  }, []);
  const byId = useMemo(() => new Map((items ?? []).map((m) => [m.id, m])), [items]);
  return { list: items, byId };
}

export function upsertMedia(m: MediaItem) {
  const list = items ?? [];
  const known = list.some((x) => x.id === m.id);
  items = known ? list.map((x) => (x.id === m.id ? m : x)) : [m, ...list];
  notify();
  // z. B. neuer Bildausschnitt oder ersetzte Datei: die Vorschau im Seiten-Editor aktualisiert sich
  if (known) window.dispatchEvent(new CustomEvent('cms:media-changed', { detail: m.id }));
}

export function removeMediaFromStore(id: string) {
  items = (items ?? []).filter((m) => m.id !== id);
  notify();
}

/** Lädt Dateien nacheinander hoch (der Server rechnet Bilder in mehrere Größen um) */
export async function uploadFiles(files: File[], onProgress?: (done: number, total: number, name: string) => void): Promise<MediaItem[]> {
  const out: MediaItem[] = [];
  for (const [i, file] of files.entries()) {
    onProgress?.(i, files.length, file.name);
    const form = new FormData();
    form.append('file', file);
    try {
      const r = await api<{ media: MediaItem }>('POST', 'media', form);
      upsertMedia(r.media);
      out.push(r.media);
    } catch (err) {
      toast(`„${file.name}“: ${errorMessage(err)}`, 'error');
    }
  }
  onProgress?.(files.length, files.length, '');
  return out;
}

/* ---------- Vorschaubild ---------- */

export function Thumb({ item, size = 'm' }: { item: MediaItem | undefined; size?: 's' | 'm' | 'l' }) {
  if (!item) {
    return (
      <span class={`thumb thumb--${size} thumb--empty`}>
        <Icon name="image" />
      </span>
    );
  }
  if (item.kind === 'file') {
    return (
      <span class={`thumb thumb--${size} thumb--file`}>
        <Icon name="file" />
        <span>PDF</span>
      </span>
    );
  }
  return (
    <span class={`thumb thumb--${size}`}>
      <img src={item.thumb} alt="" loading="lazy" decoding="async" ref={(el) => {
        if (el) el.style.objectPosition = `${item.focalX}% ${item.focalY}%`;
      }} />
    </span>
  );
}

/* ---------- Hochladen (Button + Ablegen) ---------- */

export function UploadButton({ accept = ACCEPT, multiple = true, onUploaded, label = 'Hochladen', class: cls }: { accept?: string; multiple?: boolean; onUploaded?: (m: MediaItem[]) => void; label?: string; class?: string }) {
  const [busy, setBusy] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const start = async (files: File[]) => {
    if (!files.length) return;
    const done = await uploadFiles(files, (d, total, name) => setBusy(d < total ? `${name} (${d + 1}/${total}) …` : ''));
    setBusy('');
    if (done.length) {
      toast(done.length === 1 ? `„${done[0].filename}“ hochgeladen.` : `${done.length} Dateien hochgeladen.`);
      onUploaded?.(done);
    }
  };
  return (
    <>
      <button type="button" class={cls ?? 'btn btn--primary'} disabled={Boolean(busy)} onClick={() => inputRef.current?.click()}>
        {busy ? <Spinner /> : <Icon name="upload" />}
        {busy ? `Lade hoch: ${busy}` : label}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        hidden
        onChange={(e) => {
          const input = e.currentTarget;
          void start([...(input.files ?? [])]);
          input.value = '';
        }}
      />
    </>
  );
}

/** Dateien auf einen Bereich ziehen und ablegen */
export function useDropUpload(onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  const props = {
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      setOver(true);
    },
    onDragLeave: (e: DragEvent) => {
      if (e.currentTarget === e.target) setOver(false);
    },
    onDrop: (e: DragEvent) => {
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      setOver(false);
      onFiles([...e.dataTransfer.files]);
    },
  };
  return { over, props };
}

/* ---------- Mehrfachauswahl mit Umschalt-Klick ---------- */

/**
 * Mehrfachauswahl wie im Dateimanager:
 * Klick bzw. Strg-/⌘-Klick schaltet eine Datei um und setzt den Startpunkt; Umschalt-Klick wählt alles
 * zwischen Startpunkt und geklickter Datei aus (in der angezeigten Reihenfolge). Die übrige Auswahl bleibt
 * erhalten. Ein weiterer Umschalt-Klick vom selben Startpunkt verschiebt nur das Ende dieses Bereichs.
 */
export function useRangeSelection(order: string[], selected: string[], setSelected: (next: string[]) => void) {
  const anchor = useRef<string | null>(null);
  /** vom letzten Umschalt-Klick zusätzlich ausgewählt (wird beim nächsten wieder freigegeben) */
  const lastRange = useRef<string[]>([]);

  const click = (id: string, e: { shiftKey: boolean }) => {
    const from = anchor.current === null ? -1 : order.indexOf(anchor.current);
    const to = order.indexOf(id);
    if (e.shiftKey && from >= 0 && to >= 0) {
      const range = order.slice(Math.min(from, to), Math.max(from, to) + 1);
      const drop = new Set(lastRange.current);
      const kept = selected.filter((x) => !drop.has(x));
      const keptSet = new Set(kept);
      lastRange.current = range.filter((x) => !keptSet.has(x));
      setSelected([...kept, ...lastRange.current]);
      return;
    }
    anchor.current = id;
    lastRange.current = [];
    setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  };

  const reset = () => {
    anchor.current = null;
    lastRange.current = [];
  };

  /** Umschalt-Klick soll keinen Text zwischen den Kacheln markieren */
  const noTextSelect = (e: MouseEvent) => {
    if (e.shiftKey) e.preventDefault();
  };

  return { click, reset, noTextSelect };
}

/* ---------- Auswahl-Dialog ---------- */

type PickerProps = {
  open: boolean;
  onClose: () => void;
  onPick: (ids: string[]) => void;
  kind: 'image' | 'file';
  multiple?: boolean;
  /** schon gewählte Bilder (werden bei Mehrfachauswahl ausgeblendet) */
  exclude?: string[];
};

export function MediaPicker({ open, onClose, onPick, kind, multiple = false, exclude = [] }: PickerProps) {
  const { list } = useMedia();
  const [query, setQuery] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState('');

  useEffect(() => {
    if (open) {
      setChosen([]);
      setQuery('');
    }
  }, [open]);

  const ofKind = (list ?? []).filter((m) => m.kind === kind && !exclude.includes(m.id));
  const shown = ofKind.filter((m) => matchesTags(m, tags) && (!query || searchText(m).includes(query.toLowerCase())));

  const finish = (ids: string[]) => {
    onPick(ids);
    onClose();
  };

  const uploaded = (done: MediaItem[]) => {
    const ids = done.filter((m) => m.kind === kind).map((m) => m.id);
    if (!ids.length) {
      if (done.length) toast(kind === 'image' ? 'Bitte ein Bild hochladen.' : 'Bitte eine PDF-Datei hochladen.', 'error');
      return;
    }
    if (!multiple) finish([ids[0]]);
    else setChosen((c) => [...c, ...ids]);
  };

  const drop = useDropUpload(async (files) => {
    const done = await uploadFiles(files, (d, total, name) => setBusy(d < total ? `${name} (${d + 1}/${total})` : ''));
    setBusy('');
    uploaded(done);
  });

  const range = useRangeSelection(
    shown.map((m) => m.id),
    chosen,
    setChosen,
  );
  useEffect(() => {
    if (open) range.reset();
  }, [open]);
  const title =kind === 'file' ? 'Datei auswählen' : multiple ? 'Bilder auswählen' : 'Bild auswählen';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="xl"
      footer={
        multiple ? (
          <div class="modal-actions">
            <button type="button" class="btn" onClick={onClose}>
              Abbrechen
            </button>
            <button type="button" class="btn btn--primary" disabled={!chosen.length} onClick={() => finish(chosen)}>
              {chosen.length === 1 ? '1 Bild übernehmen' : `${chosen.length} Bilder übernehmen`}
            </button>
          </div>
        ) : undefined
      }
    >
      <div class={`picker${drop.over ? ' is-dropping' : ''}`} {...drop.props}>
        <div class="toolbar">
          <label class="search">
            <span class="sr-only">Suchen</span>
            <input type="search" placeholder="Suchen nach Dateiname, Beschreibung, Fotograf …" value={query} onInput={(e) => setQuery(e.currentTarget.value)} autofocus />
          </label>
          <UploadButton accept={kind === 'image' ? ACCEPT_IMAGES : 'application/pdf'} multiple={multiple} onUploaded={uploaded} label="Neu hochladen" />
        </div>
        {busy && (
          <p class="busy-line">
            <Spinner /> Lade hoch: {busy} …
          </p>
        )}
        <TagFilter list={ofKind} active={tags} onChange={setTags} />
        <p class="hint">
          {kind === 'file'
            ? 'PDF-Dateien, z. B. Satzung oder Formulare.'
            : multiple
              ? 'Tipp: Mit Umschalt-Klick (⇧) wählst du alle Bilder zwischen dem zuletzt angeklickten und dem aktuellen aus. Fotos kannst du auch direkt hierher ziehen.'
              : 'Tipp: Du kannst Fotos auch direkt hierher ziehen.'}
        </p>
        {list === null ? (
          <p class="busy-line">
            <Spinner /> Lade Mediathek …
          </p>
        ) : shown.length === 0 ? (
          <Empty icon={kind === 'image' ? 'image' : 'file'} title={query || tags.length ? 'Nichts gefunden.' : 'Noch keine Dateien.'} />
        ) : (
          <ul class="media-grid media-grid--picker">
            {shown.map((m) => {
              const selected = chosen.includes(m.id);
              return (
                <li key={m.id}>
                  <button
                    type="button"
                    class={`media-tile${selected ? ' is-selected' : ''}`}
                    aria-pressed={multiple ? selected : undefined}
                    onMouseDown={multiple ? range.noTextSelect : undefined}
                    onClick={(e) => (multiple ? range.click(m.id, e) : finish([m.id]))}
                  >
                    <Thumb item={m} />
                    <span class="media-name">{m.alt || m.filename}</span>
                    {selected && (
                      <span class="media-check">
                        <Icon name="check" />
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}

/* ---------- Schlagwörter ---------- */

/** Alle Schlagwörter einer Liste mit Anzahl, alphabetisch */
export function tagCounts(list: MediaItem[]): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const m of list) for (const t of m.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => a.tag.localeCompare(b.tag, 'de'));
}

/** Passt eine Datei zu den gewählten Schlagwörtern? (mindestens eines muss vorkommen; „“ = ohne Schlagwort) */
export function matchesTags(m: MediaItem, active: string[]): boolean {
  if (!active.length) return true;
  if (active.includes('')) return m.tags.length === 0;
  const own = new Set(m.tags.map((t) => t.toLowerCase()));
  // mehrere Schlagwörter = „oder“: Die Datei muss mindestens eines davon haben
  return active.some((t) => own.has(t.toLowerCase()));
}

export const searchText = (m: MediaItem) => `${m.filename} ${m.alt} ${m.credit} ${m.tags.join(' ')}`.toLowerCase();

/** Filter-Leiste: Klick auf ein Schlagwort zeigt nur Dateien damit (mehrere = mindestens eines muss passen) */
export function TagFilter({ list, active, onChange }: { list: MediaItem[]; active: string[]; onChange: (tags: string[]) => void }) {
  const tags = tagCounts(list);
  if (!tags.length) return null;
  const untagged = list.filter((m) => !m.tags.length).length;
  const toggle = (t: string) => {
    if (t === '') onChange(active.includes('') ? [] : ['']);
    else onChange(active.includes(t) ? active.filter((x) => x !== t) : [...active.filter((x) => x !== ''), t]);
  };
  return (
    <div class="tag-filter" role="group" aria-label="Nach Schlagwort filtern">
      <span class="tag-filter-label">
        <Icon name="tag" />
        Schlagwörter:
      </span>
      {tags.map(({ tag, count }) => (
        <button key={tag} type="button" class="tag-chip" aria-pressed={active.includes(tag)} onClick={() => toggle(tag)}>
          {tag} <span class="tag-chip-count">{count}</span>
        </button>
      ))}
      {untagged > 0 && (
        <button type="button" class="tag-chip tag-chip--none" aria-pressed={active.includes('')} onClick={() => toggle('')}>
          ohne Schlagwort <span class="tag-chip-count">{untagged}</span>
        </button>
      )}
      {active.length > 0 && (
        <button type="button" class="link-button tag-filter-reset" onClick={() => onChange([])}>
          Filter aufheben
        </button>
      )}
    </div>
  );
}

/** Eingabe für Schlagwörter: Enter oder Komma fügt hinzu, Vorschläge aus der Mediathek */
export function TagInput({ id, value, onChange, suggestions, describedBy }: { id: string; value: string[]; onChange: (tags: string[]) => void; suggestions: string[]; describedBy?: string }) {
  const [text, setText] = useState('');
  const add = (raw: string) => {
    const parts = raw
      .split(',')
      .map((t) => t.replace(/\s+/g, ' ').trim().slice(0, 40))
      .filter(Boolean);
    const next = [...value];
    for (const t of parts) if (!next.some((x) => x.toLowerCase() === t.toLowerCase())) next.push(t);
    if (next.length !== value.length) onChange(next.slice(0, 20));
    setText('');
  };
  const listId = `${id}-list`;
  return (
    <div class="tag-input">
      {value.map((t) => (
        <span key={t} class="tag-chip is-static">
          {t}
          <button type="button" class="tag-chip-remove" aria-label={`Schlagwort „${t}“ entfernen`} onClick={() => onChange(value.filter((x) => x !== t))}>
            <Icon name="close" />
          </button>
        </span>
      ))}
      <input
        id={id}
        type="text"
        list={listId}
        maxLength={40}
        placeholder={value.length ? 'Weiteres Schlagwort …' : 'z. B. Konzert 2026, Ensemble, Plakat'}
        aria-describedby={describedBy}
        value={text}
        onInput={(e) => {
          const v = e.currentTarget.value;
          if (v.includes(',')) add(v);
          else setText(v);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (text.trim()) add(text);
          } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={() => text.trim() && add(text)}
      />
      <datalist id={listId}>
        {suggestions
          .filter((t) => !value.includes(t))
          .map((t) => (
            <option key={t} value={t} />
          ))}
      </datalist>
    </div>
  );
}

/* ---------- Detail-Dialog ---------- */

function FocalPicker({ item, x, y, onChange }: { item: MediaItem; x: number; y: number; onChange: (x: number, y: number) => void }) {
  // Klicken oder mit gedrückter Maus/Finger ziehen
  const dragging = useRef(false);
  const set = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const nx = Math.round(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)));
    const ny = Math.round(Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100)));
    if (nx !== x || ny !== y) onChange(nx, ny);
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragging.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    set(e);
  };
  const move = (e: PointerEvent) => {
    if (dragging.current) set(e);
  };
  const up = (e: PointerEvent) => {
    dragging.current = false;
    const el = e.currentTarget as HTMLElement;
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
  };
  const key = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 2;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    onChange(Math.min(100, Math.max(0, x + m[0])), Math.min(100, Math.max(0, y + m[1])));
  };
  const position = (el: HTMLElement | null) => {
    if (!el) return;
    el.style.left = `${x}%`;
    el.style.top = `${y}%`;
  };
  const objectPos = (el: HTMLImageElement | null) => {
    if (el) el.style.objectPosition = `${x}% ${y}%`;
  };
  return (
    <div class="focal">
      <div class="focal-image" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <img src={item.preview || item.thumb} alt="" draggable={false} />
        <button type="button" class="focal-marker" ref={position} onKeyDown={key} aria-label={`Bildausschnitt: ${x} % von links, ${y} % von oben. Mit den Pfeiltasten verschieben.`} />
      </div>
      <p class="hint">Klicke auf den wichtigsten Punkt im Bild (z. B. Gesichter) oder ziehe die Markierung mit gedrückter Maustaste dorthin. Er bleibt sichtbar, wenn das Bild zugeschnitten wird.</p>
      <div class="focal-previews" aria-hidden="true">
        <figure>
          <img src={item.thumb} alt="" ref={objectPos} class="crop crop--wide" />
          <figcaption>Breit</figcaption>
        </figure>
        <figure>
          <img src={item.thumb} alt="" ref={objectPos} class="crop crop--square" />
          <figcaption>Quadrat</figcaption>
        </figure>
        <figure>
          <img src={item.thumb} alt="" ref={objectPos} class="crop crop--tall" />
          <figcaption>Hoch</figcaption>
        </figure>
      </div>
    </div>
  );
}

export function MediaDetails({ item, onClose }: { item: MediaItem | null; onClose: () => void }) {
  const [draft, setDraft] = useState({ alt: '', credit: '', filename: '', focalX: 50, focalY: 50, tags: [] as string[] });
  const { list } = useMedia();
  const suggestions = useMemo(() => tagCounts(list ?? []).map((t) => t.tag), [list]);
  const [usage, setUsage] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const replaceRef = useRef<HTMLInputElement>(null);
  const current = item;

  useEffect(() => {
    if (!current) return;
    setDraft({ alt: current.alt, credit: current.credit, filename: current.filename, focalX: current.focalX, focalY: current.focalY, tags: current.tags });
    setUsage(null);
    api<{ usage: string[] }>('GET', `media/${current.id}/usage`)
      .then((r) => setUsage(r.usage))
      .catch(() => setUsage([]));
  }, [current?.id]);

  if (!current) return null;

  const dirty =
    draft.alt !== current.alt || draft.credit !== current.credit || draft.filename !== current.filename || draft.focalX !== current.focalX ||
    draft.focalY !== current.focalY ||
    draft.tags.join('\n') !== current.tags.join('\n');

  const save = async () => {
    setSaving(true);
    try {
      const r = await api<{ media: MediaItem }>('PUT', `media/${current.id}`, draft);
      upsertMedia(r.media);
      toast('Gespeichert.');
      onClose();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const replace = async (file: File | undefined) => {
    if (!file) return;
    setReplacing(true);
    const form = new FormData();
    form.append('file', file);
    try {
      const r = await api<{ media: MediaItem }>('POST', `media/${current.id}/replace`, form);
      upsertMedia(r.media);
      toast('Datei ersetzt – alle Stellen zeigen jetzt die neue Datei.');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setReplacing(false);
    }
  };

  const remove = async () => {
    const used = usage ?? [];
    const ok = await confirmDialog({
      title: 'Datei löschen?',
      message: used.length ? (
        <>
          <p>Die Datei wird noch verwendet:</p>
          <ul>
            {used.map((u) => (
              <li>{u}</li>
            ))}
          </ul>
          <p>An diesen Stellen fehlt sie danach.</p>
        </>
      ) : (
        <p>„{current.filename}“ wird endgültig gelöscht.</p>
      ),
      confirmLabel: used.length ? 'Trotzdem löschen' : 'Löschen',
      danger: true,
    });
    if (!ok) return;
    try {
      await api('DELETE', `media/${current.id}${used.length ? '?trotzdem=1' : ''}`);
      removeMediaFromStore(current.id);
      toast('Datei gelöscht.');
      onClose();
    } catch (err) {
      toast(errorMessage(err as ApiError), 'error');
    }
  };

  const id = (n: string) => `md-${current.id}-${n}`;
  return (
    <Modal
      open
      onClose={onClose}
      title={current.kind === 'image' ? 'Bild bearbeiten' : 'Datei bearbeiten'}
      size="l"
      dismiss="closerequest"
      onCancel={(e) => {
        if (dirty && !window.confirm('Änderungen verwerfen?')) e.preventDefault();
      }}
      footer={
        <div class="modal-actions modal-actions--split">
          <div class="modal-actions">
            <button type="button" class="btn btn--danger-ghost" onClick={remove}>
              <Icon name="trash" />
              Löschen
            </button>
            <button type="button" class="btn" disabled={replacing} onClick={() => replaceRef.current?.click()}>
              {replacing ? <Spinner /> : <Icon name="upload" />}
              Datei ersetzen
            </button>
            <input ref={replaceRef} type="file" hidden accept={current.kind === 'image' ? ACCEPT_IMAGES : 'application/pdf'} onChange={(e) => void replace(e.currentTarget.files?.[0])} />
          </div>
          <div class="modal-actions">
            <button type="button" class="btn" onClick={onClose}>
              Abbrechen
            </button>
            <button type="button" class="btn btn--primary" disabled={saving} onClick={save}>
              {saving && <Spinner />}
              Speichern
            </button>
          </div>
        </div>
      }
    >
      <div class="media-details">
        <div>
          {current.kind === 'image' ? (
            <FocalPicker item={current} x={draft.focalX} y={draft.focalY} onChange={(focalX, focalY) => setDraft({ ...draft, focalX, focalY })} />
          ) : (
            <div class="file-preview">
              <Icon name="file" />
              <a href={current.url} target="_blank" rel="noopener">
                PDF öffnen
              </a>
            </div>
          )}
        </div>
        <div class="fields">
          {current.kind === 'image' && (
            <div class="field">
              <label class="field-label" for={id('alt')}>
                Bildbeschreibung
              </label>
              <span class="field-help" id={id('alt-help')}>
                Was ist zu sehen? Wichtig für blinde Menschen und Suchmaschinen. Z. B. „Das Ensemble verbeugt sich beim Finale“.
              </span>
              <textarea id={id('alt')} rows={3} maxLength={300} aria-describedby={id('alt-help')} value={draft.alt} onInput={(e) => setDraft({ ...draft, alt: e.currentTarget.value })} />
            </div>
          )}
          {current.kind === 'file' && (
            <div class="field">
              <label class="field-label" for={id('alt')}>
                Beschreibung
              </label>
              <input id={id('alt')} type="text" maxLength={300} value={draft.alt} onInput={(e) => setDraft({ ...draft, alt: e.currentTarget.value })} />
            </div>
          )}
          {current.kind === 'image' && (
            <div class="field">
              <label class="field-label" for={id('credit')}>
                Fotograf / Bildrechte
              </label>
              <span class="field-help" id={id('credit-help')}>
                Erscheint klein am Bild („Foto: …“).
              </span>
              <input id={id('credit')} type="text" maxLength={200} aria-describedby={id('credit-help')} value={draft.credit} onInput={(e) => setDraft({ ...draft, credit: e.currentTarget.value })} />
            </div>
          )}
          <div class="field">
            <label class="field-label" for={id('tags')}>
              Schlagwörter
            </label>
            <span class="field-help" id={id('tags-help')}>
              Zum Gruppieren und schnellen Finden, z. B. „Konzert 2026“ oder „Ensemble“. Enter oder Komma trennt.
            </span>
            <TagInput id={id('tags')} value={draft.tags} onChange={(tags) => setDraft({ ...draft, tags })} suggestions={suggestions} describedBy={id('tags-help')} />
          </div>
          <div class="field">
            <label class="field-label" for={id('name')}>
              Dateiname
            </label>
            <input id={id('name')} type="text" maxLength={120} value={draft.filename} onInput={(e) => setDraft({ ...draft, filename: e.currentTarget.value })} />
          </div>
          <dl class="facts">
            {current.width && (
              <>
                <dt>Größe</dt>
                <dd>
                  {current.width} × {current.height} px
                </dd>
              </>
            )}
            <dt>Original</dt>
            <dd>{formatBytes(current.bytes)}</dd>
            <dt>Hochgeladen</dt>
            <dd>{formatDateTime(current.createdAt)}</dd>
            <dt>Verwendet</dt>
            <dd>{usage === null ? <Spinner /> : usage.length ? usage.join(', ') : 'nirgends'}</dd>
          </dl>
        </div>
      </div>
    </Modal>
  );
}

/* ---------- Formularfelder ---------- */

type FieldProps<T> = { id: string; value: T; onChange: (v: T) => void; describedBy?: string; invalid?: boolean };

export function ImageControl({ id, value, onChange, describedBy, kind = 'image' }: FieldProps<string> & { kind?: 'image' | 'file' }) {
  const { byId } = useMedia();
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState(false);
  const item = value ? byId.get(value) : undefined;
  const missing = value && !item && byId.size > 0;
  return (
    <div class="media-control">
      <button type="button" id={id} aria-describedby={describedBy} class="media-control-thumb" onClick={() => setPicking(true)} aria-label={item ? `${kind === 'image' ? 'Bild' : 'Datei'} ändern` : `${kind === 'image' ? 'Bild' : 'Datei'} auswählen`}>
        <Thumb item={item} size="m" />
      </button>
      <div class="media-control-info">
        {item ? (
          <>
            <span class="media-control-name">{item.alt || item.filename}</span>
            {item.kind === 'image' && !item.alt && <span class="warn-text">Ohne Bildbeschreibung</span>}
          </>
        ) : (
          <span class="muted">{missing ? 'Datei fehlt' : kind === 'image' ? 'Kein Bild' : 'Keine Datei'}</span>
        )}
        <div class="button-row">
          <button type="button" class="btn btn--small" onClick={() => setPicking(true)}>
            {item ? 'Ändern' : 'Auswählen'}
          </button>
          {item && (
            <button type="button" class="btn btn--small btn--ghost" onClick={() => setEditing(true)}>
              {kind === 'image' ? 'Ausschnitt & Text' : 'Bearbeiten'}
            </button>
          )}
          {value && (
            <button type="button" class="btn btn--small btn--ghost" onClick={() => onChange('')}>
              Entfernen
            </button>
          )}
        </div>
      </div>
      <MediaPicker open={picking} kind={kind} onClose={() => setPicking(false)} onPick={(ids) => ids[0] && onChange(ids[0])} />
      {editing && item && <MediaDetails item={item} onClose={() => setEditing(false)} />}
    </div>
  );
}

export function ImagesControl({ id, value, onChange, describedBy, max }: FieldProps<string[]> & { max?: number }) {
  const { byId } = useMedia();
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const move = (i: number, d: number) => {
    const next = [...value];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    onChange(next);
  };
  const full = max !== undefined && value.length >= max;
  return (
    <div class="images-control">
      {value.length > 0 && (
        <ol class="images-list">
          {value.map((mid, i) => {
            const item = byId.get(mid);
            return (
              <li key={mid}>
                <button type="button" class="images-thumb" onClick={() => setEditing(mid)} aria-label={`Bild ${i + 1} bearbeiten: ${item?.alt || item?.filename || 'fehlt'}`}>
                  <Thumb item={item} size="s" />
                </button>
                <div class="images-tools">
                  <button type="button" class="btn btn--icon btn--tiny" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Bild ${i + 1} nach vorne`}>
                    <Icon name="chevron-left" />
                  </button>
                  <button type="button" class="btn btn--icon btn--tiny" onClick={() => onChange(value.filter((x) => x !== mid))} aria-label={`Bild ${i + 1} entfernen`}>
                    <Icon name="close" />
                  </button>
                  <button type="button" class="btn btn--icon btn--tiny" disabled={i === value.length - 1} onClick={() => move(i, 1)} aria-label={`Bild ${i + 1} nach hinten`}>
                    <Icon name="chevron-right" />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div class="button-row">
        <button type="button" id={id} aria-describedby={describedBy} class="btn btn--small" disabled={full} onClick={() => setPicking(true)}>
          <Icon name="plus" />
          Bilder hinzufügen
        </button>
        <span class="muted">
          {value.length} {value.length === 1 ? 'Bild' : 'Bilder'}
          {max ? ` (höchstens ${max})` : ''}
        </span>
      </div>
      <MediaPicker
        open={picking}
        kind="image"
        multiple
        exclude={value}
        onClose={() => setPicking(false)}
        onPick={(ids) => onChange([...value, ...ids].slice(0, max ?? Number.POSITIVE_INFINITY))}
      />
      {editing && byId.get(editing) && <MediaDetails item={byId.get(editing)!} onClose={() => setEditing(null)} />}
    </div>
  );
}
