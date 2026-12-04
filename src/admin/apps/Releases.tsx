/**
 * Geplante Stände: Seiten, Termine und Menü für später vorbereiten und gemeinsam live schalten –
 * von Hand oder automatisch zu einem festgelegten Zeitpunkt.
 */
import { useState } from 'preact/hooks';
import { isoToLocal, localToIso } from '../../lib/dates';
import { api, ApiError, errorMessage, type FieldError } from '../api';
import { confirmDialog, Empty, ErrorList, formatDateTime, Icon, Modal, PageHead, Spinner, toast } from '../ui';

type ReleasePage = { pageId: number; title: string; slug: string; hidden: boolean; rev: number; outdated: boolean };
type ReleaseDoc = { key: 'season' | 'navigation'; title: string; rev: number; outdated: boolean };
type Release = {
  id: number;
  name: string;
  note: string;
  status: 'draft' | 'published' | 'failed';
  scheduledAt: string | null;
  publishedAt: string | null;
  error: string;
  auto: boolean;
  createdAt: string;
  updatedAt: string;
  pages: ReleasePage[];
  docs: ReleaseDoc[];
};
type PageOption = { id: number; title: string; slug: string; hidden: boolean; hasDraft: boolean };
type DocOption = { key: 'season' | 'navigation'; title: string; allowed: boolean };

type Props = { releases: Release[]; pages: PageOption[]; docs: DocOption[]; isAdmin: boolean };

const longDate = (iso: string) =>
  new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' }).format(
    new Date(iso),
  ) + ' Uhr';

/** Reihenfolge wie auf dem Server: geplante nach Zeitpunkt, dann Entwürfe, dann bereits live geschaltete */
function sortReleases(list: Release[]): Release[] {
  const rank = (r: Release) => (r.status === 'published' ? 2 : r.scheduledAt ? 0 : 1);
  return [...list].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.scheduledAt ?? '').localeCompare(b.scheduledAt ?? '') ||
      (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '') ||
      b.id - a.id,
  );
}

