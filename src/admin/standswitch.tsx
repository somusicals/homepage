/**
 * Auswahl der Fassung im Seiten-Editor und bei „Spielzeit & Termine“ / „Menü & Fußzeile“:
 * aktuelle Fassung oder einer der geplanten Stände. Ist das Gewünschte noch nicht im Stand,
 * wird es nach Rückfrage übernommen; auch ein neuer Stand lässt sich direkt anlegen.
 */
import { useState } from 'preact/hooks';
import { api, errorMessage } from './api';
import { confirmDialog, formatDateTime, Icon, Modal, Spinner, toast } from './ui';

export type StandOption = { id: number; name: string; scheduledAt: string | null; status: 'draft' | 'failed'; included: boolean };

type Target = { kind: 'page'; pageId: number; title: string; hasDraft: boolean } | { kind: 'doc'; key: string; title: string };

type Props = {
  /** Aktuell bearbeiteter Stand (null = aktuelle Fassung) */
  current: number | null;
  stands: StandOption[];
  /** Adresse des Editors ohne ?stand= */
  baseUrl: string;
  target: Target;
  /** Vor dem Wechsel aufrufen (z. B. ungespeicherte Änderungen sichern); false = nicht wechseln */
  beforeLeave?: () => Promise<boolean>;
};

const describe = (s: StandOption) =>
  `${s.status === 'failed' ? 'fehlgeschlagen' : s.scheduledAt ? `geplant: ${formatDateTime(s.scheduledAt)}` : 'nicht geplant'}${s.included ? '' : ' – noch nicht enthalten'}`;

export function StandSwitch({ current, stands, baseUrl, target, beforeLeave }: Props) {
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  // Ein kontrolliertes <select> springt nach „Abbrechen“ wieder auf die aktuelle Fassung
  const [, refresh] = useState(0);

  const go = async (url: string) => {
    if (beforeLeave && !(await beforeLeave())) return;
    window.location.href = url;
  };

  const include = async (standId: number) => {
    if (target.kind === 'page') await api('POST', `releases/${standId}/pages`, { pageId: target.pageId, from: target.hasDraft ? 'draft' : 'live' });
    else await api('POST', `releases/${standId}/docs`, { key: target.key });
  };

  const what = target.kind === 'page' ? `die Seite „${target.title}“` : `„${target.title}“`;
  const source = target.kind === 'page' && target.hasDraft ? 'mit deinem aktuellen Entwurf' : 'in der Fassung, die gerade online ist';

  const choose = async (value: string) => {
    refresh((n) => n + 1);
    if (value === 'new') {
      setName('');
      setCreating(true);
      return;
    }
    if (value === 'live') return go(baseUrl);
    const stand = stands.find((s) => String(s.id) === value);
    if (!stand) return;
    if (!stand.included) {
      const ok = await confirmDialog({
        title: `In den Stand „${stand.name}“ übernehmen?`,
        message: (
          <p>
            Der Stand enthält {what} noch nicht. Sie wird {source} hineinkopiert – danach bearbeitest du die Fassung des Stands. Online ändert sich nichts.
          </p>
        ),
        confirmLabel: 'Übernehmen',
      });
      if (!ok) return;
      setBusy(true);
      try {
        await include(stand.id);
      } catch (err) {
        toast(errorMessage(err), 'error');
        setBusy(false);
        return;
      }
    }
    await go(`${baseUrl}?stand=${stand.id}`);
    setBusy(false);
  };

  const create = async (e: Event) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const r = await api<{ release: { id: number } }>('POST', 'releases', { name: name.trim() });
      await include(r.release.id);
      setCreating(false);
      await go(`${baseUrl}?stand=${r.release.id}`);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="stand-switch">
      <label class="stand-switch-label" for="stand-switch">
        <Icon name="layers" />
        <span>Fassung</span>
      </label>
      <select id="stand-switch" value={current === null ? 'live' : String(current)} disabled={busy} onChange={(e) => void choose(e.currentTarget.value)}>
        <option value="live">{target.kind === 'page' ? 'Aktuell (online & Entwurf)' : 'Aktuell online'}</option>
        {stands.length > 0 && (
          <optgroup label="Geplante Stände">
            {stands.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {`${s.name} (${describe(s)})`}
              </option>
            ))}
          </optgroup>
        )}
        <option value="new">+ Neuer geplanter Stand …</option>
      </select>
      {busy && <Spinner />}
      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="Neuer geplanter Stand"
        footer={
          <>
            <button type="button" class="btn btn--ghost" onClick={() => setCreating(false)}>
              Abbrechen
            </button>
            <button type="submit" form="stand-new-form" class="btn btn--primary" disabled={busy || !name.trim()}>
              {busy ? <Spinner /> : <Icon name="plus" />}
              Anlegen
            </button>
          </>
        }
      >
        <form id="stand-new-form" class="fields" onSubmit={create}>
          <p>
            Der neue Stand enthält zunächst {what} – {source}. Weitere Seiten, die Spielzeit und das Menü kannst du später unter „Geplante Stände“ hinzufügen und dort den
            Zeitpunkt festlegen.
          </p>
          <div class="field">
            <label class="field-label" for="stand-new-name">
              Name
            </label>
            <input id="stand-new-name" type="text" value={name} maxLength={80} placeholder="z. B. Spielzeit 2028" onInput={(e) => setName(e.currentTarget.value)} autoFocus />
          </div>
        </form>
      </Modal>
    </div>
  );
}
