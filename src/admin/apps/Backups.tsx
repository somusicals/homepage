/** Sicherung: erstellen, herunterladen, hochladen, wiederherstellen; Zeitplan und externer Speicher (nur Administratoren) */
import { useEffect, useRef, useState } from 'preact/hooks';
import { docMeta } from '../../lib/docs';
import type { Obj } from '../../lib/fields';
import { api, ApiError, errorMap, errorMessage, type FieldError } from '../api';
import { Fields } from '../fields';
import { confirmDialog, ErrorList, formatBytes, formatDateTime, Icon, Modal, PageHead, Spinner, toast, useLeaveGuard } from '../ui';

type Kind = 'manual' | 'scheduled' | 'safety';
type Item = {
  id: string;
  kind: Kind;
  createdAt: string;
  size: number;
  note: string;
  by: string;
  source: 'local' | 'upload' | 'external';
  external?: { state: 'pending' | 'ok' | 'error'; at?: string; error?: string };
  local: boolean;
  remote: boolean;
  job?: string;
};
type ListState = {
  items: Item[];
  external: boolean;
  externalError?: string;
  running: string | null;
  lastRun: { at: string; ok: boolean; message: string } | null;
  fetchErrors?: Record<string, string>;
  keySource: 'env' | 'file';
};
type Props = { settings: Obj; updatedAt: string | null; list: ListState };

const kindLabel: Record<Kind, string> = { manual: 'Manuell', scheduled: 'Automatisch', safety: 'Vor Wiederherstellung' };

