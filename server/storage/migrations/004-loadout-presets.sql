-- Loadout presets (P5.5): the last few sets of stash items an account brought into a match. `key` is the sorted uids joined,
-- so an identical set is one row (its used_at moves). The code keeps at most PRESETS.max rows per account (server/account-data.js).
CREATE TABLE loadout_presets (
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  uids TEXT NOT NULL,
  used_at INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  PRIMARY KEY (owner, key)
);
