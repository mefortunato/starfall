// Account bans and the admin's side of player reports. A banned account cannot sign in and its sessions are ended; nothing
// about guests or addresses is stored (server/moderation.js covers the match being played). Who is an admin comes from the
// STARFALL_ADMINS setting (config.js), never from the database. Numbers: account-data.js BANS.

import { randomBytes } from 'node:crypto';
import { BANS } from './account-data.js';

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
export const ACTIVE = 'b.lifted_at IS NULL AND (b.until IS NULL OR b.until > ?)';

/** The ban in force on an account that ends last ({ reason, until }, until null = no end), or null. */
export async function activeBan(db, accountId, now = Date.now()) {
  const row = await db.get(`SELECT b.reason, b.until FROM account_bans b WHERE b.account = ? AND ${ACTIVE} ORDER BY b.until IS NULL DESC, b.until DESC LIMIT 1`, [accountId, now]);
  return row ? { reason: row.reason, until: row.until } : null;
}

/** What a banned person is told. */
export function banText({ reason, until }) {
  const end = until === null ? '' : ` until ${new Date(until).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}`;
  return `This account is banned${end}.${reason ? ` Reason: ${reason}` : ''}`;
}

export class BanError extends Error {
  constructor(code, message, status = 400) { super(message); Object.assign(this, { code, status }); }
}

/**
 * The admin service. `reports` is the report store (feedback.js createStore, with `read()`), `isAdmin(username)` says who may
 * not be banned, and `onBan(accountId)` takes them out of whatever they are in.
 */
export function createBans({ db, reports, isAdmin = () => false, onBan = () => {}, now = Date.now }) {
  const account = async (username) => (typeof username === 'string' && username.length <= 64
    ? db.get('SELECT id, username FROM accounts WHERE username_lower = ?', [username.toLowerCase()]) : undefined);

  const list = async () => (await db.query(
    `SELECT a.username, b.reason, b.until, b.created_at AS at, b.banned_by AS by FROM account_bans b JOIN accounts a ON a.id = b.account WHERE ${ACTIVE} ORDER BY b.created_at DESC`, [now()],
  )).map((r) => ({ ...r }));

  const review = (tx, id, outcome, by) => tx.run(
    'INSERT INTO report_reviews (report_id, outcome, reviewed_by, reviewed_at) VALUES (?, ?, ?, ?) ON CONFLICT(report_id) DO UPDATE SET outcome = excluded.outcome, reviewed_by = excluded.reviewed_by, reviewed_at = excluded.reviewed_at',
    [id, outcome, by, now()],
  );

  return {
    list,

    /** The newest reports, open ones only unless `all`; each with what was done with it and whether that account is banned now. */
    async reports({ all = false } = {}) {
      const done = new Map((await db.query('SELECT report_id, outcome, reviewed_by, reviewed_at FROM report_reviews')).map((r) => [r.report_id, r]));
      const banned = new Set((await list()).map((b) => b.username.toLowerCase()));
      const records = reports?.read() ?? [];
      const open = records.filter((r) => !done.has(r.id)).length;
      const shown = records.filter((r) => all || !done.has(r.id)).slice(0, BANS.reportsShown).map((r) => {
        const d = done.get(r.id);
        return {
          ...r,
          ...(d ? { review: { outcome: d.outcome, by: d.reviewed_by, at: d.reviewed_at } } : {}),
          ...(r.reported?.account && banned.has(r.reported.account.toLowerCase()) ? { banned: true } : {}),
        };
      });
      return { reports: shown, open };
    },

    /** Close a report without a ban, or (dismissed: false) open it again. */
    async dismiss(id, dismissed, by) {
      if (!(reports?.read() ?? []).some((r) => r.id === id)) throw new BanError('not_found', 'No such report.', 404);
      if (dismissed) await review(db, id, 'dismissed', by);
      else await db.run('DELETE FROM report_reviews WHERE report_id = ?', [id]);
    },

    /** Ban an account for `days` (0 = no end). A new ban replaces the one in force. Ends its sessions and removes it from play. */
    async ban({ username, days, reason, reportId }, by) {
      const a = await account(username);
      if (!a) throw new BanError('not_found', 'No account has that name.', 404);
      if (isAdmin(a.username)) throw new BanError('admin', 'An admin cannot be banned.', 409);
      if (!Number.isInteger(days) || days < 0 || days > BANS.maxDays) throw new BanError('invalid', `Days must be a whole number from 0 (no end) to ${BANS.maxDays}.`, 422);
      const why = typeof reason === 'string' ? reason.replace(CONTROL, '').trim().slice(0, BANS.maxReason) : '';
      const t = now(), until = days ? t + days * 86400e3 : null;
      const report = typeof reportId === 'string' && (reports?.read() ?? []).some((r) => r.id === reportId);
      await db.transaction(async (tx) => {
        await tx.run('UPDATE account_bans SET lifted_at = ?, lifted_by = ? WHERE account = ? AND lifted_at IS NULL', [t, by, a.id]);
        await tx.run('INSERT INTO account_bans (id, account, reason, created_at, until, banned_by) VALUES (?, ?, ?, ?, ?, ?)', [randomBytes(8).toString('hex'), a.id, why, t, until, by]);
        await tx.run('DELETE FROM sessions WHERE account_id = ?', [a.id]);
        if (report) await review(tx, reportId, 'banned', by);
      });
      onBan(a.id);
      return { username: a.username, reason: why, until };
    },

    async unban(username, by) {
      const a = await account(username);
      if (!a) throw new BanError('not_found', 'No account has that name.', 404);
      const r = await db.run('UPDATE account_bans SET lifted_at = ?, lifted_by = ? WHERE account = ? AND lifted_at IS NULL', [now(), by, a.id]);
      if (!r.changes) throw new BanError('not_banned', 'That account is not banned.', 409);
    },
  };
}
