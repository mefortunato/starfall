-- Match results (P5.3): one row per account per match, written in the same transaction as the stash changes it records.
-- The primary key makes persisting idempotent: a second attempt for the same match and account finds the row and writes nothing.
CREATE TABLE match_results (
  match_id TEXT NOT NULL,
  account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  result TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (match_id, account)
);
CREATE INDEX match_results_account ON match_results(account, created_at);
