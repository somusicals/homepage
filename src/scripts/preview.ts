/**
 * Vorschau im Pflege-Portal (läuft im iframe des Seiten-Editors):
 * Klick auf einen Abschnitt oder ein Element wählt es im Editor aus; Links und Formulare sind gesperrt.
 */
const ORIGIN = location.origin;
const inFrame = window.parent !== window;
const scrollKey = `preview-scroll:${location.pathname}`;

function post(message: Record<string, unknown>) {
  if (inFrame) window.parent.postMessage({ source: 'cms-preview', ...message }, ORIGIN);
}

// Scroll-Position beim Neuladen nach dem Speichern behalten
try {
  const y = Number(sessionStorage.getItem(scrollKey) ?? '');
  if (y > 0) {
    history.scrollRestoration = 'manual';
    window.scrollTo(0, y);
    requestAnimationFrame(() => window.scrollTo(0, y));
  }
} catch {
  /* egal */
}
let scrollTimer: number | undefined;
window.addEventListener(
  'scroll',
  () => {
    clearTimeout(scrollTimer);
    scrollTimer = window.setTimeout(() => {
      try {
        sessionStorage.setItem(scrollKey, String(Math.round(window.scrollY)));
      } catch {
        /* egal */
      }
    }, 120);
  },
  { passive: true },
);

document.addEventListener(
  'click',
  (event) => {
    const target = event.target as Element | null;
    if (!target) return;
    // Galerie-Großansicht & IBAN-Kopieren dürfen funktionieren, Navigation nicht
    const link = target.closest('a');
    if (link) event.preventDefault();
    const el = target.closest<HTMLElement>('[data-el]');
    const block = target.closest<HTMLElement>('[data-block]');
    if (!block) return;
    event.preventDefault();
    event.stopPropagation();
    post({ type: 'select', block: block.dataset.block, element: el?.dataset.el ?? null });
  },
  true,
);

document.addEventListener('submit', (event) => event.preventDefault(), true);

let lastHighlight: { block: string | null; element: string | null } = { block: null, element: null };

function highlight(blockId: string | null, elementId: string | null, scroll: boolean) {
  lastHighlight = { block: blockId, element: elementId };
  for (const n of document.querySelectorAll('[data-selected]')) n.removeAttribute('data-selected');
  const node =
    (elementId && document.querySelector<HTMLElement>(`[data-el="${CSS.escape(elementId)}"]`)) ||
    (blockId && document.querySelector<HTMLElement>(`[data-block="${CSS.escape(blockId)}"]`));
  if (!node) return;
  node.setAttribute('data-selected', '');
  if (scroll) {
    const r = node.getBoundingClientRect();
    if (r.bottom < 80 || r.top > window.innerHeight - 80) node.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

window.addEventListener('message', (event) => {
  if (event.origin !== ORIGIN || event.source !== window.parent) return;
  const data = event.data as { source?: string; type?: string; block?: string | null; element?: string | null; scroll?: boolean };
  if (data?.source !== 'cms-editor') return;
  if (data.type === 'highlight') highlight(data.block ?? null, data.element ?? null, data.scroll !== false);
  if (data.type === 'render') void render((data as { blocks?: unknown }).blocks);
});

/* ---------- Änderungen ohne Neuladen übernehmen ---------- */

let controller: AbortController | undefined;

/** Lässt den Server die Seite mit den (noch ungespeicherten) Abschnitten rendern und tauscht nur Geändertes aus */
async function render(blocks: unknown) {
  if (!Array.isArray(blocks)) return;
  controller?.abort();
  const own = new AbortController();
  controller = own;
  try {
    const res = await fetch(location.href, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/html' },
      body: JSON.stringify({ blocks }),
      credentials: 'same-origin',
      signal: own.signal,
    });
    if (!res.ok) throw new Error(String(res.status));
    const html = await res.text();
    if (own.signal.aborted) return;
    const next = new DOMParser().parseFromString(html, 'text/html');
    const main = document.getElementById('inhalt');
    const nextMain = next.getElementById('inhalt');
    if (!main || !nextMain) throw new Error('Seite ohne Inhalt');
    await swapStylesheet(next);
    if (own.signal.aborted) return;
    if (next.title && document.title !== next.title) document.title = next.title;
    morphChildren(main, nextMain);
    highlight(lastHighlight.block, lastHighlight.element, false);
    document.dispatchEvent(new CustomEvent('content:updated'));
    post({ type: 'rendered' });
  } catch (err) {
    if ((err as Error).name === 'AbortError') return;
    // Im Zweifel die ganze Vorschau neu laden (z. B. nach Ablauf der Anmeldung)
    post({ type: 'render-failed' });
  }
}

/** Design- und Bildausschnitt-Stylesheet (/theme.css?v=…) wechseln, ohne dass die Seite kurz ungestylt erscheint */
function swapStylesheet(next: Document): Promise<void> {
  const current = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"][href^="/theme.css"]');
  const wanted = next.querySelector<HTMLLinkElement>('link[rel="stylesheet"][href^="/theme.css"]');
  if (!current || !wanted || current.getAttribute('href') === wanted.getAttribute('href')) return Promise.resolve();
  return new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = wanted.getAttribute('href')!;
    const done = () => {
      current.remove();
      resolve();
    };
    link.addEventListener('load', done, { once: true });
    link.addEventListener('error', done, { once: true });
    current.after(link);
  });
}

