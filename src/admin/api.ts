/** Aufrufe der Schnittstelle /api/admin/… */

export type FieldError = { path: string; label: string; message: string };

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public errors: FieldError[] = [],
    public data: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

type Body = FormData | Record<string, unknown> | unknown[] | undefined;

export async function api<T = Record<string, unknown>>(method: string, path: string, body?: Body): Promise<T> {
  const isForm = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`/api/admin/${path}`, {
      method,
      credentials: 'same-origin',
      headers: isForm || body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: isForm ? body : body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Keine Verbindung zum Server. Bitte prüfe deine Internetverbindung.');
  }
  let data: Record<string, unknown>;
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = { ok: false, message: res.status === 413 ? 'Die Datei ist zu groß.' : `Der Server antwortet nicht wie erwartet (${res.status}).` };
  }
  if (res.status === 401) {
    window.location.href = `/admin/anmelden?weiter=${encodeURIComponent(location.pathname + location.search)}`;
  }
  if (!res.ok || data.ok === false) {
    throw new ApiError(res.status, String(data.message ?? 'Unbekannter Fehler'), (data.errors as FieldError[]) ?? [], data);
  }
  return data as T;
}

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Fehler nach Pfad (z. B. "shows.2.start") für die Anzeige am Feld */
export function errorMap(errors: FieldError[]): Map<string, string> {
  return new Map(errors.map((e) => [e.path, e.message]));
}
