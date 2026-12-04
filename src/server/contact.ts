/**
 * Kontaktformular: Prüfen, Weiterleiten an die gewählte Adresse (Antworten gehen per Reply-To
 * direkt an den Absender) und Eingangsbestätigung an den Absender.
 */
import { applyTokensText, buildTokenContext } from '../lib/tokens';
import type { ContactDoc } from '../lib/types';
import { config } from './config';
import { describeMailError, MailError, sendMail, smtpConfigured } from './mail';
import { allow } from './ratelimit';
import { sign, verify } from './secret';
import { getDoc, shopUrl } from './store';

export const contactErrors = {
  invalid: 'Bitte prüfe deine Angaben – es fehlt etwas oder ein Feld ist nicht korrekt ausgefüllt.',
  expired: 'Das Formular war zu lange geöffnet. Bitte lade die Seite neu und sende deine Nachricht noch einmal.',
  limit: 'Du hast in kurzer Zeit sehr viele Nachrichten gesendet. Bitte versuche es später noch einmal.',
  unavailable: 'Das Kontaktformular ist gerade nicht verfügbar. Bitte schreib uns direkt eine E-Mail.',
  failed: 'Deine Nachricht konnte leider nicht gesendet werden. Bitte versuche es später noch einmal oder schreib uns direkt eine E-Mail.',
} as const;

export type ContactErrorCode = keyof typeof contactErrors;

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;
const MIN_SECONDS = 3;
const MAX_AGE_MS = 3 * 24 * 3600_000;

/** Signierter Zeitstempel: hält einfache Bots ab, die sofort absenden */
export function formToken(): string {
  const ts = String(Date.now());
  return `${ts}.${sign('contact', ts)}`;
}

function tokenAge(token: string): number | null {
  const [ts, sig] = token.split('.');
  if (!ts || !sig || !/^\d{10,16}$/.test(ts) || !verify('contact', ts, sig)) return null;
  return Date.now() - Number(ts);
}

export function contactAvailable(contact: ContactDoc = getDoc('contact')): boolean {
  return contact.enabled && contact.recipients.length > 0 && smtpConfigured();
}

/** Thema anhand von Kürzel oder Position finden */
export function findRecipient(contact: ContactDoc, value: string) {
  return contact.recipients.find((r, i) => (r.key && r.key === value) || String(i) === value);
}

export const recipientValue = (r: ContactDoc['recipients'][number], i: number) => r.key || String(i);

type Input = { thema: string; name: string; email: string; nachricht: string; website: string; t: string };

export type ContactResult = { ok: true; message: string } | { ok: false; code: ContactErrorCode; message: string; fields?: string[] };

const fail = (code: ContactErrorCode, fields?: string[]): ContactResult => ({ ok: false, code, message: contactErrors[code], fields });

const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();

export async function handleContact(input: Input, ip: string): Promise<ContactResult> {
  const contact = getDoc('contact');
  if (!contactAvailable(contact)) return fail('unavailable');

  const name = oneLine(input.name).slice(0, 200);
  const email = oneLine(input.email).toLowerCase();
  const message = input.nachricht.replace(/\r\n?/g, '\n').trim();
  const recipient = findRecipient(contact, input.thema);

  const bad: string[] = [];
  if (!recipient) bad.push('thema');
  if (name.length < 1 || name.length > 100) bad.push('name');
  if (!EMAIL_RE.test(email) || email.length > 200) bad.push('email');
  if (message.length < 10 || message.length > 5000) bad.push('nachricht');
  if (bad.length) return fail('invalid', bad);

  const age = tokenAge(input.t);
  if (age === null || age > MAX_AGE_MS) return fail('expired');

  // Spam-Falle ausgefüllt oder unmenschlich schnell: so tun, als wäre alles gut
  const success: ContactResult = { ok: true, message: contact.successMessage };
  if (input.website.trim() !== '' || age < MIN_SECONDS * 1000) return success;

  if (!allow(`contact:ip:${ip}`, 5, 3600_000) || !allow(`contact:to:${email}`, 3, 24 * 3600_000) || !allow('contact:all', 100, 24 * 3600_000)) {
    return fail('limit');
  }

  const site = getDoc('site');
  const host = new URL(config.siteUrl).host;
  const subject = `${contact.subjectPrefix ? `${contact.subjectPrefix} ` : ''}${recipient!.label}: ${name}`;
  const text = [
    `Neue Nachricht über das Kontaktformular auf ${host}`,
    '',
    `Thema:  ${recipient!.label}`,
    `Name:   ${name}`,
    `E-Mail: ${email}`,
    '',
    '----------------------------------------',
    message,
    '----------------------------------------',
    '',
    `Antworten: Einfach auf diese E-Mail antworten – die Antwort geht direkt an ${name} <${email}>.`,
  ].join('\n');

  try {
    await sendMail({ to: recipient!.email, subject, text, replyTo: { name, address: email } });
  } catch (err) {
    console.error('[kontakt] Versand fehlgeschlagen:', err instanceof MailError ? err.message : describeMailError(err));
    return fail('failed');
  }

  if (contact.confirmation.enabled) {
    const tokens = buildTokenContext(site, getDoc('season'), shopUrl());
    tokens.name = { text: name };
    tokens.thema = { text: recipient!.label };
    let body = applyTokensText(contact.confirmation.text, tokens);
    if (contact.confirmation.includeCopy) body += `\n\n---- Deine Nachricht ----\n${message}`;
    try {
      await sendMail({ to: email, subject: applyTokensText(contact.confirmation.subject, tokens), text: body });
    } catch (err) {
      // Die eigentliche Nachricht ist angekommen – nur die Bestätigung fehlt
      console.error('[kontakt] Bestätigung fehlgeschlagen:', err instanceof MailError ? err.message : describeMailError(err));
    }
  }
  return success;
}
