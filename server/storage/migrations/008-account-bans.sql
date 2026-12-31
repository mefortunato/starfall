-- Account bans and report reviews (server/bans.js). A ban stands while lifted_at is null and `until` is null (no end) or
-- in the future; old rows stay as the record. Reports themselves stay in reports.jsonl; only what was done with one is here.
CREATE TABLE account_bans (
  id TEXT PRIMARY KEY,
  account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  until INTEGER,
  banned_by TEXT NOT NULL,
  lifted_at INTEGER,
  lifted_by TEXT
);
CREATE INDEX account_bans_account ON account_bans(account);
CREATE TABLE report_reviews (
  report_id TEXT PRIMARY KEY,
  outcome TEXT NOT NULL,
  reviewed_by TEXT NOT NULL,
  reviewed_at INTEGER NOT NULL
);
