/**
 * Client-Skript für alle Seiten (wird als Modul gebündelt, also nach dem Parsen ausgeführt).
 * Alles hier ist Progressive Enhancement – die Seite funktioniert auch ohne JavaScript.
 */

const STORAGE_KEY = 'color-scheme';
type Scheme = 'dark' | 'light';

/* ---------- Farbschema (Standard kommt aus den Design-Einstellungen) ---------- */
function initTheme() {
  const root = document.documentElement;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta || root.dataset.themeSwitchable !== 'on') return;
  const fallback: Scheme = root.dataset.themeDefault === 'light' ? 'light' : 'dark';

  const current = (): Scheme => (meta.content === 'light' ? 'light' : 'dark');
  const stored = (): Scheme => {
    try {
      const v = localStorage.getItem(STORAGE_KEY);
      return v === 'light' || v === 'dark' ? v : fallback;
    } catch {
      return current();
    }
  };
  const apply = (scheme: Scheme) => {
    meta.content = scheme;
    if (themeColor) themeColor.content = themeColor.dataset[scheme] ?? themeColor.content;
  };

  for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-theme-toggle]')) {
    button.hidden = false;
    button.addEventListener('click', () => {
      const next: Scheme = current() === 'dark' ? 'light' : 'dark';
      try {
        // Der Standard wird nicht gespeichert – nur eine abweichende Wahl
        if (next === fallback) localStorage.removeItem(STORAGE_KEY);
        else localStorage.setItem(STORAGE_KEY, next);
      } catch {
        /* Speichern nicht möglich – das Design wechselt trotzdem für diese Seite */
      }
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!reduce && 'startViewTransition' in document) {
        document.startViewTransition(() => apply(next));
      } else {
        apply(next);
      }
    });
  }

  // Wechsel in einem anderen Tab übernehmen
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY || event.key === null) apply(stored());
  });
  // Rückkehr aus dem Back/Forward-Cache: Stand neu lesen
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) apply(stored());
  });
}

/* ---------- Navigation ---------- */
function initNav() {
  const menu = document.getElementById('site-menu');
  if (!menu) return;
  // Beim Wechsel ins breite Layout ein offenes Menü schließen
  const wide = matchMedia('(min-width: 80rem)');
  wide.addEventListener('change', () => {
    if (wide.matches && menu.matches(':popover-open')) menu.hidePopover();
  });
}

/* ---------- Vorverkaufs-Status & Countdown ---------- */
const dayMs = 24 * 60 * 60 * 1000;
const dateFmt = new Intl.DateTimeFormat('de-DE', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Europe/Berlin',
});

function initSaleStatus() {
  const now = Date.now();
  for (const el of document.querySelectorAll<HTMLElement>('[data-sale-status]')) {
    const saleStart = Date.parse(el.dataset.saleStart ?? '');
    const lastShow = Date.parse(el.dataset.lastShow ?? '');
    const label = el.querySelector<HTMLElement>('[data-sale-label]');
    if (!label || Number.isNaN(saleStart) || Number.isNaN(lastShow)) continue;
    // Leer = keine Vorstellung mit freien Karten mehr
    const openUntil = Date.parse(el.dataset.openUntil ?? '');
    let state: 'upcoming' | 'on-sale' | 'sold-out' | 'over';
    if (now < saleStart) state = 'upcoming';
    else if (now < lastShow && (Number.isNaN(openUntil) || now >= openUntil)) state = 'sold-out';
    else if (now < lastShow) state = 'on-sale';
    else state = 'over';
    el.dataset.state = state;
    label.textContent =
      state === 'upcoming'
        ? `Vorverkauf ab ${dateFmt.format(saleStart)}`
        : state === 'on-sale'
          ? 'Vorverkauf läuft'
          : state === 'sold-out'
            ? 'Alle Vorstellungen ausverkauft'
            : 'Danke für eine tolle Saison!';
  }

  for (const el of document.querySelectorAll<HTMLElement>('[data-countdown]')) {
    const target = Date.parse(el.dataset.countdown ?? '');
    if (Number.isNaN(target)) continue;
    const days = Math.ceil((target - now) / dayMs);
    if (days > 1) el.textContent = `Noch ${days} Tage bis zur Premiere`;
    else if (days === 1) el.textContent = 'Morgen ist Premiere!';
    else if (days === 0) el.textContent = 'Heute ist Premiere!';
    // Nach der Premiere bleibt der serverseitige Text stehen.
  }

  // Vergangene Termine kennzeichnen
  for (const el of document.querySelectorAll<HTMLElement>('[data-show-start]')) {
    const start = Date.parse(el.dataset.showStart ?? '');
    if (!Number.isNaN(start) && start + 4 * 60 * 60 * 1000 < now) el.dataset.past = '';
  }
}

