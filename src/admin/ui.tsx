/** Gemeinsame Bausteine des Pflege-Portals: Icons, Dialoge, Rückfragen, Meldungen. */
import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { iconPaths, isIconName } from '../lib/icons';

/* ---------- Icon ---------- */

export function Icon({ name, class: cls }: { name: string; class?: string }) {
  if (!isIconName(name)) return null;
  return <svg class={cls ? `icon ${cls}` : 'icon'} viewBox="0 0 24 24" aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: iconPaths[name] }} />;
}

/* ---------- Modaler Dialog (natives <dialog>) ---------- */

const supportsClosedBy = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;

/** Klick außerhalb schließt – Ersatz für Browser ohne closedby="any" (Position prüfen, nicht event.target) */
function lightDismissFallback(dialog: HTMLDialogElement) {
  const outside = (e: PointerEvent) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  const down = (e: PointerEvent) => {
    pressedOutside = outside(e);
  };
  const up = (e: PointerEvent) => {
    if (pressedOutside && outside(e)) dialog.close();
  };
  dialog.addEventListener('pointerdown', down);
  dialog.addEventListener('pointerup', up);
  return () => {
    dialog.removeEventListener('pointerdown', down);
    dialog.removeEventListener('pointerup', up);
  };
}

/** Schließen wie mit Esc (löst „cancel“ aus, z. B. für die Rückfrage bei ungespeicherten Änderungen) */
function requestClose(d: HTMLDialogElement | null) {
  if (!d) return;
  const withRequest = d as HTMLDialogElement & { requestClose?: () => void };
  if (typeof withRequest.requestClose === 'function') withRequest.requestClose();
  else d.close();
}

type ModalProps = {
  open: boolean;
  onClose: (returnValue: string) => void;
  title: string;
  children: ComponentChildren;
  footer?: ComponentChildren;
  size?: 's' | 'm' | 'l' | 'xl';
  /** any = auch Klick außerhalb schließt; closerequest = nur Esc/Schließen-Button */
  dismiss?: 'any' | 'closerequest';
  /** Vor dem Schließen per Esc/Klick außerhalb fragen (z. B. ungespeicherte Änderungen) */
  onCancel?: (event: Event) => void;
  class?: string;
};

export function Modal({ open, onClose, title, children, footer, size = 'm', dismiss = 'any', onCancel, class: cls }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const onCloseRef = useRef(onClose);
  const onCancelRef = useRef(onCancel);
  onCloseRef.current = onClose;
  onCancelRef.current = onCancel;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const close = () => {
      const value = d.returnValue;
      d.returnValue = '';
      onCloseRef.current(value);
    };
    const cancel = (e: Event) => onCancelRef.current?.(e);
    d.addEventListener('close', close);
    d.addEventListener('cancel', cancel);
    const cleanup = !supportsClosedBy && dismiss === 'any' ? lightDismissFallback(d) : undefined;
    return () => {
      d.removeEventListener('close', close);
      d.removeEventListener('cancel', cancel);
      cleanup?.();
    };
  }, [dismiss]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog ref={ref} class={`modal modal--${size}${cls ? ` ${cls}` : ''}`} aria-labelledby={`${id}-title`} {...({ closedby: dismiss } as object)}>
      {open && (
        <>
          <header class="modal-head">
            <h1 id={`${id}-title`}>{title}</h1>
            <button type="button" class="btn btn--icon btn--ghost" aria-label="Schließen" onClick={() => requestClose(ref.current)}>
              <Icon name="close" />
            </button>
          </header>
          <div class="modal-body">{children}</div>
          {footer && <footer class="modal-foot">{footer}</footer>}
        </>
      )}
    </dialog>
  );
}

/* ---------- Rückfragen ---------- */

type ConfirmOptions = { title: string; message: ComponentChildren; confirmLabel: string; danger?: boolean; cancelLabel?: string };
type ConfirmState = ConfirmOptions & { resolve: (ok: boolean) => void };

let setConfirmState: ((s: ConfirmState | null) => void) | undefined;

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    if (!setConfirmState) return resolve(window.confirm(String(options.title)));
    setConfirmState({ ...options, resolve });
  });
}