export default function Releases({ releases: initial, pages, docs, isAdmin }: Props) {
  const [releases, setReleases] = useState(sortReleases(initial));
  const [editing, setEditing] = useState<Release | 'new' | null>(null);

  const replace = (r: Release) => setReleases((list) => sortReleases(list.some((x) => x.id === r.id) ? list.map((x) => (x.id === r.id ? r : x)) : [r, ...list]));
  const remove = (id: number) => setReleases((list) => list.filter((x) => x.id !== id));
  const reload = async () => {
    const r = await api<{ releases: Release[] }>('GET', 'releases');
    setReleases(sortReleases(r.releases));
  };

  const open = releases.filter((r) => r.status !== 'published');
  const done = releases.filter((r) => r.status === 'published');
  const scheduled = open.filter((r) => r.scheduledAt && r.status === 'draft');

  return (
    <>
      <PageHead
        title="Geplante Stände"
        intro={
          <>
            Bereite Seiten, Termine und Menü für später vor – z. B. nach der letzten Vorstellung ein „Danke“ und danach die neue Spielzeit. Ein Stand geht von Hand oder automatisch
            zum festgelegten Zeitpunkt live; alle enthaltenen Inhalte wechseln dann gleichzeitig.
          </>
        }
        actions={
          <button type="button" class="btn btn--primary" onClick={() => setEditing('new')}>
            <Icon name="plus" />
            Neuer Stand
          </button>
        }
      />

      {scheduled.length > 0 && (
        <ol class="stand-timeline" aria-label="Ablauf">
          <li class="is-now">
            <span class="stand-timeline-when">Jetzt</span>
            <span class="stand-timeline-what">Aktuelle Website</span>
          </li>
          {scheduled.map((r) => (
            <li key={r.id}>
              <span class="stand-timeline-when">{longDate(r.scheduledAt!)}</span>
              <a class="stand-timeline-what" href={`#stand-${r.id}`}>
                {r.name}
              </a>
            </li>
          ))}
        </ol>
      )}

      {open.length === 0 ? (
        <Empty icon="layers" title="Noch kein geplanter Stand.">
          <p>Lege einen Stand an, füge Seiten oder „Termine & Spielzeit“ hinzu und bearbeite sie in Ruhe – online ändert sich erst etwas, wenn der Stand live geht.</p>
        </Empty>
      ) : (
        <div class="stand-list">
          {open.map((r) => (
            <StandCard key={r.id} release={r} pages={pages} docs={docs} isAdmin={isAdmin} onChange={replace} onRemove={remove} onEdit={() => setEditing(r)} onReload={reload} />
          ))}
        </div>
      )}

      {done.length > 0 && (
        <details class="stand-done">
          <summary>Bereits live geschaltet ({done.length})</summary>
          <div class="stand-list">
            {done.map((r) => (
              <StandCard key={r.id} release={r} pages={pages} docs={docs} isAdmin={isAdmin} onChange={replace} onRemove={remove} onEdit={() => setEditing(r)} onReload={reload} />
            ))}
          </div>
        </details>
      )}

      <details class="help-box">
        <summary>So funktioniert’s</summary>
        <ul>
          <li>Ein Stand enthält eigene Fassungen von Seiten und/oder „Termine & Spielzeit“ und „Menü & Fußzeile“. Alles andere bleibt, wie es ist.</li>
          <li>„Vorschau ansehen“ zeigt die ganze Website so, wie sie mit diesem Stand aussieht – nur für dich, bis du die Vorschau beendest.</li>
          <li>Zum geplanten Zeitpunkt schaltet die Website den Stand automatisch live (auf die Minute genau, spätestens nach etwa 15 Sekunden).</li>
          <li>Vor jedem Wechsel wird automatisch ein Stand „Zurück zu vorher“ angelegt. Damit lässt sich ein Wechsel mit einem Klick rückgängig machen.</li>
          <li>Ändert jemand eine Seite online, nachdem sie in den Stand übernommen wurde, erscheint ein Hinweis. Du kannst die Änderung dann neu übernehmen.</li>
        </ul>
      </details>

      <StandMeta
        release={editing === 'new' ? null : editing}
        open={editing !== null}
        onClose={() => setEditing(null)}
        onSaved={(r, created) => {
          replace(r);
          setEditing(null);
          if (created) requestAnimationFrame(() => document.getElementById(`stand-${r.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
        }}
      />
    </>
  );
}

/* ---------- Ein Stand ---------- */

type CardProps = {
  release: Release;
  pages: PageOption[];
  docs: DocOption[];
  isAdmin: boolean;
  onChange: (r: Release) => void;
  onRemove: (id: number) => void;
  onEdit: () => void;
  onReload: () => Promise<void>;
};

function StandCard({ release: r, pages, docs, isAdmin, onChange, onRemove, onEdit, onReload }: CardProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [when, setWhen] = useState(r.scheduledAt ? isoToLocal(r.scheduledAt) : '');
  const [pick, setPick] = useState('');
  const [from, setFrom] = useState<'live' | 'draft'>('live');
  const live = r.status === 'published';
  const empty = r.pages.length === 0 && r.docs.length === 0;
  const navLocked = r.docs.some((d) => d.key === 'navigation') && !isAdmin;
  const available = pages.filter((p) => !r.pages.some((x) => x.pageId === p.id));
  const picked = pages.find((p) => String(p.id) === pick);

  const run = async <T,>(key: string, fn: () => Promise<T>, ok?: (result: T) => void) => {
    setBusy(key);
    setErrors([]);
    try {
      const result = await fn();
      ok?.(result);
      return result;
    } catch (err) {
      if (err instanceof ApiError && err.errors.length) setErrors(err.errors);
      toast(errorMessage(err), 'error');
      return undefined;
    } finally {
      setBusy(null);
    }
  };

  const addPage = () =>
    picked &&
    run('add-page', () => api<{ release: Release }>('POST', `releases/${r.id}/pages`, { pageId: picked.id, from: picked.hasDraft ? from : 'live' }), (res) => {
      onChange(res.release);
      setPick('');
      toast(`„${picked.title}“ ist jetzt Teil des Stands.`);
    });

  const refreshPage = async (p: ReleasePage) => {
    const ok = await confirmDialog({
      title: 'Seite neu übernehmen?',
      message: <p>Die Fassung von „{p.title}“ in diesem Stand wird durch die aktuelle Online-Fassung ersetzt. Änderungen, die du im Stand an dieser Seite gemacht hast, gehen verloren.</p>,
      confirmLabel: 'Neu übernehmen',
      danger: true,
    });
    if (ok) await run(`page-${p.pageId}`, () => api<{ release: Release }>('POST', `releases/${r.id}/pages`, { pageId: p.pageId, from: 'live' }), (res) => onChange(res.release));
  };

  const removePage = async (p: ReleasePage) => {
    const ok = await confirmDialog({
      title: 'Seite aus dem Stand entfernen?',
      message: <p>Die vorbereitete Fassung von „{p.title}“ wird gelöscht. Die Seite online bleibt unverändert.</p>,
      confirmLabel: 'Entfernen',
      danger: true,
    });
    if (ok) await run(`page-${p.pageId}`, () => api<{ release: Release }>('DELETE', `releases/${r.id}/pages/${p.pageId}`), (res) => onChange(res.release));
  };

  const addDoc = (key: string) => run(`doc-${key}`, () => api<{ release: Release }>('POST', `releases/${r.id}/docs`, { key }), (res) => onChange(res.release));

  const refreshDoc = async (d: ReleaseDoc) => {
    const ok = await confirmDialog({
      title: `„${d.title}“ neu übernehmen?`,
      message: <p>Die Fassung in diesem Stand wird durch die aktuellen Einstellungen ersetzt. Änderungen, die du im Stand gemacht hast, gehen verloren.</p>,
      confirmLabel: 'Neu übernehmen',
      danger: true,
    });
    if (ok) await addDoc(d.key);
  };

  const removeDoc = async (d: ReleaseDoc) => {
    const ok = await confirmDialog({
      title: `„${d.title}“ aus dem Stand entfernen?`,
      message: <p>Die vorbereitete Fassung wird gelöscht. Die Einstellungen online bleiben unverändert.</p>,
      confirmLabel: 'Entfernen',
      danger: true,
    });
    if (ok) await run(`doc-${d.key}`, () => api<{ release: Release }>('DELETE', `releases/${r.id}/docs/${d.key}`), (res) => onChange(res.release));
  };

  const schedule = (clear = false) => {
    const iso = clear ? null : localToIso(when);
    if (!clear && !iso) {
      toast('Bitte wähle Datum und Uhrzeit.', 'error');
      return;
    }
    void run('schedule', () => api<{ release: Release }>('PUT', `releases/${r.id}`, { name: r.name, note: r.note, scheduledAt: iso }), (res) => {
      onChange(res.release);
      if (clear) setWhen('');
      toast(clear ? 'Zeitpunkt entfernt – der Stand geht nicht automatisch live.' : `Geplant: geht am ${longDate(res.release.scheduledAt!)} live.`);
    });
  };

  const check = () =>
    run('check', () => api<{ errors: FieldError[] }>('POST', `releases/${r.id}/check`), (res) => {
      setErrors(res.errors);
      if (!res.errors.length) toast('Alles in Ordnung – der Stand kann live gehen.');
    });

  const publish = async () => {
    const ok = await confirmDialog({
      title: 'Jetzt live schalten?',
      message: (
        <>
          <p>Alle Inhalte von „{r.name}“ gehen sofort online:</p>
          <ul>
            {r.pages.map((p) => (
              <li key={p.pageId}>Seite „{p.title}“</li>
            ))}
            {r.docs.map((d) => (
              <li key={d.key}>{d.title}</li>
            ))}
          </ul>
          <p>Der bisherige Stand wird automatisch als „Zurück zu vorher“ gesichert.</p>
        </>
      ),
      confirmLabel: 'Jetzt live schalten',
    });
    if (!ok) return;
    await run('publish', () => api<{ release: Release; undo: Release }>('POST', `releases/${r.id}/publish`), (res) => {
      onChange(res.release);
      onChange(res.undo);
      toast(`„${r.name}“ ist jetzt live.`);
    });
    // Andere Stände können betroffen sein (z. B. Hinweise auf geänderte Seiten)
    await onReload().catch(() => undefined);
  };

  const duplicate = () =>
    run('copy', () => api<{ release: Release }>('POST', 'releases', { copyFrom: r.id }), (res) => {
      onChange(res.release);
      toast('Kopie angelegt.');
      requestAnimationFrame(() => document.getElementById(`stand-${res.release.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    });

  const destroy = async () => {
    const ok = await confirmDialog({
      title: 'Stand löschen?',
      message: <p>„{r.name}“ und alle darin vorbereiteten Fassungen werden gelöscht. Die Website online bleibt unverändert.</p>,
      confirmLabel: 'Löschen',
      danger: true,
    });
    if (ok) await run('delete', () => api('DELETE', `releases/${r.id}`), () => onRemove(r.id));
  };

  /** Fehler auf die passende Bearbeitungsseite führen */
  const openError = (e: FieldError) => {
    const page = /^page:(\d+):/.exec(e.path);
    const doc = /^doc:(\w+):/.exec(e.path);
    if (page) window.location.href = `/admin/seiten/${page[1]}?stand=${r.id}`;
    else if (doc) window.location.href = `/admin/einstellungen/${doc[1]}?stand=${r.id}`;
  };

  const status = live ? (
    <span class="chip chip--ok">Live seit {formatDateTime(r.publishedAt!)}</span>
  ) : r.status === 'failed' ? (
    <span class="chip chip--danger">Wechsel fehlgeschlagen</span>
  ) : r.scheduledAt ? (
    <span class="chip chip--stand">
      <Icon name="clock" />
      Geplant: {longDate(r.scheduledAt)}
    </span>
  ) : (
    <span class="chip chip--muted">Kein Zeitpunkt</span>
  );

  return (
    <article class={`card stand${live ? ' is-live' : ''}`} id={`stand-${r.id}`} aria-labelledby={`stand-${r.id}-title`}>
      <header class="stand-head">
        <div>
          <h2 id={`stand-${r.id}-title`}>
            {r.name}
            {r.auto && <span class="tag">automatisch angelegt</span>}
          </h2>
          {r.note && <p class="stand-note">{r.note}</p>}
        </div>
        <div class="stand-status">{status}</div>
      </header>

      {r.status === 'failed' && r.error && (
        <div class="error-box" role="alert">
          <p>
            <Icon name="alert" />
            <strong>Der Stand konnte nicht live gehen.</strong> {r.error}
          </p>
          <p>Korrigiere die Angaben und plane den Stand neu oder schalte ihn von Hand live.</p>
        </div>
      )}
      {errors.length > 0 && <ErrorList message="Diese Angaben verhindern das Live-Schalten:" errors={errors} onPick={openError} />}

      <div class="stand-contents">
        <h3 class="stand-sub">Inhalt</h3>
        {empty && <p class="hint">Noch leer. Füge unten Seiten oder Einstellungen hinzu.</p>}
        <ul class="stand-items">
          {r.pages.map((p) => (
            <li key={p.pageId} class="stand-item">
              <Icon name="layout" />
              <span class="stand-item-main">
                <strong>{p.title}</strong> <code>/{p.slug}</code>
                {p.hidden && <span class="stand-item-note">Die Seite ist derzeit versteckt und geht mit dem Stand online.</span>}
                {p.outdated && !live && (
                  <span class="stand-item-warn">
                    <Icon name="alert" />
                    Wurde online geändert, nachdem sie in den Stand übernommen wurde.
                    <button type="button" class="link-button" onClick={() => void refreshPage(p)}>
                      Neu übernehmen
                    </button>
                  </span>
                )}
              </span>
              {!live && (
                <span class="stand-item-actions">
                  <a class="btn btn--small" href={`/admin/seiten/${p.pageId}?stand=${r.id}`}>
                    <Icon name="edit" />
                    Bearbeiten
                  </a>
                  <button
                    type="button"
                    class="btn btn--small btn--icon btn--ghost"
                    aria-label={`„${p.title}“ aus dem Stand entfernen`}
                    title="Aus dem Stand entfernen"
                    disabled={busy !== null}
                    onClick={() => void removePage(p)}
                  >
                    <Icon name="trash" />
                  </button>
                </span>
              )}
            </li>
          ))}
          {r.docs.map((d) => {
            const allowed = docs.find((x) => x.key === d.key)?.allowed ?? false;
            return (
              <li key={d.key} class="stand-item">
                <Icon name={d.key === 'season' ? 'calendar' : 'menu'} />
                <span class="stand-item-main">
                  <strong>{d.title}</strong>
                  {d.outdated && !live && (
                    <span class="stand-item-warn">
                      <Icon name="alert" />
                      Wurde online geändert, nachdem sie in den Stand übernommen wurde.
                      {allowed && (
                        <button type="button" class="link-button" onClick={() => void refreshDoc(d)}>
                          Neu übernehmen
                        </button>
                      )}
                    </span>
                  )}
                </span>
                {!live && allowed && (
                  <span class="stand-item-actions">
                    <a class="btn btn--small" href={`/admin/einstellungen/${d.key}?stand=${r.id}`}>
                      <Icon name="edit" />
                      Bearbeiten
                    </a>
                    <button
                      type="button"
                      class="btn btn--small btn--icon btn--ghost"
                      aria-label={`„${d.title}“ aus dem Stand entfernen`}
                      title="Aus dem Stand entfernen"
                      disabled={busy !== null}
                      onClick={() => void removeDoc(d)}
                    >
                      <Icon name="trash" />
                    </button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>

        {!live && (
          <div class="stand-add">
            <div class="stand-add-row">
              <label class="sr-only" for={`stand-${r.id}-page`}>
                Seite hinzufügen
              </label>
              <select id={`stand-${r.id}-page`} value={pick} onChange={(e) => setPick(e.currentTarget.value)}>
                <option value="">Seite hinzufügen …</option>
                {available.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.title} (/{p.slug}){p.hidden ? ' – versteckt' : ''}
                  </option>
                ))}
              </select>
              {picked?.hasDraft && (
                <>
                  <label class="sr-only" for={`stand-${r.id}-from`}>
                    Ausgangsfassung
                  </label>
                  <select id={`stand-${r.id}-from`} value={from} onChange={(e) => setFrom(e.currentTarget.value as 'live' | 'draft')}>
                    <option value="live">ausgehend von der Online-Fassung</option>
                    <option value="draft">ausgehend vom unveröffentlichten Entwurf</option>
                  </select>
                </>
              )}
              <button type="button" class="btn btn--small" disabled={!picked || busy !== null} onClick={() => void addPage()}>
                {busy === 'add-page' ? <Spinner /> : <Icon name="plus" />}
                Hinzufügen
              </button>
            </div>
            <div class="stand-add-row">
              {docs
                .filter((d) => d.allowed && !r.docs.some((x) => x.key === d.key))
                .map((d) => (
                  <button key={d.key} type="button" class="btn btn--small btn--ghost" disabled={busy !== null} onClick={() => void addDoc(d.key)}>
                    {busy === `doc-${d.key}` ? <Spinner /> : <Icon name="plus" />}
                    {d.title}
                  </button>
                ))}
            </div>
          </div>
        )}
      </div>

      {!live && (
        <div class="stand-schedule">
          <h3 class="stand-sub">
            <label for={`stand-${r.id}-when`}>Automatisch live schalten am</label>
          </h3>
          <div class="stand-add-row">
            <input id={`stand-${r.id}-when`} type="datetime-local" value={when} onInput={(e) => setWhen(e.currentTarget.value)} />
            <button type="button" class="btn btn--small btn--primary" disabled={!when || empty || navLocked || busy !== null} onClick={() => schedule()}>
              {busy === 'schedule' ? <Spinner /> : <Icon name="clock" />}
              {r.scheduledAt ? 'Zeitpunkt ändern' : 'Zeitpunkt festlegen'}
            </button>
            {r.scheduledAt && (
              <button type="button" class="btn btn--small btn--ghost" disabled={busy !== null} onClick={() => schedule(true)}>
                Zeitpunkt entfernen
              </button>
            )}
          </div>
          <p class="field-help">Deutsche Zeit. Beim Festlegen wird geprüft, ob alle Angaben vollständig sind.</p>
        </div>
      )}

      <footer class="stand-actions">
        {!live && (
          <>
            <a class={`btn btn--small${empty ? ' is-disabled' : ''}`} href={`/admin/staende/${r.id}/ansehen`} target="_blank" rel="noopener" aria-disabled={empty ? 'true' : undefined}>
              <Icon name="eye" />
              Vorschau ansehen
            </a>
            <button type="button" class="btn btn--small btn--ghost" disabled={empty || busy !== null} onClick={() => void check()}>
              {busy === 'check' ? <Spinner /> : <Icon name="check" />}
              Prüfen
            </button>
            <button type="button" class="btn btn--small btn--ghost" disabled={busy !== null} onClick={onEdit}>
              <Icon name="settings" />
              Name & Notiz
            </button>
          </>
        )}
        <button type="button" class="btn btn--small btn--ghost" disabled={busy !== null} onClick={() => void duplicate()}>
          {busy === 'copy' ? <Spinner /> : <Icon name="copy" />}
          Kopie anlegen
        </button>
        <button type="button" class="btn btn--small btn--danger-ghost" disabled={busy !== null} onClick={() => void destroy()}>
          <Icon name="trash" />
          Löschen
        </button>
        {!live && (
          <button type="button" class="btn btn--small btn--primary stand-go" disabled={empty || navLocked || busy !== null} onClick={() => void publish()}>
            {busy === 'publish' ? <Spinner /> : <Icon name="upload" />}
            Jetzt live schalten
          </button>
        )}
      </footer>
      {navLocked && !live && <p class="hint">Dieser Stand enthält „Menü & Fußzeile“ – live schalten oder planen können nur Administratoren.</p>}
    </article>
  );
}

/* ---------- Name und Notiz ---------- */

function StandMeta({ release, open, onClose, onSaved }: { release: Release | null; open: boolean; onClose: () => void; onSaved: (r: Release, created: boolean) => void }) {
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastOpen, setLastOpen] = useState(false);
  // Beim Öffnen mit den aktuellen Werten füllen
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setName(release?.name ?? '');
      setNote(release?.note ?? '');
    }
  }

  const save = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = release
        ? await api<{ release: Release }>('PUT', `releases/${release.id}`, { name, note, scheduledAt: release.scheduledAt })
        : await api<{ release: Release }>('POST', 'releases', { name, note });
      onSaved(r.release, !release);
      toast(release ? 'Gespeichert.' : 'Stand angelegt. Füge jetzt Seiten oder Einstellungen hinzu.');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={release ? 'Name & Notiz' : 'Neuer Stand'}
      size="s"
      footer={
        <div class="modal-actions">
          <button type="button" class="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" form="stand-meta" class="btn btn--primary" disabled={busy || !name.trim()}>
            {busy && <Spinner />}
            {release ? 'Speichern' : 'Anlegen'}
          </button>
        </div>
      }
    >
      <form id="stand-meta" class="fields" onSubmit={save}>
        <div class="field">
          <label class="field-label" for="sm-name">
            Name
          </label>
          <span class="field-help" id="sm-name-help">
            z. B. „Danke nach der Dernière“ oder „Spielzeit 2028 – Vorverkauf“
          </span>
          <input id="sm-name" type="text" required maxLength={80} autofocus value={name} aria-describedby="sm-name-help" onInput={(e) => setName(e.currentTarget.value)} />
        </div>
        <div class="field">
          <label class="field-label" for="sm-note">
            Notiz (optional)
          </label>
          <input id="sm-note" type="text" maxLength={80} value={note} onInput={(e) => setNote(e.currentTarget.value)} />
        </div>
      </form>
    </Modal>
  );
}
