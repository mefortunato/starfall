-- Match history and career stats (server/career.js): one row per account per match, for every online match, with or without
-- the draft. Career totals are sums over these rows, so there are no counters to drift. `extra` holds further figures as JSON,
-- so a new one needs no migration. match_results (003) stays what it is: the record that makes the stash write idempotent.
CREATE TABLE match_history (
  account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  match_id TEXT NOT NULL,
  ended_at INTEGER NOT NULL,
  match_name TEXT NOT NULL,
  team_size INTEGER NOT NULL,
  people INTEGER NOT NULL,
  team INTEGER NOT NULL,
  race TEXT NOT NULL,
  prof TEXT,
  role TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('win', 'loss', 'left', 'unfinished')),
  seconds INTEGER NOT NULL,
  kills INTEGER NOT NULL,
  deaths INTEGER NOT NULL,
  assists INTEGER NOT NULL,
  damage INTEGER NOT NULL,
  extra TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY (account, match_id)
);
CREATE INDEX match_history_recent ON match_history(account, ended_at, match_id);
