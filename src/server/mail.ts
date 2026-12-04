/**
 * E-Mail-Versand über SMTP (Zugangsdaten unter „E-Mail-Versand“ im Pflege-Portal).
 */
import nodemailer, { type Transporter } from 'nodemailer';
import type { SmtpDoc } from '../lib/types';
import { escapeHtml } from '../lib/tokens';
import { decrypt } from './secret';
import { getDoc } from './store';

export class MailError extends Error {}

let cachedKey = '';
let transporter: Transporter | undefined;

export function smtpConfigured(smtp: SmtpDoc = getDoc('smtp')): boolean {
  return Boolean(smtp.host && smtp.fromEmail);
}

function transport(smtp: SmtpDoc): Transporter {
  const key = JSON.stringify(smtp);
  if (transporter && key === cachedKey) return transporter;
  transporter?.close();
  transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.security === 'tls',
    requireTLS: smtp.security === 'starttls',
    ignoreTLS: smtp.security === 'none',
    auth: smtp.user ? { user: smtp.user, pass: decrypt(smtp.password) } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });
  cachedKey = key;
  return transporter;
}

export type MailInput = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: { name: string; address: string } | string;
};

export async function sendMail(input: MailInput, smtp: SmtpDoc = getDoc('smtp')) {
  if (!smtpConfigured(smtp)) throw new MailError('Der E-Mail-Versand ist noch nicht eingerichtet.');
  try {
    await transport(smtp).sendMail({
      from: { name: smtp.fromName || getDoc('site').club.name, address: smtp.fromEmail },
      to: input.to,
      replyTo: input.replyTo,
      subject: input.subject.replace(/[\r\n]+/g, ' ').slice(0, 200),
      text: input.text,
      html: input.html ?? textToHtml(input.text),
    });
  } catch (err) {
    throw new MailError(describeMailError(err));
  }
}

/** Verständliche Fehlermeldung für typische SMTP-Probleme */
export function describeMailError(err: unknown): string {
  const e = err as { code?: string; responseCode?: number; message?: string };
  if (e.code === 'EAUTH' || e.responseCode === 535) return 'Anmeldung am SMTP-Server fehlgeschlagen – Benutzername oder Passwort prüfen.';
  if (e.code === 'ECONNREFUSED') return 'Der SMTP-Server ist nicht erreichbar (Verbindung abgelehnt) – Server und Port prüfen.';
  if (e.code === 'ETIMEDOUT' || e.code === 'ESOCKET' || e.code === 'ECONNECTION')
    return 'Keine Verbindung zum SMTP-Server – Server, Port und Verschlüsselung prüfen.';
  if (e.code === 'EDNS' || e.code === 'ENOTFOUND') return 'Der SMTP-Server wurde nicht gefunden – Schreibweise prüfen.';
  if (e.responseCode === 550 || e.responseCode === 553 || e.responseCode === 554)
    return `Der SMTP-Server hat die Nachricht abgelehnt (${e.responseCode}). Ist die Absenderadresse erlaubt?`;
  return `E-Mail konnte nicht gesendet werden: ${e.message ?? 'unbekannter Fehler'}`;
}

export function textToHtml(text: string): string {
  const body = escapeHtml(text)
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`)
    .join('\n');
  return `<!doctype html><html lang="de"><body style="font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: 15px; line-height: 1.55; color: #18141d;">${body}</body></html>`;
}
