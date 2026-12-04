/** Beitrag schreiben oder bearbeiten */
import { useState } from 'preact/hooks';
import { newsFields } from '../../lib/docs';
import { str, type Obj } from '../../lib/fields';
import type { SeoInfo } from '../../lib/seo';
import { api, ApiError, errorMap, errorMessage, type FieldError } from '../api';
import { Fields } from '../fields';
import { SnippetPreview } from '../seo';
import { confirmDialog, ErrorList, formatDateTime, Icon, PageHead, Spinner, toast, useLeaveGuard } from '../ui';

type NewsValue = Obj & { id?: number; slug?: string; title: string };

export default function NewsEditor({ news, defaults, seo }: { news: NewsValue | null; defaults: Obj; seo: SeoInfo }) {
  const [value, setValue] = useState<Obj>(news ?? defaults);
  const [saved, setSaved] = useState(JSON.stringify(news ?? defaults));
  const [id, setId] = useState(news?.id ?? null);
  const [slug, setSlug] = useState(news?.slug ?? '');
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(value) !== saved;
  useLeaveGuard(dirty);

  const save = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    setErrors([]);
    try {
      const r = id ? await api<{ news: NewsValue }>('PUT', `news/${id}`, { value }) : await api<{ news: NewsValue }>('POST', 'news', { value });
      const next = { ...r.news };
      setValue(next);
      setSaved(JSON.stringify(next));
      setSlug(String(r.news.slug));
      if (!id && r.news.id) {
        setId(r.news.id);
        history.replaceState(null, '', `/admin/beitraege/${r.news.id}`);
      }
      const at = typeof r.news.publishAt === 'string' && r.news.publishAt ? Date.parse(r.news.publishAt) : NaN;
      toast(
        !r.news.published
          ? 'Als Entwurf gespeichert (nicht öffentlich).'
          : at > Date.now()
            ? `Gespeichert – der Beitrag erscheint automatisch am ${formatDateTime(String(r.news.publishAt))}.`
            : 'Gespeichert und veröffentlicht.',
      );
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.errors);
      toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!id) return;
    const ok = await confirmDialog({ title: 'Beitrag löschen?', message: <p>„{String(value.title)}“ wird endgültig gelöscht.</p>, confirmLabel: 'Löschen', danger: true });
    if (!ok) return;
    try {
      await api('DELETE', `news/${id}`);
      setSaved(JSON.stringify(value));
      window.location.href = '/admin/beitraege';
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  return (
    <form onSubmit={save} class="doc-form">
      <PageHead
        title={id ? 'Beitrag bearbeiten' : 'Neuer Beitrag'}
        actions={
          <>
            <a class="btn btn--ghost" href="/admin/beitraege">
              <Icon name="chevron-left" />
              Alle Beiträge
            </a>
            {id && slug && (
              <a class="btn btn--ghost" href={`/aktuelles/${slug}`} target="_blank" rel="noopener">
                <Icon name="external" />
                Ansehen
              </a>
            )}
          </>
        }
      />
      {errors.length > 0 && <ErrorList message="Bitte prüfe die markierten Angaben." errors={errors} />}
      <div class="card">
        <Fields fields={newsFields} value={value} onChange={setValue} errors={errorMap(errors)} idBase="news" />
        <SnippetPreview
          info={seo}
          title={str(value.title)}
          seoTitle={str(value.seoTitle)}
          description={str(value.seoDescription)}
          fallbackDescription={str(value.teaser)}
          path={`/aktuelles/${slug || '…'}`}
          noindex={value.published !== true}
        />
      </div>
      <div class="save-bar">
        {id && (
          <button type="button" class="btn btn--danger-ghost" onClick={remove}>
            <Icon name="trash" />
            Löschen
          </button>
        )}
        <span class="save-bar-state" role="status">
          {dirty ? 'Ungespeicherte Änderungen' : id ? 'Gespeichert' : ''}
        </span>
        <button type="submit" class="btn btn--primary" disabled={busy}>
          {busy && <Spinner />}
          Speichern
        </button>
      </div>
    </form>
  );
}
