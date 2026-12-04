/**
 * Mediathek: alle Bilder und Dateien, Hochladen per Button oder Ablegen, Bearbeiten im Dialog,
 * Schlagwörter zum Gruppieren (Filter per Klick, mehrere Dateien auf einmal verschlagworten).
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { api, errorMessage } from '../api';
import {
  matchesTags,
  MediaDetails,
  searchText,
  setMediaList,
  tagCounts,
  TagFilter,
  TagInput,
  Thumb,
  upsertMedia,
  UploadButton,
  uploadFiles,
  useDropUpload,
  useMedia,
  useRangeSelection,
  type MediaItem,
} from '../media';
import { Empty, formatBytes, Icon, PageHead, Spinner, toast } from '../ui';

type Filter = 'all' | 'image' | 'file' | 'noalt' | 'unused';

export default function MediaLibrary({ media }: { media: MediaItem[] }) {
  useEffect(() => setMediaList(media), []);
  const { list } = useMedia();
  const [filter, setFilter] = useState<Filter>('all');
  const [tags, setTags] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);

  const all = list ?? media;
  const realTags = tags.filter(Boolean);

  const drop = useDropUpload(async (files) => {
    const done = await uploadFiles(files, (d, total, name) => setBusy(d < total ? `${name} (${d + 1}/${total})` : ''));
    setBusy('');
    if (!done.length) return;
    // Ist ein Schlagwort-Filter aktiv, bekommen neue Dateien diese Schlagwörter gleich mit (wie ein Ordner)
    if (realTags.length) await tagFiles(done.map((m) => m.id), realTags, []);
    toast(
      (done.length === 1 ? `„${done[0].filename}“ hochgeladen` : `${done.length} Dateien hochgeladen`) +
        (realTags.length ? ` und mit „${realTags.join('“, „')}“ verschlagwortet.` : '.'),
    );
  });

  const byKind = all.filter((m) => {
    if (filter === 'image') return m.kind === 'image';
    if (filter === 'file') return m.kind === 'file';
    if (filter === 'noalt') return m.kind === 'image' && !m.alt;
    if (filter === 'unused') return !m.used;
    return true;
  });
  const shown = byKind.filter((m) => matchesTags(m, tags) && (!query || searchText(m).includes(query.toLowerCase())));
  const noAlt = all.filter((m) => m.kind === 'image' && !m.alt).length;
  const unused = all.filter((m) => !m.used).length;
  const current = open ? (all.find((m) => m.id === open) ?? null) : null;
  const suggestions = useMemo(() => tagCounts(all).map((t) => t.tag), [all]);

  const range = useRangeSelection(
    shown.map((m) => m.id),
    selected,
    setSelected,
  );
  const stopSelecting = () => {
    setSelecting(false);
    setSelected([]);
    range.reset();
  };
  const clickTile = (id: string, e: MouseEvent) => {
    if (selecting) return range.click(id, e);
    // Strg-/⌘- oder Umschalt-Klick startet die Mehrfachauswahl direkt mit dieser Datei
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      setSelecting(true);
      return range.click(id, { shiftKey: false });
    }
    setOpen(id);
  };

  return (
    <div class={`library${drop.over ? ' is-dropping' : ''}`} {...drop.props}>
      <PageHead
        title="Mediathek"
        intro="Fotos werden beim Hochladen automatisch in passende Größen und moderne Formate umgerechnet. Ersetzt du eine Datei, ändert sie sich überall, wo sie verwendet wird."
        actions={
          <>
            <button type="button" class="btn btn--ghost" aria-pressed={selecting} onClick={() => (selecting ? stopSelecting() : setSelecting(true))}>
              <Icon name="check" />
              {selecting ? 'Auswahl beenden' : 'Mehrere auswählen'}
            </button>
            <UploadButton label="Dateien hochladen" onUploaded={(done) => realTags.length && void tagFiles(done.map((m) => m.id), realTags, [])} />
          </>
        }
      />
      <div class="toolbar">
        <label class="search">
          <span class="sr-only">Suchen</span>
          <input type="search" placeholder="Suchen nach Dateiname, Beschreibung, Fotograf, Schlagwort …" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
        </label>
        <div class="seg" role="group" aria-label="Filter">
          {(
            [
              ['all', `Alle (${all.length})`],
              ['image', 'Bilder'],
              ['file', 'PDFs'],
              ['noalt', `Ohne Beschreibung (${noAlt})`],
              ['unused', `Unbenutzt (${unused})`],
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <TagFilter list={byKind} active={tags} onChange={setTags} />
      {filter === 'unused' && (
        <p class="hint">„Unbenutzt“ heißt: Die Datei kommt auf keiner Seite, in keinem Beitrag, keiner Einstellung, keinem Entwurf und keinem geplanten Stand vor.</p>
      )}
      {realTags.length > 0 && !selecting && <p class="hint">Neue Uploads bekommen automatisch die gewählten Schlagwörter: {realTags.join(', ')}.</p>}
      {!realTags.length && !selecting && filter !== 'unused' && (
        <p class="hint">Tipp: Ziehe Fotos einfach aus deinem Ordner hierher. Erlaubt sind JPG, PNG, WebP, AVIF, GIF, SVG und PDF bis 25 MB.</p>
      )}
      {selecting && <p class="hint">Tipp: Mit Umschalt-Klick (⇧) wählst du alle Dateien zwischen der zuletzt angeklickten und der aktuellen aus.</p>}
      {selecting && (
        <BulkBar
          selected={selected}
          all={all}
          suggestions={suggestions}
          onSelectAll={() => setSelected([...new Set([...selected, ...shown.map((m) => m.id)])])}
          onClear={() => {
            setSelected([]);
            range.reset();
          }}
          onDone={stopSelecting}
        />
      )}
      {busy && (
        <p class="busy-line" role="status">
          <Spinner /> Lade hoch: {busy} …
        </p>
      )}
      {shown.length === 0 ? (
        <Empty icon="image" title={query || filter !== 'all' || tags.length ? 'Nichts gefunden.' : 'Noch keine Dateien.'} />
      ) : (
        <ul class="media-grid">
          {shown.map((m) => {
            const isSel = selected.includes(m.id);
            return (
              <li key={m.id}>
                <button
                  type="button"
                  class={`media-tile${isSel ? ' is-selected' : ''}`}
                  aria-pressed={selecting ? isSel : undefined}
                  onMouseDown={range.noTextSelect}
                  onClick={(e) => clickTile(m.id, e)}
                >
                  <Thumb item={m} size="l" />
                  <span class="media-name">{m.filename}</span>
                  <span class="media-meta">
                    {m.kind === 'image' ? `${m.width} × ${m.height}` : 'PDF'} · {formatBytes(m.bytes)}
                    {m.kind === 'image' && !m.alt && <span class="warn-text"> · ohne Beschreibung</span>}
                    {!m.used && <span> · unbenutzt</span>}
                  </span>
                  {m.tags.length > 0 && (
                    <span class="media-tags">
                      {m.tags.map((t) => (
                        <span key={t} class="media-tag">
                          {t}
                        </span>
                      ))}
                    </span>
                  )}
                  {isSel && (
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
      {current && <MediaDetails item={current} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Schlagwörter für mehrere Dateien setzen bzw. entfernen (aktualisiert den gemeinsamen Speicher) */
