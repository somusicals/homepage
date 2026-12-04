/** Einfache Begrenzung von Anfragen pro Schlüssel (IP, E-Mail …) im Arbeitsspeicher. */

const hits = new Map<string, number[]>();
/** Zeitfenster je Schlüssel – danach wird der Eintrag beim Aufräumen verworfen (siehe Datenschutzerklärung) */
const windows = new Map<string, number>();
const DAY = 24 * 60 * 60 * 1000;

/** Liefert true, wenn die Anfrage erlaubt ist, und zählt sie. */
export function allow(key: string, limit: number, windowMs: number): boolean {
  const nowMs = Date.now();
  windows.set(key, Math.min(windowMs, DAY));
  const list = (hits.get(key) ?? []).filter((t) => nowMs - t < windowMs);
  if (list.length >= limit) {
    hits.set(key, list);
    return false;
  }
  list.push(nowMs);
  hits.set(key, list);
  return true;
}

/** Prüft, ohne zu zählen */
export function isLimited(key: string, limit: number, windowMs: number): boolean {
  const nowMs = Date.now();
  return (hits.get(key) ?? []).filter((t) => nowMs - t < windowMs).length >= limit;
}

export function count(key: string) {
  allow(key, Number.POSITIVE_INFINITY, DAY);
}

export function reset(key: string) {
  hits.delete(key);
  windows.delete(key);
}

// Aufräumen: Einträge nur so lange behalten, wie ihr Zeitfenster dauert (spätestens 24 Stunden)
setInterval(() => {
  const nowMs = Date.now();
  for (const [key, list] of hits) {
    const windowMs = windows.get(key) ?? DAY;
    const fresh = list.filter((t) => nowMs - t < windowMs);
    if (fresh.length) hits.set(key, fresh);
    else {
      hits.delete(key);
      windows.delete(key);
    }
  }
}, 60 * 1000).unref();
