-- Friends. A row means `account` has asked to be `friend`'s friend (or accepted their asking): the two are friends when both
-- rows exist, and a single row is a request still waiting.
CREATE TABLE friends (
  account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  friend TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account, friend)
);
CREATE INDEX friends_by_friend ON friends (friend);
