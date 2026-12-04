/** Einstellungen (Vereinsdaten, Termine, Menü, Kontaktformular, E-Mail-Versand, Galerie, Weiterleitungen) */
import { useState } from 'preact/hooks';
import { docMeta, type DocKey } from '../../lib/docs';
import { obj, str, type Obj } from '../../lib/fields';
import type { SeoInfo } from '../../lib/seo';
import { tokenHelp } from '../../lib/tokens';
import { api, ApiError, errorMap, errorMessage, type FieldError } from '../api';
import { Fields } from '../fields';
import { SnippetPreview } from '../seo';
import { StandSwitch, type StandOption } from '../standswitch';
import { ErrorList, formatDateTime, Icon, PageHead, Spinner, toast, useLeaveGuard } from '../ui';

/** Einstellung innerhalb eines geplanten Stands */
type StandInfo = { id: number; name: string; rev: number; editable: boolean };

type Props = { docKey: DocKey; value: Obj; updatedAt: string | null; smtpReady?: boolean; userEmail?: string; stand?: StandInfo; seo?: SeoInfo; stands?: StandOption[] };

export default function DocEditor({ docKey, value: initial, updatedAt: initialUpdated, smtpReady, userEmail, stand, seo, stands }: Props) {
  const [rev, setRev] = useState(stand?.rev ?? 0);
  const meta = docMeta[docKey];
  const [value, setValue] = useState<Obj>(initial);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const [updatedAt, setUpdatedAt] = useState(initialUpdated);
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const dirty = JSON.stringify(value) !== saved;
  useLeaveGuard(dirty);

  const save = async (e?: Event) => {
    e?.preventDefault();
    setBusy(true);
    setErrors([]);
    try {
      const r = stand
        ? await api<{ value: Obj; updatedAt: string; rev: number }>('PUT', `releases/${stand.id}/docs/${docKey}`, { value, baseRev: rev })
        : await api<{ value: Obj; updatedAt: string }>('PUT', `docs/${docKey}`, { value });
      setValue(r.value);
      setSaved(JSON.stringify(r.value));
      setUpdatedAt(r.updatedAt);
      if ('rev' in r && typeof r.rev === 'number') setRev(r.rev);
      toast(stand ? `Im Stand „${stand.name}“ gespeichert – online ändert sich noch nichts.` : 'Gespeichert – die Website ist aktualisiert.');
      return true;
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.errors);
      toast(errorMessage(err), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const testMail = async () => {
    if (dirty && !(await save())) return;
    setTesting(true);
    try {
      const r = await api<{ message: string }>('POST', 'smtp/test');
      toast(r.message);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setTesting(false);
    }
  };

  const usesTokens = docKey === 'site' || docKey === 'season';

  return (
    <form onSubmit={save} class="doc-form">
      <PageHead
        title={stand ? `${meta.title} – Stand „${stand.name}“` : meta.title}
        intro={meta.description}
        actions={
          (stand || stands) && (
            <>
              {stands && (
                <StandSwitch
                  current={stand?.id ?? null}
                  stands={stands}
                  baseUrl={`/admin/einstellungen/${docKey}`}
                  target={{ kind: 'doc', key: docKey, title: meta.title }}
                  beforeLeave={async () => !dirty || (await save())}
                />
              )}
              {stand && (
                <a class="btn btn--ghost" href={`/admin/staende#stand-${stand.id}`}>
                  <Icon name="chevron-left" />
                  Zurück zum Stand
                </a>
              )}
            </>
          )
        }
      />
      {stand && (
        <div class="notice-box">
          <Icon name="layers" />
          <p>
            Du bearbeitest diese Einstellungen im geplanten Stand „{stand.name}“. Online ändert sich nichts, bis der Stand live geschaltet wird – von Hand oder zum geplanten Zeitpunkt.
          </p>
        </div>
      )}
      {docKey === 'contact' && !smtpReady && (
        <div class="notice-box">
          <Icon name="info" />
          <p>
            Damit das Formular auf der Website erscheint, muss erst der <a href="/admin/einstellungen/smtp">E-Mail-Versand</a> eingerichtet sein. Bis dahin sehen Besucher einen Hinweis
            mit der E-Mail-Adresse.
          </p>
        </div>
      )}
      {docKey === 'smtp' && (
        <div class="notice-box">
          <Icon name="info" />
          <p>
            Die Zugangsdaten bekommst du von eurem E-Mail-Anbieter (z. B. im Kundenbereich unter „SMTP“ oder „E-Mail-Programm einrichten“). Das Passwort wird verschlüsselt gespeichert
            und hier nie wieder angezeigt.
          </p>
        </div>
      )}
      {errors.length > 0 && <ErrorList message="Bitte prüfe die markierten Angaben." errors={errors} />}
      <div class="card">
        <Fields fields={meta.fields} value={value} onChange={setValue} errors={errorMap(errors)} idBase={docKey} />
        {docKey === 'seo' && seo && (
          <SnippetPreview
            info={{
              ...seo,
              homeTitle: str(obj(value.titles).home),
              suffix: str(obj(value.titles).suffix) || seo.shortName,
              separator: str(obj(value.titles).separator),
              defaultDescription: str(obj(value.defaults).description),
              noindex: obj(value.indexing).noindex === true,
            }}
            title=""
            path="/"
            home
          />
        )}
      </div>
      {usesTokens && (
        <details class="help-box">
          <summary>Platzhalter für Texte</summary>
          <p>Diese Angaben kannst du in allen Texten der Website mit Platzhaltern einsetzen – ändern sie sich hier, sind sie überall aktuell.</p>
          <dl class="token-list">
            {tokenHelp.map((t) => (
              <>
                <dt>
                  <code>{`{{${t.token}}}`}</code>
                </dt>
                <dd>{t.description}</dd>
              </>
            ))}
          </dl>
        </details>
      )}
      <div class="save-bar">
        {docKey === 'smtp' && (
          <button type="button" class="btn" disabled={testing || busy} onClick={testMail}>
            {testing ? <Spinner /> : <Icon name="send" />}
            Test-E-Mail an {userEmail ?? 'mich'} senden
          </button>
        )}
        <span class="save-bar-state" role="status">
          {dirty ? 'Ungespeicherte Änderungen' : updatedAt ? `Zuletzt gespeichert: ${formatDateTime(updatedAt)}` : ''}
        </span>
        <button type="submit" class="btn btn--primary" disabled={busy || (stand && !stand.editable)}>
          {busy && <Spinner />}
          {stand ? 'Im Stand speichern' : 'Speichern'}
        </button>
      </div>
    </form>
  );
}
