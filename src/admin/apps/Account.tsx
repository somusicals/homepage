/** Eigenes Konto: Name, E-Mail, Passwort, andere Geräte abmelden */
import { useState } from 'preact/hooks';
import type { User } from '../../lib/types';
import { api, ApiError, errorMap, errorMessage } from '../api';
import { PageHead, Spinner, toast } from '../ui';

export default function Account({ user, sessions }: { user: User; sessions: number }) {
  const [profile, setProfile] = useState({ name: user.name, email: user.email });
  const [pw, setPw] = useState({ current: '', password: '' });
  const [errors, setErrors] = useState<Map<string, string>>(new Map());
  const [busy, setBusy] = useState('');
  const [others, setOthers] = useState(Math.max(0, sessions - 1));

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setErrors(new Map());
    try {
      await fn();
    } catch (err) {
      if (err instanceof ApiError && err.errors.length) setErrors(errorMap(err.errors));
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  };

  const input = (id: string, label: string, props: Record<string, unknown>, hint?: string) => (
    <div class={`field${errors.get(id) ? ' has-error' : ''}`}>
      <label class="field-label" for={`acc-${id}`}>
        {label}
      </label>
      {hint && (
        <span class="field-help" id={`acc-${id}-help`}>
          {hint}
        </span>
      )}
      <input
        id={`acc-${id}`}
        {...props}
        aria-invalid={errors.get(id) ? 'true' : undefined}
        aria-describedby={[hint ? `acc-${id}-help` : '', errors.get(id) ? `acc-${id}-error` : ''].filter(Boolean).join(' ') || undefined}
      />
      {errors.get(id) && (
        <p class="field-error" id={`acc-${id}-error`}>
          {errors.get(id)}
        </p>
      )}
    </div>
  );

  return (
    <>
      <PageHead title="Mein Konto" intro={`Angemeldet als ${user.role === 'admin' ? 'Administrator' : 'Redaktion'}.`} />
      <div class="account-grid">
        <form
          class="card fields"
          onSubmit={(e) => {
            e.preventDefault();
            void run('profile', async () => {
              await api('PUT', 'account', profile);
              toast('Gespeichert.');
            });
          }}
        >
          <h2>Angaben</h2>
          {input('name', 'Name', { type: 'text', required: true, autocomplete: 'name', value: profile.name, onInput: (e: Event) => setProfile({ ...profile, name: (e.currentTarget as HTMLInputElement).value }) })}
          {input('email', 'E-Mail-Adresse', {
            type: 'email',
            required: true,
            autocomplete: 'email',
            value: profile.email,
            onInput: (e: Event) => setProfile({ ...profile, email: (e.currentTarget as HTMLInputElement).value }),
          })}
          <div class="button-row">
            <button type="submit" class="btn btn--primary" disabled={busy === 'profile'}>
              {busy === 'profile' && <Spinner />}
              Speichern
            </button>
          </div>
        </form>

        <form
          class="card fields"
          onSubmit={(e) => {
            e.preventDefault();
            void run('password', async () => {
              const r = await api<{ message: string }>('PUT', 'account/password', pw);
              setPw({ current: '', password: '' });
              setOthers(0);
              toast(r.message);
            });
          }}
        >
          <h2>Passwort ändern</h2>
          <input type="email" autocomplete="username" value={profile.email} hidden readOnly />
          {input('current', 'Aktuelles Passwort', {
            type: 'password',
            required: true,
            autocomplete: 'current-password',
            value: pw.current,
            onInput: (e: Event) => setPw({ ...pw, current: (e.currentTarget as HTMLInputElement).value }),
          })}
          {input(
            'password',
            'Neues Passwort',
            {
              type: 'password',
              required: true,
              minLength: 10,
              autocomplete: 'new-password',
              value: pw.password,
              onInput: (e: Event) => setPw({ ...pw, password: (e.currentTarget as HTMLInputElement).value }),
            },
            'Mindestens 10 Zeichen.',
          )}
          <div class="button-row">
            <button type="submit" class="btn btn--primary" disabled={busy === 'password'}>
              {busy === 'password' && <Spinner />}
              Passwort ändern
            </button>
          </div>
        </form>

        <section class="card">
          <h2>Angemeldete Geräte</h2>
          <p>{others === 0 ? 'Du bist nur auf diesem Gerät angemeldet.' : `Du bist noch auf ${others} weiteren ${others === 1 ? 'Gerät' : 'Geräten'} angemeldet.`}</p>
          <div class="button-row">
            <button
              type="button"
              class="btn"
              disabled={others === 0 || busy === 'logout'}
              onClick={() =>
                void run('logout', async () => {
                  const r = await api<{ message: string }>('POST', 'account/logout-others');
                  setOthers(0);
                  toast(r.message);
                })
              }
            >
              Alle anderen Geräte abmelden
            </button>
          </div>
        </section>
      </div>
    </>
  );
}