/* ---------- In die Zwischenablage kopieren (z. B. IBAN) ---------- */
function initCopyButtons() {
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy]')) {
    if (!navigator.clipboard) continue;
    button.hidden = false;
    // Nach dem Austausch von Inhalten (Vorschau im Editor) nicht doppelt verbinden
    if (button.dataset.copyReady !== undefined) continue;
    button.dataset.copyReady = '';
    const label = button.querySelector<HTMLElement>('[data-copy-label]');
    const original = label?.textContent ?? '';
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText((button.dataset.copy ?? '').replace(/\s+/g, ''));
        if (label) label.textContent = 'Kopiert';
        button.dataset.copied = '';
        setTimeout(() => {
          if (label) label.textContent = original;
          delete button.dataset.copied;
        }, 2000);
      } catch {
        if (label) label.textContent = 'Bitte manuell kopieren';
      }
    });
  }
}

/* ---------- Galerie-Lightbox ---------- */
function initLightbox() {
  const dialog = document.querySelector<HTMLDialogElement>('dialog.lightbox');
  if (!dialog) return;

  const img = dialog.querySelector<HTMLImageElement>('[data-lightbox-img]')!;
  const caption = dialog.querySelector<HTMLElement>('[data-lightbox-caption]')!;
  const title = dialog.querySelector<HTMLElement>('[data-lightbox-title]')!;
  const prev = dialog.querySelector<HTMLButtonElement>('[data-lightbox-prev]')!;
  const next = dialog.querySelector<HTMLButtonElement>('[data-lightbox-next]')!;
  let group: HTMLAnchorElement[] = [];
  let index = 0;

  const show = (i: number) => {
    index = (i + group.length) % group.length;
    const link = group[index];
    const thumb = link.querySelector('img');
    img.src = link.href;
    img.alt = thumb?.alt ?? '';
    title.textContent = link.dataset.lightboxTitle || link.dataset.lightbox || 'Galerie';
    const credit = link.dataset.credit ? ` · Foto: ${link.dataset.credit}` : '';
    const text = link.dataset.caption ? `${link.dataset.caption} · ` : '';
    caption.textContent = group.length > 1 ? `${text}Bild ${index + 1} von ${group.length}${credit}` : `${text}${credit.slice(3)}`;
    // Nachbarbilder vorladen
    for (const n of [index - 1, index + 1]) {
      const neighbour = group[(n + group.length) % group.length];
      if (neighbour) new Image().src = neighbour.href;
    }
  };

  // Ein Listener für alle Bilder – so funktionieren auch Bilder, die später eingefügt werden (Vorschau im Editor)
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>('a[data-lightbox]');
    if (!link) return;
    event.preventDefault();
    const links = [...document.querySelectorAll<HTMLAnchorElement>('a[data-lightbox]')];
    group = links.filter((l) => l.dataset.lightbox === link.dataset.lightbox);
    show(group.indexOf(link));
    const single = group.length < 2;
    prev.hidden = single;
    next.hidden = single;
    dialog.showModal();
  });

  prev.addEventListener('click', () => show(index - 1));
  next.addEventListener('click', () => show(index + 1));
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') show(index - 1);
    if (event.key === 'ArrowRight') show(index + 1);
  });
  dialog.addEventListener('close', () => {
    img.removeAttribute('src');
  });

  // Wischen auf Touch-Geräten
  let startX: number | null = null;
  dialog.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') startX = e.clientX;
  });
  dialog.addEventListener('pointerup', (e) => {
    if (startX === null) return;
    const dx = e.clientX - startX;
    startX = null;
    if (Math.abs(dx) > 50 && group.length > 1) show(index + (dx < 0 ? 1 : -1));
  });

  // Klick neben das Bild schließt (Fallback für Browser ohne closedby="any")
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      if (target === dialog || target.classList.contains('lightbox__stage')) dialog.close();
    });
  } else {
    dialog.querySelector('.lightbox__stage')?.addEventListener('click', (event) => {
      if (event.target === event.currentTarget) dialog.close();
    });
  }
}