/** Schlüssel, an dem Abschnitte und Elemente auch nach dem Verschieben wiedererkannt werden */
function keyOf(node: Node): string | null {
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const el = node as Element;
  const block = el.getAttribute('data-block');
  if (block) return `b:${block}`;
  const element = el.getAttribute('data-el');
  if (element) return `e:${element}`;
  return null;
}

/** Vom Skript gesetzte Zustände, die beim Abgleich erhalten bleiben */
const KEEP_ATTRIBUTES = new Set(['data-selected', 'data-state', 'data-past', 'data-copied']);

function morph(from: Node, to: Node): Node {
  if (from.nodeType !== to.nodeType || from.nodeName !== to.nodeName) {
    const fresh = document.importNode(to, true);
    from.parentNode?.replaceChild(fresh, from);
    return fresh;
  }
  if (from.nodeType === Node.TEXT_NODE || from.nodeType === Node.COMMENT_NODE) {
    if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue;
    return from;
  }
  if (from.nodeType !== Node.ELEMENT_NODE) return from;
  const a = from as Element;
  const b = to as Element;
  for (const attr of [...a.attributes]) {
    if (!b.hasAttribute(attr.name) && !KEEP_ATTRIBUTES.has(attr.name)) a.removeAttribute(attr.name);
  }
  for (const attr of [...b.attributes]) {
    if (a.getAttribute(attr.name) !== attr.value) a.setAttribute(attr.name, attr.value);
  }
  morphChildren(a, b);
  return a;
}

function morphChildren(from: Element, to: Element) {
  const keyed = new Map<string, ChildNode>();
  for (const child of from.childNodes) {
    const key = keyOf(child);
    if (key) keyed.set(key, child);
  }
  let cursor: ChildNode | null = from.firstChild;
  for (const target of [...to.childNodes]) {
    const key = keyOf(target);
    let match: ChildNode | null = null;
    if (key) match = keyed.get(key) ?? null;
    else if (cursor && !keyOf(cursor) && cursor.nodeType === target.nodeType && cursor.nodeName === target.nodeName) match = cursor;
    if (match) {
      if (key) keyed.delete(key);
      if (match !== cursor) from.insertBefore(match, cursor);
      const result = (match as Element).isEqualNode?.(target) ? match : (morph(match, target) as ChildNode);
      cursor = result.nextSibling;
    } else {
      from.insertBefore(document.importNode(target, true), cursor);
    }
  }
  while (cursor) {
    const next: ChildNode | null = cursor.nextSibling;
    cursor.remove();
    cursor = next;
  }
}

post({ type: 'ready' });