async function tagFiles(ids: string[], add: string[], remove: string[]): Promise<number> {
  try {
    const r = await api<{ changed: number; media: MediaItem[] }>('POST', 'media/tags', { ids, add, remove });
    r.media.forEach(upsertMedia);
    return r.changed;
  } catch (err) {
    toast(errorMessage(err), 'error');
    return -1;
  }
}

type BulkProps = { selected: string[]; all: MediaItem[]; suggestions: string[]; onSelectAll: () => void; onClear: () => void; onDone: () => void };

/** Leiste für die Mehrfachauswahl: Schlagwörter hinzufügen oder entfernen */
function BulkBar({ selected, all, suggestions, onSelectAll, onClear, onDone }: BulkProps) {
  const [add, setAdd] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const chosen = all.filter((m) => selected.includes(m.id));
  const present = tagCounts(chosen);

  const apply = async (plus: string[], minus: string[]) => {
    setBusy(true);
    const changed = await tagFiles(selected, plus, minus);
    setBusy(false);
    if (changed < 0) return;
    if (plus.length) setAdd([]);
    toast(changed === 0 ? 'Nichts zu ändern.' : `${changed} ${changed === 1 ? 'Datei' : 'Dateien'} aktualisiert.`);
  };

  return (
    <section class="bulk-bar" aria-label="Mehrfachauswahl">
      <p class="bulk-bar-count" role="status">
        <strong>{selected.length}</strong> {selected.length === 1 ? 'Datei' : 'Dateien'} ausgewählt
        <button type="button" class="link-button" onClick={onSelectAll}>
          alle sichtbaren auswählen
        </button>
        {selected.length > 0 && (
          <button type="button" class="link-button" onClick={onClear}>
            Auswahl leeren
          </button>
        )}
      </p>
      <div class="bulk-bar-row">
        <label class="field-label" for="bulk-tags">
          Schlagwörter hinzufügen
        </label>
        <TagInput id="bulk-tags" value={add} onChange={setAdd} suggestions={suggestions} />
        <button type="button" class="btn btn--small btn--primary" disabled={!selected.length || !add.length || busy} onClick={() => void apply(add, [])}>
          {busy ? <Spinner /> : <Icon name="tag" />}
          Hinzufügen
        </button>
      </div>
      {present.length > 0 && (
        <div class="bulk-bar-row">
          <span class="field-label">Entfernen:</span>
          <span class="bulk-bar-tags">
            {present.map(({ tag, count }) => (
              <button key={tag} type="button" class="tag-chip" disabled={busy} onClick={() => void apply([], [tag])} aria-label={`Schlagwort „${tag}“ bei ${count} Dateien entfernen`}>
                {tag} <span class="tag-chip-count">{count}</span>
                <Icon name="close" />
              </button>
            ))}
          </span>
        </div>
      )}
      <button type="button" class="btn btn--small btn--ghost bulk-bar-done" onClick={onDone}>
        Fertig
      </button>
    </section>
  );
}
