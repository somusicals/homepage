/** Benutzer: einladen, Rolle ändern, sperren, löschen (nur für Administratoren) */
import { useState } from 'preact/hooks';
import type { Role, User } from '../../lib/types';
import { api, ApiError, errorMap, errorMessage } from '../api';
import { confirmDialog, formatDateTime, Icon, Modal, PageHead, Spinner, toast } from '../ui';

type Row = User & { pending: boolean };
type Invite = { link: string; mailed: boolean; mailError?: string };

const roleLabel: Record<Role, string> = { admin: 'Administrator', editor: 'Redaktion' };

export default function Users({ users: initial, me }: { users: Row[]; me: number }) {
  const [users, setUsers] = useState(initial);
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const [invite, setInvite] = useState<{ user: Row; invite: Invite } | null>(null);

  const replace = (u: Row) => setUsers((list) => (list.some((x) => x.id === u.id) ? list.map((x) => (x.id === u.id ? u : x)) : [...list, u]));

  const remove = async (u: Row) => {
    const ok = await confirmDialog({ title: 'Zugang löschen?', message: <p>{u.name} ({u.email}) kann sich danach nicht mehr anmelden.</p>, confirmLabel: 'Löschen', danger: true });
    if (!ok) return;
    try {
      await api('DELETE', `users/${u.id}`);
      setUsers(users.filter((x) => x.id !== u.id));
      toast('Zugang gelöscht.');
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const reinvite = async (u: Row) => {
    try {
      const r = await api<{ invite: Invite }>('POST', `users/${u.id}/invite`);
      setInvite({ user: u, invite: r.invite });
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  return (
    <>
      <PageHead
        title="Benutzer"
        intro={
          <>
            <strong>Redaktion</strong> pflegt Seiten, Beiträge, Termine, Galerie und Mediathek. <strong>Administratoren</strong> dürfen zusätzlich Design, Menü, Vereinsdaten,
            Kontaktformular, E-Mail-Versand und Benutzer ändern.
          </>
        }
        actions={
          <button type="button" class="btn btn--primary" onClick={() => setEditing('new')}>
            <Icon name="plus" />
            Person einladen
          </button>
        }
      />
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Rolle</th>
              <th scope="col">Status</th>
              <th scope="col">Zuletzt angemeldet</th>
              <th scope="col">
                <span class="sr-only">Aktionen</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <th scope="row">
                  {u.name}
                  {u.id === me && <span class="tag">Du</span>}
                  <span class="cell-sub">{u.email}</span>
                </th>
                <td>{roleLabel[u.role]}</td>
                <td>
                  {u.disabled ? (
                    <span class="chip chip--muted">Gesperrt</span>
                  ) : u.pending ? (
                    <span class="chip chip--warn">Einladung offen</span>
                  ) : (
                    <span class="chip chip--ok">Aktiv</span>
                  )}
                </td>
                <td>{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : '–'}</td>
                <td class="cell-actions">
                  <button type="button" class="btn btn--small" onClick={() => setEditing(u)}>
                    <Icon name="edit" />
                    Bearbeiten
                  </button>
                  {u.id !== me && (
                    <button type="button" class="btn btn--small btn--ghost" onClick={() => void reinvite(u)} title="Neuen Link zum Festlegen des Passworts erstellen">
                      <Icon name="key" />
                      {u.pending ? 'Einladung erneut' : 'Passwort-Link'}
                    </button>
                  )}
                  {u.id !== me && (
                    <button type="button" class="btn btn--small btn--ghost btn--danger-ghost" onClick={() => void remove(u)} aria-label={`${u.name} löschen`}>
                      <Icon name="trash" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <UserDialog
        target={editing}
        me={me}
        onClose={() => setEditing(null)}
        onSaved={(u, inv) => {
          replace(u);
          setEditing(null);
          if (inv) setInvite({ user: u, invite: inv });
          else toast('Gespeichert.');
        }}
      />

      <Modal open={invite !== null} onClose={() => setInvite(null)} title="Link zum Festlegen des Passworts" size="m">
        {invite && (
          <>
            {invite.invite.mailed ? (
              <p>
                Wir haben {invite.user.name} eine E-Mail an <strong>{invite.user.email}</strong> geschickt. Der Link ist 7 Tage gültig.
              </p>
            ) : (
              <p>
                {invite.invite.mailError ? `Die E-Mail konnte nicht gesendet werden (${invite.invite.mailError}). ` : 'Der E-Mail-Versand ist noch nicht eingerichtet. '}
                Schicke {invite.user.name} diesen Link bitte selbst (gültig für 7 Tage):
              </p>
            )}
            <div class="copy-row">
              <input type="text" readOnly value={invite.invite.link} aria-label="Link" onFocus={(e) => e.currentTarget.select()} />
              <button
                type="button"
                class="btn"
                onClick={() => {
                  void navigator.clipboard?.writeText(invite.invite.link).then(() => toast('Link kopiert.'));
                }}
              >
                <Icon name="copy" />
                Kopieren
              </button>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}

function UserDialog({ target, me, onClose, onSaved }: { target: Row | 'new' | null; me: number; onClose: () => void; onSaved: (u: Row, invite?: Invite) => void }) {
  const isNew = target === 'new';
  const [form, setForm] = useState({ name: '', email: '', role: 'editor' as Role, disabled: false });
  const [errors, setErrors] = useState<Map<string, string>>(new Map());
  const [busy, setBusy] = useState(false);
  const [lastTarget, setLastTarget] = useState<typeof target>(null);
  if (target !== lastTarget) {
    setLastTarget(target);
    setErrors(new Map());
    if (target === 'new') setForm({ name: '', email: '', role: 'editor', disabled: false });
    else if (target) setForm({ name: target.name, email: target.email, role: target.role, disabled: target.disabled });
  }
  const self = target !== 'new' && target?.id === me;

  const save = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (isNew) {
        const r = await api<{ user: Row; invite: Invite }>('POST', 'users', form);
        onSaved(r.user, r.invite);
      } else if (target) {
        const r = await api<{ user: Row }>('PUT', `users/${target.id}`, form);
        onSaved(r.user);
      }
    } catch (err) {
      if (err instanceof ApiError && err.errors.length) setErrors(errorMap(err.errors));
      toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const field = (name: 'name' | 'email', label: string, type: 'text' | 'email', autocomplete: string) => (
    <div class={`field${errors.get(name) ? ' has-error' : ''}`}>
      <label class="field-label" for={`u-${name}`}>
        {label}
      </label>
      <input
        id={`u-${name}`}
        type={type as 'text'}
        required
        autocomplete={autocomplete}
        value={form[name]}
        aria-invalid={errors.get(name) ? 'true' : undefined}
        aria-describedby={errors.get(name) ? `u-${name}-error` : undefined}
        onInput={(e) => setForm({ ...form, [name]: e.currentTarget.value })}
        autofocus={name === 'name'}
      />
      {errors.get(name) && (
        <p class="field-error" id={`u-${name}-error`}>
          {errors.get(name)}
        </p>
      )}
    </div>
  );

  return (
    <Modal
      open={target !== null}
      onClose={onClose}
      title={isNew ? 'Person einladen' : 'Zugang bearbeiten'}
      footer={
        <div class="modal-actions">
          <button type="button" class="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" form="user-form" class="btn btn--primary" disabled={busy}>
            {busy && <Spinner />}
            {isNew ? 'Einladen' : 'Speichern'}
          </button>
        </div>
      }
    >
      <form id="user-form" class="fields" onSubmit={save}>
        {field('name', 'Name', 'text', 'off')}
        {field('email', 'E-Mail-Adresse', 'email', 'off')}
        <fieldset class="field seg-field">
          <legend class="field-label">Rolle</legend>
          <div class="seg">
            {(['editor', 'admin'] as Role[]).map((r) => (
              <label key={r}>
                <input type="radio" name="u-role" checked={form.role === r} disabled={self} onChange={() => setForm({ ...form, role: r })} />
                <span>{roleLabel[r]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {!isNew && !self && (
          <label class="check">
            <input type="checkbox" checked={form.disabled} onChange={(e) => setForm({ ...form, disabled: e.currentTarget.checked })} />
            <span>Zugang sperren (Anmeldung nicht mehr möglich)</span>
          </label>
        )}
        {isNew && <p class="hint">Die Person bekommt einen Link, mit dem sie ihr eigenes Passwort festlegt.</p>}
      </form>
    </Modal>
  );
}
