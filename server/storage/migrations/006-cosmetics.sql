-- Cosmetics earned by feats (DESIGN §11.4): how many times an account has completed each feat (added in the same
-- transaction as the match_results row, so a match counts once), and what it has chosen to wear.
CREATE TABLE feat_totals (
  account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  feat TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (account, feat)
);
CREATE TABLE cosmetics_equipped (
  account TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  choice TEXT NOT NULL
);
