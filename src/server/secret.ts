/**
 * Anwendungsschlüssel für Signaturen (Formular-Zeitstempel) und Verschlüsselung (gespeicherte Zugangsdaten,
 * Sicherungen). Kommt aus APP_SECRET oder wird beim ersten Start in DATA_DIR/secret.key erzeugt.
 * APP_SECRET darf auch die Form "base64:…" haben – so lässt sich der Wiederherstellungsschlüssel einer
 * anderen Installation (mit secret.key) direkt übernehmen.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config';

let key: Buffer | undefined;

function masterKey(): Buffer {
  if (key) return key;
  if (config.appSecret) {
    if (config.appSecret.startsWith('base64:')) {
      const raw = Buffer.from(config.appSecret.slice(7), 'base64');
      if (raw.length < 32) throw new Error('APP_SECRET (base64:…) ist zu kurz');
      key = raw;
    } else {
      key = crypto.createHash('sha256').update(config.appSecret).digest();
    }
    return key;
  }
  const file = path.join(config.dataDir, 'secret.key');
  fs.mkdirSync(config.dataDir, { recursive: true });
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, crypto.randomBytes(32).toString('base64'), { mode: 0o600, flag: 'wx' });
  }
  key = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64');
  if (key.length < 32) throw new Error('secret.key ist ungültig');
  return key;
}

/** Woher der Schlüssel kommt: aus der Umgebung (APP_SECRET) oder aus DATA_DIR/secret.key */
export const keySource = (): 'env' | 'file' => (config.appSecret ? 'env' : 'file');

/** Schlüssel, mit dem eine neue Installation diese Sicherungen öffnen kann (als APP_SECRET eintragen) */
export function recoveryKey(): string {
  return config.appSecret ?? `base64:${masterKey().toString('base64')}`;
}

/** Schlüssel für eine Sicherungsdatei (pro Datei eigenes Salz) */
export function backupFileKey(salt: Buffer): Buffer {
  return Buffer.from(crypto.hkdfSync('sha256', masterKey(), salt, 'homepage-backup-v1', 32));
}

const subKey = (purpose: string) => crypto.createHmac('sha256', masterKey()).update(`app:${purpose}`).digest();

export function sign(purpose: string, value: string): string {
  return crypto.createHmac('sha256', subKey(purpose)).update(value).digest('base64url');
}

export function verify(purpose: string, value: string, signature: string): boolean {
  const expected = Buffer.from(sign(purpose, value));
  const given = Buffer.from(signature);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

export function encrypt(plain: string): string {
  if (!plain) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', subKey('encrypt'), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `v1:${iv.toString('base64url')}:${cipher.getAuthTag().toString('base64url')}:${data.toString('base64url')}`;
}

export function decrypt(value: string): string {
  // Ältere Versionen haben gespeicherte Geheimnisse beim Speichern erneut verschlüsselt – Schichten auspacken
  let plain = decryptOnce(value);
  for (let i = 0; i < 20 && /^v1:[\w-]+:[\w-]+:[\w-]+$/.test(plain); i++) {
    const inner = decryptOnce(plain);
    if (!inner) break;
    plain = inner;
  }
  return plain;
}

function decryptOnce(value: string): string {
  if (!value) return '';
  const [v, iv, tag, data] = value.split(':');
  if (v !== 'v1' || !iv || !tag || !data) return '';
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', subKey('encrypt'), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

/** true, wenn value ein mit diesem Schlüssel verschlüsselter Wert ist (Format v1:… und lässt sich öffnen) */
export function isEncrypted(value: string): boolean {
  return /^v1:[\w-]+:[\w-]+:[\w-]+$/.test(value) && decryptOnce(value) !== '';
}

export const randomToken =(bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
