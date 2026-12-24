import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { one, query, getSetting, setSetting } from './db.js';

// Sessions are short on purpose: the cookie dies with the browser, an idle dashboard signs out
// after IDLE_MINUTES, and no session lives longer than MAX_HOURS even when in use.
const IDLE_MINUTES = 20;
const MAX_HOURS = 8;
const REFRESH_AFTER_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', 11);

export const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

export function randomCode() {
  // Human-friendly code like 7KQ2-M9XD-4TPH-B3NW (no 0/O/1/I).
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(16);
  let out = '';
  for (let i = 0; i < 16; i++) {
    out += alphabet[bytes[i] % alphabet.length];
    if (i % 4 === 3 && i < 15) out += '-';
  }
  return out;
}

export const normalizeCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

let cachedSecret;
async function secret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (cachedSecret) return cachedSecret;
  let s = await getSetting('session_secret');
  if (!s) {
    s = randomToken(48);
    await query(
      'INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING',
      ['session_secret', s],
    );
    s = await getSetting('session_secret');
  }
  cachedSecret = s;
  return s;
}

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');

async function sign(payload) {
  const body = b64(payload);
  const sig = crypto.createHmac('sha256', await secret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

async function verify(token) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', await secret()).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function isSecure(req) {
  return (req.headers['x-forwarded-proto'] || '').includes('https') || process.env.VERCEL === '1';
}
// On HTTPS the __Host- prefix makes the browser refuse the cookie unless it is Secure, host-only and Path=/.
const cookieName = (req) => (isSecure(req) ? '__Host-cnj_session' : 'cnj_session');

function writeCookie(req, res, value, clear = false) {
  const parts = [`${cookieName(req)}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Strict'];
  if (clear) parts.push('Max-Age=0');
  if (isSecure(req)) parts.push('Secure');
  const old = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', [...(Array.isArray(old) ? old : old ? [old] : []).filter((c) => !c.startsWith(`${cookieName(req)}=`)), parts.join('; ')]);
}

async function issue(req, res, uid, tv, abs) {
  const now = Date.now();
  const token = await sign({ uid, tv, iat: now, exp: Math.min(now + IDLE_MINUTES * 6e4, abs), abs });
  writeCookie(req, res, token);
}

export async function startSession(req, res, user) {
  await issue(req, res, user.id, user.token_version, Date.now() + MAX_HOURS * 36e5);
}

export function endSession(req, res) {
  writeCookie(req, res, '', true);
}

// Pass res to slide the idle timer forward on activity.
export async function currentUser(req, res) {
  const payload = await verify(parseCookies(req)[cookieName(req)]);
  if (!payload || !payload.abs || payload.abs < Date.now()) return null;
  const user = await one(
    "SELECT id, email, name, role, status, token_version FROM users WHERE id = $1 AND status = 'active'",
    [payload.uid],
  );
  if (!user || user.token_version !== payload.tv) return null;
  if (res && Date.now() - (payload.iat || 0) > REFRESH_AFTER_MS) await issue(req, res, user.id, user.token_version, payload.abs);
  return user;
}

// Signs a user out on every device by invalidating all their session cookies.
export async function revokeSessions(userId) {
  await query('UPDATE users SET token_version = token_version + 1 WHERE id = $1', [userId]);
}

export const hashPassword = (pw) => bcrypt.hash(pw, 11);

export function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Password must be at least 8 characters.';
  if (pw.length > 200) return 'Password is too long.';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Use at least one letter and one number.';
  return null;
}

// Returns { user } on success or { error } on failure. Locks the account after repeated failures.
export async function checkLogin(email, password) {
  const user = await one('SELECT * FROM users WHERE lower(email) = lower($1)', [String(email || '').trim()]);
  const generic = { error: 'Email or password is incorrect.' };
  if (!user || !user.password_hash) {
    await bcrypt.compare(String(password || ''), DUMMY_HASH);
    return generic;
  }
  if (user.status === 'disabled') return { error: 'This account has been disabled.' };
  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    return { error: `Too many attempts. Try again in ${LOCK_MINUTES} minutes or reset your password.` };
  }
  const ok = await bcrypt.compare(String(password || ''), user.password_hash);
  if (!ok) {
    const attempts = user.failed_attempts + 1;
    const lock = attempts >= MAX_ATTEMPTS;
    await query(
      `UPDATE users SET failed_attempts = $2,
         locked_until = CASE WHEN $3 THEN now() + interval '${LOCK_MINUTES} minutes' ELSE locked_until END
       WHERE id = $1`,
      [user.id, lock ? 0 : attempts, lock],
    );
    return generic;
  }
  if (user.status !== 'active') return { error: 'Finish setting up your account from your invite link first.' };
  await query('UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login = now() WHERE id = $1', [user.id]);
  return { user };
}

// One-time links for invites and password resets. Only the hash is stored.
export async function createLinkToken(userId, kind, hours) {
  const token = randomToken(32);
  await query("UPDATE tokens SET used_at = now() WHERE user_id = $1 AND kind = $2 AND used_at IS NULL", [userId, kind]);
  await query(
    `INSERT INTO tokens (user_id, kind, token_hash, expires_at) VALUES ($1, $2, $3, now() + ($4 || ' hours')::interval)`,
    [userId, kind, sha256(token), String(hours)],
  );
  return token;
}

export async function findLinkToken(token) {
  if (!token) return null;
  return one(
    `SELECT t.id, t.kind, t.user_id, u.email, u.name, u.role, u.status
       FROM tokens t JOIN users u ON u.id = t.user_id
      WHERE t.token_hash = $1 AND t.used_at IS NULL AND t.expires_at > now() AND u.status <> 'disabled'`,
    [sha256(token)],
  );
}

export async function setPassword(userId, password) {
  const hash = await hashPassword(password);
  await query(
    `UPDATE users SET password_hash = $2, status = 'active', token_version = token_version + 1,
       failed_attempts = 0, locked_until = NULL WHERE id = $1`,
    [userId, hash],
  );
  return one('SELECT id, email, name, role, status, token_version FROM users WHERE id = $1', [userId]);
}

export async function newRecoveryCode() {
  const code = randomCode();
  await setSetting('recovery_code_hash', sha256(normalizeCode(code)));
  return code;
}
