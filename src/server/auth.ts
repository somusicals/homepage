/**
 * Benutzer, Passwörter und Sitzungen für das Pflege-Portal.
 */
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import type { Role, User } from '../lib/types';
import { all, audit, get, now, run, tx } from './db';
import { allow, isLimited, reset } from './ratelimit';
import { randomToken, sha256 } from './secret';

const scrypt = promisify(crypto.scrypt) as (pw: string, salt: Buffer, keylen: number, opts: crypto.ScryptOptions) => Promise<Buffer>;

export const SESSION_COOKIE = 'cms_admin';
const SESSION_MAX_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_IDLE_MS = 7 * 24 * 60 * 60 * 1000;
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 96 * 1024 * 1024 };

/* ---------- Passwörter ---------- */

export function passwordProblem(pw: string): string | null {
  if (pw.length < 10) return 'Das Passwort muss mindestens 10 Zeichen lang sein.';
  if (pw.length > 200) return 'Das Passwort ist zu lang.';
  if (/^(.)\1+$/.test(pw)) return 'Das Passwort ist zu einfach.';
  return null;
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(pw.normalize('NFKC'), salt, 32, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

const DUMMY_HASH = `scrypt$${SCRYPT.N}$8$1$${Buffer.alloc(16).toString('base64url')}$${Buffer.alloc(32).toString('base64url')}`;

export async function verifyPassword(pw: string, stored: string | null): Promise<boolean> {
  const [algo, n, r, p, salt, hash] = (stored ?? DUMMY_HASH).split('$');
  if (algo !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const actual = await scrypt(pw.normalize('NFKC'), Buffer.from(salt, 'base64url'), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: SCRYPT.maxmem,
  });
  return stored !== null && crypto.timingSafeEqual(expected, actual);
}

/* ---------- Benutzer ---------- */

type UserRow = {
  id: number;
  email: string;
  name: string;
  role: Role;
  password_hash: string | null;
  disabled: number;
  created_at: string;
  last_login_at: string | null;
};

const toUser = (r: UserRow): User => ({
  id: r.id,
  email: r.email,
  name: r.name,
  role: r.role,
  disabled: r.disabled === 1,
  createdAt: r.created_at,
  lastLoginAt: r.last_login_at,
});

export function userCount(): number {
  return get<{ n: number }>('SELECT COUNT(*) AS n FROM users')?.n ?? 0;
}

export function listUsers(): User[] {
  return all<UserRow>('SELECT * FROM users ORDER BY name COLLATE NOCASE').map(toUser);
}

export function getUser(id: number): User | undefined {
  const r = get<UserRow>('SELECT * FROM users WHERE id = ?', id);
  return r ? toUser(r) : undefined;
}

export function getUserByEmail(email: string): User | undefined {
  const r = get<UserRow>('SELECT * FROM users WHERE email = ?', email.trim());
  return r ? toUser(r) : undefined;
}

export async function createUser(input: { email: string; name: string; role: Role; password?: string }, actorId: number | null): Promise<User> {
  const email = input.email.trim().toLowerCase();
  if (getUserByEmail(email)) throw new AuthError('Es gibt schon einen Zugang mit dieser E-Mail-Adresse.');
  const hash = input.password ? await hashPassword(input.password) : null;
  const res = run(
    'INSERT INTO users (email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?)',
    email,
    input.name.trim(),
    input.role,
    hash,
    now(),
  );
  audit(actorId, 'user.create', email);
  return getUser(Number(res.lastInsertRowid))!;
}

export function adminCount(exceptId?: number): number {
  return get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled = 0 AND id != ?", exceptId ?? -1)?.n ?? 0;
}

export function updateUser(id: number, input: { name: string; email: string; role: Role; disabled: boolean }, actorId: number | null) {
  const existing = getUser(id);
  if (!existing) throw new AuthError('Zugang nicht gefunden.');
  const email = input.email.trim().toLowerCase();
  const other = getUserByEmail(email);
  if (other && other.id !== id) throw new AuthError('Es gibt schon einen Zugang mit dieser E-Mail-Adresse.');
  if ((input.role !== 'admin' || input.disabled) && existing.role === 'admin' && adminCount(id) === 0) {
    throw new AuthError('Es muss mindestens einen aktiven Administrator geben.');
  }
  run('UPDATE users SET name = ?, email = ?, role = ?, disabled = ? WHERE id = ?', input.name.trim(), email, input.role, input.disabled ? 1 : 0, id);
  if (input.disabled) run('DELETE FROM sessions WHERE user_id = ?', id);
  audit(actorId, 'user.update', email);
}

export function deleteUser(id: number, actorId: number | null) {
  const user = getUser(id);
  if (!user) return;
  if (user.role === 'admin' && adminCount(id) === 0) throw new AuthError('Der letzte Administrator kann nicht gelöscht werden.');
  run('DELETE FROM users WHERE id = ?', id);
  audit(actorId, 'user.delete', user.email);
}

export async function setPassword(userId: number, pw: string, keepSessionToken?: string) {
  const problem = passwordProblem(pw);
  if (problem) throw new AuthError(problem);
  const hash = await hashPassword(pw);
  tx(() => {
    run('UPDATE users SET password_hash = ? WHERE id = ?', hash, userId);
    run('DELETE FROM sessions WHERE user_id = ? AND id != ?', userId, keepSessionToken ? sha256(keepSessionToken) : '');
    run("DELETE FROM tokens WHERE user_id = ? AND purpose IN ('reset', 'invite')", userId);
  });
  audit(userId, 'user.password');
}

export class AuthError extends Error {}

/* ---------- Anmeldung ---------- */

const LOGIN_WINDOW = 15 * 60 * 1000;

export async function login(emailInput: string, password: string, ip: string, userAgent: string): Promise<{ user: User; token: string }> {
  const email = emailInput.trim().toLowerCase();
  if (isLimited(`login-ip:${ip}`, 20, LOGIN_WINDOW) || isLimited(`login-mail:${email}`, 8, LOGIN_WINDOW)) {
    throw new AuthError('Zu viele Anmeldeversuche. Bitte warte 15 Minuten.');
  }
  const row = get<UserRow>('SELECT * FROM users WHERE email = ?', email);
  const ok = await verifyPassword(password, row?.password_hash ?? null);
  if (!row || !ok || row.disabled) {
    allow(`login-ip:${ip}`, Number.POSITIVE_INFINITY, LOGIN_WINDOW);
    allow(`login-mail:${email}`, Number.POSITIVE_INFINITY, LOGIN_WINDOW);
    throw new AuthError('E-Mail-Adresse oder Passwort ist falsch.');
  }
  reset(`login-mail:${email}`);
  run('UPDATE users SET last_login_at = ? WHERE id = ?', now(), row.id);
  const token = createSession(row.id, userAgent);
  audit(row.id, 'user.login');
  return { user: toUser(row), token };
}

export function createSession(userId: number, userAgent: string): string {
  const token = randomToken(32);
  const ts = Date.now();
  run(
    'INSERT INTO sessions (id, user_id, created_at, expires_at, last_seen_at, user_agent) VALUES (?, ?, ?, ?, ?, ?)',
    sha256(token),
    userId,
    new Date(ts).toISOString(),
    new Date(ts + SESSION_MAX_MS).toISOString(),
    new Date(ts).toISOString(),
    userAgent.slice(0, 200),
  );
  // abgelaufene Sitzungen aufräumen
  run('DELETE FROM sessions WHERE expires_at < ? OR last_seen_at < ?', now(), new Date(ts - SESSION_IDLE_MS).toISOString());
  return token;
}

export function sessionUser(token: string | undefined): User | null {
  if (!token || token.length > 100) return null;
  const id = sha256(token);
  const row = get<UserRow & { expires_at: string; last_seen_at: string }>(
    'SELECT u.*, s.expires_at, s.last_seen_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?',
    id,
  );
  if (!row || row.disabled) return null;
  const ts = Date.now();
  if (Date.parse(row.expires_at) < ts || Date.parse(row.last_seen_at) < ts - SESSION_IDLE_MS) {
    run('DELETE FROM sessions WHERE id = ?', id);
    return null;
  }
  if (Date.parse(row.last_seen_at) < ts - 5 * 60 * 1000) run('UPDATE sessions SET last_seen_at = ? WHERE id = ?', now(), id);
  return toUser(row);
}

export function destroySession(token: string | undefined) {
  if (token) run('DELETE FROM sessions WHERE id = ?', sha256(token));
}

export function destroyOtherSessions(userId: number, keepToken: string | undefined) {
  run('DELETE FROM sessions WHERE user_id = ? AND id != ?', userId, keepToken ? sha256(keepToken) : '');
}

export function sessionCount(userId: number): number {
  return get<{ n: number }>('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', userId)?.n ?? 0;
}

/* ---------- Einmal-Links (Passwort setzen / zurücksetzen) ---------- */

export function createToken(userId: number, purpose: 'reset' | 'invite', hours: number): string {
  const token = randomToken(32);
  run("DELETE FROM tokens WHERE user_id = ? AND purpose = ?", userId, purpose);
  run('INSERT INTO tokens (id, user_id, purpose, expires_at) VALUES (?, ?, ?, ?)', sha256(token), userId, purpose, new Date(Date.now() + hours * 3600_000).toISOString());
  return token;
}

export function peekToken(token: string): { userId: number; purpose: string } | null {
  if (!token || token.length > 100) return null;
  const row = get<{ user_id: number; purpose: string; expires_at: string }>('SELECT user_id, purpose, expires_at FROM tokens WHERE id = ?', sha256(token));
  if (!row || Date.parse(row.expires_at) < Date.now()) return null;
  return { userId: row.user_id, purpose: row.purpose };
}

export function consumeToken(token: string) {
  run('DELETE FROM tokens WHERE id = ?', sha256(token));
}

/* ---------- Ersteinrichtung ---------- */

let setupCode: string | null = null;

/** Einrichtungscode, solange es noch keinen Zugang gibt (wird beim Start ins Log geschrieben) */
export function currentSetupCode(): string | null {
  if (userCount() > 0) {
    setupCode = null;
    return null;
  }
  if (!setupCode) {
    const raw = crypto.randomBytes(9).toString('base64url').toUpperCase().replace(/[^A-Z0-9]/g, 'X');
    setupCode = `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
    const line = '='.repeat(64);
    console.log(`\n${line}\n  Pflege-Portal einrichten: /admin/einrichtung\n  Einrichtungscode: ${setupCode}\n${line}\n`);
  }
  return setupCode;
}

export function checkSetupCode(code: string): boolean {
  const expected = currentSetupCode();
  if (!expected) return false;
  const a = Buffer.from(code.trim().toUpperCase());
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
