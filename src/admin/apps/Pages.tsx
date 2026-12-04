/** Seitenübersicht mit „Neue Seite“ */
import { useState } from 'preact/hooks';
import { api, errorMap, errorMessage, ApiError } from '../api';
import { Empty, formatDateTime, Icon, Modal, PageHead, Spinner, toast } from '../ui';

type PageRow = { id: number; slug: string; title: string; status: 'published' | 'hidden'; system: string | null; hasDraft: boolean; updatedAt: string; publishedAt: string | null };

const systemLabel: Record<string, string> = {
  home: 'Startseite',
  contact: 'Kontakt',
  news: 'Übersicht der Beiträge',
  impressum: 'Pflichtseite',
  datenschutz: 'Pflichtseite',
  notfound: 'Fehlerseite',
};

const slugify = (v: string) =>
  v
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-+|-+$)/g, '')
    .slice(0, 80);

export default function Pages({ pages: initial }: { pages: PageRow[] }) {
  const [pages] = useState(initial);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ title: '', slug: '', slugTouched: false, copyFrom: '' });
  const [errors, setErrors] = useState<Map<string, string>>(new Map());
  const [busy, setBusy] = useState(false);

  const create = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ page: PageRow }>('POST', 'pages', { title: form.title, slug: form.slug, copyFrom: form.copyFrom ? Number(form.copyFrom) : undefined });
      window.location.href = `/admin/seiten/${r.page.id}`;
    } catch (err) {
      if (err instanceof ApiError && err.errors.length) setErrors(errorMap(err.errors));
      else toast(errorMessage(err), 'error');
      setBusy(false);
    }
  };

  const sorted = [...pages].sort((a, b) => (a.slug === '' ? -1 : b.slug === '' ? 1 : a.title.localeCompare(b.title, 'de')));

  return (
    <>
      <PageHead
        title="Seiten"
        intro="Jede Seite besteht aus Abschnitten, die du im Editor zusammenstellst. Änderungen siehst du sofort in der Vorschau – online gehen sie erst mit „Veröffentlichen“."
        actions={
          <button type="button" class="btn btn--primary" onClick={() => setCreating(true)}>
            <Icon name="plus" />
            Neue Seite
          </button>
        }
      />
      {sorted.length === 0 ? (
        <Empty icon="layout" title="Noch keine Seiten." />
      ) : (
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th scope="col">Seite</th>
                <th scope="col">Adresse</th>
                <th scope="col">Status</th>
                <th scope="col">Zuletzt geändert</th>
                <th scope="col">
                  <span class="sr-only">Aktionen</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((p) => (
                <tr key={p.id}>
                  <th scope="row">
                    <a href={`/admin/seiten/${p.id}`} class="row-link">
                      {p.title}
                    </a>
                    {p.system && <span class="tag">{systemLabel[p.system] ?? 'System'}</span>}
                  </th>
                  <td>
                    <code>/{p.slug}</code>
                  </td>
                  <td>
                    {p.status === 'hidden' ? <span class="chip chip--muted">Versteckt</span> : <span class="chip chip--ok">Online</span>}{' '}
                    {p.hasDraft && <span class="chip chip--warn">Unveröffentlichte Änderungen</span>}
                  </td>
                  <td>{formatDateTime(p.updatedAt)}</td>
                  <td class="cell-actions">
                    <a class="btn btn--small" href={`/admin/seiten/${p.id}`}>
                      <Icon name="edit" />
                      Bearbeiten
                    </a>
                    <a class="btn btn--small btn--ghost" href={`/${p.slug}`} target="_blank" rel="noopener" aria-label={`„${p.title}“ auf der Website ansehen`}>
                      <Icon name="external" />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="Neue Seite"
        footer={
          <div class="modal-actions">
            <button type="button" class="btn" onClick={() => setCreating(false)}>
              Abbrechen
            </button>
            <button type="submit" form="new-page" class="btn btn--primary" disabled={busy}>
              {busy && <Spinner />}
              Seite anlegen
            </button>
          </div>
        }
      >
        <form id="new-page" class="fields" onSubmit={create}>
          <div class={`field${errors.get('title') ? ' has-error' : ''}`}>
            <label class="field-label" for="np-title">
              Seitentitel
            </label>
            <input
              id="np-title"
              type="text"
              required
              maxLength={120}
              autofocus
              value={form.title}
              aria-invalid={errors.get('title') ? 'true' : undefined}
              aria-describedby={errors.get('title') ? 'np-title-error' : undefined}
              onInput={(e) => {
                const title = e.currentTarget.value;
                setForm({ ...form, title, slug: form.slugTouched ? form.slug : slugify(title) });
              }}
            />
            {errors.get('title') && (
              <p class="field-error" id="np-title-error">
                {errors.get('title')}
              </p>
            )}
          </div>
          <div class={`field${errors.get('slug') ? ' has-error' : ''}`}>
            <label class="field-label" for="np-slug">
              Adresse
            </label>
            <span class="field-help" id="np-slug-help">
              Nur Kleinbuchstaben, Ziffern und Bindestriche. Die Seite ist dann unter /{form.slug || '…'} erreichbar.
            </span>
            <input
              id="np-slug"
              type="text"
              maxLength={80}
              spellcheck={false}
              autocapitalize="none"
              value={form.slug}
              aria-invalid={errors.get('slug') ? 'true' : undefined}
              aria-describedby={errors.get('slug') ? 'np-slug-help np-slug-error' : 'np-slug-help'}
              onInput={(e) => setForm({ ...form, slug: e.currentTarget.value, slugTouched: true })}
            />
            {errors.get('slug') && (
              <p class="field-error" id="np-slug-error">
                {errors.get('slug')}
              </p>
            )}
          </div>
          <div class="field">
            <label class="field-label" for="np-copy">
              Startinhalt
            </label>
            <select id="np-copy" value={form.copyFrom} onChange={(e) => setForm({ ...form, copyFrom: e.currentTarget.value })}>
              <option value="">Leere Seite mit Titelbild</option>
              {sorted.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  Kopie von „{p.title}“
                </option>
              ))}
            </select>
          </div>
          <p class="hint">Neue Seiten sind zunächst versteckt. Sie gehen online, sobald du sie veröffentlichst. Ins Menü kommen sie unter „Menü & Fußzeile“.</p>
        </form>
      </Modal>
    </>
  );
}
