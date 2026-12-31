// Accounts: registration, login, logout, session verification (DESIGN §12 phase 5).
// Passwords: scrypt (node:crypto) with a per-user random salt, constant-time compare. Sessions: a random 256-bit
// token handed to the client once; only its SHA-256 is stored, with an expiry. No email is collected.

import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { USERNAME, PASSWORD, SCRYPT, SESSION, LIMITS } from './account-data.js';
import { RateLimiter } from './ratelimit.js';
import { activeBan, banText } from './bans.js';

const scrypt = promisify(crypto.scrypt);
const b64 = (buf) => buf.toString('base64url');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ---- Passwords

/** Hash a password: `scrypt$N$r$p$salt$hash` (parameters travel with the hash). */
export async function hashPassword(password, params = SCRYPT) {
  const salt = crypto.randomBytes(params.saltLen);
  const key = await scrypt(password.normalize('NFKC'), salt, params.keyLen, { N: params.N, r: params.r, p: params.p });
  return `scrypt$${params.N}$${params.r}$${params.p}$${b64(salt)}$${b64(key)}`;
}

/** True if `password` matches `stored`. Constant-time compare; false (never a throw) for a malformed hash. */
export async function verifyPassword(password, stored) {
  const parts = String(stored).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [N, r, p] = parts.slice(1, 4).map(Number);
  if (![N, r, p].every(Number.isInteger) || N > 2 ** 20 || r > 32 || p > 4) return false; // refuse absurd stored costs
  try {
    const salt = Buffer.from(parts[4], 'base64url');
    const want = Buffer.from(parts[5], 'base64url');
    if (salt.length < 8 || want.length < 16 || want.length > 256) return false; // a truncated hash must never match
    const got = await scrypt(password.normalize('NFKC'), salt, want.length, { N, r, p });
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  } catch {
    return false;
  }
}

// ---- Rules

/** Why a username is not allowed, or null. */
export function usernameError(name) {
  if (typeof name !== 'string') return 'Username is required';
  if (name.length < USERNAME.min || name.length > USERNAME.max) return `Username must be ${USERNAME.min}-${USERNAME.max} characters`;
  if (!USERNAME.pattern.test(name)) return 'Username may use letters, digits, - and _, and must start with a letter or digit';
  if (USERNAME.reserved.includes(name.toLowerCase())) return 'That username is reserved';
  return null;
}

/** Why a password is not allowed, or null. */
export function passwordError(password, username = '') {
  if (typeof password !== 'string') return 'Password is required';
  if (password.length < PASSWORD.min) return `Password must be at least ${PASSWORD.min} characters`;
  if (password.length > PASSWORD.max) return `Password must be at most ${PASSWORD.max} characters`;
  const low = password.toLowerCase();
  if (low === String(username).toLowerCase() || PASSWORD.common.includes(low)) return 'That password is too easy to guess';
  if (/^(.)\1+$/.test(password)) return 'That password is too easy to guess';
  return null;
}

export class AuthError extends Error {
  constructor(code, message, status = 400, retryAfterMs = 0) {
    super(message);
    Object.assign(this, { code, status, retryAfterMs });
  }
}

/** The one message every failed login gets, whatever the cause. */
export const BAD_LOGIN = 'Invalid username or password';

/**
 * Account service over a storage driver. `now` is injectable for tests.
 * `ip` arguments are the client address the HTTP layer resolved; they are only used as rate-limit keys.
 */