export function ConfirmHost() {
  const [state, setState] = useState<ConfirmState | null>(null);
  setConfirmState = setState;
  const finish = (value: string) => {
    state?.resolve(value === 'ok');
    setState(null);
  };
  return (
    <Modal
      open={state !== null}
      onClose={finish}
      title={state?.title ?? ''}
      size="s"
      dismiss="closerequest"
      footer={
        <form method="dialog" class="modal-actions">
          <button class="btn" value="cancel" autofocus>
            {state?.cancelLabel ?? 'Abbrechen'}
          </button>
          <button class={state?.danger ? 'btn btn--danger' : 'btn btn--primary'} value="ok">
            {state?.confirmLabel}
          </button>
        </form>
      }
    >
      <div class="confirm-text">{state?.message}</div>
    </Modal>
  );
}

/* ---------- Kurze Meldungen ---------- */

type Toast = { id: number; message: string; kind: 'ok' | 'error' };
let pushToast: ((t: Toast) => void) | undefined;
let toastId = 0;

export function toast(message: string, kind: 'ok' | 'error' = 'ok') {
  pushToast?.({ id: ++toastId, message, kind });
}

export function ToastHost() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  pushToast = (t) => {
    // höchstens drei Meldungen; eine Erfolgsmeldung räumt ältere Fehlermeldungen weg (das Problem ist dann gelöst)
    setToasts((list) => [...(t.kind === 'ok' ? list.filter((x) => x.kind !== 'error') : list).slice(-2), t]);
    window.setTimeout(() => setToasts((list) => list.filter((x) => x.id !== t.id)), t.kind === 'error' ? 10000 : 4500);
  };
  // Als Popover in die oberste Ebene, damit Meldungen auch über offenen Dialogen sichtbar sind
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof el.showPopover !== 'function') return;
    try {
      if (el.matches(':popover-open')) el.hidePopover();
      if (toasts.length) el.showPopover();
    } catch {
      /* egal */
    }
  }, [toasts]);
  return (
    <div ref={ref} class="toasts" role="status" aria-live="polite" {...({ popover: 'manual' } as object)}>
      {toasts.map((t) => (
        <p key={t.id} class={`toast toast--${t.kind}`}>
          <Icon name={t.kind === 'ok' ? 'check' : 'alert'} />
          <span>{t.message}</span>
        </p>
      ))}
    </div>
  );
}

/* ---------- Hilfen ---------- */

/** Warnung beim Verlassen der Seite mit ungespeicherten Änderungen */
export function useLeaveGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span class="spinner" role={label ? 'status' : undefined}>
      {label && <span class="sr-only">{label}</span>}
    </span>
  );
}

export function Empty({ icon, title, children }: { icon: string; title: string; children?: ComponentChildren }) {
  return (
    <div class="empty">
      <Icon name={icon} />
      <p class="empty-title">{title}</p>
      {children}
    </div>
  );
}

export function PageHead({ title, intro, actions }: { title: string; intro?: ComponentChildren; actions?: ComponentChildren }) {
  return (
    <header class="page-head">
      <div>
        <h1>{title}</h1>
        {intro && <p class="page-intro">{intro}</p>}
      </div>
      {actions && <div class="page-actions">{actions}</div>}
    </header>
  );
}

export function ErrorList<E extends { label: string; message: string }>({ message, errors, onPick }: { message: string; errors?: E[]; onPick?: (e: E) => void }) {
  return (
    <div class="error-box" role="alert">
      <p>
        <Icon name="alert" />
        <strong>{message}</strong>
      </p>
      {errors && errors.length > 0 && (
        <ul>
          {errors.slice(0, 12).map((e) => (
            <li>
              {onPick ? (
                <button type="button" class="link-button" onClick={() => onPick(e)}>
                  {e.label}: {e.message}
                </button>
              ) : (
                <>
                  {e.label}: {e.message}
                </>
              )}
            </li>
          ))}
          {errors.length > 12 && <li>… und {errors.length - 12} weitere</li>}
        </ul>
      )}
    </div>
  );
}

export const formatBytes = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

const dtf = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const df = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' });
export const formatDateTime = (iso: string | null | undefined) => (iso ? `${dtf.format(new Date(iso))} Uhr` : '–');
export const formatDate = (iso: string | null | undefined) => (iso ? df.format(new Date(iso)) : '–');

export type JSXChildren = JSX.Element | JSX.Element[] | string | null;
