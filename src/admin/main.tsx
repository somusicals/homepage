/**
 * Einstieg des Pflege-Portals: lädt die App, die die Seite braucht (data-app), mit ihren Startdaten.
 */
import { render, type ComponentType } from 'preact';
import { ConfirmHost, ToastHost } from './ui';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AppModule = { default: ComponentType<any> };
const apps: Record<string, () => Promise<AppModule>> = {
  pages: () => import('./apps/Pages'),
  'page-editor': () => import('./apps/PageEditor'),
  news: () => import('./apps/News'),
  'news-editor': () => import('./apps/NewsEditor'),
  media: () => import('./apps/MediaLibrary'),
  doc: () => import('./apps/DocEditor'),
  design: () => import('./apps/Design'),
  users: () => import('./apps/Users'),
  account: () => import('./apps/Account'),
  backups: () => import('./apps/Backups'),
  releases: () => import('./apps/Releases'),
};

const root = document.getElementById('app');
const name = root?.dataset.app ?? '';
if (root && apps[name]) {
  const data = JSON.parse(document.getElementById('app-data')?.textContent || '{}') as Record<string, unknown>;
  void apps[name]()
    .then(({ default: App }) =>
      render(
        <>
          <App {...data} />
          <ConfirmHost />
          <ToastHost />
        </>,
        root,
      ),
    )
    .catch((err) => {
      console.error(err);
      root.innerHTML = '';
      const p = document.createElement('p');
      p.className = 'error-box';
      p.textContent = 'Dieser Bereich konnte nicht geladen werden. Bitte lade die Seite neu.';
      root.append(p);
    });
}

// Handy-Menü nach Auswahl schließen
document.querySelectorAll<HTMLAnchorElement>('#adm-nav a').forEach((a) =>
  a.addEventListener('click', () => {
    const nav = document.getElementById('adm-nav');
    if (nav?.matches(':popover-open')) nav.hidePopover();
  }),
);