export function createAuth(db, { now = Date.now, scryptParams = SCRYPT, limits = LIMITS } = {}) {
  const lim = (cfg) => new RateLimiter(cfg, { now, maxKeys: limits.maxTrackedKeys });
  const loginIp = lim(limits.loginIp), loginUser = lim(limits.loginUser), registerIp = lim(limits.registerIp);
  // A hash to burn the same time on when the username does not exist, so timing does not reveal it.
  const dummy = hashPassword('starfall-dummy-password', scryptParams);

  const throttled = (ms) => new AuthError('rate_limited', 'Too many attempts, try again later', 429, ms);

  async function newSession(tx, accountId) {
    const token = b64(crypto.randomBytes(SESSION.tokenBytes)); // always freshly minted: a client cannot choose its token
    const t = now();
    await tx.run('DELETE FROM sessions WHERE expires_at <= ?', [t]);
    await tx.run('INSERT INTO sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)', [sha256(token), accountId, t, t + SESSION.ttlMs]);
    // Keep only the newest N sessions.
    await tx.run(
      'DELETE FROM sessions WHERE account_id = ? AND token_hash NOT IN (SELECT token_hash FROM sessions WHERE account_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?)',
      [accountId, accountId, SESSION.maxPerAccount],
    );
    return { token, expiresAt: t + SESSION.ttlMs };
  }

  return {
    async register({ username, password }, ip = '') {
      const wait = registerIp.wait(ip);
      if (wait) throw throttled(wait);
      registerIp.hit(ip); // every attempt counts, successful or not
      const e = usernameError(username) || passwordError(password, username);
      if (e) throw new AuthError('invalid', e);
      const id = `acc_${crypto.randomBytes(12).toString('hex')}`;
      const pass_hash = await hashPassword(password, scryptParams);
      const t = now();
      try {
        return await db.transaction(async (tx) => {
          await tx.run('INSERT INTO accounts (id, username, username_lower, pass_hash, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?)',
            [id, username, username.toLowerCase(), pass_hash, t, t]);
          return { account: { id, username }, ...(await newSession(tx, id)) };
        });
      } catch (err) {
        if (/UNIQUE|constraint/i.test(String(err.message)) && await db.get('SELECT 1 AS x FROM accounts WHERE username_lower = ?', [username.toLowerCase()])) {
          throw new AuthError('taken', 'That username is taken', 409);
        }
        throw err;
      }
    },

    async login({ username, password }, ip = '') {
      const key = typeof username === 'string' ? username.toLowerCase().slice(0, 64) : '';
      const wait = Math.max(loginIp.wait(ip), loginUser.wait(key));
      if (wait) throw throttled(wait);
      loginIp.hit(ip);
      loginUser.hit(key);
      const fail = () => new AuthError('bad_login', BAD_LOGIN, 401);
      if (typeof username !== 'string' || typeof password !== 'string' || password.length > PASSWORD.max || username.length > USERNAME.max) {
        await dummy;
        throw fail();
      }
      const row = await db.get('SELECT id, username, pass_hash FROM accounts WHERE username_lower = ?', [key]);
      const ok = await verifyPassword(password, row ? row.pass_hash : await dummy);
      if (!row || !ok) throw fail();
      loginUser.reset(key);
      const ban = await activeBan(db, row.id, now()); // only somebody with the password learns of it
      if (ban) throw new AuthError('banned', banText(ban), 403);
      return db.transaction(async (tx) => {
        await tx.run('UPDATE accounts SET last_login_at = ? WHERE id = ?', [now(), row.id]);
        return { account: { id: row.id, username: row.username }, ...(await newSession(tx, row.id)) };
      });
    },

    /** End one session. Always succeeds (unknown tokens are ignored). */
    async logout(token) {
      if (typeof token !== 'string' || !token) return;
      await db.run('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)]);
    },

    /** The account a token belongs to, or null when it is unknown or expired. */
    async verify(token) {
      if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
      const row = await db.get(
        'SELECT a.id, a.username, a.created_at, s.expires_at FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ?',
        [sha256(token)],
      );
      if (!row) return null;
      if (row.expires_at <= now()) {
        await db.run('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)]);
        return null;
      }
      if (await activeBan(db, row.id, now())) return null; // a ban ends sessions; this covers one opened as it landed
      return { id: row.id, username: row.username, createdAt: row.created_at, expiresAt: row.expires_at };
    },

    /** Remove expired sessions; returns how many. Call occasionally. */
    async sweep() { return (await db.run('DELETE FROM sessions WHERE expires_at <= ?', [now()])).changes; },
  };
}