/* ---------- YouTube-Videos (Zwei-Klick-Lösung) ---------- */
const CONSENT_KEY = 'consent-youtube';

function youtubeAllowed(): boolean {
  try {
    return localStorage.getItem(CONSENT_KEY) === '1';
  } catch {
    return false;
  }
}

function setYoutubeAllowed(allowed: boolean) {
  try {
    if (allowed) localStorage.setItem(CONSENT_KEY, '1');
    else localStorage.removeItem(CONSENT_KEY);
  } catch {
    /* Speichern nicht möglich – gilt dann nur für diesen Besuch */
  }
}

/** Ersetzt das Vorschaubild durch den Player von youtube-nocookie.com */
function loadVideo(frame: HTMLElement, autoplay: boolean) {
  const src = frame.dataset.video;
  if (!src || frame.dataset.loaded !== undefined) return;
  frame.dataset.loaded = '';
  const iframe = document.createElement('iframe');
  const url = new URL(src);
  if (!autoplay) url.searchParams.delete('autoplay');
  iframe.src = url.href;
  iframe.title = frame.dataset.videoTitle || 'Video';
  iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  iframe.allowFullscreen = true;
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  if (!autoplay) iframe.loading = 'lazy';
  iframe.className = 'video__player';
  frame.replaceChildren(iframe);
  if (autoplay) iframe.focus();
}

function initVideos() {
  // Mit gespeicherter Erlaubnis gleich die Player zeigen (ohne Autoplay)
  if (youtubeAllowed() && !document.body.classList.contains('is-preview')) {
    for (const frame of document.querySelectorAll<HTMLElement>('[data-video]')) loadVideo(frame, false);
  }
  syncConsentSettings();
}

document.addEventListener('click', (event) => {
  const button = (event.target as Element | null)?.closest?.<HTMLButtonElement>('[data-video-play]');
  if (!button || event.defaultPrevented) return;
  const frame = button.closest<HTMLElement>('[data-video]');
  if (!frame) return;
  if (frame.querySelector<HTMLInputElement>('[data-video-remember]')?.checked) {
    setYoutubeAllowed(true);
    syncConsentSettings();
  }
  loadVideo(frame, true);
});

/** Element „Datenschutz-Einstellungen“: Erlaubnis anzeigen und ändern */
function syncConsentSettings() {
  const allowed = youtubeAllowed();
  for (const box of document.querySelectorAll<HTMLElement>('[data-consent-settings]')) {
    const state = box.querySelector<HTMLElement>('[data-consent-state]');
    const toggle = box.querySelector<HTMLButtonElement>('[data-consent-toggle]');
    if (state) state.textContent = allowed ? 'erlaubt – Videos werden direkt von YouTube geladen.' : 'nicht erlaubt – Videos laden erst, wenn du auf „Video abspielen“ klickst.';
    if (toggle) {
      toggle.hidden = false;
      toggle.textContent = allowed ? 'Erlaubnis widerrufen' : 'YouTube-Videos immer erlauben';
      if (toggle.dataset.ready === undefined) {
        toggle.dataset.ready = '';
        toggle.addEventListener('click', () => {
          setYoutubeAllowed(!youtubeAllowed());
          syncConsentSettings();
        });
      }
    }
  }
}