export default function Backups({ settings: initialSettings, list: initialList }: Props) {
  const [list, setList] = useState<ListState>(initialList);
  const [creating, setCreating] = useState(false);
  const [restoring, setRestoring] = useState<Item | null>(null);
  const [showKey, setShowKey] = useState(false);

  const refresh = async () => {
    try {
      const r = await api<ListState>('GET', 'backups');
      setList(r);
      for (const [id, message] of Object.entries(r.fetchErrors ?? {})) toast(`Sicherung ${id} konnte nicht geholt werden: ${message}`, 'error');
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  // Solange etwas im Hintergrund läuft, die Liste regelmäßig aktualisieren
  const busy = list.running !== null || list.items.some((i) => i.job || i.external?.state === 'pending');
  useEffect(() => {
    if (!busy) return;
    const t = window.setInterval(() => void refresh(), 3000);
    return () => window.clearInterval(t);
  }, [busy]);

  const create = async () => {
    setCreating(true);
    try {
      const r = await api<{ message: string }>('POST', 'backups', { note: '' });
      toast(r.message);
      await refresh();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setCreating(false);
    }
  };

  const remove = async (item: Item) => {
    let alsoExternal = !item.local;
    const ok = await confirmDialog({
      title: 'Sicherung löschen?',
      message: (
        <>
          <p>Sicherung vom {formatDateTime(item.createdAt)} wird gelöscht.</p>
          {item.local && item.remote && (
            <label class="check">
              <input type="checkbox" onChange={(e) => (alsoExternal = e.currentTarget.checked)} />
              <span>Auch im externen Speicher löschen</span>
            </label>
          )}
          {!item.local && <p>Sie liegt nur im externen Speicher und wird dort gelöscht.</p>}
        </>
      ),
      confirmLabel: 'Löschen',
      danger: true,
    });
    if (!ok) return;
    try {
      await api('DELETE', `backups/${item.id}${alsoExternal ? '?extern=1' : ''}`);
      toast('Sicherung gelöscht.');
      await refresh();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const transfer = async (item: Item, action: 'fetch' | 'push') => {
    try {
      const r = await api<{ message: string }>('POST', `backups/${item.id}/${action}`);
      toast(r.message);
      await refresh();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  return (
    <>
      <PageHead
        title="Sicherung"
        intro={
          <>
            Eine Sicherung enthält alles, was im Pflege-Portal entsteht: Seiten, Beiträge, Einstellungen, Zugänge und die Mediathek. Sie ist verschlüsselt und lässt sich nur mit dem{' '}
            <a href="#schluessel">Schlüssel dieser Installation</a> öffnen.
          </>
        }
        actions={
          <button type="button" class="btn btn--primary" onClick={() => void create()} disabled={creating || list.running !== null}>
            {creating ? <Spinner /> : <Icon name="database" />}
            Jetzt sichern
          </button>
        }
      />

      {list.running && (
        <p class="notice-box notice-box--info" role="status">
          <span>
            <Spinner /> {list.running} …
          </span>
        </p>
      )}
      {list.lastRun && !list.lastRun.ok && (
        <div class="notice-box">
          <Icon name="alert" />
          <p>
            Die letzte automatische Sicherung ({formatDateTime(list.lastRun.at)}) ist fehlgeschlagen: {list.lastRun.message}
          </p>
        </div>
      )}
      {list.externalError && (
        <div class="notice-box">
          <Icon name="alert" />
          <p>Der externe Speicher ist nicht erreichbar: {list.externalError}</p>
        </div>
      )}

      <section class="card" aria-labelledby="backup-list-title">
        <h2 id="backup-list-title">Vorhandene Sicherungen</h2>
        {list.items.length === 0 ? (
          <p class="hint">Noch keine Sicherung vorhanden.</p>
        ) : (
          <div class="table-wrap">
            <table class="table table--stack">
              <thead>
                <tr>
                  <th scope="col">Zeitpunkt</th>
                  <th scope="col">Art</th>
                  <th scope="col">Größe</th>
                  <th scope="col">Gespeichert</th>
                  <th scope="col">
                    <span class="sr-only">Aktionen</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((item) => (
                  <tr key={item.id}>
                    <th scope="row">
                      <span class="nowrap">{formatDateTime(item.createdAt)}</span>
                      {(item.note || item.by || item.source === 'upload') && (
                        <span class="cell-sub">{[item.note, item.by && `von ${item.by}`, item.source === 'upload' && 'hochgeladen'].filter(Boolean).join(' · ')}</span>
                      )}
                    </th>
                    <td data-label="Art">{kindLabel[item.kind]}</td>
                    <td data-label="Größe">{formatBytes(item.size)}</td>
                    <td data-label="Gespeichert">
                      <span class="chip-row">
                        {item.local && <span class="chip chip--ok">Server</span>}
                        {item.remote && <span class="chip chip--ok">Extern</span>}
                        {!item.remote && item.external?.state === 'error' && (
                          <span class="chip chip--warn" title={item.external.error}>
                            Extern fehlgeschlagen
                          </span>
                        )}
                        {item.job && (
                          <span class="chip chip--muted">
                            <Spinner /> {item.job}
                          </span>
                        )}
                      </span>
                      {!item.remote && item.external?.state === 'error' && <span class="cell-sub">{item.external.error}</span>}
                    </td>
                    <td class="cell-actions">
                      {item.local ? (
                        <>
                          <a class="btn btn--small" href={`/api/admin/backups/${item.id}/download`} download>
                            <Icon name="download" />
                            Herunterladen
                          </a>
                          <button type="button" class="btn btn--small btn--ghost" onClick={() => setRestoring(item)} disabled={list.running !== null}>
                            <Icon name="undo" />
                            Wiederherstellen
                          </button>
                          {list.external && !item.remote && item.external?.state === 'error' && (
                            <button type="button" class="btn btn--small btn--ghost" onClick={() => void transfer(item, 'push')} disabled={Boolean(item.job)}>
                              <Icon name="upload" />
                              Erneut extern speichern
                            </button>
                          )}
                        </>
                      ) : (
                        <button type="button" class="btn btn--small" onClick={() => void transfer(item, 'fetch')} disabled={Boolean(item.job)}>
                          <Icon name="download" />
                          Auf den Server holen
                        </button>
                      )}
                      <button
                        type="button"
                        class="btn btn--small btn--ghost btn--danger-ghost"
                        onClick={() => void remove(item)}
                        disabled={Boolean(item.job)}
                        aria-label={`Sicherung vom ${formatDateTime(item.createdAt)} löschen`}
                      >
                        <Icon name="trash" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <UploadCard onDone={() => void refresh()} />
      <SettingsCard initial={initialSettings} onSaved={() => void refresh()} />
      <KeyCard source={list.keySource} onShow={() => setShowKey(true)} />

      <RestoreDialog item={restoring} onClose={() => setRestoring(null)} />
      <KeyDialog open={showKey} onClose={() => setShowKey(false)} />
    </>
  );
}

/* ---------- Hochladen ---------- */

function UploadCard({ onDone }: { onDone: () => void }) {
  const [progress, setProgress] = useState<number | null>(null);
  const cancelled = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  const upload = async (file: File) => {
    cancelled.current = false;
    setProgress(0);
    let key = '';
    try {
      const start = await api<{ upload: string; chunk: number }>('POST', 'backups/uploads', { size: file.size });
      key = start.upload;
      let offset = 0;
      while (offset < file.size) {
        if (cancelled.current) throw new Error('Hochladen abgebrochen.');
        const res = await fetch(`/api/admin/backups/uploads/${key}?offset=${offset}`, {
          method: 'PUT',
          credentials: 'same-origin',
          headers: { Accept: 'application/json', 'Content-Type': 'application/octet-stream' },
          body: file.slice(offset, offset + start.chunk),
        });
        const data = (await res.json().catch(() => ({ ok: false, message: `Fehler ${res.status}` }))) as { ok?: boolean; message?: string; received?: number };
        if (!res.ok || data.ok === false) throw new Error(data.message ?? `Fehler ${res.status}`);
        offset = Number(data.received);
        setProgress(offset / file.size);
      }
      const r = await api<{ message: string }>('POST', `backups/uploads/${key}/finish`);
      key = '';
      toast(r.message);
      onDone();
    } catch (err) {
      toast(errorMessage(err), 'error');
      if (key) void api('DELETE', `backups/uploads/${key}`).catch(() => undefined);
    } finally {
      setProgress(null);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <section class="card" aria-labelledby="backup-upload-title">
      <h2 id="backup-upload-title">Sicherung hochladen</h2>
      <p class="hint">Eine heruntergeladene Sicherungsdatei (.hpbak) wieder auf den Server laden – danach erscheint sie oben in der Liste und kann wiederhergestellt werden.</p>
      {progress === null ? (
        <label class="btn upload-button">
          <Icon name="upload" />
          Datei auswählen …
          <input
            ref={input}
            type="file"
            accept=".hpbak,application/octet-stream"
            class="sr-only"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              if (file) void upload(file);
            }}
          />
        </label>
      ) : (
        <div class="upload-progress">
          <progress max={1} value={progress} aria-label="Fortschritt beim Hochladen" />
          <span>{Math.round(progress * 100)} %</span>
          <button type="button" class="btn btn--small" onClick={() => (cancelled.current = true)}>
            Abbrechen
          </button>
        </div>
      )}
    </section>
  );
}

/* ---------- Einstellungen ---------- */

function SettingsCard({ initial, onSaved }: { initial: Obj; onSaved: () => void }) {
  const fields = docMeta.backup.fields;
  const [value, setValue] = useState<Obj>(initial);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const dirty = JSON.stringify(value) !== saved;
  useLeaveGuard(dirty);
  const external = (value.external ?? {}) as Obj;

  const save = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    setErrors([]);
    try {
      const r = await api<{ value: Obj }>('PUT', 'docs/backup', { value });
      setValue(r.value);
      setSaved(JSON.stringify(r.value));
      toast('Einstellungen gespeichert.');
      onSaved();
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.errors);
      toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setTesting(true);
    try {
      const r = await api<{ message: string }>('POST', 'backups/test', { value });
      toast(r.message);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setTesting(false);
    }
  };

  return (
    <form class="card" onSubmit={save} aria-labelledby="backup-settings-title">
      <h2 id="backup-settings-title">Einstellungen</h2>
      {errors.length > 0 && <ErrorList message="Bitte prüfe die markierten Angaben." errors={errors} />}
      <Fields fields={fields} value={value} onChange={setValue} errors={errorMap(errors)} idBase="backup" />
      <div class="save-bar save-bar--inline">
        {Boolean(external.enabled) && (
          <button type="button" class="btn" disabled={testing || busy} onClick={() => void test()}>
            {testing ? <Spinner /> : <Icon name="check" />}
            Verbindung testen
          </button>
        )}
        <span class="save-bar-state" role="status">
          {dirty ? 'Ungespeicherte Änderungen' : ''}
        </span>
        <button type="submit" class="btn btn--primary" disabled={busy}>
          {busy && <Spinner />}
          Speichern
        </button>
      </div>
    </form>
  );
}

/* ---------- Schlüssel ---------- */

function KeyCard({ source, onShow }: { source: 'env' | 'file'; onShow: () => void }) {
  return (
    <section class="card" id="schluessel" aria-labelledby="backup-key-title">
      <h2 id="backup-key-title">Wiederherstellungsschlüssel</h2>
      <p>
        Die Sicherungen sind mit dem Schlüssel dieser Installation verschlüsselt. Geht der Server samt Daten verloren, braucht ihr diesen Schlüssel, um eine Sicherung auf einem
        neuen Server zu öffnen: Dort wird er beim Start als <code>APP_SECRET</code> eingetragen.
      </p>
      <p>
        <strong>Bewahrt ihn getrennt von den Sicherungen auf</strong>, z. B. im Passwort-Manager des Vorstands – nicht im selben Speicher wie die Sicherungen.
        {source === 'env' && ' Auf diesem Server ist er als APP_SECRET in der Konfiguration hinterlegt.'}
      </p>
      <button type="button" class="btn" onClick={onShow}>
        <Icon name="key" />
        Schlüssel anzeigen
      </button>
    </section>
  );
}

function KeyDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setPassword('');
      setError('');
      setKey('');
    }
  }, [open]);

  const reveal = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api<{ key: string }>('POST', 'backups/key', { password });
      setKey(r.key);
    } catch (err) {
      setError(err instanceof ApiError && err.errors.length ? 'Das Passwort ist nicht korrekt.' : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Wiederherstellungsschlüssel" size="m">
      {key ? (
        <>
          <p>Diesen Schlüssel sicher aufbewahren und niemandem schicken, der keinen Zugriff auf die Sicherungen haben soll:</p>
          <div class="copy-row">
            <input type="text" readOnly value={key} aria-label="Wiederherstellungsschlüssel" class="mono" onFocus={(e) => e.currentTarget.select()} />
            <button
              type="button"
              class="btn"
              onClick={() =>
                void navigator.clipboard
                  .writeText(key)
                  .then(() => toast('Kopiert.'))
                  .catch(() => toast('Kopieren nicht möglich – bitte markieren und kopieren.', 'error'))
              }
            >
              <Icon name="copy" />
              Kopieren
            </button>
          </div>
          <p class="hint">
            Auf einem neuen Server: in der Datei <code>.env</code> <code>APP_SECRET=</code> gefolgt von diesem Schlüssel eintragen, Container starten, Sicherung hochladen und wiederherstellen.
          </p>
        </>
      ) : (
        <form class="fields" onSubmit={reveal}>
          <p>Zur Sicherheit bitte dein Passwort eingeben.</p>
          <div class="field">
            <label class="field-label" for="key-password">
              Dein Passwort
            </label>
            <input
              id="key-password"
              type="password"
              autocomplete="current-password"
              required
              value={password}
              aria-invalid={error ? 'true' : undefined}
              aria-describedby={error ? 'key-password-error' : undefined}
              onInput={(e) => setPassword(e.currentTarget.value)}
            />
            {error && (
              <p class="field-error" id="key-password-error">
                {error}
              </p>
            )}
          </div>
          <div class="modal-actions">
            <button type="button" class="btn" onClick={onClose}>
              Abbrechen
            </button>
            <button type="submit" class="btn btn--primary" disabled={busy}>
              {busy && <Spinner />}
              Anzeigen
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/* ---------- Wiederherstellen ---------- */

function RestoreDialog({ item, onClose }: { item: Item | null; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    setPassword('');
    setConfirmed(false);
    setErrors([]);
    setDone(null);
  }, [item?.id]);

  const restore = async (e: Event) => {
    e.preventDefault();
    if (!item) return;
    setBusy(true);
    setErrors([]);
    try {
      const r = await api<{ message: string; safetyId: string }>('POST', `backups/${item.id}/restore`, { password, confirm: confirmed });
      setDone(r.message);
    } catch (err) {
      if (err instanceof ApiError && err.errors.length) setErrors(err.errors);
      else toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const err = errorMap(errors);
  return (
    <Modal open={item !== null} onClose={() => (done ? location.reload() : onClose())} title="Sicherung wiederherstellen" size="m" dismiss={busy || done ? 'closerequest' : 'any'}>
      {item &&
        (done ? (
          <>
            <p>
              <Icon name="check" /> {done} Die Website zeigt jetzt den Stand vom {formatDateTime(item.createdAt)}.
            </p>
            <p class="hint">Der vorherige Stand liegt als Sicherung „Vor Wiederherstellung“ in der Liste. Eventuell musst du dich neu anmelden.</p>
            <div class="modal-actions">
              <button type="button" class="btn btn--primary" onClick={() => location.reload()}>
                Seite neu laden
              </button>
            </div>
          </>
        ) : (
          <form class="fields" onSubmit={restore}>
            <div class="notice-box">
              <Icon name="alert" />
              <div class="notice-box-text">
                <p>
                  Alle Inhalte werden auf den Stand vom <strong>{formatDateTime(item.createdAt)}</strong> zurückgesetzt: Seiten, Beiträge, Einstellungen, Zugänge und
                  Mediathek. Was danach geändert wurde, geht verloren.
                </p>
                <p>Vorher wird automatisch eine Sicherheitskopie des aktuellen Stands angelegt. Während der Wiederherstellung ist die Website für einige Sekunden nicht erreichbar.</p>
              </div>
            </div>
            <label class="check">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.currentTarget.checked)} required />
              <span>Ich möchte den aktuellen Stand durch diese Sicherung ersetzen.</span>
            </label>
            {err.get('confirm') && <p class="field-error">Bitte bestätigen.</p>}
            <div class="field">
              <label class="field-label" for="restore-password">
                Dein Passwort
              </label>
              <input
                id="restore-password"
                type="password"
                autocomplete="current-password"
                required
                value={password}
                aria-invalid={err.get('password') ? 'true' : undefined}
                aria-describedby={err.get('password') ? 'restore-password-error' : undefined}
                onInput={(e) => setPassword(e.currentTarget.value)}
              />
              {err.get('password') && (
                <p class="field-error" id="restore-password-error">
                  Das Passwort ist nicht korrekt.
                </p>
              )}
            </div>
            <div class="modal-actions">
              <button type="button" class="btn" onClick={onClose} disabled={busy}>
                Abbrechen
              </button>
              <button type="submit" class="btn btn--primary btn--danger" disabled={busy || !confirmed}>
                {busy && <Spinner />}
                {busy ? 'Wird wiederhergestellt …' : 'Wiederherstellen'}
              </button>
            </div>
          </form>
        ))}
    </Modal>
  );
}
