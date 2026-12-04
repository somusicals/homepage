/**
 * Design-Baukasten: Farbschema, eigene Farben, Schriften, Formen, Logo – mit Live-Vorschau.
 * Die Vorschau bekommt die Werte direkt als CSS-Variablen; gespeichert wird erst mit „Speichern“.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { themeFields } from '../../lib/docs';
import type { Obj } from '../../lib/fields';
import { contrastRatio, onColor, paletteFor, presets, themeVars, type Mode, type Palette, type Theme } from '../../lib/theme';
import { api, ApiError, errorMap, errorMessage, type FieldError } from '../api';
import { Fields, usePages } from '../fields';
import { PreviewFrame, type Device } from '../preview';
import { ErrorList, Icon, PageHead, Spinner, toast, useLeaveGuard } from '../ui';

type Props = { value: Theme; clubName: string };

function contrastChecks(p: Palette) {
  return [
    { label: 'Text auf Hintergrund', ratio: contrastRatio(p.text, p.bg) },
    { label: 'Text auf Flächen', ratio: contrastRatio(p.text, p.surface) },
    { label: 'Links auf Hintergrund', ratio: contrastRatio(p.accent, p.bg) },
    { label: 'Schrift auf Buttons', ratio: contrastRatio(onColor(p.brand), p.brand) },
  ];
}

export default function Design({ value: initial, clubName }: Props) {
  const [value, setValue] = useState<Theme>(initial);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<Mode>(initial.defaultMode);
  const [path, setPath] = useState('/');
  const [device, setDevice] = useState<Device>('desktop');
  const frame = useRef<HTMLIFrameElement>(null);
  const applied = useRef<string[]>([]);
  const pages = usePages();
  const dirty = JSON.stringify(value) !== saved;
  useLeaveGuard(dirty);

  const apply = () => {
    const doc = frame.current?.contentDocument;
    if (!doc?.documentElement) return;
    const root = doc.documentElement;
    for (const k of applied.current) root.style.removeProperty(k);
    const vars = themeVars(value, mode);
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
    applied.current = Object.keys(vars);
    doc.querySelector('meta[name="color-scheme"]')?.setAttribute('content', mode);
    const brand = doc.querySelector<HTMLElement>('.brand__name');
    if (brand) {
      brand.style.display = value.showHeaderTitle ? '' : 'none';
      if (brand.firstChild?.nodeType === Node.TEXT_NODE) brand.firstChild.textContent = value.headerTitle || clubName;
      const small = brand.querySelector('small');
      if (small) small.textContent = value.headerSubtitle;
    }
  };

  useEffect(apply, [value, mode]);

  const change = (next: Obj) => {
    const t = next as unknown as Theme;
    // Beim Umschalten auf eigene Farben das gewählte Schema als Ausgangspunkt übernehmen
    if (t.custom && !value.custom) {
      const p = presets[t.preset] ?? presets.buehne;
      t.dark = { ...p.dark };
      t.light = { ...p.light };
    }
    setValue({ ...t });
  };

  const save = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    setErrors([]);
    try {
      const r = await api<{ value: Theme }>('PUT', 'docs/theme', { value });
      setValue(r.value);
      setSaved(JSON.stringify(r.value));
      toast('Design gespeichert – die Website zeigt es ab sofort.');
      frame.current?.contentWindow?.location.reload();
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.errors);
      toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const palette = paletteFor(value, mode);
  const checks = contrastChecks(palette);
  const weak = checks.filter((c) => c.ratio < 4.5);

  return (
    <form class="design" onSubmit={save}>
      <div class="design-side">
        <PageHead title="Design" intro="Wähle ein Farbschema oder eigene Farben, Schriften und Formen. Die Vorschau zeigt die Wirkung sofort – Besucher sehen sie nach dem Speichern." />
        {errors.length > 0 && <ErrorList message="Bitte prüfe die markierten Angaben." errors={errors} />}

        <fieldset class="card presets">
          <legend class="field-label">Farbschema</legend>
          <div class="preset-list">
            {Object.entries(presets).map(([key, p]) => (
              <label key={key} class="preset">
                <input type="radio" name="preset" value={key} checked={value.preset === key} onChange={() => change({ ...value, preset: key } as unknown as Obj)} />
                <span class="preset-swatches" aria-hidden="true">
                  {[p.dark.bg, p.dark.surface, p.dark.brand, p.dark.accent, p.dark.gold, p.light.bg].map((c, i) => (
                    <span
                      key={i}
                      ref={(el) => {
                        if (el) el.style.background = c;
                      }}
                    />
                  ))}
                </span>
                <span class="preset-text">
                  <strong>{p.label}</strong>
                  <span class="item-sub">{p.description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div class="card">
          <Fields fields={themeFields} omit={['preset']} value={value as unknown as Obj} onChange={change} errors={errorMap(errors)} idBase="theme" />
        </div>

        <div class={`card contrast${weak.length ? ' has-warning' : ''}`}>
          <p class="field-label">Lesbarkeit im {mode === 'dark' ? 'dunklen' : 'hellen'} Design</p>
          <ul class="contrast-list">
            {checks.map((c) => (
              <li key={c.label} class={c.ratio >= 4.5 ? 'ok' : 'warn'}>
                <Icon name={c.ratio >= 4.5 ? 'check' : 'alert'} />
                {c.label}: {c.ratio.toFixed(1).replace('.', ',')} : 1 {c.ratio >= 4.5 ? '– gut lesbar' : '– zu schwach (mind. 4,5 : 1)'}
              </li>
            ))}
          </ul>
        </div>

        <div class="save-bar">
          <span class="save-bar-state" role="status">
            {dirty ? 'Ungespeicherte Änderungen' : 'Gespeichert'}
          </span>
          {dirty && (
            <button
              type="button"
              class="btn btn--ghost"
              onClick={() => {
                setValue(JSON.parse(saved) as Theme);
              }}
            >
              Zurücksetzen
            </button>
          )}
          <button type="submit" class="btn btn--primary" disabled={busy || !dirty}>
            {busy && <Spinner />}
            Speichern
          </button>
        </div>
      </div>

      <div class="design-preview">
        <div class="preview-bar">
          <div class="seg seg--icons" role="group" aria-label="Modus der Vorschau">
            <button type="button" aria-pressed={mode === 'dark'} onClick={() => setMode('dark')}>
              <Icon name="moon" />
              Dunkel
            </button>
            <button type="button" aria-pressed={mode === 'light'} onClick={() => setMode('light')}>
              <Icon name="sun" />
              Hell
            </button>
          </div>
          <div class="seg seg--icons" role="group" aria-label="Bildschirmgröße der Vorschau">
            {(
              [
                ['desktop', 'monitor', 'Computer'],
                ['mobile', 'smartphone', 'Handy'],
              ] as const
            ).map(([d, icon, label]) => (
              <button key={d} type="button" aria-pressed={device === d} onClick={() => setDevice(d)} title={label}>
                <Icon name={icon} />
                <span class="sr-only">{label}</span>
              </button>
            ))}
          </div>
          <label class="inline-select">
            <span>Seite</span>
            <select value={path} onChange={(e) => setPath(e.currentTarget.value)}>
              {(pages ?? [{ id: 0, slug: '', title: 'Startseite', status: 'published' }])
                .filter((p) => p.status === 'published' && p.slug !== '404')
                .map((p) => (
                  <option key={p.id} value={`/${p.slug}`}>
                    {p.title}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <PreviewFrame src={path} title="Vorschau des Designs" device={device} frameRef={frame} onLoad={apply} />
        <p class="hint">Logo und Favicon erscheinen nach dem Speichern.</p>
      </div>
    </form>
  );
}