/* ---------- Kontaktformular ---------- */
function initForms() {
  const forms = [...document.querySelectorAll<HTMLFormElement>('form[data-contact-form]')];
  if (forms.length === 0) return;

  // Fehlermeldung erst nach der Eingabe zeigen und für Screenreader synchron halten
  const linkError = (el: HTMLElement, shown: boolean) => {
    const errorId = el.dataset.error;
    if (!errorId) return;
    const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter((id) => id && id !== errorId);
    if (shown) ids.push(errorId);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  };

  const announcer = document.createElement('div');
  announcer.setAttribute('aria-live', 'polite');
  announcer.className = 'sr-only';
  document.body.append(announcer);
  let announceTimer: number | undefined;
  let announcedField: Element | undefined;

  const spokenText = (node: Element) => {
    const copy = node.cloneNode(true) as Element;
    copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
    return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
  };
  const announceError = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) => {
    const error = el.dataset.error ? document.getElementById(el.dataset.error) : null;
    if (!error) return;
    const label = el.labels?.[0] ? `${spokenText(el.labels[0])}: ` : '';
    clearTimeout(announceTimer);
    announcer.textContent = '';
    announcedField = el;
    announceTimer = window.setTimeout(() => {
      announcer.textContent = label + spokenText(error);
    }, 500);
  };

  const supportsUserInvalid = CSS.supports('selector(:user-invalid)');
  const dirty = new WeakSet<Element>();
  const flagged = new WeakSet<Element>();
  const announced = new WeakSet<Element>();
  type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  const isInvalid = (el: Field) => (supportsUserInvalid ? el.matches(':user-invalid') : dirty.has(el) && !el.validity.valid);

  const syncAria = (target: EventTarget | null, announce = false) => {
    const el = target as Field;
    if (!el?.matches?.('input, select, textarea') || el.type === 'hidden' || !el.closest('form[data-contact-form]')) return;
    const invalid = isInvalid(el);
    if (!supportsUserInvalid) el.classList.toggle('user-invalid-fallback', invalid);
    if (invalid) {
      if (announce && !announced.has(el)) {
        announceError(el);
        announced.add(el);
      }
      el.setAttribute('aria-invalid', 'true');
      linkError(el, true);
      flagged.add(el);
    } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
      el.setAttribute('aria-invalid', 'false');
      linkError(el, false);
      flagged.delete(el);
      announced.delete(el);
      if (announcedField === el) {
        clearTimeout(announceTimer);
        announcer.textContent = '';
      }
    }
  };

  for (const form of forms) {
    form.querySelectorAll<Field>('input, select, textarea').forEach((el) => syncAria(el));
    form.addEventListener('blur', (e) => {
      const el = e.target as Field;
      if (el.matches?.('input, select, textarea') && (el.value !== '' || dirty.has(el))) dirty.add(el);
      syncAria(el, true);
    }, true);
    form.addEventListener('input', (e) => {
      const el = e.target as Field;
      if (el.hasAttribute('aria-invalid')) syncAria(el);
    });
    form.addEventListener('change', (e) => syncAria(e.target, true), true);
    form.addEventListener('invalid', (e) => {
      dirty.add(e.target as Element);
      announced.add(e.target as Element);
      syncAria(e.target);
    }, true);

    const status = form.querySelector<HTMLElement>('[data-form-status]');
    const button = form.querySelector<HTMLButtonElement>('[data-submit]');
    const setStatus = (text: string, kind: 'ok' | 'error' | '') => {
      if (!status) return;
      status.classList.toggle('form-status--ok', kind === 'ok');
      status.classList.toggle('form-status--error', kind === 'error');
      status.textContent = text;
    };

    // Erst nach erfolgreicher Prüfung durch den Browser (submit feuert nur bei gültigem Formular)
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (button?.dataset.busy !== undefined) return;
      if (button) {
        button.dataset.busy = '';
        button.setAttribute('aria-disabled', 'true');
      }
      setStatus('Nachricht wird gesendet …', '');
      try {
        const res = await fetch(form.action, {
          method: 'POST',
          body: new FormData(form),
          headers: { Accept: 'application/json' },
          credentials: 'same-origin',
        });
        const data = (await res.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
        if (res.ok && data?.ok) {
          form.reset();
          form.querySelectorAll<Field>('input, select, textarea').forEach((el) => {
            dirty.delete(el);
            el.classList.remove('user-invalid-fallback');
            el.setAttribute('aria-invalid', 'false');
            linkError(el, false);
          });
          setStatus(data.message ?? 'Danke für deine Nachricht!', 'ok');
        } else {
          setStatus(data?.message ?? 'Deine Nachricht konnte leider nicht gesendet werden. Bitte versuche es später noch einmal.', 'error');
        }
      } catch {
        setStatus('Keine Verbindung zum Server. Bitte prüfe deine Internetverbindung und versuche es noch einmal.', 'error');
      } finally {
        if (button) {
          delete button.dataset.busy;
          button.removeAttribute('aria-disabled');
        }
      }
    });
  }
}

initTheme();
initNav();
initSaleStatus();
initCopyButtons();
initLightbox();
initVideos();
initForms();

// Die Vorschau im Pflege-Portal tauscht Inhalte aus, ohne neu zu laden
document.addEventListener('content:updated', () => {
  initSaleStatus();
  initCopyButtons();
  syncConsentSettings();
});
